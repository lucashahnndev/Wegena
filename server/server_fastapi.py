import os
import json
import logging
import socket
import asyncio
import base64
import binascii
from pathlib import Path
from typing import Optional, List, Dict, Any

import httpx
from fastapi import FastAPI, HTTPException, Request, Body, Query
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

from scene_supervisor import SceneSupervisor

# --- CONFIGURATION ---
SERVER_ROOT = Path(__file__).resolve().parent
ROOT = SERVER_ROOT.parent
DEMO_ROOT = ROOT / "demo"
ENGINE_ROOT = ROOT / "engine"
PORT = int(os.environ.get("PORT", 8000))
OPENAI_URL = "https://api.openai.com/v1/responses"
GEMINI_URL_TEMPLATE = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"

SCRIPT_OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "script": {"type": "string"},
        "style_intent": {"type": "string"},
        "scene_plan": {"type": "array", "items": {"type": "string"}},
        "design_rationale": {"type": "string"},
        "change_summary": {"type": "array", "items": {"type": "string"}},
        "technical_notes": {"type": "array", "items": {"type": "string"}},
        "next_focus": {"type": "string"}
    },
    "required": ["script"],
    "additionalProperties": False
}

logging.basicConfig(
    level=os.environ.get("ENGINE_LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s [fastapi-server] %(message)s"
)
logger = logging.getLogger("fastapi-server")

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
        if key:
            os.environ[key] = value

load_env_file()

SCENE_SCRIPT_GUIDE = (ROOT / "scene-script.md").read_text(encoding="utf-8") if (ROOT / "scene-script.md").exists() else ""
ENGINE_API_GUIDE = (ROOT / "engine-api.md").read_text(encoding="utf-8") if (ROOT / "engine-api.md").exists() else ""
SOLAR_SYSTEM_REFERENCE = (ROOT / "presets" / "solarSystem.js").read_text(encoding="utf-8") if (ROOT / "presets" / "solarSystem.js").exists() else ""

SUPERVISOR = SceneSupervisor(ROOT)

SYSTEM_PROMPT = f"""Agente de Design Wegena. Gere scripts JS para o Wegena Engine.
Mantenha os scripts limpos, esteticos e performaticos.

### Regras:
1. **Camadas**: Foreground, Midground, Background.
2. **Atmosfera**: Use `setBackground` de forma criativa.
3. **Materiais**: Varie os materiais (`setParticleMaterial`).
4. **Updater**: Use `updaters` para animacao fluida.

### API:
{ENGINE_API_GUIDE}

### Guia DSL: 
{SCENE_SCRIPT_GUIDE}
"""

def parse_csv_env(name, fallback):
    raw_value = os.environ.get(name, fallback)
    return [item.strip() for item in raw_value.split(",") if item.strip()]

AVAILABLE_MODELS = {
    "openai": parse_csv_env("OPENAI_MODELS", "gpt-4o-mini,gpt-4o"),
    "gemini": parse_csv_env("GEMINI_MODELS", "gemini-2.5-flash,gemini-2.5-pro")
}
DEFAULT_PROVIDER = os.environ.get("AI_PROVIDER", "openai").strip().lower()
DEFAULT_MODEL_BY_PROVIDER = {
    "openai": os.environ.get("OPENAI_MODEL", AVAILABLE_MODELS["openai"][0]),
    "gemini": os.environ.get("GEMINI_MODEL", AVAILABLE_MODELS["gemini"][0])
}
PROVIDER_TIMEOUT = float(os.environ.get("AI_PROVIDER_TIMEOUT_SECONDS", "180"))

# --- APP SETUP ---
app = FastAPI(title="Wegena API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- UTILS ---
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

def normalize_provider(provider: str) -> str:
    val = (provider or DEFAULT_PROVIDER or "openai").strip().lower()
    if val not in AVAILABLE_MODELS:
        raise HTTPException(status_code=400, detail=f"Provider nao suportado: {val}")
    return val

def resolve_model(provider: str, requested_model: Optional[str] = None) -> str:
    available = AVAILABLE_MODELS[provider]
    model = (requested_model or DEFAULT_MODEL_BY_PROVIDER.get(provider) or available[0]).strip()
    if model not in available:
        raise HTTPException(status_code=400, detail=f"Modelo nao permitido para {provider}: {model}")
    return model

def resolve_public_source_path(public_path: str) -> Path:
    if not public_path:
        raise HTTPException(status_code=400, detail="Missing sourcePath")

    clean_path = public_path.split("?", 1)[0]
    mappings = {
        "/temp_sessions/": ROOT / "temp_sessions",
        "/presets/": ROOT / "presets",
        "/examples/": ROOT / "examples",
        "/templates/": ROOT / "templates"
    }

    for prefix, base_dir in mappings.items():
        if clean_path.startswith(prefix):
            relative_path = clean_path[len(prefix):]
            file_path = (base_dir / relative_path).resolve()
            if not str(file_path).startswith(str(base_dir.resolve())):
                break
            return file_path

    raise HTTPException(status_code=400, detail=f"Unsupported sourcePath: {public_path}")

def build_public_asset_path(file_path: Path) -> str:
    resolved = file_path.resolve()
    root_resolved = ROOT.resolve()
    try:
        relative = resolved.relative_to(root_resolved)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Path outside project root: {file_path}") from exc
    return f"/{relative.as_posix()}?ts={int(file_path.stat().st_mtime)}"

def try_parse_session_scene_source(source_path: Path) -> Optional[Dict[str, Any]]:
    try:
        relative = source_path.resolve().relative_to((ROOT / "temp_sessions").resolve())
    except ValueError:
        return None

    parts = relative.parts
    if len(parts) >= 4 and parts[1] == "scenes" and parts[2].startswith("v") and parts[2][1:].isdigit():
        return {
            "sessionId": parts[0],
            "version": int(parts[2][1:]),
            "filename": parts[3]
        }
    return None

def resolve_package_screenshot_path(source_path: Path) -> Path:
    scene_source = try_parse_session_scene_source(source_path)
    if scene_source:
        return SUPERVISOR._version_screenshot_path(scene_source["sessionId"], scene_source["version"])

    if source_path.parent and (source_path.parent / "manifest.json").exists():
        return source_path.parent / "screenshot.png"

    if source_path.parent and source_path.name in {"scene-script.js", "script.js", "scene.json"}:
        return source_path.parent / "screenshot.png"

    return source_path.with_suffix(".png")

def extract_text(response_data):
    if "output_text" in response_data:
        return response_data["output_text"]
    parts = []
    for item in response_data.get("output", []):
        if item.get("type") == "message":
            for content in item.get("content", []):
                if content.get("type") in ("output_text", "text") and content.get("text"):
                    parts.append(content["text"])
    return "\n".join(parts).strip()

async def call_openai(messages, model):
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="OPENAI_API_KEY nao configurada.")
    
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
    
    async with httpx.AsyncClient(timeout=PROVIDER_TIMEOUT) as client:
        try:
            resp = await client.post(OPENAI_URL, json=payload, headers={"Authorization": f"Bearer {api_key}"})
            resp.raise_for_status()
            data = resp.json()
            text = extract_text(data)
            if not text: raise RuntimeError("Resposta vazia.")
            return json.loads(text)
        except httpx.TimeoutException:
            raise HTTPException(status_code=504, detail=f"Timeout OpenAI apos {PROVIDER_TIMEOUT}s")
        except Exception as e:
            logger.error(f"OpenAI error: {e}")
            raise HTTPException(status_code=502, detail=f"Erro OpenAI: {str(e)}")

async def call_gemini(messages, model):
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY nao configurada.")
    
    system_prompt = next((m["content"] for m in messages if m["role"] == "system"), SYSTEM_PROMPT)
    user_text = "\n\n".join([m["content"] for m in messages if m["role"] != "system"])
    
    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_text}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseJsonSchema": SCRIPT_OUTPUT_SCHEMA
        }
    }
    
    model_name = model.removeprefix("models/")
    url = GEMINI_URL_TEMPLATE.format(model=model_name, api_key=api_key)
    headers = {"Content-Type": "application/json"}
    
    async with httpx.AsyncClient(timeout=PROVIDER_TIMEOUT) as client:
        try:
            resp = await client.post(url, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            candidates = data.get("candidates") or []
            parts = [p["text"] for c in candidates for p in c.get("content", {}).get("parts", []) if "text" in p]
            text = "\n".join(parts).strip()
            if not text: raise RuntimeError("Resposta vazia.")
            return json.loads(text)
        except httpx.TimeoutException:
            raise HTTPException(status_code=504, detail=f"Timeout Gemini apos {PROVIDER_TIMEOUT}s")
        except httpx.HTTPStatusError as e:
            response_text = e.response.text.strip()
            logger.error("Gemini HTTP error status=%s body=%s", e.response.status_code, response_text)
            if e.response.status_code == 404:
                raise HTTPException(
                    status_code=502,
                    detail=(
                        f"Erro Gemini: modelo '{model_name}' nao encontrado ou indisponivel. "
                        f"Use um modelo suportado, como gemini-2.5-flash ou gemini-2.5-pro. "
                        f"Resposta da API: {response_text}"
                    )
                )
            raise HTTPException(
                status_code=502,
                detail=f"Erro Gemini ({e.response.status_code}): {response_text}"
            )
        except Exception as e:
            logger.error(f"Gemini error: {e}")
            if hasattr(e, 'response'):
                logger.error(f"Gemini response: {e.response.text}")
            raise HTTPException(status_code=502, detail=f"Erro Gemini: {str(e)}")

async def call_provider(provider, model, messages):
    if provider == "openai": return await call_openai(messages, model)
    if provider == "gemini": return await call_gemini(messages, model)
    raise HTTPException(status_code=400, detail=f"Provider {provider} desconhecido")

async def run_supervised_agent(session_id, prompt, provider, model):
    # Offload blocking supervisor calls to threads
    loop = asyncio.get_event_loop()
    current_state = await loop.run_in_executor(None, SUPERVISOR.state, session_id)
    original_script = current_state["script"]
    
    def update_mem(st, err=None, prev=None, ag_pay=None):
        mem = dict(st["memory"])
        mem["goal"] = prompt
        mem["last_validation_feedback"] = err
        mem["status"] = "ready" if not err else "in_progress"
        prompt_history = list(mem.get("prompt_history", []))
        if not prompt_history or prompt_history[-1] != prompt:
            prompt_history.append(prompt)
            mem["prompt_history"] = prompt_history[-12:]
        if prev:
            attempts_list = mem.get("attempts", [])
            attempts_list.append(prev)
            mem["attempts"] = attempts_list[-5:]
        if ag_pay:
            for k in ["style_intent", "design_rationale", "next_focus"]:
                if ag_pay.get(k): mem[k] = ag_pay[k].strip()
            for k in ["scene_plan", "change_summary", "technical_notes"]:
                if ag_pay.get(k): mem[k] = [i.strip() for i in ag_pay[k] if i][:8]
        SUPERVISOR.write_memory(session_id, mem)
        return mem

    validation_error = None
    previous_attempt = None
    attempts_history = []
    
    for i in range(3):
        env_context = current_state.get("memory", {}).get("env", {})
        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"Prompt: {prompt}\nCurrent Script: {current_state['script']}\nEnvironment: {json.dumps(env_context)}\nFeedback: {validation_error}\nID: {session_id}"}
        ]
        
        result = await call_provider(provider, model, messages)
        next_script = result.get("script", "").strip()
        if not next_script: continue
        
        diff = await loop.run_in_executor(None, SUPERVISOR.build_diff, current_state["script"], next_script, session_id)
        # write_script now returns the version
        version = await loop.run_in_executor(None, SUPERVISOR.write_script, session_id, next_script, True)
        valid, feedback = await loop.run_in_executor(None, SUPERVISOR.validate_session, session_id)
        
        attempts_history.append({"attempt": i+1, "valid": valid, "feedback": feedback, "diff": diff, "version": version})
        
        attempt_meta = {"attempt": i+1, "summary": "Validado" if valid else "Erro", "feedback": feedback, "diff_chars": len(diff), "version": version}
        
        if valid:
            new_state = await loop.run_in_executor(None, SUPERVISOR.state, session_id)
            final_mem = update_mem(new_state, None, attempt_meta, result)
            return {"valid": True, "sessionId": session_id, "script": next_script, "memory": final_mem, "attempts": attempts_history, "version": version}
            
        validation_error = feedback
        previous_attempt = attempt_meta
        current_state = await loop.run_in_executor(None, SUPERVISOR.state, session_id)
        update_mem(current_state, feedback, previous_attempt, result)

    await loop.run_in_executor(None, SUPERVISOR.write_script, session_id, original_script)
    return {"valid": False, "error": "IA falhou em validar o codigo após 3 tentativas.", "attempts": attempts_history}

