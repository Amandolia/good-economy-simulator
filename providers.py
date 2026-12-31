"""providers.py: bring-your-own AI provider layer for Good Economy Simulator.

Lets friends sign into whichever AI service they already use — Claude Code, Google Antigravity,
OpenAI Codex, Google Gemini, any OpenAI-compatible API (OpenAI / OpenRouter / Groq / Together /
LM Studio), or local Ollama — and use the same agent crew without rewriting prompts.

Every function uses only the Python standard library so there is nothing extra to install.
Secrets stay in `.env` or `~/.config/good-economy-simulator/.env` (both gitignored).
"""
from pathlib import Path
import json
import os
import shutil
import subprocess
import urllib.error
import urllib.request

HERE = Path(__file__).resolve().parent
CONFIG_DIR = Path.home() / ".config" / "good-economy-simulator"
ENV_FILES = (HERE / ".env", CONFIG_DIR / ".env")

# Supported engine names in order of preference when `engine == "auto"`.
SUPPORTED = ("auto", "claude", "antigravity", "codex", "gemini", "openai", "ollama")

# Default model mapping per provider for the three tiers (haiku = fast/cheap, sonnet = balanced, opus = deep).
DEFAULT_MODELS = {
    "claude": {"haiku": "haiku", "sonnet": "sonnet", "opus": "opus"},
    "antigravity": {"haiku": "gemini-4-neon-low", "sonnet": "gemini-4-neon-medium", "opus": "gemini-4-neon-high"},
    "codex": {"haiku": "gpt-5.1-codex-mini", "sonnet": "gpt-5.1-codex", "opus": "gpt-5.1-codex"},
    "gemini": {"haiku": "gemini-2.5-flash", "sonnet": "gemini-2.5-pro", "opus": "gemini-2.5-pro"},
    "openai": {"haiku": "gpt-4o-mini", "sonnet": "gpt-4o", "opus": "gpt-4o"},
    "ollama": {"haiku": "qwen2.5:7b", "sonnet": "qwen2.5:14b", "opus": "qwen2.5:32b"},
}


def load_env():
    """Loads key=value pairs from local or user `.env` files into `os.environ` without overriding existing vars."""
    for path in ENV_FILES:
        if not path.is_file():
            continue
        for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val


def _which(name, extra_paths=()):
    """Returns the first executable path for a CLI tool, checking `~/.local/bin` and `PATH`."""
    for p in extra_paths:
        if Path(p).is_file():
            return str(p)
    return shutil.which(name) or ""


def ollama_models(base_url=None):
    """Returns the list of model names currently pulled in local Ollama, or [] if Ollama is not running."""
    base = (base_url or os.environ.get("OLLAMA_HOST") or "http://127.0.0.1:11434").rstrip("/")
    try:
        with urllib.request.urlopen(f"{base}/api/tags", timeout=1.5) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
            return [m["name"] for m in data.get("models", []) if isinstance(m, dict) and m.get("name")]
    except Exception:
        return []


def detect_providers():
    """Probes installed CLIs, local Ollama, and API keys; returns a dict of `{engine: {ready, detail, bin}}`."""
    load_env()
    claude_bin = _which("claude", [Path.home() / ".local/bin/claude"])
    agy_bin = _which("agy", [Path.home() / ".local/bin/agy"])
    codex_bin = _which("codex", [Path.home() / ".local/bin/codex"])
    gemini_bin = _which("gemini", [Path.home() / ".local/bin/gemini"])
    local_models = ollama_models()

    openai_key = bool(os.environ.get("OPENAI_API_KEY") or os.environ.get("OPENROUTER_API_KEY"))
    openai_base = os.environ.get("OPENAI_BASE_URL") or (
        "https://openrouter.ai/api/v1" if os.environ.get("OPENROUTER_API_KEY") and not os.environ.get("OPENAI_API_KEY")
        else "https://api.openai.com/v1"
    )
    gemini_key = bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))

    return {
        "claude": {
            "ready": bool(claude_bin),
            "bin": claude_bin,
            "detail": f"CLI found ({claude_bin})" if claude_bin else "install Claude Code CLI (`claude`)",
        },
        "antigravity": {
            "ready": bool(agy_bin),
            "bin": agy_bin,
            "detail": f"CLI found ({agy_bin})" if agy_bin else "install Antigravity CLI (`agy`)",
        },
        "codex": {
            "ready": bool(codex_bin),
            "bin": codex_bin,
            "detail": f"CLI found ({codex_bin})" if codex_bin else "install OpenAI Codex CLI (`codex`)",
        },
        "gemini": {
            "ready": bool(gemini_bin or gemini_key),
            "bin": gemini_bin,
            "detail": f"CLI ({gemini_bin})" if gemini_bin else ("GEMINI_API_KEY set" if gemini_key else "set GEMINI_API_KEY or install `gemini`"),
        },
        "openai": {
            "ready": openai_key,
            "bin": "",
            "detail": f"API key set ({openai_base})" if openai_key else "set OPENAI_API_KEY or OPENROUTER_API_KEY",
        },
        "ollama": {
            "ready": bool(local_models),
            "bin": "",
            "detail": f"running ({', '.join(local_models[:3])})" if local_models else "start Ollama (`ollama serve`)",
        },
    }


