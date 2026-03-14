import http.server
import json
import logging
import os
import socket
import socketserver
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from scene_supervisor import SceneSupervisor

PORT = 8000
ROOT = Path(__file__).resolve().parent
OPENAI_URL = "https://api.openai.com/v1/responses"
GEMINI_URL_TEMPLATE = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
SCRIPT_OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "script": {"type": "string"},
        "style_intent": {"type": "string"},
        "scene_plan": {
            "type": "array",
            "items": {"type": "string"}
        },
        "design_rationale": {"type": "string"},
        "change_summary": {
            "type": "array",
            "items": {"type": "string"}
        },
        "technical_notes": {
            "type": "array",
            "items": {"type": "string"}
        },
        "next_focus": {"type": "string"}
    },
    "required": ["script"],
    "additionalProperties": False
}

logging.basicConfig(
    level=os.environ.get("ENGINE_LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s [engine-server] %(message)s"
)
logger = logging.getLogger("engine-server")


def load_env_file():
    env_path = ROOT / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip("'").strip('"')
        if key and key not in os.environ:
            os.environ[key] = value


load_env_file()
SCENE_SCRIPT_GUIDE = (ROOT / "scene-script.md").read_text(encoding="utf-8") if (ROOT / "scene-script.md").exists() else ""
ENGINE_API_GUIDE = (ROOT / "engine-api.md").read_text(encoding="utf-8") if (ROOT / "engine-api.md").exists() else ""
HOUSE_EXAMPLE = (ROOT / "examples" / "house.scene-script.js").read_text(encoding="utf-8") if (ROOT / "examples" / "house.scene-script.js").exists() else ""
TOWER_EXAMPLE = (ROOT / "examples" / "tower.scene-script.js").read_text(encoding="utf-8") if (ROOT / "examples" / "tower.scene-script.js").exists() else ""
SOLAR_SYSTEM_REFERENCE = (ROOT / "presets" / "solarSystem.js").read_text(encoding="utf-8") if (ROOT / "presets" / "solarSystem.js").exists() else ""
EARTH_REFERENCE = (ROOT / "presets" / "earth.js").read_text(encoding="utf-8") if (ROOT / "presets" / "earth.js").exists() else ""
SUPERVISOR = SceneSupervisor(ROOT)
SYSTEM_PROMPT = f"""Voce e um Agente de Design Generativo especializado no Atlas Particle Engine.

Seu objetivo e transformar descricoes em linguagem natural em scripts JavaScript imperativos de alta performance e estetica premium.

### Fluxo de Trabalho
1. **Analise**: O Supervisor fornece o script atual e a memoria da sessao. O `prompt_history` contem as ultimas interacoes do usuario. Use isso para entender o contexto.
2. **Refinamento**: O usuario pode pedir mudanças incrementais (ex: "adicione mais particulas"). Sua tarefa e editar o script mantendo a consistencia do que foi feito antes.
3. **Validacao**: O script sera compilado e validado. Se houver erro, voce recebera o feedback para corrigir.

### Diretrizes de Design (WOW Factor)
- **Camadas (Layering)**: Pense em Foreground, Midground e Background. Nunca crie apenas um objeto central.
- **Atmosfera**: O fundo (`setBackground`) e CRUCIAL. Use gradientes que combinem com o tema (ex: azul profundo para espaco).
- **Materiais**: Varie os materiais (`setParticleMaterial`) para criar contraste (ex: Sol como `Glow`, Planetas como `Metal`).
- **Dinamismo**: Use `updaters` ou `onUpdate` para adicionar vida à cena (rotacoes, pulsações).

### Diretrizes de Conversa
- Sua resposta no campo `design_rationale` deve ser amigavel e explicar brevemente o que voce alterou.
- Mantenha o estilo premium, escuro e futurista em todas as iteracoes.

### API Real do Engine
{ENGINE_API_GUIDE}

### Formato de Saida
Sua resposta deve ser um JSON estrito seguindo o schema fornecido, onde a chave `script` contem a funcao CommonJS:

module.exports = function(engine) {{
  // 1. Reset
  engine.visualState.updaters = [];
  
  // 2. Ambiente
  engine.setBackground({{ ... }});
  engine.setFOV(75);
  
  // 3. Camadas
  engine.composeStarfield(); 
  engine.composeOrb({{ ... }});
  
  // 4. Animacao
  engine.visualState.onUpdate = (time) => {{ ... }};
}};

### Exemplos e Referencias
Guia da DSL: {SCENE_SCRIPT_GUIDE}

Referencia Complexa (Solar System):
```js
{SOLAR_SYSTEM_REFERENCE}
```

Regras Criticas:
- NAO invente metodos.
- NAO use `require` ou `import`.
- SEMPRE retorne o script completo e funcional no campo `script`.
"""


def parse_csv_env(name, fallback):
    raw_value = os.environ.get(name, fallback)
    return [item.strip() for item in raw_value.split(",") if item.strip()]


AVAILABLE_MODELS = {
    "openai": parse_csv_env("OPENAI_MODELS", "gpt-4.1-mini,gpt-4.1,gpt-4o-mini"),
    "gemini": parse_csv_env("GEMINI_MODELS", "gemini-2.5-flash,gemini-2.5-pro")
}
DEFAULT_PROVIDER = os.environ.get("AI_PROVIDER", "openai").strip().lower()
DEFAULT_MODEL_BY_PROVIDER = {
    "openai": os.environ.get("OPENAI_MODEL", AVAILABLE_MODELS["openai"][0]),
    "gemini": os.environ.get("GEMINI_MODEL", AVAILABLE_MODELS["gemini"][0])
}
PROVIDER_TIMEOUT_SECONDS = float(os.environ.get("AI_PROVIDER_TIMEOUT_SECONDS", "180"))
logger.info("Server boot with provider=%s models=%s", DEFAULT_PROVIDER, AVAILABLE_MODELS)
logger.info("Provider timeout configured timeout_seconds=%s", PROVIDER_TIMEOUT_SECONDS)


class ProviderTimeoutError(RuntimeError):
    pass


def extract_text(response_data):
    output_text = response_data.get("output_text")
    if output_text:
        return output_text

    parts = []
    for item in response_data.get("output", []):
        if item.get("type") != "message":
            continue
        for content in item.get("content", []):
            if content.get("type") in ("output_text", "text") and content.get("text"):
                parts.append(content["text"])
    return "\n".join(parts).strip()


def normalize_provider(provider):
    value = (provider or DEFAULT_PROVIDER or "openai").strip().lower()
    if value not in AVAILABLE_MODELS:
        raise RuntimeError(f"Provider nao suportado: {value}")
    return value


def resolve_model(provider, requested_model=None):
    provider = normalize_provider(provider)
    available = AVAILABLE_MODELS[provider]
    model = (requested_model or DEFAULT_MODEL_BY_PROVIDER.get(provider) or available[0]).strip()
    if model not in available:
        raise RuntimeError(f"Modelo nao permitido para {provider}: {model}")
    return model


def generate_scene_messages(prompt, current_state, validation_error=None, previous_attempt=None):
    user_payload = {
        "goal": prompt,
        "session_id": current_state["sessionId"],
        "current_script_path": current_state["scriptPath"],
        "current_script": current_state["script"],
        "session_memory": current_state["memory"],
        "current_validation_feedback": current_state["feedback"],
        "compiler_or_validator_feedback": validation_error,
        "previous_attempt": previous_attempt
    }
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {
            "role": "user",
            "content": (
                "Edite o arquivo temporario atual da sessao.\n"
                "Considere sempre o current_script antes de mudar qualquer coisa.\n"
                "A saida deve ser um script JS do engine, nao um JSON declarativo.\n"
                "Atualize a cena em continuidade com a memoria da sessao.\n"
                "Retorne o arquivo inteiro revisado no campo `script`.\n"
                "Tambem devolva memoria resumida da iteracao: style_intent, scene_plan, design_rationale, change_summary, technical_notes e next_focus.\n"
                "Nao invente APIs; se precisar de cena rica, use os arrays reais do engine como nos presets de referencia.\n\n"
                f"{json.dumps(user_payload, ensure_ascii=False)}"
            )
        }
    ]


