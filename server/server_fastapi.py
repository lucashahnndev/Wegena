import os
import json
import logging
import socket
import asyncio
import re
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
        "scene_nodes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "kind": {"type": "string"},
                    "role": {"type": "string"},
                    "notes": {"type": "string"}
                },
                "required": ["name"],
                "additionalProperties": False
            }
        },
        "design_rationale": {"type": "string"},
        "change_summary": {"type": "array", "items": {"type": "string"}},
        "technical_notes": {"type": "array", "items": {"type": "string"}},
        "next_focus": {"type": "string"}
    },
    "required": ["script"],
    "additionalProperties": False
}

PLAN_OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "style_intent": {"type": "string"},
        "scene_plan": {"type": "array", "items": {"type": "string"}},
        "scene_nodes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "kind": {"type": "string"},
                    "role": {"type": "string"},
                    "notes": {"type": "string"}
                },
                "required": ["name"],
                "additionalProperties": False
            }
        },
        "design_rationale": {"type": "string"},
        "technical_notes": {"type": "array", "items": {"type": "string"}},
        "next_focus": {"type": "string"}
    },
    "required": ["scene_plan"],
    "additionalProperties": False
}

SCENE_SPEC_SCHEMA = {
    "type": "object",
    "properties": {
        "subject_type": {"type": "string"},
        "readability_priority": {"type": "string"},
        "detail_level": {"type": "string"},
        "camera_goal": {"type": "string"},
        "required_parts": {"type": "array", "items": {"type": "string"}},
        "required_fx": {"type": "array", "items": {"type": "string"}},
        "must_preserve": {"type": "array", "items": {"type": "string"}},
        "anti_goals": {"type": "array", "items": {"type": "string"}},
        "acceptance_checks": {"type": "array", "items": {"type": "string"}},
        "scene_nodes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "kind": {"type": "string"},
                    "role": {"type": "string"},
                    "notes": {"type": "string"}
                },
                "required": ["name"],
                "additionalProperties": False
            }
        }
    },
    "required": ["required_parts"],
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

def load_reference_excerpt(relative_path: str, max_chars: int = 6000) -> str:
    file_path = ROOT / relative_path
    if not file_path.exists():
        return ""
    text = file_path.read_text(encoding="utf-8")
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n// ... excerpt truncated ..."

REFERENCE_PRESETS = {
    "house": {
        "path": "presets/house/script.js",
        "tags": {"architecture", "landscape", "nature"},
        "excerpt": load_reference_excerpt("presets/house/script.js")
    },
    "cabana": {
        "path": "presets/cabana/scene-script.js",
        "tags": {"architecture", "landscape", "nature"},
        "excerpt": load_reference_excerpt("presets/cabana/scene-script.js")
    },
    "saturn": {
        "path": "presets/saturn/script.js",
        "tags": {"planet", "space", "astronomy"},
        "excerpt": load_reference_excerpt("presets/saturn/script.js")
    },
    "earth": {
        "path": "presets/earth/script.js",
        "tags": {"planet", "space", "astronomy"},
        "excerpt": load_reference_excerpt("presets/earth/script.js")
    },
    "solar-system": {
        "path": "presets/solar-system/script.js",
        "tags": {"planet", "space", "astronomy"},
        "excerpt": load_reference_excerpt("presets/solar-system/script.js")
    },
    "chromatic-wave": {
        "path": "presets/chromatic-wave/scene-script.js",
        "tags": {"hud", "abstract", "interface"},
        "excerpt": load_reference_excerpt("presets/chromatic-wave/scene-script.js")
    },
    "galaxy": {
        "path": "presets/galaxy/scene-script.js",
        "tags": {"space", "abstract", "atmosphere"},
        "excerpt": load_reference_excerpt("presets/galaxy/scene-script.js")
    },
    "abstrato": {
        "path": "presets/abstrato/scene-script.js",
        "tags": {"abstract", "interface", "atmosphere"},
        "excerpt": load_reference_excerpt("presets/abstrato/scene-script.js")
    }
}

SUPERVISOR = SceneSupervisor(ROOT)

BASE_SYSTEM_PROMPT = """Agente de Design Wegena. Gere scripts JS para o Wegena Engine.
Mantenha os scripts limpos, esteticos, expressivos e performaticos.

### Regras:
1. **Camadas**: Foreground, Midground, Background.
2. **Atmosfera**: Use `setBackground` de forma criativa.
3. **Materiais**: Varie os materiais (`setParticleMaterial`).
4. **Updater**: Use `updaters` para animacao fluida.
5. **Complexidade**: Quando o prompt pedir uma cena, paisagem, planeta, arquitetura, interface rica ou composicao autoral, a resposta precisa ter varias massas, camadas, elementos secundarios e hierarquia visual.
6. **Anti-regressao**: Nao responda com apenas uma orb/esfera central em um fundo colorido, a menos que o usuario tenha pedido explicitamente uma cena minimalista.
7. **Script-first**: Prefira JavaScript imperativo e manipulacao direta dos arrays do engine quando a cena precisar de estruturas mais ricas.
8. **Referencias reais**: Use os presets complexos do repositorio como referencia de linguagem visual e estrutura.
9. **Metadados**: Retorne um script valido com `scene.meta` e `module.exports = scene`.
10. **Objetos nomeados**: Em scripts novos, cada elemento importante precisa ter nome estavel usando `engine.nameRange(...)`, `engine.registerSceneNode(...)`, `data.name` ou `name` nos FX helpers.
11. **FX com identidade**: Quando houver fogo, fumaça, agua, explosao, debris, impacto ou fluxo energetico, prefira representar isso em `scene_nodes` como `kind: "fx"` e usar os helpers `spawnFireJet`, `spawnEngineExhaust`, `spawnSmokeColumn`, `spawnWaterFlow`, `spawnBurst` ou `spawnDebris` com `name`.
12. **Semantica de propulsao**: Para foguete, motor, turbina, exaustao ou lancamento, nao use fogo ascendente generico. Prefira `spawnEngineExhaust` com direcao explicita e reserve `spawnFireJet` para fogueira, tocha e chama organica.

### Expectativa de qualidade:
- cenas fortes usam budgets por elemento
- o fundo deve ajudar a leitura
- a camera faz parte da composicao
- detalhes secundarios importam
- prompts de casa, planeta, saturno, cabana, galaxy, HUD e paisagens nao devem cair em "orb + gradiente"
- prefira pelo menos 3 familias de elementos visuais quando o tema for complexo
- use `engine.basePositions`, `engine.targetPositions`, `engine.targetColors`, `engine.roles` e `engine.setParticleRangeMaterial(...)` quando isso permitir uma cena mais elaborada
- nomeie o elemento principal, secundarios e FX persistentes para permitir edits futuros estaveis
- quando a cena pedir FX persistentes, deixe o nome do FX reconhecivel e alinhado ao helper usado
"""

