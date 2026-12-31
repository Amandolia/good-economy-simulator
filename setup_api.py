"""setup_api.py: backend logic for the in-app 1997 Setup Wizard (`/api/setup` and `/api/resume`).

Handles:
  1. Reading/writing the user's gitignored `profile.json` and resume text (`~/.local/share/job-autopilot/resume/`).
  2. Extracting plain text from uploaded `.txt`, `.md`, `.docx` (stdlib zipfile+XML), or `.pdf` (`pdftotext` when available).
  3. Syncing target titles, skip words, salary floor, and remote/local settings into `job-leads/criteria.json` and `config.json`.
  4. Saving API keys into gitignored `.env` (`chmod 600`) without ever returning raw secrets to the browser.
"""
from pathlib import Path
import base64
import io
import json
import os
import re
import shutil
import subprocess
import xml.etree.ElementTree as ET
import zipfile

import providers

HERE = Path(__file__).resolve().parent
WORK = Path.home() / ".local" / "share" / "job-autopilot"
RESUME_DIR = WORK / "resume"
PROFILE_PATH = HERE / "profile.json"
CONFIG_PATH = HERE / "config.json"
ENV_PATH = HERE / ".env"
LEADS_DIR = HERE / "job-leads" if (HERE / "job-leads").is_dir() else HERE.parents[1] / "tools" / "job-leads"
CRITERIA_PATH = LEADS_DIR / "criteria.json"

ALLOWED_EXTS = {".pdf", ".docx", ".txt", ".md"}
MAX_RESUME_BYTES = 5 * 1024 * 1024