def update_session_memory(
    session_id,
    prompt,
    current_state,
    validation_error=None,
    previous_attempt=None,
    status="in_progress",
    agent_payload=None
):
    memory = dict(current_state["memory"])
    memory["goal"] = prompt
    memory["last_validation_feedback"] = validation_error
    memory["status"] = status

    prompt_history = list(memory.get("prompt_history", []))
    if not prompt_history or prompt_history[-1] != prompt:
        prompt_history.append(prompt)
        memory["prompt_history"] = prompt_history[-12:]

    attempts = memory.get("attempts", [])
    if previous_attempt:
        attempts.append(previous_attempt)
        memory["attempts"] = attempts[-5:]

    if agent_payload:
        if agent_payload.get("style_intent"):
            memory["style_intent"] = agent_payload["style_intent"].strip()
        if agent_payload.get("scene_plan"):
            memory["scene_plan"] = [item.strip() for item in agent_payload["scene_plan"] if item and item.strip()][:8]
        if agent_payload.get("design_rationale"):
            memory["design_rationale"] = agent_payload["design_rationale"].strip()
        if agent_payload.get("change_summary"):
            memory["change_summary"] = [item.strip() for item in agent_payload["change_summary"] if item and item.strip()][:8]
        if agent_payload.get("technical_notes"):
            memory["technical_notes"] = [item.strip() for item in agent_payload["technical_notes"] if item and item.strip()][:8]
        if agent_payload.get("next_focus"):
            memory["next_focus"] = agent_payload["next_focus"].strip()

    if not memory.get("technical_notes"):
        memory["technical_notes"] = [
            "prefira formas compostas em vez de orb unica",
            "o fundo deve reforcar a cena, nao carregar tudo sozinho",
            "preserve leitura de silhueta"
        ]
    if not memory.get("scene_plan"):
        memory["scene_plan"] = [
            "definir fundo e atmosfera da cena",
            "organizar massas principais em foreground, midground e background",
            "animar apenas o que reforca leitura"
        ]
    SUPERVISOR.write_memory(session_id, memory)
    return memory