PROMPT_CLASSIFIER_RULES = {
    "minimal": {"keywords": {"minimal", "minimalista", "simples", "clean", "limpo", "vazio"}, "richness_floor": "low"},
    "architecture": {"keywords": {"house", "casa", "cabana", "chalet", "chalet", "predio", "templo", "arquitetura", "rua", "vila"}, "richness_floor": "high"},
    "vehicle": {"keywords": {"foguete", "rocket", "nave", "ship", "veiculo", "carro", "aviao", "drone", "launch", "lancamento"}, "richness_floor": "high"},
    "landscape": {"keywords": {"paisagem", "campo", "floresta", "rio", "montanha", "natureza", "vale", "ceu", "por do sol"}, "richness_floor": "high"},
    "planet": {"keywords": {"planeta", "saturno", "terra", "orbita", "solar", "lua", "mundo"}, "richness_floor": "high"},
    "space": {"keywords": {"galaxia", "galaxy", "espaco", "cosmico", "cosmic", "estrela", "starfield", "nebula", "astronom"}, "richness_floor": "high"},
    "hud": {"keywords": {"hud", "interface", "painel", "dashboard", "holograf", "ui", "scanner", "radar", "mapa"}, "richness_floor": "medium"},
    "abstract": {"keywords": {"abstrato", "abstrata", "onda", "wave", "energet", "particulas", "atmosfera", "organico"}, "richness_floor": "medium"}
}

PROMPT_REFERENCE_MAP = {
    "architecture": ["house", "cabana"],
    "vehicle": ["saturn", "house", "galaxy"],
    "landscape": ["cabana", "house", "galaxy"],
    "planet": ["saturn", "earth", "solar-system"],
    "space": ["galaxy", "saturn", "solar-system"],
    "hud": ["chromatic-wave", "abstrato"],
    "abstract": ["abstrato", "chromatic-wave", "galaxy"],
    "minimal": ["chromatic-wave"]
}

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