def extract_json(text):
    """Pulls the first JSON object from a model reply (handles raw JSON or ```json fenced blocks)."""
    text = (text or "").strip()
    if not text:
        return None
    # Try direct parse first, then fenced code block, then outermost { ... }.
    try:
        val = json.loads(text)
        return val if isinstance(val, dict) else None
    except ValueError:
        pass
    if "```" in text:
        for chunk in text.split("```"):
            chunk = chunk.strip()
            if chunk.startswith("json"):
                chunk = chunk[4:].strip()
            try:
                val = json.loads(chunk)
                if isinstance(val, dict):
                    return val
            except ValueError:
                continue
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end > start:
        try:
            val = json.loads(text[start:end + 1])
            return val if isinstance(val, dict) else None
        except ValueError:
            pass
    return None


def _model_for(provider, tier, cfg):
    """Looks up the configured model for `provider` and `tier`, falling back to `DEFAULT_MODELS`."""
    custom = (cfg.get("provider_models") or {}).get(provider, {})
    if isinstance(custom, dict) and custom.get(tier):
        return custom[tier]
    if provider == "ollama":
        models = ollama_models()
        if models:
            return models[0]
    return DEFAULT_MODELS.get(provider, {}).get(tier, tier)


def _http_chat_json(base_url, api_key, model, prompt, timeout_sec):
    """Calls any OpenAI-compatible `/chat/completions` endpoint and returns `(text, error)`."""
    url = base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": "Follow the instructions carefully and reply with valid JSON only."},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.2,
    }
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            body = json.loads(resp.read().decode("utf-8", errors="ignore"))
            choices = body.get("choices") or []
            content = (choices[0].get("message") or {}).get("content", "") if choices else ""
            return content, ""
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", errors="ignore")[:200]
        return "", f"HTTP {err.code}: {detail}"
    except Exception as err:
        return "", f"{type(err).__name__}: {err}"


def _gemini_rest(api_key, model, prompt, timeout_sec):
    """Calls the Google Gemini REST API (`generateContent`) and returns `(text, error)`."""
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            body = json.loads(resp.read().decode("utf-8", errors="ignore"))
            parts = (((body.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
            return "".join(p.get("text", "") for p in parts), ""
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", errors="ignore")[:200]
        return "", f"HTTP {err.code}: {detail}"
    except Exception as err:
        return "", f"{type(err).__name__}: {err}"


def run_provider(provider, prompt, tier, cfg, minutes=5):
    """Runs one prompt through `codex`, `gemini`, `openai`, or `ollama`. Returns `(parsed_dict, raw_text, error)`."""
    load_env()
    timeout_sec = max(30, int(minutes * 60))
    model = _model_for(provider, tier, cfg)

    if provider == "codex":
        binary = _which("codex", [Path.home() / ".local/bin/codex"])
        if not binary:
            return None, "", "codex CLI not found"
        try:
            run = subprocess.run([binary, "exec", "--model", model, "-"], input=prompt, capture_output=True, text=True, timeout=timeout_sec)
            text = (run.stdout or "").strip()
            if run.returncode != 0 and not text:
                return None, run.stderr or "", f"codex exited {run.returncode}: {(run.stderr or '')[-160:]}"
            parsed = extract_json(text)
            return parsed, text, ("" if parsed is not None else "codex returned non-JSON output")
        except subprocess.TimeoutExpired:
            return None, "", f"stopped after {minutes} minutes (codex)"
        except OSError as err:
            return None, "", f"could not run codex: {err}"

    if provider == "gemini":
        api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or ""
        if api_key:
            text, err = _gemini_rest(api_key, model, prompt, timeout_sec)
            if err:
                return None, text, err
            parsed = extract_json(text)
            return parsed, text, ("" if parsed is not None else "gemini returned non-JSON output")
        binary = _which("gemini", [Path.home() / ".local/bin/gemini"])
        if not binary:
            return None, "", "neither GEMINI_API_KEY nor gemini CLI found"
        try:
            run = subprocess.run([binary, "-m", model, "-p", prompt], capture_output=True, text=True, timeout=timeout_sec)
            text = (run.stdout or "").strip()
            parsed = extract_json(text)
            return parsed, text, ("" if parsed is not None else f"gemini CLI error: {(run.stderr or text)[-160:]}")
        except subprocess.TimeoutExpired:
            return None, "", f"stopped after {minutes} minutes (gemini)"
        except OSError as err:
            return None, "", f"could not run gemini: {err}"

    if provider == "openai":
        api_key = os.environ.get("OPENAI_API_KEY") or os.environ.get("OPENROUTER_API_KEY") or ""
        base_url = os.environ.get("OPENAI_BASE_URL") or (
            "https://openrouter.ai/api/v1" if os.environ.get("OPENROUTER_API_KEY") and not os.environ.get("OPENAI_API_KEY")
            else "https://api.openai.com/v1"
        )
        if not api_key:
            return None, "", "OPENAI_API_KEY (or OPENROUTER_API_KEY) not set"
        text, err = _http_chat_json(base_url, api_key, model, prompt, timeout_sec)
        if err:
            return None, text, err
        parsed = extract_json(text)
        return parsed, text, ("" if parsed is not None else "openai returned non-JSON output")

    if provider == "ollama":
        base_url = (os.environ.get("OLLAMA_HOST") or "http://127.0.0.1:11434").rstrip("/") + "/v1"
        text, err = _http_chat_json(base_url, "ollama", model, prompt, timeout_sec)
        if err:
            return None, text, err
        parsed = extract_json(text)
        return parsed, text, ("" if parsed is not None else "ollama returned non-JSON output")

    return None, "", f"unsupported provider: {provider}"