# --- ROUTES ---
@app.get("/api/ai/config")
async def get_ai_config():
    return {
        "defaultProvider": normalize_provider(DEFAULT_PROVIDER),
        "defaultModelByProvider": DEFAULT_MODEL_BY_PROVIDER,
        "availableModels": AVAILABLE_MODELS,
        "availablePresets": sorted(SUPERVISOR.available_presets.keys())
    }

@app.get("/api/presets")
async def list_presets():
    return SUPERVISOR.list_presets()

@app.post("/api/presets/promote")
async def promote_preset(payload: Dict[str, Any] = Body(...)):
    session_id = payload.get("sessionId")
    version = payload.get("version")
    if not session_id or version is None:
        raise HTTPException(status_code=400, detail="sessionId e version sao obrigatorios.")

    try:
        promoted = SUPERVISOR.promote_scene_to_preset(
            session_id=session_id,
            version=int(version),
            preset_id=payload.get("presetId"),
            title=payload.get("title"),
            description=payload.get("description")
        )
        return JSONResponse(content={
            "valid": True,
            "preset": promoted
        })
    except Exception as exc:
        logger.error("Failed to promote scene to preset session=%s version=%s err=%s", session_id, version, exc)
        raise HTTPException(status_code=422, detail=str(exc))

@app.get("/api/session/list")
async def list_sessions():
    sessions = SUPERVISOR.list_sessions()
    return JSONResponse(content={"sessions": sessions})