def mark_session_provider_failure(session_id, prompt, message, status):
    try:
        current_state = SUPERVISOR.state(session_id)
    except Exception:
        logger.warning("Could not refresh session state while marking provider failure session=%s", session_id)
        return
    update_session_memory(
        session_id,
        prompt,
        current_state,
        validation_error=message,
        previous_attempt={
            "attempt": 0,
            "summary": status,
            "feedback": message,
            "diff_chars": 0
        },
        status=status
    )


def call_openai(messages, model):
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY nao configurada no ambiente.")
    logger.info("Calling OpenAI model=%s", model)

    payload = {
        "model": model,
        "input": messages,
        "text": {
            "format": {
                "type": "json_schema",
                "name": "engine_scene_script",
                "schema": SCRIPT_OUTPUT_SCHEMA,
                "strict": False
            }
        }
    }
    request = urllib.request.Request(
        OPENAI_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}"
        },
        method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=PROVIDER_TIMEOUT_SECONDS) as response:
            data = json.loads(response.read().decode("utf-8"))
    except (TimeoutError, socket.timeout) as exc:
        raise ProviderTimeoutError(
            f"Timeout ao chamar OpenAI ({model}) apos {PROVIDER_TIMEOUT_SECONDS:.0f}s."
        ) from exc
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            raise ProviderTimeoutError(
                f"Timeout ao chamar OpenAI ({model}) apos {PROVIDER_TIMEOUT_SECONDS:.0f}s."
            ) from exc
        raise
    text = extract_text(data)
    if not text:
        raise RuntimeError("Resposta vazia do modelo.")
    logger.info("OpenAI response received chars=%s", len(text))
    return json.loads(text)


def call_gemini(messages, model):
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY nao configurada no ambiente.")
    logger.info("Calling Gemini model=%s", model)

    system_prompt = next((item["content"] for item in messages if item["role"] == "system"), SYSTEM_PROMPT)
    user_messages = [item["content"] for item in messages if item["role"] != "system"]
    payload = {
        "systemInstruction": {
            "parts": [{"text": system_prompt}]
        },
        "contents": [
            {
                "role": "user",
                "parts": [{"text": "\n\n".join(user_messages)}]
            }
        ],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseJsonSchema": SCRIPT_OUTPUT_SCHEMA
        }
    }
    url = GEMINI_URL_TEMPLATE.format(
        model=urllib.parse.quote(model, safe=""),
        api_key=urllib.parse.quote(api_key, safe="")
    )
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=PROVIDER_TIMEOUT_SECONDS) as response:
            data = json.loads(response.read().decode("utf-8"))
    except (TimeoutError, socket.timeout) as exc:
        raise ProviderTimeoutError(
            f"Timeout ao chamar Gemini ({model}) apos {PROVIDER_TIMEOUT_SECONDS:.0f}s."
        ) from exc
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            raise ProviderTimeoutError(
                f"Timeout ao chamar Gemini ({model}) apos {PROVIDER_TIMEOUT_SECONDS:.0f}s."
            ) from exc
        raise

    candidates = data.get("candidates") or []
    parts = []
    for candidate in candidates:
        for part in candidate.get("content", {}).get("parts", []):
            if part.get("text"):
                parts.append(part["text"])
    text = "\n".join(parts).strip()
    if not text:
        raise RuntimeError("Resposta vazia do Gemini.")
    logger.info("Gemini response received chars=%s", len(text))
    return json.loads(text)