def _load_json(path, fallback):
    """Reads JSON from `path`, returning `fallback` when missing or unreadable."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else fallback
    except (OSError, ValueError):
        return fallback


def _save_env_key(key, value):
    """Writes or updates `KEY=VALUE` in gitignored `.env` with owner-only permissions."""
    lines = ENV_PATH.read_text(encoding="utf-8").splitlines() if ENV_PATH.exists() else []
    out, replaced = [], False
    for line in lines:
        if line.strip().startswith(f"{key}="):
            out.append(f"{key}={value}")
            replaced = True
        else:
            out.append(line)
    if not replaced:
        out.append(f"{key}={value}")
    ENV_PATH.write_text("\n".join(out) + "\n", encoding="utf-8")
    ENV_PATH.chmod(0o600)
    os.environ[key] = value


def extract_resume_text(filename, raw_bytes):
    """Extracts plain text from a `.txt`, `.md`, `.docx`, or `.pdf` upload using stdlib + `pdftotext` if present."""
    ext = Path(filename).suffix.lower()
    if ext in (".txt", ".md"):
        return raw_bytes.decode("utf-8", errors="replace").strip()
    if ext == ".docx":
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
                xml_bytes = zf.read("word/document.xml")
            root = ET.fromstring(xml_bytes)
            paras = []
            for p in root.iter():
                if p.tag.endswith("}p"):
                    bits = [t.text for t in p.iter() if t.tag.endswith("}t") and t.text]
                    if bits:
                        paras.append("".join(bits))
            return "\n".join(paras).strip()
        except Exception:
            return ""
    if ext == ".pdf":
        pdftotext = shutil.which("pdftotext")
        if pdftotext:
            try:
                run = subprocess.run([pdftotext, "-", "-"], input=raw_bytes, capture_output=True, timeout=15)
                if run.returncode == 0 and run.stdout:
                    return run.stdout.decode("utf-8", errors="replace").strip()
            except Exception:
                pass
        # Fallback: pull printable ASCII runs if pdftotext isn't installed; user can also tweak in the text box.
        return ""
    return ""


def _resume_meta():
    """Returns metadata and editable plain text for the saved resume, if any."""
    txt_path = RESUME_DIR / "resume.txt"
    meta_path = RESUME_DIR / "meta.json"
    meta = _load_json(meta_path, {})
    text = txt_path.read_text(encoding="utf-8", errors="replace") if txt_path.exists() else ""
    return {
        "filename": meta.get("filename", ""),
        "size": meta.get("size", 0),
        "updated_at": meta.get("updated_at", ""),
        "has_file": bool(meta.get("saved_path") and Path(meta["saved_path"]).exists()),
        "text": text,
    }


def setup_needed():
    """True when the user has not finished initial setup yet (no `profile.json` saved)."""
    return not PROFILE_PATH.exists()


def get_state():
    """Returns the full Setup Wizard state for `GET /api/setup` (never exposes raw API keys)."""
    providers.load_env()
    prof = _load_json(PROFILE_PATH, {})
    cfg = _load_json(CONFIG_PATH, {})
    crit = _load_json(CRITERIA_PATH, {})

    lanes = crit.get("lanes") or {}
    first_lane = next(iter(lanes.values()), {}) if isinstance(lanes, dict) else {}
    default_titles = first_lane.get("titles") or ["Software Engineer", "Product Designer"]
    default_floor = first_lane.get("floor") or 75000

    return {
        "setup_needed": setup_needed(),
        "profile": {
            "name": prof.get("name", ""),
            "home_city": prof.get("home_city", ""),
            "home_state": prof.get("home_state", ""),
            "portfolio_url": prof.get("portfolio_url", ""),
            "target_roles": prof.get("target_roles") or default_titles[:8],
            "skip_words": prof.get("skip_words") or ["intern", "unpaid"],
            "salary_floor": int(prof.get("salary_floor") or default_floor),
            "remote_ok": prof.get("remote_ok", True),
            "local_ok": prof.get("local_ok", True),
            "relocate_ok": prof.get("relocate_ok", False),
            "relocate_cities": prof.get("relocate_cities") or [],
            "notes": prof.get("notes", ""),
        },
        "resume": _resume_meta(),
        "ai": {
            "engine": cfg.get("engine", "auto"),
            "max_applications_per_day": int(cfg.get("max_applications_per_day") or 4),
            "providers": providers.detect_providers(),
            "has_openai_key": bool(os.environ.get("OPENAI_API_KEY") or os.environ.get("OPENROUTER_API_KEY")),
            "openai_base_url": os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1"),
            "has_gemini_key": bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")),
        },
    }


def save_resume(payload):
    """Saves an uploaded resume file and/or edited plain text via `POST /api/resume`."""
    if not isinstance(payload, dict):
        raise ValueError("invalid resume payload")
    RESUME_DIR.mkdir(parents=True, exist_ok=True)
    meta = _load_json(RESUME_DIR / "meta.json", {})
    extracted = False

    if payload.get("content_base64") and payload.get("filename"):
        safe_name = re.sub(r"[^A-Za-z0-9._ -]+", "_", Path(str(payload["filename"])).name)[:100]
        ext = Path(safe_name).suffix.lower()
        if ext not in ALLOWED_EXTS:
            raise ValueError(f"unsupported file type: {ext or 'none'} (use PDF, DOCX, TXT, or MD)")
        raw = base64.b64decode(payload["content_base64"], validate=True)
        if len(raw) > MAX_RESUME_BYTES:
            raise ValueError("resume file is larger than 5 MB")
        saved = RESUME_DIR / f"resume{ext}"
        saved.write_bytes(raw)
        text = extract_resume_text(safe_name, raw)
        extracted = bool(text)
        if text:
            (RESUME_DIR / "resume.txt").write_text(text, encoding="utf-8")
        meta = {"filename": safe_name, "size": len(raw), "saved_path": str(saved), "updated_at": _now_iso()}
        (RESUME_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    if isinstance(payload.get("text"), str) and not payload.get("content_base64"):
        (RESUME_DIR / "resume.txt").write_text(payload["text"].strip(), encoding="utf-8")
        meta["updated_at"] = _now_iso()
        (RESUME_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
        extracted = True

    out = _resume_meta()
    out["extracted"] = extracted
    return out


def write_rules_md(profile, resume_text=""):
    """Generates `~/.local/share/job-autopilot/rules.md` from the user's Setup Wizard profile and resume.

    `hunt.py` requires `rules.md` before sending scouts out; generating it here ensures a fresh install
    works out of the box without needing a Notion sync first.
    """
    WORK.mkdir(parents=True, exist_ok=True)
    roles = ", ".join(profile.get("target_roles") or []) or "(not set)"
    skips = ", ".join(profile.get("skip_words") or []) or "(none)"
    where_bits = []
    if profile.get("remote_ok"):
        where_bits.append("US Remote")
    if profile.get("local_ok") and profile.get("home_city"):
        loc = f"{profile['home_city']}, {profile['home_state']}".strip(", ")
        where_bits.append(f"Local / Hybrid ({loc})")
    if profile.get("relocate_ok"):
        cities = ", ".join(profile.get("relocate_cities") or []) or "open"
        where_bits.append(f"Relocation ({cities})")
    where = "; ".join(where_bits) or "Remote or local"
    floor = int(profile.get("salary_floor") or 0)
    lines = [
        "# Job Hunt Rules & Profile",
        "",
        f"- **Candidate:** {profile.get('name') or 'Candidate'}",
        f"- **Portfolio / LinkedIn:** {profile.get('portfolio_url') or '(none)'}",
        f"- **Target roles:** {roles}",
        f"- **Skip / avoid:** {skips}",
        f"- **Minimum salary floor:** ${floor:,}/yr" if floor else "- **Minimum salary floor:** (none set)",
        f"- **Locations:** {where}",
    ]
    if profile.get("notes"):
        lines += ["", "## Additional preferences", profile["notes"]]
    if resume_text.strip():
        lines += ["", "## Resume summary / highlights", resume_text.strip()[:6000]]
    (WORK / "rules.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def save_setup(payload):
    """Saves profile, job-hunt criteria, resume text, and AI provider settings via `POST /api/setup`."""
    if not isinstance(payload, dict):
        raise ValueError("invalid setup payload")

    prof = payload.get("profile") or {}
    if not isinstance(prof, dict):
        raise ValueError("invalid profile")

    clean_list = lambda v: [str(x).strip() for x in (v if isinstance(v, list) else str(v or "").split(",")) if str(x).strip()]
    profile = {
        "name": str(prof.get("name") or "").strip()[:120],
        "home_city": str(prof.get("home_city") or "").strip()[:80],
        "home_state": str(prof.get("home_state") or "").strip()[:40],
        "portfolio_url": str(prof.get("portfolio_url") or "").strip()[:200],
        "target_roles": clean_list(prof.get("target_roles")),
        "skip_words": clean_list(prof.get("skip_words")),
        "salary_floor": max(0, min(1_000_000, int(prof.get("salary_floor") or 0))),
        "remote_ok": bool(prof.get("remote_ok", True)),
        "local_ok": bool(prof.get("local_ok", True)),
        "relocate_ok": bool(prof.get("relocate_ok", False)),
        "relocate_cities": clean_list(prof.get("relocate_cities")),
        "notes": str(prof.get("notes") or "").strip()[:4000],
    }
    PROFILE_PATH.write_text(json.dumps(profile, indent=2) + "\n", encoding="utf-8")

    if isinstance(payload.get("resume_text"), str):
        RESUME_DIR.mkdir(parents=True, exist_ok=True)
        (RESUME_DIR / "resume.txt").write_text(payload["resume_text"].strip(), encoding="utf-8")

    # Save AI engine & daily app limit into config.json.
    ai = payload.get("ai") or {}
    if isinstance(ai, dict) and CONFIG_PATH.exists():
        cfg = _load_json(CONFIG_PATH, {})
        eng = str(ai.get("engine") or cfg.get("engine", "auto"))
        if eng not in providers.SUPPORTED:
            raise ValueError(f"unsupported engine: {eng}")
        cfg["engine"] = eng
        if ai.get("max_applications_per_day") is not None:
            apps = max(0, min(20, int(ai["max_applications_per_day"])))
            cfg["max_applications_per_day"] = apps
        CONFIG_PATH.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")

        # Save optional API keys to gitignored .env (never required if user uses a signed-in CLI or Ollama).
        if str(ai.get("openai_api_key") or "").strip():
            _save_env_key("OPENAI_API_KEY", str(ai["openai_api_key"]).strip())
        if str(ai.get("openai_base_url") or "").strip():
            _save_env_key("OPENAI_BASE_URL", str(ai["openai_base_url"]).strip())
        if str(ai.get("gemini_api_key") or "").strip():
            _save_env_key("GEMINI_API_KEY", str(ai["gemini_api_key"]).strip())

    # Sync core search criteria into job-leads/criteria.json so scouts use the user's roles/floor/location right away.
    if CRITERIA_PATH.exists() and (profile["target_roles"] or profile["home_city"] or profile["salary_floor"]):
        crit = _load_json(CRITERIA_PATH, {})
        lanes = crit.setdefault("lanes", {})
        primary = next(iter(lanes.values()), None)
        if isinstance(primary, dict):
            if profile["target_roles"]:
                primary["titles"] = profile["target_roles"]
                primary["title_any"] = [re.escape(t.lower()) for t in profile["target_roles"]]
            if profile["skip_words"]:
                primary["title_none"] = [re.escape(w.lower()) for w in profile["skip_words"]]
            if profile["salary_floor"]:
                primary["floor"] = profile["salary_floor"]
        if profile["home_city"]:
            locs = crit.setdefault("locations", {})
            local = [profile["home_city"].lower()]
            if profile["home_state"]:
                local.append(f"{profile['home_city'].lower()}, {profile['home_state'].lower()}")
            locs["local"] = local
        CRITERIA_PATH.write_text(json.dumps(crit, indent=2) + "\n", encoding="utf-8")

    # Always write rules.md so scouts can start immediately on a fresh install.
    resume_txt = payload.get("resume_text") if isinstance(payload.get("resume_text"), str) else _resume_meta().get("text", "")
    write_rules_md(profile, resume_txt)

    return get_state()


def _now_iso():
    """Current local timestamp as ISO-8601 string."""
    import datetime as dt
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")
