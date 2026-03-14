import difflib
import json
import logging
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Optional, List, Dict, Any

logger = logging.getLogger("engine-server.supervisor")

class SceneSupervisor:
    def __init__(self, root: Path):
        self.root = root
        self.sessions_dir = self.root / "temp_sessions"
        self.templates_dir = self.root / "templates"
        self.presets_dir = self.root / "presets"
        self.default_template = self.templates_dir / "blank.scene-script.js"
        self.available_presets = self._discover_presets()
        self.sessions_dir.mkdir(parents=True, exist_ok=True)
        logger.info(
            "Supervisor initialized sessions_dir=%s presets=%s",
            self.sessions_dir,
            sorted(self.available_presets.keys())
        )

    def _discover_presets(self) -> dict:
        """Scan presets/ subdirectories for preset.json and build the presets map."""
        presets = {"blank": self.default_template}

        if not self.presets_dir.exists():
            return presets

        for folder in sorted(self.presets_dir.iterdir()):
            if not folder.is_dir():
                continue
            manifest = folder / "preset.json"
            if not manifest.exists():
                continue
            try:
                meta = json.loads(manifest.read_text(encoding="utf-8"))
                preset_id = meta.get("id") or folder.name
                entrypoint = meta.get("entrypoint", "script.js")

                # "builtin" means the engine handles it natively (e.g. galaxy, chromaticWave)
                if entrypoint == "builtin":
                    # Use a special string sentinel instead of None to satisfy dict[str, Path] types if needed
                    # or just handle it as a special case.
                    presets[preset_id] = "BUILTIN" 
                else:
                    script_path = folder / entrypoint
                    if script_path.exists():
                        presets[preset_id] = script_path
                    else:
                        logger.warning("Preset entrypoint missing preset=%s path=%s", preset_id, script_path)
            except Exception as exc:
                logger.error("Failed to parse preset manifest folder=%s err=%s", folder.name, exc)

        return presets

    def list_presets(self) -> list:
        """Return full metadata for all discovered presets (for /api/presets endpoint)."""
        result = []
        if not self.presets_dir.exists():
            return result

        for folder in sorted(self.presets_dir.iterdir()):
            if not folder.is_dir():
                continue
            manifest = folder / "preset.json"
            if not manifest.exists():
                continue
            try:
                meta = json.loads(manifest.read_text(encoding="utf-8"))
                # Resolve thumb path to a URL-accessible path if it exists
                thumb = meta.get("thumb")
                if thumb and not thumb.startswith("http"):
                    thumb_path = folder / thumb
                    if thumb_path.exists():
                        meta["thumb"] = f"/presets/{folder.name}/{thumb}"
                    else:
                        meta["thumb"] = None
                result.append(meta)
            except Exception as exc:
                logger.error("Failed to read preset listing folder=%s err=%s", folder.name, exc)

        return result

    def _session_dir(self, session_id: str) -> Path:
        return self.sessions_dir / session_id

    def _scenes_dir(self, session_id: str) -> Path:
        return self._session_dir(session_id) / "scenes"

    def _session_script_path(self, session_id: str, version: Optional[int] = None) -> Path:
        if version is None:
            # Find latest
            sd = self._scenes_dir(session_id)
            if not sd.exists():
                return self._session_dir(session_id) / "current.scene-script.js" # Fallback
            files = sorted(sd.glob("v*.scene-script.js"), key=lambda x: int(x.name[1:].split(".")[0]), reverse=True)
            return files[0] if files else self._session_dir(session_id) / "current.scene-script.js"
        return self._scenes_dir(session_id) / f"v{version}.scene-script.js"

    def _session_memory_path(self, session_id: str) -> Path:
        return self._session_dir(session_id) / "memory.json"

    def _default_memory(self, session_id: str, preset: str):
        return {
            "sessionId": session_id,
            "preset": preset,
            "goal": None,
            "style_intent": None,
            "scene_plan": [],
            "design_rationale": None,
            "change_summary": [],
            "next_focus": None,
            "technical_notes": [],
            "prompt_history": [],
            "last_validation_feedback": None,
            "attempts": [],
            "status": "initialized",
            "version": 0
        }

    def read_memory(self, session_id: str):
        path = self._session_memory_path(session_id)
        if not path.exists():
            # If directory doesn't exist, we can't read it. 
            # But for lazy init, we might return default if requested?
            # Actually, read_memory is usually called when we KNOW it exists.
            return self._default_memory(session_id, "blank")
        memory = json.loads(path.read_text(encoding="utf-8"))
        logger.info("Read memory session=%s path=%s", session_id, path)
        return memory

    def write_memory(self, session_id: str, memory: dict):
        sd = self._session_dir(session_id)
        sd.mkdir(parents=True, exist_ok=True)
        path = self._session_memory_path(session_id)
        path.write_text(json.dumps(memory, indent=2, ensure_ascii=False), encoding="utf-8")
        logger.info("Wrote memory session=%s path=%s", session_id, path)

    def create_session(self, preset: str = "blank"):
        # Lazy creation: Just return a new ID
        session_id = uuid.uuid4().hex
        logger.info("Lazy Session created session=%s preset=%s", session_id, preset)
        return {
            "sessionId": session_id,
            "preset": preset,
            "valid": True,
            "script": "" # Engine will handle initial state or we'll copy preset on first write
        }

    def _preset_path(self, preset: str):
        p = self.available_presets.get(preset or "blank")
        if p is None:
            raise RuntimeError(f"Preset nao encontrado: {preset}")
        return p

    def session_exists(self, session_id: str) -> bool:
        return self._session_dir(session_id).exists()

    def ensure_session(self, session_id: str):
        if not session_id:
            raise RuntimeError("Session ausente.")
        # We don't necessarily error if it doesn't exist yet (lazy init)
        # But for read operations, we might.
        pass

    def read_script(self, session_id: str, version: Optional[int] = None) -> str:
        path = self._session_script_path(session_id, version)
        if not path.exists():
            return ""
        content = path.read_text(encoding="utf-8")
        logger.info("Read script session=%s path=%s chars=%s", session_id, path, len(content))
        return content

    def write_script(self, session_id: str, script: str, is_new_version: bool = True):
        sd = self._session_dir(session_id)
        sd.mkdir(parents=True, exist_ok=True)
        scenes_dir = self._scenes_dir(session_id)
        scenes_dir.mkdir(parents=True, exist_ok=True)
        
        memory = self.read_memory(session_id)
        if is_new_version:
            memory["version"] = memory.get("version", 0) + 1
        
        version = memory["version"]
        path = self._session_script_path(session_id, version)
        path.write_text(script.rstrip() + "\n", encoding="utf-8")
        
        self.write_memory(session_id, memory)
        logger.info("Wrote script v%s session=%s path=%s chars=%s", version, session_id, path, len(script))
        return version

    def copy_preset(self, session_id: str, preset: str):
        preset_path = self._preset_path(preset)
        if preset_path == "BUILTIN":
            # For builtins, we just write a minimal script that does nothing 
            # because the engine logic for builtins is hardcoded in its core.
            script = f"/* Built-in Preset: {preset} */\nmodule.exports = function(engine) {{ }};\n"
        else:
            script = preset_path.read_text(encoding="utf-8")
            
        self.write_script(session_id, script, is_new_version=True)
        
        memory = self.read_memory(session_id)
        memory["preset"] = preset
        memory["status"] = "preset_applied"
        memory["change_summary"] = [f"preset {preset} aplicado"]
        self.write_memory(session_id, memory)
        
        return self.validate_session(session_id)

    def build_diff(self, before: str, after: str, session_id: str):
        diff = "\n".join(
            difflib.unified_diff(
                before.splitlines(),
                after.splitlines(),
                fromfile=f"{session_id}.before.js",
                tofile=f"{session_id}.after.js",
                lineterm=""
            )
        )
        return diff

    def validate_session(self, session_id: str):
        script_path = self._session_script_path(session_id)
        if not script_path.exists():
             return True, "No script to validate yet."
             
        proc = subprocess.run(
            ["node", "validator.js", str(script_path)],
            cwd=str(self.root),
            capture_output=True,
            text=True,
            check=False
        )
        if proc.returncode != 0:
            return False, (proc.stderr or proc.stdout).strip()
        return True, proc.stdout.strip()

    def truncate_session(self, session_id: str, version: int):
        memory = self.read_memory(session_id)
        current_v = memory.get("version", 0)
        
        if version < 0: version = 0
        if version > current_v: return memory
        
        # 1. Truncate prompt history
        # If we truncate to version N, we keep N prompts (index 0 to N-1)
        memory["prompt_history"] = memory["prompt_history"][:version]
        memory["version"] = version
        
        # 2. Delete files > version
        scenes_dir = self._scenes_dir(session_id)
        if scenes_dir.exists():
            for f in scenes_dir.glob("v*.scene-script.js"):
                try:
                    v_num = int(f.name[1:].split(".")[0])
                    if v_num > version:
                        f.unlink()
                        logger.info("Deleted truncated script: %s", f)
                except ValueError:
                    continue
        
        self.write_memory(session_id, memory)
        logger.info("Truncated session=%s to version=%s", session_id, version)
        return memory

    def state(self, session_id: str):
        memory = self.read_memory(session_id)
        valid, feedback = self.validate_session(session_id)
        
        # Get list of all versions
        scenes_dir = self._scenes_dir(session_id)
        versions = []
        if scenes_dir.exists():
            files = sorted(scenes_dir.glob("v*.scene-script.js"), key=lambda x: int(x.name[1:].split(".")[0]))
            for f in files:
                v_num = int(f.name[1:].split(".")[0])
                versions.append({
                    "version": v_num,
                    "path": f"/temp_sessions/{session_id}/scenes/{f.name}",
                    "timestamp": f.stat().st_mtime
                })

        return {
            "sessionId": session_id,
            "script": self.read_script(session_id),
            "memory": memory,
            "valid": valid,
            "feedback": feedback,
            "versions": versions
        }

    def list_sessions(self):
        sessions = []
        if not self.sessions_dir.exists():
            return sessions

        for d in self.sessions_dir.iterdir():
            if d.is_dir():
                memory_file = d / "memory.json"
                if memory_file.exists():
                    try:
                        memory = json.loads(memory_file.read_text(encoding="utf-8"))
                        sessions.append({
                            "sessionId": d.name,
                            "title": memory.get("goal") or f"Session {d.name[:8]}",
                            "preset": memory.get("preset"),
                            "lastUpdate": d.stat().st_mtime,
                            "version": memory.get("version", 0)
                        })
                    except Exception as e:
                        logger.error("Failed to read session %s: %s", d.name, e)
        return sorted(sessions, key=lambda x: x["lastUpdate"], reverse=True)