def normalize_prompt_text(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").strip().lower())

def classify_prompt(prompt: str) -> Dict[str, Any]:
    normalized = normalize_prompt_text(prompt)
    tokens = set(re.findall(r"[a-zA-Z0-9_-]+", normalized))
    matched = []
    for label, rule in PROMPT_CLASSIFIER_RULES.items():
        keywords = rule["keywords"]
        if any(keyword in normalized or keyword in tokens for keyword in keywords):
            matched.append(label)

    if not matched:
        matched = ["abstract"]

    richness_floor = "low"
    if any(label in {"architecture", "landscape", "planet", "space"} for label in matched):
        richness_floor = "high"
    elif any(label in {"hud", "abstract"} for label in matched):
        richness_floor = "medium"

    if "minimal" in matched and len(matched) == 1:
        richness_floor = "low"
    elif "minimal" in matched:
        matched = [label for label in matched if label != "minimal"]

    return {
        "labels": matched,
        "primary": matched[0],
        "richness_floor": richness_floor,
        "is_minimal": "minimal" in normalize_prompt_text(prompt)
    }

def select_reference_presets(classification: Dict[str, Any], max_refs: int = 3) -> List[Dict[str, str]]:
    ordered_ids: List[str] = []
    for label in classification["labels"]:
        for preset_id in PROMPT_REFERENCE_MAP.get(label, []):
            if preset_id not in ordered_ids and REFERENCE_PRESETS.get(preset_id, {}).get("excerpt"):
                ordered_ids.append(preset_id)

    if not ordered_ids:
        ordered_ids = ["house", "saturn", "earth"]

    refs = []
    for preset_id in ordered_ids[:max_refs]:
        preset = REFERENCE_PRESETS[preset_id]
        refs.append({
            "id": preset_id,
            "path": preset["path"],
            "excerpt": preset["excerpt"]
        })
    return refs

def build_system_prompt(classification: Dict[str, Any], references: List[Dict[str, str]]) -> str:
    sections = [
        BASE_SYSTEM_PROMPT,
        f"### API:\n{ENGINE_API_GUIDE}",
        f"### Guia DSL:\n{SCENE_SCRIPT_GUIDE}",
        (
            "### Perfil do pedido:\n"
            f"- categoria principal: {classification['primary']}\n"
            f"- categorias detectadas: {', '.join(classification['labels'])}\n"
            f"- piso de riqueza esperado: {classification['richness_floor']}\n"
            f"- minimalista explicito: {'sim' if classification['is_minimal'] else 'nao'}"
        )
    ]

    for ref in references:
        sections.append(
            f"### Referencia real: {ref['id']} ({ref['path']})\n```js\n{ref['excerpt']}\n```"
        )
    return "\n\n".join(sections)

def analyze_script_complexity(script: str, classification: Dict[str, Any]) -> Dict[str, Any]:
    source = script or ""
    logical_lines = max(
        len([line for line in source.splitlines() if line.strip()]),
        source.count(";"),
        source.count("{"),
        source.count("}")
    )
    metrics = {
        "chars": len(source),
        "lines": logical_lines,
        "set_background": source.count("setBackground("),
        "compose_orb": source.count("composeOrb("),
        "compose_starfield": source.count("composeStarfield("),
        "range_material": source.count("setParticleRangeMaterial("),
        "updaters": source.count("updaters.push("),
        "manual_arrays": sum(source.count(token) for token in [
            "engine.basePositions",
            "engine.targetPositions",
            "engine.targetColors",
            "engine.roles[",
            "engine.roles."
        ]),
        "helper_functions": len(re.findall(r"\bfunction\s+\w+\s*\(", source)) + len(re.findall(r"\bconst\s+\w+\s*=\s*\(", source)),
        "loops": len(re.findall(r"\bfor\s*\(", source)) + len(re.findall(r"\bwhile\s*\(", source)),
        "materials": len(set(re.findall(r"setParticleRangeMaterial\([^)]*,\s*([^)\s]+)\)", source))),
        "background_stops": source.count("color:"),
        "text_points": source.count("textToPoints("),
        "path_points": source.count("pathToPoints("),
        "matrix_points": source.count("matrixToPoints("),
        "named_nodes": (
            source.count("engine.nameRange(") +
            source.count("engine.registerSceneNode(") +
            len(re.findall(r"\bname\s*:\s*['\"][a-zA-Z0-9_-]+['\"]", source)) +
            source.count("data.name")
        )
    }

    score = 0
    score += 1 if metrics["chars"] >= 1200 else 0
    score += 1 if metrics["lines"] >= 45 else 0
    score += 1 if metrics["set_background"] >= 1 else 0
    score += 1 if metrics["range_material"] >= 2 else 0
    score += 1 if metrics["updaters"] >= 1 else 0
    score += 2 if metrics["manual_arrays"] >= 6 else 0
    score += 1 if metrics["loops"] >= 2 else 0
    score += 1 if metrics["helper_functions"] >= 2 else 0
    score += 1 if metrics["compose_starfield"] >= 1 else 0
    score += 1 if metrics["text_points"] + metrics["path_points"] + metrics["matrix_points"] >= 1 else 0
    score += 1 if metrics["named_nodes"] >= 2 else 0

    reasons = []
    if classification["richness_floor"] == "high":
        if metrics["chars"] < 1800:
            reasons.append("Script curto demais para um pedido de cena rica.")
        if metrics["range_material"] < 2:
            reasons.append("Cena rica sem variedade suficiente de materiais/faixas.")
        if metrics["manual_arrays"] < 3 and metrics["compose_orb"] <= 1:
            reasons.append("Cena rica sem estrutura manual nem composicao suficiente.")
        if metrics["compose_orb"] == 1 and metrics["compose_starfield"] == 0 and metrics["loops"] < 2:
            reasons.append("Resposta parece colapsada em uma orb unica.")
        if metrics["helper_functions"] < 1 and metrics["loops"] < 2:
            reasons.append("Falta organizacao estrutural para varios elementos.")
        if metrics["named_nodes"] < 3:
            reasons.append("Cena rica sem objetos nomeados suficientes.")
    elif classification["richness_floor"] == "medium":
        if metrics["chars"] < 900:
            reasons.append("Script curto demais para um pedido com composicao media.")
        if metrics["set_background"] < 1:
            reasons.append("Falta background definido.")
        if metrics["named_nodes"] < 2:
            reasons.append("Cena media sem objetos nomeados suficientes.")

    if not classification["is_minimal"] and classification["richness_floor"] != "low":
        if metrics["compose_orb"] == 1 and metrics["range_material"] == 0 and metrics["manual_arrays"] == 0:
            reasons.append("Padrao de orb unica detectado.")

    threshold = {"low": 2, "medium": 4, "high": 6}[classification["richness_floor"]]
    blocking_reason_patterns = (
        "Resposta parece colapsada em uma orb unica.",
        "Padrao de orb unica detectado.",
        "Falta background definido."
    )
    hard_fail = any(reason in blocking_reason_patterns for reason in reasons)
    soft_pass = (score >= max(1, threshold - 1)) and not hard_fail
    passed = (score >= threshold and not reasons) or (soft_pass and len(reasons) <= 2)
    return {
        "passed": passed,
        "soft_pass": soft_pass,
        "hard_fail": hard_fail,
        "score": score,
        "threshold": threshold,
        "metrics": metrics,
        "reasons": reasons
    }

def normalize_scene_nodes(raw_nodes: Any, max_nodes: int = 24) -> List[Dict[str, str]]:
    normalized_nodes: List[Dict[str, str]] = []
    seen_names = set()
    if not isinstance(raw_nodes, list):
        return normalized_nodes

    for node in raw_nodes:
        if not isinstance(node, dict):
            continue
        raw_name = str(node.get("name", "")).strip()
        if not raw_name:
            continue
        name = re.sub(r"[^a-zA-Z0-9_-]+", "_", raw_name).strip("_").lower()
        if not name or name in seen_names:
            continue
        seen_names.add(name)
        normalized_nodes.append({
            "name": name,
            "kind": str(node.get("kind", "")).strip()[:60],
            "role": str(node.get("role", "")).strip()[:80],
            "notes": str(node.get("notes", "")).strip()[:160]
        })
        if len(normalized_nodes) >= max_nodes:
            break

    return normalized_nodes

def summarize_scene_nodes(scene_nodes: Any, max_items: int = 16) -> str:
    nodes = normalize_scene_nodes(scene_nodes, max_nodes=max_items)
    if not nodes:
        return "[]"
    compact = []
    for node in nodes[:max_items]:
        compact.append({
            "name": node["name"],
            "kind": node.get("kind") or "",
            "role": node.get("role") or ""
        })
    return json.dumps(compact, ensure_ascii=False)

def normalize_string_list(raw_items: Any, max_items: int = 16, max_len: int = 80) -> List[str]:
    items: List[str] = []
    seen = set()
    if not isinstance(raw_items, list):
        return items
    for item in raw_items:
        value = re.sub(r"[^a-zA-Z0-9_ -]+", "", str(item or "").strip()).strip().lower().replace(" ", "_")
        if not value or value in seen:
            continue
        seen.add(value)
        items.append(value[:max_len])
        if len(items) >= max_items:
            break
    return items

def normalize_scene_spec(raw_spec: Any) -> Dict[str, Any]:
    if not isinstance(raw_spec, dict):
        return {
            "subject_type": "",
            "readability_priority": "",
            "detail_level": "",
            "camera_goal": "",
            "required_parts": [],
            "required_fx": [],
            "must_preserve": [],
            "anti_goals": [],
            "acceptance_checks": [],
            "scene_nodes": []
        }
    return {
        "subject_type": str(raw_spec.get("subject_type", "")).strip()[:80].lower(),
        "readability_priority": str(raw_spec.get("readability_priority", "")).strip()[:40].lower(),
        "detail_level": str(raw_spec.get("detail_level", "")).strip()[:40].lower(),
        "camera_goal": str(raw_spec.get("camera_goal", "")).strip()[:160],
        "required_parts": normalize_string_list(raw_spec.get("required_parts"), max_items=16),
        "required_fx": normalize_string_list(raw_spec.get("required_fx"), max_items=12),
        "must_preserve": normalize_string_list(raw_spec.get("must_preserve"), max_items=12),
        "anti_goals": normalize_string_list(raw_spec.get("anti_goals"), max_items=12, max_len=120),
        "acceptance_checks": normalize_string_list(raw_spec.get("acceptance_checks"), max_items=12, max_len=120),
        "scene_nodes": normalize_scene_nodes(raw_spec.get("scene_nodes"))
    }

def summarize_scene_spec(scene_spec: Any) -> str:
    spec = normalize_scene_spec(scene_spec)
    compact = {
        "subject_type": spec.get("subject_type"),
        "readability_priority": spec.get("readability_priority"),
        "detail_level": spec.get("detail_level"),
        "required_parts": spec.get("required_parts", [])[:8],
        "required_fx": spec.get("required_fx", [])[:8],
        "must_preserve": spec.get("must_preserve", [])[:8]
    }
    return json.dumps(compact, ensure_ascii=False)

def extract_named_identifiers_from_script(script: str) -> List[str]:
    source = script or ""
    patterns = [
        r"engine\.nameRange\(\s*['\"]([a-zA-Z0-9_-]+)['\"]",
        r"engine\.registerSceneNode\(\s*['\"]([a-zA-Z0-9_-]+)['\"]",
        r"\bname\s*:\s*['\"]([a-zA-Z0-9_-]+)['\"]",
        r"\badd[A-Za-z0-9_]*\(\s*['\"]([a-zA-Z0-9_-]+)['\"]",
        r"\bcompose[A-Za-z0-9_]*\(\s*['\"]([a-zA-Z0-9_-]+)['\"]"
    ]
    found: List[str] = []
    seen = set()
    for pattern in patterns:
        for match in re.findall(pattern, source):
            key = match.strip().lower()
            if key and key not in seen:
                seen.add(key)
                found.append(key)
    return found

def analyze_script_against_spec(script: str, scene_spec: Dict[str, Any], scene_nodes: Any) -> Dict[str, Any]:
    spec = normalize_scene_spec(scene_spec)
    planned_nodes = normalize_scene_nodes(scene_nodes or spec.get("scene_nodes"))
    script_names = set(extract_named_identifiers_from_script(script))
    node_names = {node["name"] for node in planned_nodes}
    available = script_names | node_names

    required_parts = spec.get("required_parts", [])
    required_fx = spec.get("required_fx", [])
    must_preserve = spec.get("must_preserve", [])

    missing_parts = [name for name in required_parts if name not in available]
    missing_fx = [name for name in required_fx if name not in available]
    missing_preserve = [name for name in must_preserve if name not in available]

    score = 0
    score += 2 if not missing_parts and required_parts else 0
    score += 1 if not missing_fx and required_fx else 0
    score += 1 if not missing_preserve and must_preserve else 0
    score += 1 if len(available) >= max(3, len(required_parts) + len(required_fx)) else 0

    reasons = []
    if missing_parts:
        reasons.append(f"Spec nao cumprida: faltam partes obrigatorias ({', '.join(missing_parts[:6])}).")
    if missing_fx:
        reasons.append(f"Spec nao cumprida: faltam FX obrigatorios ({', '.join(missing_fx[:6])}).")
    if missing_preserve:
        reasons.append(f"Spec nao cumprida: nomes a preservar ausentes ({', '.join(missing_preserve[:6])}).")
    if spec.get("readability_priority") == "high" and len(available) < max(4, len(required_parts)):
        reasons.append("Legibilidade baixa: poucas subpartes nomeadas para o sujeito principal.")

    required_total = len(required_parts) + len(required_fx) + len(must_preserve)
    threshold = 2 if required_total >= 3 else 1
    passed = score >= threshold and not reasons
    return {
        "passed": passed,
        "score": score,
        "threshold": threshold,
        "metrics": {
            "required_parts": len(required_parts),
            "required_fx": len(required_fx),
            "must_preserve": len(must_preserve),
            "missing_parts": len(missing_parts),
            "missing_fx": len(missing_fx),
            "missing_preserve": len(missing_preserve),
            "available_named_ids": len(available)
        },
        "missing_parts": missing_parts,
        "missing_fx": missing_fx,
        "missing_preserve": missing_preserve,
        "reasons": reasons
    }

def _extract_block_after_call(script: str, call_name: str) -> str:
    marker = f"{call_name}("
    start = script.find(marker)
    if start == -1:
        return ""
    brace_start = script.find("{", start)
    if brace_start == -1:
        return ""
    depth = 0
    for index in range(brace_start, len(script)):
        char = script[index]
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return script[brace_start:index + 1]
    return script[brace_start:]

def _extract_vector_component(block: str, key: str, component: str) -> Optional[float]:
    if not block:
        return None
    pattern = rf"{key}\s*:\s*\{{[^}}]*{component}\s*:\s*(-?\d+(?:\.\d+)?)"
    match = re.search(pattern, block, re.DOTALL)
    if not match:
        return None
    try:
        return float(match.group(1))
    except ValueError:
        return None

def analyze_script_spatial_semantics(
    script: str,
    scene_spec: Dict[str, Any],
    scene_nodes: Any,
    prompt_profile: Dict[str, Any]
) -> Dict[str, Any]:
    spec = normalize_scene_spec(scene_spec)
    nodes = normalize_scene_nodes(scene_nodes or spec.get("scene_nodes"))
    node_names = {node["name"] for node in nodes}
    source = script or ""

    has_fov = "setFOV(" in source
    has_zoom = "targetZoom" in source
    has_engine_exhaust = "spawnEngineExhaust(" in source
    has_fire_jet = "spawnFireJet(" in source
    has_smoke = "spawnSmokeColumn(" in source
    subject_type = spec.get("subject_type", "")
    is_rocket_like = (
        "rocket" in subject_type or
        "foguete" in subject_type or
        "vehicle" in prompt_profile.get("labels", []) or
        any("engine_exhaust" in fx for fx in spec.get("required_fx", []))
    )

    score = 0
    reasons = []

    if has_fov:
        score += 1
    else:
        reasons.append("Analise espacial: camera sem FOV explicito.")

    if has_zoom:
        score += 1
    else:
        reasons.append("Analise espacial: camera sem targetZoom explicito.")

    if is_rocket_like:
        if has_engine_exhaust:
            score += 2
            exhaust_block = _extract_block_after_call(source, "spawnEngineExhaust")
            direction_y = _extract_vector_component(exhaust_block, "direction", "y")
            if direction_y is None:
                reasons.append("Analise espacial: exaustao de motor sem direcao explicita.")
            elif direction_y >= 0:
                reasons.append("Analise espacial: exaustao de motor nao aponta para baixo.")
            else:
                score += 1
        else:
            reasons.append("Analise espacial: foguete sem `spawnEngineExhaust`.")

        if has_fire_jet and not has_engine_exhaust:
            reasons.append("Analise espacial: foguete usando fogo ascendente generico sem exaustao direcional.")

        required_launch_nodes = {"launch_pad_base", "launch_pad_tower", "base_lancamento_main", "plataforma_lancamento"}
        if not (node_names & required_launch_nodes):
            reasons.append("Analise espacial: lancamento sem estrutura de base nomeada.")
        else:
            score += 1

        if not has_smoke:
            reasons.append("Analise espacial: lancamento sem fumaça/vapor de base.")
        else:
            score += 1

    threshold = 3 if is_rocket_like else 1
    passed = score >= threshold and not reasons
    return {
        "passed": passed,
        "score": score,
        "threshold": threshold,
        "metrics": {
            "has_fov": has_fov,
            "has_zoom": has_zoom,
            "has_engine_exhaust": has_engine_exhaust,
            "has_fire_jet": has_fire_jet,
            "has_smoke": has_smoke,
            "is_rocket_like": is_rocket_like,
            "named_nodes": len(node_names)
        },
        "reasons": reasons
    }

async def call_openai(messages, model, schema: Dict[str, Any], schema_name: str):
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="OPENAI_API_KEY nao configurada.")
    
    payload = {
        "model": model,
        "input": messages,
        "text": {
            "format": {
                "type": "json_schema",
                "name": schema_name,
                "schema": schema,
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

async def call_gemini(messages, model, schema: Dict[str, Any]):
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY nao configurada.")
    
    system_prompt = next((m["content"] for m in messages if m["role"] == "system"), BASE_SYSTEM_PROMPT)
    user_text = "\n\n".join([m["content"] for m in messages if m["role"] != "system"])
    
    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_text}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseJsonSchema": schema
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

async def call_provider(provider, model, messages, schema: Dict[str, Any], schema_name: str):
    if provider == "openai": return await call_openai(messages, model, schema, schema_name)
    if provider == "gemini": return await call_gemini(messages, model, schema)
    raise HTTPException(status_code=400, detail=f"Provider {provider} desconhecido")

def build_stage_user_prompt(
    stage: str,
    prompt: str,
    session_id: str,
    prompt_profile: Dict[str, Any],
    selected_references: List[Dict[str, str]],
    current_script: str,
    design_memory: Dict[str, Any],
    env_context: Dict[str, Any],
    validation_error: Optional[str],
    scene_spec: Optional[Dict[str, Any]] = None,
    plan_payload: Optional[Dict[str, Any]] = None,
    draft_script: Optional[str] = None,
    quality_report: Optional[Dict[str, Any]] = None
) -> str:
    common_header = (
        f"Prompt atual: {prompt}\n"
        f"Session ID: {session_id}\n"
        f"Perfil do prompt: {json.dumps(prompt_profile, ensure_ascii=False)}\n"
        f"Referencias escolhidas: {json.dumps([ref['id'] for ref in selected_references], ensure_ascii=False)}\n"
        f"Memoria de design: {json.dumps(design_memory, ensure_ascii=False)}\n"
        f"Scene spec atual: {summarize_scene_spec(scene_spec or design_memory.get('scene_spec'))}\n"
        f"Contrato atual de scene_nodes: {summarize_scene_nodes((plan_payload or {}).get('scene_nodes') or design_memory.get('scene_nodes'))}\n"
        f"Environment: {json.dumps(env_context, ensure_ascii=False)}\n"
        f"Feedback de validacao anterior: {validation_error}\n"
    )

    if stage == "spec":
        return (
            common_header +
            "Tarefa: formalize a intencao da cena antes do planejamento.\n"
            "Defina `subject_type`, prioridade de legibilidade, nivel de detalhe, camera, partes obrigatorias, FX obrigatorios, anti-goals e checks de aceitacao.\n"
            "Se o prompt pedir um objeto reconhecivel, a spec deve decompor esse objeto em partes nomeadas legiveis.\n"
            "Retorne tambem `scene_nodes` coerentes com essa spec.\n"
            "Retorne apenas JSON valido para a spec."
        )

    if stage == "planner":
        return (
            common_header +
            "Tarefa: planeje a cena antes de escrever o script.\n"
            f"Use esta spec como contrato inicial: {json.dumps(scene_spec or {}, ensure_ascii=False)}\n"
            "Defina estilo, partes principais, materiais, estrategia tecnica e nomes estaveis para os elementos relevantes.\n"
            "Retorne tambem `scene_nodes` com a lista estruturada dos principais objetos, massas e FX persistentes da cena.\n"
            "Quando houver FX, use `kind: \"fx\"` e nomes que indiquem claramente o efeito, como `fx_chimney_smoke`, `fx_campfire_flames`, `fx_river_flow` ou `fx_engine_exhaust`.\n"
            "Para pedidos ricos, o plano precisa explicitar foreground, midground, background ou equivalente.\n"
            "Retorne apenas JSON valido para o planner."
        )

    if stage == "composer":
        return (
            common_header +
            f"Scene spec aprovada: {json.dumps(scene_spec or {}, ensure_ascii=False)}\n"
            f"Plano aprovado para compor: {json.dumps(plan_payload or {}, ensure_ascii=False)}\n"
            f"Estado atual do script:\n```js\n{current_script}\n```\n"
            "Tarefa: gerar um scene script final, completo e valido.\n"
            "Se o prompt implicar cena rica, preserve ou aumente a complexidade estrutural.\n"
            "Cada elemento importante precisa ter nome estavel para futuras edicoes.\n"
            "Use `scene_nodes` do plano como contrato de nomes: preserve esses nomes e implemente os elementos correspondentes no script.\n"
            "A cena final precisa cumprir a spec, especialmente `required_parts`, `required_fx` e legibilidade do sujeito principal.\n"
            "Para `scene_nodes` com `kind: \"fx\"`, prefira usar os helpers de FX-lite com `name`, em vez de improvisar tudo manualmente.\n"
            "Para foguete, turbina ou propulsao, prefira `spawnEngineExhaust` em vez de `spawnFireJet`.\n"
            "Evite colapsar a resposta para uma unica orb, uma unica composeOrb ou um fundo simples sem elementos secundarios.\n"
            "Retorne apenas JSON valido de acordo com o schema esperado."
        )

    if stage == "fixer":
        fix_focus = ""
        if validation_error and "Unexpected end of input" in validation_error:
            fix_focus = "A prioridade imediata e corrigir sintaxe incompleta, fechamento de blocos, aspas e parenteses.\n"
        elif validation_error and "Heuristica de qualidade" in validation_error:
            fix_focus = "A prioridade imediata e aumentar riqueza visual, variedade de materiais e estrutura manual sem reduzir a cena.\n"
        return (
            common_header +
            f"Scene spec aprovada: {json.dumps(scene_spec or {}, ensure_ascii=False)}\n"
            f"Plano original: {json.dumps(plan_payload or {}, ensure_ascii=False)}\n"
            f"Rascunho atual a corrigir:\n```js\n{draft_script or current_script}\n```\n"
            f"Relatorio de qualidade: {json.dumps(quality_report or {}, ensure_ascii=False)}\n" +
            fix_focus +
            "Tarefa: corrigir o scene script mantendo a ideia central do plano, mas resolvendo os problemas tecnicos e de riqueza visual.\n"
            "Preserve os nomes ja existentes e os `scene_nodes` planejados, a menos que haja conflito tecnico grave.\n"
            "Se a cena nao cumprir a spec, priorize preencher partes obrigatorias, FX obrigatorios e legibilidade do sujeito principal antes de refinamentos secundarios.\n"
            "Se houver FX planejados, preserve os nomes e prefira manter o helper correspondente (`spawnFireJet`, `spawnEngineExhaust`, `spawnSmokeColumn`, `spawnWaterFlow`, `spawnBurst`, `spawnDebris`).\n"
            "Nao regrida para uma cena minimalista se o plano for rico.\n"
            "Retorne apenas JSON valido de acordo com o schema esperado."
        )

    raise ValueError(f"Unknown stage: {stage}")

async def run_supervised_agent(session_id, prompt, provider, model):
    # Offload blocking supervisor calls to threads
    loop = asyncio.get_event_loop()
    current_state = await loop.run_in_executor(None, SUPERVISOR.state, session_id)
    original_script = current_state["script"]
    prompt_profile = classify_prompt(prompt)
    selected_references = select_reference_presets(prompt_profile)
    system_prompt = build_system_prompt(prompt_profile, selected_references)
    
    def update_mem(st, err=None, prev=None, ag_pay=None):
        mem = dict(st["memory"])
        mem["goal"] = prompt
        mem["last_validation_feedback"] = err
        mem["status"] = "ready" if not err else "in_progress"
        mem["agent_profile"] = {
            "classification": prompt_profile,
            "references": [ref["id"] for ref in selected_references]
        }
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
            if ag_pay.get("scene_nodes") is not None:
                mem["scene_nodes"] = normalize_scene_nodes(ag_pay.get("scene_nodes"))
            if ag_pay.get("scene_spec") is not None:
                mem["scene_spec"] = normalize_scene_spec(ag_pay.get("scene_spec"))
        SUPERVISOR.write_memory(session_id, mem)
        return mem

    validation_error = None
    previous_attempt = None
    attempts_history = []
    best_attempt = None
    memory = current_state.get("memory", {})
    env_context = memory.get("env", {})
    design_memory = {
        "goal": memory.get("goal"),
        "style_intent": memory.get("style_intent"),
        "scene_spec": normalize_scene_spec(memory.get("scene_spec")),
        "scene_plan": memory.get("scene_plan"),
        "scene_nodes": normalize_scene_nodes(memory.get("scene_nodes")),
        "design_rationale": memory.get("design_rationale"),
        "technical_notes": memory.get("technical_notes"),
        "next_focus": memory.get("next_focus"),
        "prompt_history": memory.get("prompt_history", [])[-6:],
        "last_validation_feedback": memory.get("last_validation_feedback")
    }

    spec_messages = [
        {"role": "system", "content": system_prompt},
        {
            "role": "user",
            "content": build_stage_user_prompt(
                "spec",
                prompt,
                session_id,
                prompt_profile,
                selected_references,
                current_state["script"],
                design_memory,
                env_context,
                validation_error
            )
        }
    ]
    scene_spec = normalize_scene_spec(
        await call_provider(provider, model, spec_messages, SCENE_SPEC_SCHEMA, "engine_scene_spec")
    )
    if scene_spec.get("scene_nodes") and not design_memory.get("scene_nodes"):
        design_memory["scene_nodes"] = scene_spec["scene_nodes"]

    plan_messages = [
        {"role": "system", "content": system_prompt},
        {
            "role": "user",
            "content": build_stage_user_prompt(
                "planner",
                prompt,
                session_id,
                prompt_profile,
                selected_references,
                current_state["script"],
                design_memory,
                env_context,
                validation_error,
                scene_spec=scene_spec
            )
        }
    ]
    plan_payload = await call_provider(provider, model, plan_messages, PLAN_OUTPUT_SCHEMA, "engine_scene_plan")
    normalized_plan_nodes = normalize_scene_nodes(plan_payload.get("scene_nodes"))
    design_memory = {
        **design_memory,
        "scene_spec": scene_spec,
        "style_intent": plan_payload.get("style_intent") or design_memory.get("style_intent"),
        "scene_plan": plan_payload.get("scene_plan") or design_memory.get("scene_plan"),
        "scene_nodes": normalized_plan_nodes or design_memory.get("scene_nodes"),
        "design_rationale": plan_payload.get("design_rationale") or design_memory.get("design_rationale"),
        "technical_notes": plan_payload.get("technical_notes") or design_memory.get("technical_notes"),
        "next_focus": plan_payload.get("next_focus") or design_memory.get("next_focus")
    }
    if normalized_plan_nodes:
        plan_payload["scene_nodes"] = normalized_plan_nodes

    for i in range(3):
        stage = "composer" if i == 0 else "fixer"
        draft_script = attempts_history[-1]["script"] if attempts_history else None
        quality_context = attempts_history[-1]["quality"] if attempts_history else None
        messages = [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": build_stage_user_prompt(
                    stage,
                    prompt,
                    session_id,
                    prompt_profile,
                    selected_references,
                current_state["script"],
                design_memory,
                env_context,
                validation_error,
                scene_spec=scene_spec,
                plan_payload=plan_payload,
                draft_script=draft_script,
                quality_report=quality_context
                )
            }
        ]
        
        result = await call_provider(provider, model, messages, SCRIPT_OUTPUT_SCHEMA, "engine_scene_script")
        if result.get("scene_nodes") is not None:
            result["scene_nodes"] = normalize_scene_nodes(result.get("scene_nodes"))
        next_script = result.get("script", "").strip()
        if not next_script:
            validation_error = "Provider retornou script vazio."
            continue
        
        diff = await loop.run_in_executor(None, SUPERVISOR.build_diff, current_state["script"], next_script, session_id)
        version = await loop.run_in_executor(None, SUPERVISOR.write_script, session_id, next_script, True)
        valid, feedback = await loop.run_in_executor(None, SUPERVISOR.validate_session, session_id)
        validator_valid = valid
        quality_report = analyze_script_complexity(next_script, prompt_profile)
        spec_report = analyze_script_against_spec(
            next_script,
            scene_spec,
            result.get("scene_nodes") or plan_payload.get("scene_nodes") or design_memory.get("scene_nodes")
        )
        spatial_report = analyze_script_spatial_semantics(
            next_script,
            scene_spec,
            result.get("scene_nodes") or plan_payload.get("scene_nodes") or design_memory.get("scene_nodes"),
            prompt_profile
        )
        if valid and not quality_report["passed"]:
            valid = False
            feedback = (
                "Heuristica de qualidade reprovou a cena. "
                f"score={quality_report['score']}/{quality_report['threshold']} "
                f"motivos={'; '.join(quality_report['reasons'])} "
                f"metricas={json.dumps(quality_report['metrics'], ensure_ascii=False)}"
            )
        if valid and not spec_report["passed"]:
            valid = False
            feedback = (
                "Spec de cena reprovou a entrega. "
                f"score={spec_report['score']}/{spec_report['threshold']} "
                f"motivos={'; '.join(spec_report['reasons'])} "
                f"metricas={json.dumps(spec_report['metrics'], ensure_ascii=False)}"
            )
        if valid and not spatial_report["passed"]:
            valid = False
            feedback = (
                "Analise espacial reprovou a entrega. "
                f"score={spatial_report['score']}/{spatial_report['threshold']} "
                f"motivos={'; '.join(spatial_report['reasons'])} "
                f"metricas={json.dumps(spatial_report['metrics'], ensure_ascii=False)}"
            )

        if validator_valid:
            candidate = {
                "stage": stage,
                "version": version,
                "script": next_script,
                "feedback": feedback,
                "quality": quality_report,
                "spec": spec_report,
                "spatial": spatial_report,
                "result": result
            }
            if (
                best_attempt is None or
                candidate["quality"]["score"] > best_attempt["quality"]["score"] or
                (
                    candidate["quality"]["score"] == best_attempt["quality"]["score"] and
                    len(candidate["script"]) > len(best_attempt["script"])
                )
            ):
                best_attempt = candidate
        
        attempts_history.append({
            "attempt": i + 1,
            "stage": stage,
            "valid": valid,
            "feedback": feedback,
            "diff": diff,
            "version": version,
            "script": next_script,
            "quality": quality_report
            ,
            "spec": spec_report,
            "spatial": spatial_report
        })
        
        attempt_meta = {
            "attempt": i + 1,
            "stage": stage,
            "summary": "Validado" if valid else "Erro",
            "feedback": feedback,
            "diff_chars": len(diff),
            "version": version,
            "quality": {
                "score": quality_report["score"],
                "threshold": quality_report["threshold"],
                "reasons": quality_report["reasons"]
            },
            "spec": {
                "score": spec_report["score"],
                "threshold": spec_report["threshold"],
                "reasons": spec_report["reasons"]
            },
            "spatial": {
                "score": spatial_report["score"],
                "threshold": spatial_report["threshold"],
                "reasons": spatial_report["reasons"]
            }
        }
        
        if valid:
            new_state = await loop.run_in_executor(None, SUPERVISOR.state, session_id)
            final_mem = update_mem(new_state, None, attempt_meta, {**result, **plan_payload, "scene_spec": scene_spec})
            return {
                "valid": True,
                "sessionId": session_id,
                "script": next_script,
                "memory": final_mem,
                "attempts": attempts_history,
                "version": version,
                "sceneSpec": scene_spec,
                "plan": plan_payload,
                "agentProfile": {
                    "classification": prompt_profile,
                    "references": [ref["id"] for ref in selected_references]
                },
                "quality": quality_report,
                "spec": spec_report,
                "spatial": spatial_report
            }
            
        validation_error = feedback
        previous_attempt = attempt_meta
        current_state = await loop.run_in_executor(None, SUPERVISOR.state, session_id)
        memory = current_state.get("memory", {})
        env_context = memory.get("env", {})
        update_mem(current_state, feedback, previous_attempt, {**result, **plan_payload, "scene_spec": scene_spec})

    if best_attempt and best_attempt["quality"]["soft_pass"] and best_attempt.get("spec", {}).get("passed"):
        accepted_meta = {
            "attempt": "fallback",
            "stage": best_attempt["stage"],
            "summary": "Fallback aceito",
            "feedback": best_attempt["feedback"],
            "diff_chars": None,
            "version": best_attempt["version"],
            "quality": {
                "score": best_attempt["quality"]["score"],
                "threshold": best_attempt["quality"]["threshold"],
                "reasons": best_attempt["quality"]["reasons"]
            }
        }
        final_state = await loop.run_in_executor(None, SUPERVISOR.state, session_id)
        final_mem = update_mem(final_state, None, accepted_meta, {**best_attempt["result"], **plan_payload, "scene_spec": scene_spec})
        return {
            "valid": True,
            "sessionId": session_id,
            "script": best_attempt["script"],
            "memory": final_mem,
            "attempts": attempts_history,
            "version": best_attempt["version"],
            "sceneSpec": scene_spec,
            "plan": plan_payload,
            "agentProfile": {
                "classification": prompt_profile,
                "references": [ref["id"] for ref in selected_references]
            },
            "quality": best_attempt["quality"],
            "spec": best_attempt["spec"],
            "spatial": best_attempt["spatial"],
            "fallbackAccepted": True
        }

    return {
        "valid": False,
        "error": "IA falhou em validar o codigo após 3 tentativas.",
        "attempts": attempts_history,
        "sceneSpec": scene_spec,
        "plan": plan_payload,
        "agentProfile": {
            "classification": prompt_profile,
            "references": [ref["id"] for ref in selected_references]
        }
    }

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
