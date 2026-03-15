import difflib
import json
import logging
import re
import shutil
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional, List, Dict, Any

logger = logging.getLogger("engine-server.supervisor")
SERVER_ROOT = Path(__file__).resolve().parent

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

    def _normalize_asset_manifest(self, folder: Path, raw_manifest: dict) -> dict:
        asset_id = raw_manifest.get("id") or folder.name
        title = raw_manifest.get("title") or raw_manifest.get("name") or asset_id
        format_name = (raw_manifest.get("format") or "script").strip().lower()
        kind = (raw_manifest.get("kind") or "preset").strip().lower()
        entrypoint = raw_manifest.get("entrypoint")
        if not entrypoint and format_name == "builtin":
            entrypoint = None
        elif not entrypoint and format_name == "declarative":
            entrypoint = "scene.json"
        elif not entrypoint:
            entrypoint = "scene-script.js"

        thumbnail = raw_manifest.get("thumbnail")
        if thumbnail is None and "thumb" in raw_manifest:
            thumbnail = raw_manifest.get("thumb")

        manifest = {
            "id": asset_id,
            "title": title,
            "name": title,
            "description": raw_manifest.get("description", ""),
            "kind": kind,
            "format": format_name,
            "entrypoint": entrypoint,
            "thumbnail": thumbnail,
            "thumb": thumbnail,
            "tags": list(raw_manifest.get("tags") or []),
            "engineVersion": raw_manifest.get("engineVersion", "4.2.0"),
            "sceneScriptApiVersion": raw_manifest.get("sceneScriptApiVersion", "1.0.0")
        }

        if raw_manifest.get("builtinTarget"):
            manifest["builtinTarget"] = raw_manifest["builtinTarget"]
        if raw_manifest.get("source"):
            manifest["source"] = raw_manifest["source"]
        return manifest

    def _load_asset_manifest(self, folder: Path) -> Optional[dict]:
        for filename in ("manifest.json", "preset.json"):
            manifest_path = folder / filename
            if not manifest_path.exists():
                continue
            try:
                raw_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                manifest = self._normalize_asset_manifest(folder, raw_manifest)
                manifest["_manifestPath"] = manifest_path
                manifest["_folder"] = folder
                return manifest
            except Exception as exc:
                logger.error("Failed to parse asset manifest folder=%s err=%s", folder.name, exc)
                return None
        return None

    def _discover_presets(self) -> dict:
        """Scan preset packages and build a normalized manifest map."""
        presets = {
            "blank": {
                "id": "blank",
                "title": "Blank",
                "name": "Blank",
                "description": "Blank scene template",
                "kind": "preset",
                "format": "script",
                "entrypoint": str(self.default_template),
                "thumbnail": None,
                "thumb": None,
                "tags": ["template"],
                "engineVersion": "4.2.0",
                "sceneScriptApiVersion": "1.0.0",
                "_folder": self.templates_dir
            }
        }

        if not self.presets_dir.exists():
            return presets

        for folder in sorted(self.presets_dir.iterdir()):
            if not folder.is_dir():
                continue
            manifest = self._load_asset_manifest(folder)
            if not manifest:
                continue
            entrypoint = manifest.get("entrypoint")
            if manifest["format"] != "builtin" and entrypoint:
                entrypoint_path = folder / entrypoint
                if not entrypoint_path.exists():
                    logger.warning("Preset entrypoint missing preset=%s path=%s", manifest["id"], entrypoint_path)
                    continue
            presets[manifest["id"]] = manifest

        return presets

    def refresh_presets(self):
        self.available_presets = self._discover_presets()
        return self.available_presets

    def list_presets(self) -> list:
        """Return normalized package metadata for all discovered presets."""
        result = []
        for preset_id, manifest in sorted(self.available_presets.items()):
            if preset_id == "blank":
                continue
            folder = manifest.get("_folder")
            thumbnail = manifest.get("thumbnail")
            if folder:
                if thumbnail and not str(thumbnail).startswith("http"):
                    thumb_path = folder / thumbnail
                    if thumb_path.exists():
                        thumbnail = f"/presets/{folder.name}/{thumbnail}"
                    else:
                        thumbnail = None
                if not thumbnail:
                    auto_thumb = folder / "screenshot.png"
                    if auto_thumb.exists():
                        thumbnail = f"/presets/{folder.name}/screenshot.png"

            item = {k: v for k, v in manifest.items() if not k.startswith("_")}
            item["thumbnail"] = thumbnail
            item["thumb"] = thumbnail
            result.append(item)
        return result

    def _session_dir(self, session_id: str) -> Path:
        return self.sessions_dir / session_id

    def _scenes_dir(self, session_id: str) -> Path:
        return self._session_dir(session_id) / "scenes"

    def _scene_version_dir(self, session_id: str, version: int) -> Path:
        return self._scenes_dir(session_id) / f"v{version}"

    def _version_script_path(self, session_id: str, version: int) -> Path:
        return self._scene_version_dir(session_id, version) / "scene-script.js"

    def _version_metadata_path(self, session_id: str, version: int) -> Path:
        return self._scene_version_dir(session_id, version) / "scene-metadata.json"

    def _version_screenshot_path(self, session_id: str, version: int) -> Path:
        return self._scene_version_dir(session_id, version) / "screenshot.png"

    def _slugify_asset_id(self, value: str) -> str:
        raw = (value or "").strip().lower()
        raw = re.sub(r"[^a-z0-9]+", "-", raw)
        raw = re.sub(r"-{2,}", "-", raw).strip("-")
        return raw or f"preset-{uuid.uuid4().hex[:8]}"

    def _unique_preset_id(self, base_id: str) -> str:
        candidate = self._slugify_asset_id(base_id)
        suffix = 2
        while (self.presets_dir / candidate).exists() or candidate in self.available_presets:
            candidate = f"{self._slugify_asset_id(base_id)}-{suffix}"
            suffix += 1
        return candidate

    def _legacy_version_script_path(self, session_id: str, version: int) -> Path:
        return self._scenes_dir(session_id) / f"v{version}.scene-script.js"

    def _now_iso(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def _public_scene_file_path(self, session_id: str, version: int, name: str) -> str:
        return f"/temp_sessions/{session_id}/scenes/v{version}/{name}"

    def _read_scene_metadata(self, session_id: str, version: int) -> dict:
        path = self._version_metadata_path(session_id, version)
        if not path.exists():
            return {}
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception as exc:
            logger.error("Failed to read scene metadata session=%s version=%s err=%s", session_id, version, exc)
            return {}

    def _write_scene_metadata(self, session_id: str, version: int, metadata: dict):
        version_dir = self._scene_version_dir(session_id, version)
        version_dir.mkdir(parents=True, exist_ok=True)
        path = self._version_metadata_path(session_id, version)
        path.write_text(json.dumps(metadata, indent=2, ensure_ascii=False), encoding="utf-8")
        logger.info("Wrote scene metadata session=%s version=%s path=%s", session_id, version, path)

    def _build_scene_package(self, session_id: str, version: int) -> Optional[dict]:
        version_dir = self._scene_version_dir(session_id, version)
        script_path = self._version_script_path(session_id, version)
        legacy_script_path = self._legacy_version_script_path(session_id, version)
        metadata_path = self._version_metadata_path(session_id, version)
        screenshot_path = self._version_screenshot_path(session_id, version)

        if script_path.exists():
            effective_script_path = script_path
            public_script_path = self._public_scene_file_path(session_id, version, "scene-script.js")
        elif legacy_script_path.exists():
            effective_script_path = legacy_script_path
            public_script_path = f"/temp_sessions/{session_id}/scenes/{legacy_script_path.name}"
        else:
            return None

        metadata = self._read_scene_metadata(session_id, version)
        if not metadata:
            metadata = {
                "version": version,
                "createdAt": datetime.fromtimestamp(effective_script_path.stat().st_mtime, timezone.utc).isoformat(),
                "updatedAt": datetime.fromtimestamp(effective_script_path.stat().st_mtime, timezone.utc).isoformat(),
                "script": {
                    "path": public_script_path,
                    "filename": effective_script_path.name
                },
                "screenshot": None
            }
            if metadata_path.exists():
                metadata["metadataPath"] = self._public_scene_file_path(session_id, version, "scene-metadata.json")

        screenshot_public = None
        if screenshot_path.exists():
            screenshot_public = self._public_scene_file_path(session_id, version, "screenshot.png")
            screenshot_public = f"{screenshot_public}?ts={int(screenshot_path.stat().st_mtime)}"
        elif isinstance(metadata.get("screenshot"), str):
            screenshot_public = metadata["screenshot"]

        package = {
            "version": version,
            "packagePath": self._public_scene_file_path(session_id, version, ""),
            "path": public_script_path,
            "scriptPath": public_script_path,
            "metadataPath": self._public_scene_file_path(session_id, version, "scene-metadata.json") if metadata_path.exists() else None,
            "screenshot": screenshot_public,
            "timestamp": effective_script_path.stat().st_mtime,
            "meta": metadata
        }
        return package

    def _list_scene_packages(self, session_id: str) -> List[dict]:
        scenes_dir = self._scenes_dir(session_id)
        packages = {}
        if not scenes_dir.exists():
            return []

        for entry in scenes_dir.iterdir():
            if entry.is_dir() and entry.name.startswith("v") and entry.name[1:].isdigit():
                version = int(entry.name[1:])
                package = self._build_scene_package(session_id, version)
                if package:
                    packages[version] = package

        for file in scenes_dir.glob("v*.scene-script.js"):
            try:
                version = int(file.name[1:].split(".")[0])
            except ValueError:
                continue
            packages.setdefault(version, self._build_scene_package(session_id, version))

        return [packages[v] for v in sorted(packages.keys()) if packages[v]]

    def _session_script_path(self, session_id: str, version: Optional[int] = None) -> Path:
        if version is None:
            packages = self._list_scene_packages(session_id)
            if packages:
                latest_version = packages[-1]["version"]
                return self._version_script_path(session_id, latest_version)
            return self._session_dir(session_id) / "current.scene-script.js"
        version_script = self._version_script_path(session_id, version)
        if version_script.exists():
            return version_script
        return self._legacy_version_script_path(session_id, version)

    def _session_memory_path(self, session_id: str) -> Path:
        return self._session_dir(session_id) / "memory.json"

    def _default_memory(self, session_id: str, preset: str):
        return {
            "sessionId": session_id,
            "preset": preset,
            "goal": None,
            "style_intent": None,
            "scene_spec": {},
            "scene_plan": [],
            "scene_nodes": [],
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

    def _preset_manifest(self, preset: str):
        manifest = self.available_presets.get(preset or "blank")
        if manifest is None:
            raise RuntimeError(f"Preset nao encontrado: {preset}")
        return manifest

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
        version_dir = self._scene_version_dir(session_id, version)
        version_dir.mkdir(parents=True, exist_ok=True)
        path = self._version_script_path(session_id, version)
        path.write_text(script.rstrip() + "\n", encoding="utf-8")

        existing_metadata = self._read_scene_metadata(session_id, version)
        created_at = existing_metadata.get("createdAt") or self._now_iso()
        metadata = {
            "version": version,
            "createdAt": created_at,
            "updatedAt": self._now_iso(),
            "script": {
                "path": self._public_scene_file_path(session_id, version, "scene-script.js"),
                "filename": "scene-script.js"
            },
            "screenshot": existing_metadata.get("screenshot")
        }
        self._write_scene_metadata(session_id, version, metadata)
        
        self.write_memory(session_id, memory)
        logger.info("Wrote script v%s session=%s path=%s chars=%s", version, session_id, path, len(script))
        return version

    def copy_preset(self, session_id: str, preset: str):
        preset_manifest = self._preset_manifest(preset)
        preset_format = preset_manifest.get("format", "script")
        entrypoint = preset_manifest.get("entrypoint")
        folder = preset_manifest.get("_folder")

        if preset_format == "builtin":
            builtin_target = preset_manifest.get("builtinTarget") or preset_manifest["id"]
            script = (
                f"/* Built-in Preset: {preset} */\n"
                "function scene(engine) {\n"
                f"  engine.setVisualTarget('{builtin_target}');\n"
                "}\n"
                "scene.meta = {\n"
                "  scriptVersion: '1.0.0',\n"
                f"  engineVersion: '{preset_manifest.get('engineVersion', '4.2.0')}',\n"
                f"  sceneScriptApiVersion: '{preset_manifest.get('sceneScriptApiVersion', '1.0.0')}',\n"
                f"  label: {json.dumps(preset_manifest.get('title') or preset_manifest['id'])}\n"
                "};\n"
                "module.exports = scene;\n"
            )
        elif preset_format == "script":
            preset_path = folder / entrypoint
            script = preset_path.read_text(encoding="utf-8")
        elif preset_format == "declarative":
            preset_path = folder / entrypoint
            scene_payload = json.loads(preset_path.read_text(encoding="utf-8"))
            scene_json = json.dumps(scene_payload, ensure_ascii=False, indent=2)
            script = (
                "function scene(engine) {\n"
                f"  const payload = {scene_json.replace(chr(10), chr(10) + '  ')};\n"
                "  engine.loadScene(payload);\n"
                "}\n"
                "scene.meta = {\n"
                "  scriptVersion: '1.0.0',\n"
                f"  engineVersion: '{preset_manifest.get('engineVersion', '4.2.0')}',\n"
                f"  sceneScriptApiVersion: '{preset_manifest.get('sceneScriptApiVersion', '1.0.0')}',\n"
                f"  label: {json.dumps(preset_manifest.get('title') or preset_manifest['id'])}\n"
                "};\n"
                "module.exports = scene;\n"
            )
        else:
            raise RuntimeError(f"Formato de preset nao suportado para sessao: {preset_format}")
            
        self.write_script(session_id, script, is_new_version=True)
        
        memory = self.read_memory(session_id)
        memory["preset"] = preset
        memory["status"] = "preset_applied"
        memory["change_summary"] = [f"preset {preset} aplicado"]
        self.write_memory(session_id, memory)
        
        return self.validate_session(session_id)

    def promote_scene_to_preset(
        self,
        session_id: str,
        version: int,
        preset_id: Optional[str] = None,
        title: Optional[str] = None,
        description: Optional[str] = None
    ) -> dict:
        scene_package = self._build_scene_package(session_id, version)
        if not scene_package:
            raise RuntimeError(f"Cena nao encontrada para sessao={session_id} versao={version}")

        source_script = self._version_script_path(session_id, version)
        if not source_script.exists():
            source_script = self._legacy_version_script_path(session_id, version)
        if not source_script.exists():
            raise RuntimeError(f"Script da cena nao encontrado para sessao={session_id} versao={version}")

        source_metadata = self._read_scene_metadata(session_id, version)
        memory = self.read_memory(session_id)
        scene_meta = scene_package.get("meta") or {}

        base_title = (
            title
            or source_metadata.get("label")
            or scene_meta.get("label")
            or memory.get("goal")
            or f"Scene v{version}"
        )
        preset_slug = self._unique_preset_id(preset_id or base_title)
        preset_dir = self.presets_dir / preset_slug
        preset_dir.mkdir(parents=True, exist_ok=False)

        target_script = preset_dir / "scene-script.js"
        shutil.copy2(source_script, target_script)

        source_screenshot = self._version_screenshot_path(session_id, version)
        if source_screenshot.exists():
            shutil.copy2(source_screenshot, preset_dir / "screenshot.png")

        preset_description = (
            description
            or source_metadata.get("description")
            or scene_meta.get("description")
            or memory.get("design_rationale")
            or f"Scene promoted from session {session_id[:8]} version {version}."
        )

        manifest = {
            "id": preset_slug,
            "title": base_title,
            "description": preset_description,
            "kind": "preset",
            "format": "script",
            "entrypoint": "scene-script.js",
            "thumbnail": "screenshot.png" if (preset_dir / "screenshot.png").exists() else None,
            "tags": ["session", "promoted"],
            "engineVersion": source_metadata.get("engineVersion", "4.2.0"),
            "sceneScriptApiVersion": source_metadata.get("sceneScriptApiVersion", "1.0.0"),
            "source": {
                "sessionId": session_id,
                "version": version
            }
        }
        (preset_dir / "manifest.json").write_text(
            json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8"
        )

        promoted_metadata = {
            "promotedFrom": {
                "sessionId": session_id,
                "version": version
            },
            "title": base_title,
            "description": preset_description,
            "createdAt": self._now_iso()
        }
        (preset_dir / "scene-metadata.json").write_text(
            json.dumps(promoted_metadata, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8"
        )

        self.refresh_presets()
        manifest_view = {k: v for k, v in manifest.items() if not k.startswith("_")}
        if manifest_view.get("thumbnail"):
            manifest_view["thumbnail"] = f"/presets/{preset_slug}/screenshot.png"
            manifest_view["thumb"] = manifest_view["thumbnail"]
        return manifest_view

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
            ["node", str(SERVER_ROOT / "validator.js"), str(script_path)],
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
            for entry in scenes_dir.iterdir():
                if entry.is_dir() and entry.name.startswith("v") and entry.name[1:].isdigit():
                    v_num = int(entry.name[1:])
                    if v_num > version:
                        for nested in sorted(entry.rglob("*"), reverse=True):
                            if nested.is_file():
                                nested.unlink()
                        entry.rmdir()
                        logger.info("Deleted truncated scene package: %s", entry)
                elif entry.is_file() and entry.name.startswith("v") and entry.name.endswith(".scene-script.js"):
                    try:
                        v_num = int(entry.name[1:].split(".")[0])
                    except ValueError:
                        continue
                    if v_num > version:
                        entry.unlink()
                        logger.info("Deleted truncated legacy script: %s", entry)
        
        self.write_memory(session_id, memory)
        logger.info("Truncated session=%s to version=%s", session_id, version)
        return memory

    def state(self, session_id: str):
        memory = self.read_memory(session_id)
        valid, feedback = self.validate_session(session_id)
        versions = self._list_scene_packages(session_id)
        current_scene = versions[-1] if versions else None

        return {
            "sessionId": session_id,
            "script": self.read_script(session_id),
            "scriptPath": current_scene["scriptPath"] if current_scene else None,
            "currentScene": current_scene,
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
                        scene_packages = self._list_scene_packages(d.name)
                        sessions.append({
                            "sessionId": d.name,
                            "title": memory.get("goal") or f"Session {d.name[:8]}",
                            "preset": memory.get("preset"),
                            "lastUpdate": d.stat().st_mtime,
                            "version": memory.get("version", 0),
                            "currentScene": (scene_packages[-1] if scene_packages else None)
                        })
                    except Exception as e:
                        logger.error("Failed to read session %s: %s", d.name, e)
        return sorted(sessions, key=lambda x: x["lastUpdate"], reverse=True)