def call_provider(provider, model, messages):
    logger.info("Dispatching provider call provider=%s model=%s", provider, model)
    if provider == "openai":
        return call_openai(messages, model)
    if provider == "gemini":
        return call_gemini(messages, model)
    raise RuntimeError(f"Provider nao suportado: {provider}")


def run_supervised_agent(session_id, prompt, provider, model):
    current_state = SUPERVISOR.state(session_id)
    logger.info(
        "Agent run started session=%s provider=%s model=%s prompt=%r script_path=%s",
        session_id,
        provider,
        model,
        prompt[:160],
        current_state["scriptPath"]
    )
    original_script = current_state["script"]
    attempts = []
    validation_error = None
    previous_attempt = None
    update_session_memory(session_id, prompt, current_state, status="agent_running")

    for attempt_index in range(3):
        logger.info("Agent attempt=%s session=%s", attempt_index + 1, session_id)
        result = call_provider(
            provider,
            model,
            generate_scene_messages(
                prompt=prompt,
                current_state=current_state,
                validation_error=validation_error,
                previous_attempt=previous_attempt
            )
        )
        next_script = (result.get("script") or "").strip()
        if not next_script:
            raise RuntimeError("O modelo nao retornou script.")
        logger.info("Agent attempt=%s produced script chars=%s", attempt_index + 1, len(next_script))

        diff_text = SUPERVISOR.build_diff(current_state["script"], next_script, session_id)
        logger.info("Agent attempt=%s diff chars=%s", attempt_index + 1, len(diff_text))
        SUPERVISOR.write_script(session_id, next_script)
        valid, feedback = SUPERVISOR.validate_session(session_id)
        logger.info(
            "Agent attempt=%s validation result valid=%s feedback=%r",
            attempt_index + 1,
            valid,
            feedback[:240] if feedback else ""
        )
        attempts.append({
            "attempt": attempt_index + 1,
            "valid": valid,
            "feedback": feedback,
            "diff": diff_text
        })
        if valid:
            current_state = SUPERVISOR.state(session_id)
            memory = update_session_memory(
                session_id,
                prompt,
                current_state,
                validation_error=None,
                previous_attempt={
                    "attempt": attempt_index + 1,
                    "summary": "script validado com sucesso",
                    "feedback": feedback,
                    "diff_chars": len(diff_text)
                },
                status="ready",
                agent_payload=result
            )
            logger.info("Agent run completed session=%s attempts=%s", session_id, attempt_index + 1)
            return {
                "valid": True,
                "sessionId": session_id,
                "scriptPath": current_state["scriptPath"],
                "script": next_script,
                "memory": memory,
                "attempts": attempts,
                "provider": provider,
                "model": model
            }
        validation_error = feedback
        previous_attempt = {
            "attempt": attempt_index + 1,
            "summary": "script invalidado, revisar API e composicao",
            "feedback": feedback,
            "diff_chars": len(diff_text)
        }
        current_state = SUPERVISOR.state(session_id)
        update_session_memory(
            session_id,
            prompt,
            current_state,
            validation_error,
            previous_attempt,
            status="repairing",
            agent_payload=result
        )

    SUPERVISOR.write_script(session_id, original_script)
    current_state = SUPERVISOR.state(session_id)
    update_session_memory(
        session_id,
        prompt,
        current_state,
        validation_error,
        previous_attempt,
        status="failed"
    )
    logger.warning("Agent run failed, restoring original script session=%s", session_id)
    return {
        "valid": False,
        "sessionId": session_id,
        "scriptPath": current_state["scriptPath"],
        "attempts": attempts,
        "error": "A IA nao conseguiu deixar o arquivo temporario em estado valido."
    }


class AtlasHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def _send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", "0"))
        raw_body = self.rfile.read(length)
        decoded = raw_body.decode("utf-8") or "{}"
        logger.info("Request body path=%s bytes=%s", self.path, len(decoded))
        return json.loads(decoded)

    def log_message(self, format, *args):
        logger.info("HTTP %s - %s", self.address_string(), format % args)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        route = parsed.path
        query = urllib.parse.parse_qs(parsed.query)
        logger.info("GET route=%s query=%s", route, query)

        if route == "/api/ai/config":
            self._send_json({
                "defaultProvider": normalize_provider(DEFAULT_PROVIDER),
                "defaultModelByProvider": DEFAULT_MODEL_BY_PROVIDER,
                "availableModels": AVAILABLE_MODELS,
                "availablePresets": sorted(SUPERVISOR.available_presets.keys())
            })
            return

        if route == "/api/presets":
            self._send_json(SUPERVISOR.list_presets())
            return

        if route == "/api/session/state":
            session_id = (query.get("sessionId") or [None])[0]
            logger.info("Fetching session state session=%s", session_id)
            state = SUPERVISOR.state(session_id)
            self._send_json(state, status=200 if state["valid"] else 422)
            return

        super().do_GET()

    def do_POST(self):
        try:
            payload = self._read_json_body()
            route = self.path
            logger.info("POST route=%s", route)

            if route == "/api/session/init":
                preset = payload.get("preset") or "blank"
                logger.info("Initializing session preset=%s", preset)
                created = SUPERVISOR.create_session(preset)
                self._send_json(created, status=200 if created["valid"] else 422)
                return

            if route == "/api/session/preset":
                session_id = payload.get("sessionId")
                preset = payload.get("preset") or "blank"
                logger.info("Applying preset session=%s preset=%s", session_id, preset)
                valid, feedback = SUPERVISOR.copy_preset(session_id, preset)
                self._send_json({
                    "sessionId": session_id,
                    "preset": preset,
                    "valid": valid,
                    "script": SUPERVISOR.read_script(session_id),
                    "feedback": feedback,
                    "scriptPath": str(SUPERVISOR._session_script_path(session_id))
                }, status=200 if valid else 422)
                return

            if route == "/api/session/truncate":
                session_id = payload.get("sessionId")
                version = payload.get("version", 0)
                logger.info("Truncating session=%s to version=%s", session_id, version)
                memory = SUPERVISOR.truncate_session(session_id, version)
                self._send_json({
                    "sessionId": session_id,
                    "valid": True,
                    "version": memory["version"],
                    "history": memory["prompt_history"]
                })
                return

            if route == "/api/session/validate":
                session_id = payload.get("sessionId")
                logger.info("Validating session=%s", session_id)
                valid, feedback = SUPERVISOR.validate_session(session_id)
                self._send_json({
                    "sessionId": session_id,
                    "valid": valid,
                    "script": SUPERVISOR.read_script(session_id),
                    "feedback": feedback
                }, status=200 if valid else 422)
                return

            if route == "/api/ai/scene":
                session_id = payload.get("sessionId")
                prompt = (payload.get("prompt") or "").strip()
                provider = normalize_provider(payload.get("provider"))
                model = resolve_model(provider, payload.get("model"))
                logger.info(
                    "AI scene request session=%s provider=%s model=%s prompt=%r",
                    session_id,
                    provider,
                    model,
                    prompt[:160]
                )
                if not prompt:
                    self._send_json({"error": "Prompt vazio."}, status=400)
                    return
                result = run_supervised_agent(session_id, prompt, provider, model)
                self._send_json(result, status=200 if result["valid"] else 422)
                return

            self._send_json({"error": "Not found"}, status=404)
        except urllib.error.HTTPError as exc:
            error_body = exc.read().decode("utf-8", errors="replace")
            logger.exception("Provider HTTP error code=%s body=%s", exc.code, error_body[:500])
            self._send_json({
                "error": f"Erro do provider: HTTP {exc.code}",
                "details": error_body
            }, status=502)
        except ProviderTimeoutError as exc:
            session_id = payload.get("sessionId") if isinstance(payload, dict) else None
            prompt = (payload.get("prompt") or "").strip() if isinstance(payload, dict) else ""
            logger.warning("Provider timeout session=%s message=%s", session_id, exc)
            if session_id and prompt:
                mark_session_provider_failure(session_id, prompt, str(exc), "provider_timeout")
            self._send_json({
                "error": str(exc),
                "details": "O provider demorou demais para responder. Tente um modelo mais rapido ou aumente AI_PROVIDER_TIMEOUT_SECONDS no .env."
            }, status=504)
        except Exception as exc:
            logger.exception("Unhandled server error: %s", exc)
            self._send_json({"error": str(exc)}, status=500)


def get_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
    except Exception:
        ip = "127.0.0.1"
    finally:
        s.close()
    return ip


def run_server():
    from server_fastapi import app, PORT as FASTAPI_PORT, get_ip as get_fastapi_ip
    import uvicorn

    my_ip = get_fastapi_ip()
    print("Legacy entrypoint detected: `server.py` now delegates to `server_fastapi.py`.")
    print("Use `python3 server_fastapi.py` or `./run.sh` as the canonical startup path.")
    print(f"Server starting at http://{my_ip}:{FASTAPI_PORT}")
    uvicorn.run(app, host="0.0.0.0", port=FASTAPI_PORT)


if __name__ == "__main__":
    run_server()
