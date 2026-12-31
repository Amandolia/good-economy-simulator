#!/usr/bin/env python3
"""setup.py: one-command setup wizard for Good Economy Simulator.

Detects whichever AI services you already have (Claude Code, Google Antigravity, OpenAI Codex,
Gemini, OpenAI/OpenRouter API, or local Ollama), lets you sign in or save an API key to a
gitignored `.env`, writes your personal `profile.json`, and tells you how to launch the desktop UI.

Run:  python3 setup.py
"""
from pathlib import Path
import getpass
import json
import subprocess
import sys

import providers
import setup_api

HERE = Path(__file__).resolve().parent
CONFIG = HERE / "config.json"
PROFILE = HERE / "profile.json"
ENV_FILE = HERE / ".env"

LABELS = {
    "auto": "Auto (use whichever signed-in provider is available, with automatic fallback)",
    "claude": "Claude Code CLI (`claude`)",
    "antigravity": "Google Antigravity CLI (`agy`)",
    "codex": "OpenAI Codex CLI (`codex`)",
    "gemini": "Google Gemini (API key or `gemini` CLI)",
    "openai": "OpenAI / OpenRouter / compatible API",
    "ollama": "Local Ollama (free, runs on your machine)",
}


def ask(prompt, default=""):
    """Prompts on stdin with an optional default value."""
    suffix = f" [{default}]" if default else ""
    ans = input(f"{prompt}{suffix}: ").strip()
    return ans or default


def save_env_key(key, value):
    """Appends or updates `KEY=VALUE` in the gitignored `.env` file with owner-only permissions."""
    lines = ENV_FILE.read_text(encoding="utf-8").splitlines() if ENV_FILE.exists() else []
    out, replaced = [], False
    for line in lines:
        if line.strip().startswith(f"{key}="):
            out.append(f"{key}={value}")
            replaced = True
        else:
            out.append(line)
    if not replaced:
        out.append(f"{key}={value}")
    ENV_FILE.write_text("\n".join(out) + "\n", encoding="utf-8")
    ENV_FILE.chmod(0o600)


def configure_provider(choice, status):
    """Helps the user sign in or save an API key for the chosen AI provider."""
    if choice == "openai":
        base = ask("API base URL (leave default for OpenAI, or paste OpenRouter/Groq/LM Studio URL)", "https://api.openai.com/v1")
        key = getpass.getpass("API key (hidden, saved only to gitignored .env): ").strip()
        if key:
            save_env_key("OPENAI_API_KEY", key)
            save_env_key("OPENAI_BASE_URL", base)
            print("Saved API key to .env")
    elif choice == "gemini" and not status["gemini"]["ready"]:
        key = getpass.getpass("GEMINI_API_KEY (hidden, saved only to gitignored .env): ").strip()
        if key:
            save_env_key("GEMINI_API_KEY", key)
            print("Saved GEMINI_API_KEY to .env")
    elif choice in ("claude", "antigravity", "codex") and not status[choice]["ready"]:
        print(f"Note: {status[choice]['detail']}. Once installed, sign in normally in your terminal and GES will pick it up.")
    elif choice == "ollama" and not status["ollama"]["ready"]:
        print("Note: start Ollama with `ollama serve` and pull a model (e.g. `ollama pull qwen2.5:14b`).")


def main():
    """Interactive setup flow: detect AI providers, pick one, save profile.json and config.json."""
    print("\n=== GOOD ECONOMY SIMULATOR '97 // SETUP ===\n")
    status = providers.detect_providers()
    print("Detected AI services on this machine:")
    for name, info in status.items():
        mark = "[READY]" if info["ready"] else "[  -  ]"
        print(f"  {mark} {name:12s} - {info['detail']}")

    print("\nChoose your AI engine:")
    choices = list(providers.SUPPORTED)
    for i, key in enumerate(choices, 1):
        print(f"  {i}. {key:12s} - {LABELS[key]}")
    raw = ask("Pick a number or name", "1")
    engine = choices[int(raw) - 1] if raw.isdigit() and 1 <= int(raw) <= len(choices) else (raw if raw in choices else "auto")

    if engine != "auto":
        configure_provider(engine, status)

    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    cfg["engine"] = engine
    CONFIG.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")
    print(f"\nSaved engine='{engine}' to config.json.")

    print("\nQuick profile (saved locally to gitignored profile.json):")
    cur = json.loads(PROFILE.read_text(encoding="utf-8")) if PROFILE.exists() else {}
    name = ask("Your name", cur.get("name", ""))
    city = ask("Home city", cur.get("home_city", ""))
    state = ask("Home state / region", cur.get("home_state", ""))
    portfolio = ask("Portfolio / LinkedIn URL (optional)", cur.get("portfolio_url", ""))
    roles_raw = ask("Target job titles (comma-separated)", ", ".join(cur.get("target_roles", ["Software Engineer", "Product Designer"])))
    floor_raw = ask("Minimum yearly salary (USD)", str(cur.get("salary_floor", 75000)))
    profile = {
        "name": name,
        "home_city": city,
        "home_state": state,
        "portfolio_url": portfolio,
        "target_roles": [r.strip() for r in roles_raw.split(",") if r.strip()],
        "salary_floor": int("".join(ch for ch in floor_raw if ch.isdigit()) or "75000"),
        "resume_path": cur.get("resume_path", ""),
        "tracker_url": cur.get("tracker_url", ""),
    }
    PROFILE.write_text(json.dumps(profile, indent=2) + "\n", encoding="utf-8")
    setup_api.write_rules_md(profile)
    print(f"Saved {PROFILE.name} and rules.md.")

    print("\nAll set! Next steps:")
    print("  1. Start the retro desktop UI:   python3 status.py")
    print("     Then open http://127.0.0.1:8471 in your browser.")
    print("  2. Run a single hunt round:      python3 hunt.py tick")
    if ask("\nLaunch the desktop UI now? (y/N)", "n").lower().startswith("y"):
        subprocess.run([sys.executable, str(HERE / "status.py")])


if __name__ == "__main__":
    main()