@app.get("/api/session/state")
async def get_session_state(sessionId: str):
    state = SUPERVISOR.state(sessionId)
    return JSONResponse(content=state, status_code=200 if state["valid"] else 422)

@app.post("/api/session/init")
async def init_session(payload: Dict[str, Any] = Body(...)):
    preset = payload.get("preset") or "blank"
    created = SUPERVISOR.create_session(preset)
    return JSONResponse(content=created, status_code=200 if created["valid"] else 422)

@app.post("/api/session/preset")
async def apply_preset(payload: Dict[str, Any] = Body(...)):
    session_id = payload.get("sessionId")
    preset = payload.get("preset") or "blank"
    valid, feedback = SUPERVISOR.copy_preset(session_id, preset)
    return JSONResponse(content={
        "sessionId": session_id,
        "preset": preset,
        "valid": valid,
        "script": SUPERVISOR.read_script(session_id),
        "feedback": feedback
    }, status_code=200 if valid else 422)

@app.post("/api/session/validate")
async def validate_session(payload: Dict[str, Any] = Body(...)):
    session_id = payload.get("sessionId")
    valid, feedback = SUPERVISOR.validate_session(session_id)
    return JSONResponse(content={
        "sessionId": session_id,
        "valid": valid,
        "script": SUPERVISOR.read_script(session_id),
        "feedback": feedback
    }, status_code=200 if valid else 422)

