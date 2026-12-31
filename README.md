# Good Economy Simulator '97

A 1997 retro desktop dashboard and 10-agent AI job-hunt engine — complete with draggable program windows, a built-in **Setup Wizard**, a pay calculator, a pinball table, LARP Station, and a keygen-era `keygen.exe` / `ABOUT.NFO` with live 168 BPM Web Audio jungle music.

Zero extra Python packages to install. Bring whichever AI service you already use.

---

## Dead-simple quick start

### Option A: One line in Terminal (Mac / Linux)
```bash
git clone https://github.com/Amandolia/good-economy-simulator.git && cd good-economy-simulator && ./start.sh
```

### Option B: Download ZIP (Mac / Windows)
1. Click **Code → Download ZIP** on GitHub and unzip it.
2. **Mac:** double-click `Start Good Economy Simulator.command`
   **Windows:** double-click `start.bat`

Your browser opens automatically to **`http://127.0.0.1:8471`** and the 1997 **Setup Wizard (`SETUP.EXE`)** pops up on first run:

1. **Upload & Tweak Resume** — Drag-and-drop a `.pdf`, `.docx`, `.txt`, or `.md` resume (or paste plain text) and edit bullets/highlights right inside the window.
2. **Tune Your Hunt** — Set your target job titles, words to skip, minimum salary floor, remote/local/relocation preferences, and daily application cap.
3. **Connect Your AI** — Pick whichever AI service you already use (live status lamps show what's already ready on your machine).
4. **Save & Start First Round** — Your 10-agent crew starts scouting, scoring, and queuing jobs while you watch.

Reopen **Setup Wizard** anytime from the desktop icon, the **Programs** menu, or by pressing **`9`**.

---

## Supported AI services (bring your own)

| Engine | How it works | Cost / Auth |
|---|---|---|
| `auto` | Automatically uses whichever signed-in provider is available, with fallback | Recommended |
| `claude` | Claude Code CLI (`claude`) | Your Claude / Anthropic login |
| `antigravity` | Google Antigravity CLI (`agy`) | Your Google sign-in |
| `codex` | OpenAI Codex CLI (`codex`) | Your ChatGPT / OpenAI login |
| `gemini` | Google Gemini REST API or `gemini` CLI | `GEMINI_API_KEY` |
| `openai` | OpenAI, OpenRouter, Groq, Together, LM Studio, or any OpenAI-compatible URL | `OPENAI_API_KEY` + optional `OPENAI_BASE_URL` |
| `ollama` | Local Ollama (`ollama serve`) | 100% free, runs locally |

All personal data stays local on your machine in gitignored files (`.env` with `chmod 600`, `profile.json`, and `~/.local/share/job-autopilot/`).

---

## What's on the 1997 desktop

- **Dashboard (`1`)** — What needs your input, daily progress, agent status strip, and quick actions.
- **Applications (`2`)** — Sent, replies, queued leads, verdicts, and skipped roles. Built-in duplicate guards prevent applying to the same job or URL twice.
- **Agents (`3`)** — Live crew roster, daily/weekly pace sliders, and scouting race standings.
- **Job Scanner (`4`)** — Step-by-step funnel, watched employer boards, and resting feeds.
- **History (`5`)** — Activity log and round-by-round equalizer bars.
- **LARP Station (`6`)** — Full-screen cyberpunk trading-terminal view of the hunt.
- **Pinball (`7`)** — *Firm Handshake*, a playable 1996-themed pinball table.
- **keygen.exe (`8`)** — Classic late-90s keygen + `ABOUT.NFO` credits screen with 8 dithered 90s/Y2K anime splash artworks and live 168 BPM Web Audio jungle music.
- **Setup Wizard (`9`)** — Upload/tweak resume, edit hunt criteria, and switch AI providers anytime.
- **Pay Calculator** — Cost-of-living salary comparison helper.

---

## Running from the terminal (optional)

```bash
python3 setup.py        # Terminal setup wizard (alternative to the in-app wizard)
python3 hunt.py tick    # Run one hunt round
python3 selftest.py     # Run the built-in test suite
```

### Rebuilding the web UI (if you edit `web/`)
```bash
cd web && npm ci && npm run build
```
That typechecks with TypeScript and writes the static bundle into `site/`.