@app.post("/api/session/truncate")
async def truncate_session(payload: Dict[str, Any] = Body(...)):
    session_id = payload.get("sessionId")
    version = payload.get("version", 0)
    loop = asyncio.get_event_loop()
    memory = await loop.run_in_executor(None, SUPERVISOR.truncate_session, session_id, version)
    return JSONResponse(content={
        "sessionId": session_id,
        "valid": True,
        "version": memory["version"],
        "history": memory["prompt_history"]
    })

@app.post("/api/session/metadata")
async def update_metadata(payload: Dict[str, Any] = Body(...)):
    session_id = payload.get("sessionId")
    if not session_id:
        raise HTTPException(status_code=400, detail="Missing sessionId")
    
    # We allow updating arbitrary keys in memory
    memory = SUPERVISOR.read_memory(session_id)
    for k, v in payload.items():
        if k != "sessionId":
            memory[k] = v
            
    SUPERVISOR.write_memory(session_id, memory)
    return JSONResponse(content={"sessionId": session_id, "updated": True})

@app.post("/api/file/screenshot")
async def save_file_screenshot(payload: Dict[str, Any] = Body(...)):
    source_path = resolve_public_source_path(payload.get("sourcePath"))
    image_data_url = payload.get("imageDataUrl") or ""
    scene_source = try_parse_session_scene_source(source_path)
    force = bool(payload.get("force"))

    if not source_path.exists():
        raise HTTPException(status_code=404, detail=f"Source file not found: {source_path.name}")

    screenshot_path = resolve_package_screenshot_path(source_path)
    if screenshot_path.exists() and not force:
        return JSONResponse(content={
            "sourcePath": payload.get("sourcePath"),
            "screenshot": build_public_asset_path(screenshot_path),
            "created": False
        })

    if not image_data_url.startswith("data:image/png;base64,"):
        raise HTTPException(status_code=400, detail="imageDataUrl must be a PNG data URL")

    try:
        image_bytes = base64.b64decode(image_data_url.split(",", 1)[1], validate=True)
    except (IndexError, binascii.Error) as exc:
        raise HTTPException(status_code=400, detail="Invalid base64 PNG payload") from exc

    screenshot_path.parent.mkdir(parents=True, exist_ok=True)
    screenshot_path.write_bytes(image_bytes)

    if scene_source:
        metadata = SUPERVISOR._read_scene_metadata(scene_source["sessionId"], scene_source["version"])
        metadata["version"] = scene_source["version"]
        metadata["updatedAt"] = SUPERVISOR._now_iso()
        metadata["script"] = metadata.get("script") or {
            "path": payload.get("sourcePath"),
            "filename": scene_source["filename"]
        }
        metadata["screenshot"] = build_public_asset_path(screenshot_path)
        SUPERVISOR._write_scene_metadata(scene_source["sessionId"], scene_source["version"], metadata)

    return JSONResponse(content={
        "sourcePath": payload.get("sourcePath"),
        "screenshot": build_public_asset_path(screenshot_path),
        "created": True
    })

@app.post("/api/ai/scene")
async def ai_scene(payload: Dict[str, Any] = Body(...)):
    session_id = payload.get("sessionId")
    prompt = (payload.get("prompt") or "").strip()
    provider = normalize_provider(payload.get("provider"))
    model = resolve_model(provider, payload.get("model"))
    
    if not prompt: raise HTTPException(status_code=400, detail="Prompt vazio.")
    
    result = await run_supervised_agent(session_id, prompt, provider, model)
    return JSONResponse(content=result, status_code=200 if result.get("valid") else 422)

# --- STATIC FILES ---
app.mount("/engine", StaticFiles(directory=str(ENGINE_ROOT)), name="engine")
app.mount("/assets", StaticFiles(directory=str(DEMO_ROOT / "assets")), name="assets")
app.mount("/presets", StaticFiles(directory=str(ROOT / "presets")), name="presets")
app.mount("/examples", StaticFiles(directory=str(ROOT / "examples")), name="examples")
app.mount("/temp_sessions", StaticFiles(directory=str(ROOT / "temp_sessions")), name="sessions")
app.mount("/", StaticFiles(directory=str(DEMO_ROOT), html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    my_ip = get_ip()
    print(f"Server starting at http://{my_ip}:{PORT}")
    uvicorn.run(app, host="0.0.0.0", port=PORT)
