#!/usr/bin/env python3
"""The job autopilot: a free hourly watcher that wakes AI agents only when there is work.

    hunt.py tick              one hourly round (what the timer runs)
    hunt.py all               everything that isn't resting, now: every feed, every scout, a tune-up, applications
    hunt.py now               the same without the tune-up, at any hour of the day (what "Run now" on the status page starts)
    hunt.py watch             only the free part: look for new jobs and emails, use no AI
    hunt.py check             test every connection; applies to nothing
    hunt.py scout NAME        run one scout now, if the allowance permits
    hunt.py tune              give Rickert a tune-up now, if the allowance permits
    hunt.py irvine            check what recruiters find about Drew now, if the allowance permits
    hunt.py irvine gone SITE  correct his list (or: open, asked, refused, leave)
    hunt.py apply             apply to the best waiting job now, if the allowance permits
    hunt.py grunbeld            find the sign-up pages of employers that want an account, if the allowance permits
    hunt.py door              open the sign-up room (what the button on the status page runs)
    hunt.py alert-test        send one test alert, to see that alerts reach Drew

One round, in order:
    1. Watch (free): job feeds and new emails. Plain code, no AI. It also researches a few companies
       from tools/job-leads/companies.txt each hour: finds their careers page and how to read it.
    2. Schierke (cheap model): new employer replies go into the tracker. Daily: refresh the rules.
       Irvine (cheap model), once a day: what a recruiter finds about Drew online (irvine.py).
       Grunbeld (cheap model), when a job needs an account: finds the sign-up page for Drew (door.py).
    3. Scouts (cheap model): Puck and Griffith when the watcher found something for them;
       Casca, Guts and Isidro search the web once a day.
    4. The Skull Knight (strongest model): one fresh session per job, best score first.
Before every AI step the weekly and daily caps are checked, and each step has its own hard limit.

When something breaks (a crash, a failed self-test after an update, a sign-in that ended, email that stopped),
`trouble` puts it at the top of the status page and sends one alert a day through Drew's Discord webhook.

Why separate short sessions: a long session re-reads everything it has seen at every step, which
is what made the first version use so much of the plan.

Everything it knows is in ~/.local/share/job-autopilot (state.json is what the status page shows).
Settings: config.json, then the sliders on the status page (dial.json), which win. Python standard library only.
"""
import datetime as dt
import fcntl
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, nullcontext
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
LEADS_DIR = HERE / "job-leads" if (HERE / "job-leads").is_dir() else REPO / "tools" / "job-leads"
sys.path[:0] = [str(HERE), str(LEADS_DIR)]
sys.dont_write_bytecode = True
import door                                                  # noqa: E402  sign-up pages, and the room where the user signs up
import find_feeds                                            # noqa: E402  works out how to read a company's jobs
import job_leads                                             # noqa: E402  the free job-feed reader
import job_mail                                              # noqa: E402  the read-only email reader
import leaderboard                                           # noqa: E402  the scorekeeper
import irvine                                                # noqa: E402  the lookout for the user's name online
import home_line                                             # noqa: E402  the home connection for his browser
import learn                                                 # noqa: E402  what Rickert learns from results
import prep                                                  # noqa: E402  one-page sheets for interviews
import providers                                             # noqa: E402  bring-your-own AI provider layer (Claude/Antigravity/Codex/Gemini/OpenAI/Ollama)

providers.load_env()

WORK = Path.home() / ".local/share/job-autopilot"
PRIVATE = REPO / "memory" / "private"                        # git-ignored: answers and resume facts
TOKEN = Path.home() / ".config/job-autopilot/claude-token"   # one-year sign-in, made by signin.sh
CLAUDE = str(Path.home() / ".local/bin/claude")
AGY = str(Path.home() / ".local/bin/agy")                    # Antigravity CLI, used when engine is antigravity or auto falls back
GEMINI_MCP = Path.home() / ".gemini/config/mcp_config.json"  # Antigravity's global MCP server list
CFG = json.loads((HERE / "config.json").read_text())
STATE = WORK / "state.json"
INBOX = WORK / "inbox"                                        # answers Drew typed on the status page, until a round picks them up
DIAL = WORK / "dial.json"                                    # what Drew set with the sliders on the status page
TEXTS = WORK / "texts.json"                                  # posting text from the feeds, for the scouts: {url: text}
OPENED = WORK / "opened.json"                                # postings already opened, so none is opened twice in a week
AGAIN = 90                                                   # days until the same title at the same employer may be tried again
PREP = WORK / "prep"                                          # finished interview sheets
ANSWERS = WORK / "answers.json"                              # every employer's answer, kept for good (learn.remember)
# Sites that ask for an account before the form opens.
WALLED = re.compile(r"myworkdayjobs\.com|myworkdaysite\.com|successfactors|icims\.com|taleo\.net|usajobs\.gov", re.I)
BRAVE = "/opt/brave.com/brave/brave"
XVFB = "/usr/bin/xvfb-run"                                   # gives a program a screen nobody sees
# Alerts go through a Discord webhook. The job hunt's own if Drew adds one, otherwise the one dola-ip-watch already uses.
WEBHOOKS = [Path.home() / ".config/job-autopilot/discord_webhook", Path.home() / ".config/dola-ip-watch/discord_webhook"]
RESET = dt.datetime(2026, 12, 19, 9, 0, tzinfo=dt.timezone.utc)   # the plan's week starts Saturday 4 AM Eastern
CREW = ["Skull Knight", "Schierke", "Irvine", "Grunbeld", *leaderboard.SCOUTS]
SIGHTINGS = WORK / "irvine.json"                              # what Irvine found about Drew online, and what became of it
PILE = "Pile"                                                # where s["leads"] keeps the leads that all five scouts share


# ---------- saved state ----------

def load():
    """Read state.json, filling in anything missing."""
    s = json.loads(STATE.read_text()) if STATE.exists() else {}
    for name, empty in {"agents": {}, "spend": [], "events": [], "seen": {}, "leads": {}, "queue": [],
                        "jobs": [], "replies": [], "boards": [], "last": {}}.items():
        s.setdefault(name, empty)
    # Grunbeld took over the sign-up pages from Judeau on his first day (Drew, 2026-12-24).
    if "Judeau" in s["agents"]:
        s["agents"]["Grunbeld"] = s["agents"].pop("Judeau")
    for x in s["events"] + s["spend"]:
        if x["who"] == "Judeau":
            x["who"] = "Grunbeld"
    for name in CREW:
        s["agents"].setdefault(name, {"status": "idle", "doing": "", "since": "", "last": "", "result": ""})
    # Feed leads used to belong to Griffith and Isidro. They go in the shared pile now.
    for name in ("Griffith", "Isidro"):
        if s["leads"].get(name):
            s["leads"][PILE] = s["leads"].get(PILE, []) + s["leads"].pop(name)
    return s


def save(s):
    """Write state.json in one step, so the status page never reads half a file."""
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(s, indent=1))
    os.replace(tmp, STATE)


def now():
    """Local time as text, to the second."""
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def event(s, who, text):
    """Add one line to the activity list (newest 200 are kept) and to the journal."""
    print(f"{who}: {text}", flush=True)
    s["events"] = ([{"at": now(), "who": who, "text": text}] + s["events"])[:200]
    save(s)


# ---------- when something breaks ----------

def alert(text):
    """Send Drew one short message. True when it went out. The address is never printed or logged."""
    for f in WEBHOOKS:
        if f.exists():
            try:
                ask = urllib.request.Request(f.read_text().strip(), data=json.dumps({"content": text[:1500]}).encode(),
                                             headers={"Content-Type": "application/json", "User-Agent": "job-autopilot"})
                urllib.request.urlopen(ask, timeout=15).close()
                return True
            except Exception:                                # an alert must never break the round it reports on
                return False
    return False


def trouble(s, kind, text):
    """Something needs Drew's attention: show it on the page until it is fixed, and alert him once a day per kind."""
    was = s.setdefault("trouble", {}).get(kind, {})
    today = dt.date.today().isoformat()
    s["trouble"][kind] = {"at": was.get("at") or now(), "text": text[:300], "told": today}
    save(s)
    print(f"TROUBLE ({kind}): {text}", flush=True)
    if was.get("told") != today:
        alert(f"Job autopilot: {text[:300]} The status page has the details.")


def fine(s, kind):
    """That kind of trouble is over."""
    if s.get("trouble", {}).pop(kind, None):
        save(s)


def texts():
    """The posting texts kept for waiting leads."""
    try:
        return json.loads(TEXTS.read_text())
    except (OSError, ValueError):
        return {}


# ---------- the sliders ----------

# The page's one slider picks a level, which sets both of these; "Fine tune" sets them one by one.
# Each has its lowest and highest value: applications a day, and the crew's share of the weekly plan in %.
SLIDERS = {"apps": (0, 20), "share": (5, 100)}
ENGINES = providers.SUPPORTED
PLAN_USD = CFG["weekly_cap_usd"] / CFG["plan_share"]          # the whole weekly plan on the dollar ruler
BASE = {"apps": CFG["max_applications_per_day"], "share": round(CFG["plan_share"] * 100), "engine": CFG.get("engine", "auto")}


def dial():
    """The sliders as Drew left them, with config.json's values for any he never touched.

    Anything missing, broken or out of range falls back, so a bad file can never raise a limit.
    """
    try:
        kept = json.loads(DIAL.read_text())
    except (OSError, ValueError):
        kept = {}
    kept = kept if isinstance(kept, dict) else {}
    good = {k: kept[k] for k, (low, high) in SLIDERS.items() if type(kept.get(k)) is int and low <= kept[k] <= high}
    if kept.get("engine") in ENGINES:
        good["engine"] = kept["engine"]
    return {**BASE, **good}


def use_dial():
    """Put the sliders into CFG. Called before every decision that costs something, so a change counts at once."""
    d = dial()
    CFG.update(max_applications_per_day=d["apps"], plan_share=d["share"] / 100, weekly_cap_usd=PLAN_USD * d["share"] / 100,
               engine=d["engine"])
    return d


def set_dial(changes):
    """Save slider or engine changes from the page. Raises ValueError unless every change is valid."""
    if not isinstance(changes, dict) or not changes:
        raise ValueError("nothing to change")
    for k, v in changes.items():
        if k == "engine":
            if v not in ENGINES:
                raise ValueError(f"not an engine: {str(v)[:20]}")
        elif k not in SLIDERS or type(v) is not int or not SLIDERS[k][0] <= v <= SLIDERS[k][1]:
            raise ValueError(f"not a setting: {str(k)[:20]}")
    new = {**dial(), **changes}
    tmp = DIAL.with_suffix(".tmp")
    tmp.write_text(json.dumps(new, indent=1))
    os.replace(tmp, DIAL)
    return use_dial()


# ---------- Drew's answers from the page ----------

def stuck(s, url):
    """The job with this address that is waiting for Drew, or None."""
    return next((j for j in s["jobs"] if j["url"] == url and j["result"] in ("blocked", "unconfirmed") and not j.get("done")), None)


def put_answer(s, given):
    """Save what Drew did about a stuck job: {"url", "action", "answers": [[question, answer], ...]}.

    Actions: "answer" (his answers go to the Skull Knight), "applied" (he applied himself), "skip" (forget it).
    It goes into its own small file, not into state.json, because a round that is running would overwrite it there.
    Raises ValueError when anything about it is off.
    """
    given = given if isinstance(given, dict) else {}
    url, action, answers = given.get("url"), given.get("action"), given.get("answers", [])
    job = stuck(s, url)
    if job is None or action not in ("answer", "applied", "skip"):
        raise ValueError("no such job is waiting")
    if action == "answer":
        # A job that may already have been submitted is never sent out again.
        if job["result"] != "blocked" or not isinstance(answers, list) or not 1 <= len(answers) <= 20:
            raise ValueError("this job can't take answers")
        for pair in answers:
            if not (isinstance(pair, list) and len(pair) == 2 and all(isinstance(x, str) and x.strip() for x in pair) and len(pair[0]) <= 600 and len(pair[1]) <= 6000):
                raise ValueError("an answer is empty or too long")
    INBOX.mkdir(parents=True, exist_ok=True)
    name = INBOX / f"{time.time_ns()}.json"
    name.with_suffix(".tmp").write_text(json.dumps({"url": url, "action": action, "answers": answers if action == "answer" else [], "at": now()}))
    os.replace(name.with_suffix(".tmp"), name)               # a round never sees half a file


def inbox():
    """Drew's answers that no round has picked up yet, oldest first, as (file, contents)."""
    out = []
    for f in sorted(INBOX.glob("*.json")) if INBOX.exists() else []:
        try:
            out.append((f, json.loads(f.read_text())))
        except (OSError, ValueError):
            continue
    return out


def take_answers(s):
    """Act on what Drew sent from the page. A job he answered goes to the front of the line."""
    for f, given in inbox():
        job = stuck(s, given["url"])
        if job and given["action"] == "answer":
            s["jobs"].remove(job)
            keep = {k: job[k] for k in ("employer", "title", "url", "location", "pay", "score", "scout", "signed_in") if k in job}
            s["queue"].append({**keep, "drew_says": given["answers"], "added": now()})
            event(s, "Skull Knight", f"{job['employer']}, {job['title']}: Drew answered, so it goes first")
        elif job and given["action"] == "applied":
            job.update(result="applied", note="Drew applied himself")
            if job.get("scout"):
                score_outcome(job, "applied")
            event(s, "Skull Knight", f"{job['employer']}, {job['title']}: Drew applied himself")
        elif job:
            job.update(result="skipped", note="Drew skipped it")
            event(s, "Skull Knight", f"{job['employer']}, {job['title']}: Drew skipped it")
        save(s)
        f.unlink()                                           # only once it is safely in state.json


# ---------- the allowance ----------

def spent(s, since):
    """Estimated dollars used since a moment."""
    return sum(x["usd"] for x in s["spend"] if dt.datetime.fromisoformat(x["at"]) >= since)


def week_start():
    """When the plan's current week began."""
    age = dt.datetime.now(dt.timezone.utc) - RESET
    return RESET + dt.timedelta(days=7 * (age.days // 7))


# Pacing, four ways:
#   0. The real number. Once an hour `meter` asks Claude how much of the plan is used, by everyone. Near the end
#                   of the week's plan, or of the five-hour limit, the crew stops so Drew can keep working.
#   1. Even days.   Today's share is what is left of the week's allowance, spread over the days left.
#   2. Applications first.  Scouts only go out when what is left today still covers the applications waiting.
#   3. Give way.    If Claude says the plan's limit is reached, everyone rests until it resets, and the crew's
#                   allowance is halved for the rest of that plan week, because Drew needs the plan himself.

FULL = {"week": 0.90, "five": 0.85}                          # the crew stops here and leaves the rest to Drew


def read_meter(text):
    """The plan's real use from one Claude answer in stream-json form: {"week", "five", "week_resets", "five_resets"}, or None."""
    for line in text.splitlines():
        try:
            info = json.loads(line)
            if info.get("type") == "rate_limit_event":
                both = info["rate_limit_info"]["unifiedWindows"]
                return {name + end: float(both[key][field]) for name, key in (("week", "seven_day"), ("five", "five_hour"))
                        for end, field in (("", "utilization"), ("_resets", "resetsAt"))}
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
    return None


def meter(s):
    """Ask Claude how much of Drew's plan is used. One word to the smallest model: a thousandth of a dollar.

    Claude Code reports the figures beside every answer. Keeps a week of readings, so the page can work out how
    much Drew uses himself. A failure changes nothing: the old reading simply goes stale and stops counting.
    """
    if not TOKEN.exists():
        return
    try:
        run = subprocess.run([CLAUDE, "-p", "Reply with only: ok", "--model", "haiku", "--output-format", "stream-json", "--verbose",
                              "--strict-mcp-config", "--setting-sources", "", "--tools", ""], cwd=WORK, text=True, capture_output=True, timeout=60,
                             stdin=subprocess.DEVNULL, env=dict(os.environ, CLAUDE_CODE_OAUTH_TOKEN=TOKEN.read_text().strip()))
    except (OSError, subprocess.SubprocessError):
        return
    got = read_meter(run.stdout)
    if got:
        s["plan"] = {"at": now(), **got}
        old = (dt.datetime.now().astimezone() - dt.timedelta(days=7)).isoformat()
        s["plan_log"] = [x for x in s.get("plan_log", []) if x["at"] > old] + [{"at": s["plan"]["at"], "week": got["week"]}]
        save(s)


def nearly_full(s):
    """"week" or "five" when Drew's plan is really almost used up, by a reading from the last three hours, else ""."""
    m, clock = s.get("plan") or {}, time.time()
    if not m or clock - dt.datetime.fromisoformat(m["at"]).timestamp() > 3 * 3600:
        return ""
    return next((k for k in ("week", "five") if m[k] >= FULL[k] and m[k + "_resets"] > clock), "")


def own_use(s):
    """What Drew uses himself, in % of the plan a day: the real rise minus the crew's part. None until a day has been watched."""
    log = s.get("plan_log", [])
    for i in range(len(log) - 1, 0, -1):                     # start after the last drop: the week started over there
        if log[i]["week"] < log[i - 1]["week"]:
            log = log[i:]
            break
    if len(log) < 2:
        return None
    a, b = (dt.datetime.fromisoformat(log[i]["at"]) for i in (0, -1))
    days = (b - a).total_seconds() / 86400
    if days < 1:
        return None
    crew = 100 * (spent(s, a) - spent(s, b)) / PLAN_USD
    return round(max(0, 100 * (log[-1]["week"] - log[0]["week"]) - crew) / days, 1)


def week_cap(s):
    """This week's allowance: the configured cap, or half of it once the plan's own limit was hit this week."""
    tight = s.get("tight") == week_start().isoformat()
    return CFG["weekly_cap_usd"] * (0.5 if tight else 1)


def day_cap(s):
    """Today's share: what was left of the week this morning, spread evenly over the days left. Never above daily_share."""
    cap, start = week_cap(s), week_start()
    clock = dt.datetime.now().astimezone()
    midnight = clock.replace(hour=0, minute=0, second=0, microsecond=0)
    left = cap - spent(s, start) + spent(s, max(midnight, start))
    days = max(1, math.ceil((start + dt.timedelta(days=7) - clock).total_seconds() / 86400))
    return max(0, min(cap * CFG["daily_share"], left / days))


def ease(s):
    """How much room there is today next to an ordinary day: 0.5 (tight) to 3 (plenty). Scouts go out more or less often with it."""
    return max(0.5, min(3, day_cap(s) / (CFG["weekly_cap_usd"] / 7)))


def paused(s):
    """The time until which everyone rests because the plan's own limit was reached, or "" when nobody has to."""
    until = s.get("pause", {}).get("until", "")
    return until if until > now() else ""


def limit_hit(text):
    """"session" or "weekly" when Claude's answer says the plan's limit is reached, else "". The wording is from Claude Code's docs."""
    m = re.search(r"hit your (session|weekly|usage)? ?limit", text or "", re.I)
    return ("weekly" if (m[1] or "").lower() == "weekly" else "session") if m else ""


def agy_bin():
    """Path to the Antigravity CLI binary if installed on this machine, else ""."""
    return AGY if Path(AGY).exists() else (shutil.which("agy") or "")


def agy_available():
    """True when the Antigravity CLI is installed and usable as a fallback or primary engine."""
    return bool(agy_bin())


def agy_paused(s):
    """The time until which Antigravity rests after hitting its own quota, or "" when it is free to run."""
    until = s.get("agy_pause", {}).get("until", "")
    return until if until > now() else ""


def agy_limit_hit(text):
    """True when Antigravity's error says its quota or rate limit is reached."""
    return bool(re.search(r"quota|rate limit|resource.?exhausted|limit reached|too many requests|\b429\b", text or "", re.I))


def typical_apply(s):
    """What an application has really cost lately: the average of the Skull Knight's last ten real runs."""
    runs = [x["usd"] for x in s["spend"] if x["who"] == "Skull Knight" and x["usd"] >= 0.3][-10:]
    return sum(runs) / len(runs) if runs else 3.0


def claude_room(s, need, who=""):
    """True when a Claude step costing up to `need` fits in the week's allowance and today's share.

    Everyone but Schierke leaves enough for one of her trips, so an employer's reply still gets
    recorded the same day when the scouts and the Skull Knight have used up the rest.
    Scouts also leave enough for the applications already waiting: applying is what the allowance is for.
    """
    use_dial()
    if paused(s) or nearly_full(s):
        return False
    if who != "Schierke":
        need += CFG["limits_usd"]["mail"]
    if who in leaderboard.SCOUTS or who == "Rickert":
        today = dt.date.today().isoformat()
        sent = sum(j["at"][:10] == today and j["result"] in ("applied", "unconfirmed") for j in s["jobs"])
        need += typical_apply(s) * min(len(ready(s)), max(0, CFG["max_applications_per_day"] - sent))
    midnight = dt.datetime.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
    return (spent(s, week_start()) + need <= week_cap(s)
            and spent(s, max(midnight, week_start())) + need <= day_cap(s))


def pick_engine(s, need, who=""):
    """Choose which AI engine should run this step, or "" when no configured provider can run."""
    use_dial()
    mode = CFG.get("engine", "auto")
    if mode == "claude":
        return "claude" if claude_room(s, need, who) else ""
    if mode == "antigravity":
        return "antigravity" if agy_available() and not agy_paused(s) else ""
    if mode in ("codex", "gemini", "openai", "ollama"):
        return mode if providers.detect_providers().get(mode, {}).get("ready") else ""
    if TOKEN.exists() and claude_room(s, need, who):
        return "claude"
    if agy_available() and not agy_paused(s):
        return "antigravity"
    detected = providers.detect_providers()
    for alt in ("codex", "gemini", "openai", "ollama"):
        if detected.get(alt, {}).get("ready"):
            return alt
    return ""


def room(s, need, who=""):
    """True when either Claude or Antigravity (per the active engine setting) is allowed to run this step."""
    return bool(pick_engine(s, need, who))


# ---------- running one agent ----------

def _agy_add_dirs(extra):
    """Extract --add-dir paths from Claude's `extra` args and format them as repeatable --add-dir flags for agy."""
    out, i = [], 0
    while i < len(extra):
        if extra[i] == "--add-dir":
            i += 1
            while i < len(extra) and not str(extra[i]).startswith("--"):
                out.extend(["--add-dir", str(extra[i])])
                i += 1
        else:
            i += 1
    return out


def _run_agy(s, who, prompt, model, minutes, extra):
    """Run one Antigravity CLI session and return (answer, problem).

    Why write large prompts to a file: agy takes -p on the command line rather than stdin, and Linux caps
    a single argv string at 128 KiB. Keeping prompts under 90 KiB inline avoids the limit safely.
    """
    binary = agy_bin()
    agy_model = CFG.get("agy_models", {}).get(model, "gemini-4-neon-medium")
    prompt_file = None
    if len(prompt.encode("utf-8")) > 90_000:
        prompt_file = WORK / "logs" / f"prompt-{os.getpid()}-{int(time.time())}.txt"
        prompt_file.write_text(prompt)
        prompt_arg = f"Read and follow every instruction in {prompt_file}. End your reply with the requested JSON object."
    else:
        prompt_arg = prompt
    cmd = [binary, "--model", agy_model, "--output-format", "json",
           "--dangerously-skip-permissions", "--disable-slash-commands",
           *_agy_add_dirs(extra), "-p", prompt_arg]
    answer, problem = None, ""
    try:
        run = subprocess.run(cmd, env=dict(os.environ), cwd=WORK, text=True, capture_output=True,
                             stdin=subprocess.DEVNULL, timeout=minutes * 60)
        raw = (run.stdout or "").strip()
        # agy sometimes prints status lines before the final JSON object; try full stdout first, then the last line.
        try:
            out = json.loads(raw)
        except json.JSONDecodeError:
            last_line = next((line for line in reversed(raw.splitlines()) if line.strip().startswith("{")), "")
            out = json.loads(last_line) if last_line else {"status": "ERROR", "response": raw or (run.stderr or "")}
        text = out.get("response") or out.get("result") or ""
        (WORK / "logs").mkdir(parents=True, exist_ok=True)
        (WORK / "logs" / f"{dt.datetime.now():%Y-%m-%d-%H%M%S}-{who.replace(' ', '-')}-agy.log").write_text(
            text + (f"\n[stderr] {run.stderr[-500:]}" if run.stderr else ""))
        answer = last_json(text)
        err_blob = f"{out.get('status', '')} {text} {run.stderr or ''}"
        if out.get("status") != "SUCCESS" and agy_limit_hit(err_blob):
            wait = dt.timedelta(hours=2)
            s["agy_pause"] = {"until": (dt.datetime.now().astimezone() + wait).isoformat(timespec="seconds"), "why": "quota"}
            answer, problem = None, "Antigravity quota limit reached"
            trouble(s, "agy_limit", f"Antigravity hit its quota limit, so it is resting until {s['agy_pause']['until'][11:16]}.")
        elif answer is None:
            problem = f"no result (agy {out.get('status', run.returncode)}): {(text or run.stderr or '')[-160:]}"
        else:
            fine(s, "agy_limit")
    except subprocess.TimeoutExpired:
        problem = f"stopped after {minutes} minutes (agy)"
    except (json.JSONDecodeError, OSError) as err:
        problem = f"could not run agy: {type(err).__name__}"
    finally:
        if prompt_file and prompt_file.exists():
            try:
                prompt_file.unlink()
            except OSError:
                pass
    return answer, problem


def agent(s, who, doing, prompt, model, limit, tools, minutes, extra=()):
    """Run one AI session (Claude or Antigravity per engine setting) and return the JSON it ends with, or None.

    In "auto" mode, Claude runs first while it has allowance; if Claude is paused, nearly full, out of
    allowance, or hits a limit mid-run, Antigravity takes over automatically with $0 counted against
    Claude's dollar ruler. `limit` is a hard dollar limit enforced by Claude Code itself.
    """
    eng = pick_engine(s, limit, who)
    if not eng:
        s["agents"][who].update(status="resting", doing="allowance used up")
        save(s)
        return None
    s["agents"][who].update(status="working", doing=doing, since=now())
    save(s)
    cost, answer, problem, began = (limit if eng == "claude" else 0.0), None, "", time.time()
    if eng == "claude":
        env = dict(os.environ, CLAUDE_CODE_OAUTH_TOKEN=TOKEN.read_text().strip(),
                   MCP_TIMEOUT="120000", MCP_TOOL_TIMEOUT="120000")      # TickTick can take 10+ s per reply
        cmd = [CLAUDE, "-p", "--model", model, "--output-format", "json", "--max-budget-usd", str(limit),
               "--permission-mode", "dontAsk", "--allowedTools", ",".join(tools), *extra]
        fallback = False
        try:
            run = subprocess.run(cmd, input=prompt, env=env, cwd=WORK, text=True, capture_output=True,
                                 timeout=minutes * 60)
            out = json.loads(run.stdout)
            out = out[-1] if isinstance(out, list) else out
            cost = out.get("total_cost_usd", limit)
            text = out.get("result") or ""
            (WORK / "logs" / f"{dt.datetime.now():%Y-%m-%d-%H%M%S}-{who.replace(' ', '-')}.log").write_text(
                text + "".join(f"\n[refused] {x.get('tool_name')}: {json.dumps(x.get('tool_input'))[:200]}" for x in out.get("permission_denials") or []))
            answer = last_json(text)
            kind = limit_hit(text) if out.get("is_error") else ""
            if kind:
                # Drew's plan is used up for now. Rest until it has had time to reset (a session limit lasts at most
                # five hours; the weekly one is tried again tomorrow), and take half as much for the rest of this plan week.
                wait = dt.timedelta(hours=2) if kind == "session" else dt.timedelta(hours=14)
                s["pause"] = {"until": (dt.datetime.now().astimezone() + wait).isoformat(timespec="seconds"), "why": kind}
                s["tight"] = week_start().isoformat()
                answer, problem = None, f"Claude plan's {kind} limit reached"
                if CFG.get("engine") == "auto" and agy_available() and not agy_paused(s):
                    fallback = True
                else:
                    trouble(s, "limit", f"your Claude plan hit its {kind} limit, so the crew is resting until {s['pause']['until'][11:16]} and "
                                        "takes half its allowance for the rest of this plan week. It starts again by itself.")
            elif answer is None:
                problem = f"no result ({out.get('subtype')}): {text[-160:]}"
        except subprocess.TimeoutExpired:
            problem = f"stopped after {minutes} minutes"
        except (json.JSONDecodeError, OSError) as err:
            problem = f"could not run: {type(err).__name__}"
            if time.time() - began < 90:
                cost = min(limit, 0.1)
        if fallback:
            # Hand the same turn straight to Antigravity so the round keeps moving when Claude runs out.
            event(s, who, "Claude hit its limit; switching to Antigravity")
            eng = "antigravity"
            answer, problem = _run_agy(s, who, prompt, model, minutes, extra)
    elif eng == "antigravity":
        answer, problem = _run_agy(s, who, prompt, model, minutes, extra)
    else:
        answer, raw_text, problem = providers.run_provider(eng, prompt, model, CFG, minutes)
        (WORK / "logs").mkdir(parents=True, exist_ok=True)
        (WORK / "logs" / f"{dt.datetime.now():%Y-%m-%d-%H%M%S}-{who.replace(' ', '-')}-{eng}.log").write_text(raw_text or problem)
    s["ran"] = {"who": who, "engine": eng, "problem": problem, "seconds": int(time.time() - began), "usd": round(cost, 3)}
    if problem.startswith("could not run:"):
        trouble(s, "start", f"{who} could not start a Claude session. The sign-in may have ended: run signin.sh again on the Fedora PC.")
    elif not problem:
        fine(s, "start")
        if eng == "claude":
            fine(s, "limit")
    s["spend"].append({"at": now(), "who": who, "usd": round(cost, 3), "engine": eng})
    s["agents"][who].update(status="idle", doing="", last=now())
    if problem:
        s["agents"][who]["result"] = problem
        event(s, who, problem)
    save(s)
    return answer


def last_json(text):
    """The last JSON object in a reply, or None."""
    for block in reversed(re.findall(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S) or re.findall(r"\{.*\}", text, re.S)):
        try:
            return json.loads(block)
        except json.JSONDecodeError:
            continue
    return None


# ---------- 1. the free watcher ----------

def same_company(name, known):
    """Whether this is a longer name for a company Rickert already reads, like "Fontainebleau Las Vegas" for "Fontainebleau".

    Only names of two words or eight letters count, so a short name can't swallow a stranger.
    """
    return any(name.lower().startswith(n.lower() + " ") for n, f in known.items() if (f.get("feed") or f.get("via")) and (" " in n or len(n) >= 8))


def companies(s):
    """What is known about each company on the list: {name: {site, feed, tried}}. This PC's findings win over the shipped ones."""
    shipped = LEADS_DIR / "found_feeds.json"
    out = json.loads(shipped.read_text()) if shipped.exists() else {}
    for name, facts in s.setdefault("companies", {}).items():
        # A route added by hand still counts when this PC looked earlier and found nothing.
        out[name] = {**out.get(name, {}), **{k: v for k, v in facts.items() if v or k != "feed"}}
    return {n: f for n, f in out.items() if f.get("feed") or f.get("via") or not same_company(n, out)}


def unread(known, crit):
    """Companies nobody can read yet. Teams on TeamWork Online are left out: Rickert searches that board for all of them."""
    return sorted(n for n, f in known.items() if not f.get("feed") and not f.get("via") and not job_leads.blocked(n, crit))


def add_found(crit, known):
    """Put every route found by research into the list of feeds to read."""
    for facts in known.values():
        if facts.get("feed"):
            section, entry = facts["feed"][:2]
            if entry not in crit["sources"].setdefault(section, []):
                crit["sources"][section].append(entry)


def research(s, crit, limit=6):
    """Find out how to read a few more companies' jobs. Free: plain page reading, then a browser if needed.

    New names first, then failures older than two weeks, then working ones older than a month (sites change).
    """
    known, today = companies(s), dt.date.today()
    listed = [line.strip().split("|") for line in (LEADS_DIR / "companies.txt").read_text().splitlines() if "|" in line]
    listed += [[name, site] for name, site in s.setdefault("met", {}).items() if not same_company(name, known)]
    age = lambda name: (today - dt.date.fromisoformat(known[name]["tried"])).days if name in known else 999
    turn = [c for c in listed if not job_leads.blocked(c[0], crit) and not known.get(c[0], {}).get("via")
            # A company listed by its hiring system only needs that system to answer, so it is tried daily (iCIMS was down when these were added).
            and age(c[0]) >= (30 if known.get(c[0], {}).get("feed") else 1 if find_feeds.fingerprints(f"https://{c[1]}/") else 14)]
    turn = sorted(turn, key=lambda c: -age(c[0]))[:limit]
    with ThreadPoolExecutor(3) as pool:
        for got in pool.map(lambda c: find_feeds.prove(find_feeds.find(*c[:2]), crit), turn):
            old = known.get(got["name"], {})
            s["companies"][got["name"]] = {"site": got["site"], "feed": got.get("feed") or old.get("feed"), "tried": today.isoformat()}
            if got.get("feed") and not old.get("feed"):
                event(s, "Rickert", f"found {got['name']}'s job page: {got['feed'][2]} jobs listed")


def just_read(read_at, clock, everything=False):
    """Feeds read too recently to read again, so an extra round started by hand doesn't repeat the last one.

    A round that reads `everything` ignores the hourly turns, so there each feed's full pause counts: 4 hours, or most of a day.
    """
    wait = {1: 50, 4: 235 if everything else 180, 24: 20 * 60 if everything else 12 * 60}
    late = lambda name: (clock - dt.timedelta(minutes=wait[job_leads.hours_apart(name)])).isoformat()
    return {name for name, at in read_at.items() if at > late(name)}


def lately(s, days=AGAIN):
    """Jobs handled in the last `days` days. After that the same title at the same employer counts as a new job."""
    since = (dt.date.today() - dt.timedelta(days=days)).isoformat()
    return [j for j in s["jobs"] if j["at"][:10] > since]


def canon_url(url):
    """Normalizes a job URL for duplicate checks (strips query string, fragment, trailing slash and case)."""
    return str(url or "").split("#", 1)[0].split("?", 1)[0].rstrip("/").lower()


def already_applied(s, job, rows=None):
    """Returns a short reason if this job was already applied to (by URL or employer+title), else empty string.

    Checks both local `s['jobs']` history (all time) and the tracker cache (`known.md`) so a posting can never be
    applied to twice — even before the tracker syncs or if the employer tweaks the title on the same URL.
    """
    key = name_key(job.get("employer", ""), job.get("title", ""))
    url = canon_url(job.get("url", ""))
    for j in s.get("jobs", []):
        if j.get("result") not in ("applied", "unconfirmed", "duplicate"):
            continue
        if (url and canon_url(j.get("url", "")) == url) or name_key(j.get("employer", ""), j.get("title", "")) == key:
            return f"already {j['result']} locally"
    if rows is None:
        rows = learn.tracker(WORK / "known.md")
    if any(stage in ("Applied", "Interviewing", "Closed") and name_key(e, t) == key for e, t, stage in rows):
        return "already in the tracker"
    return ""


def watch(s, everything=False):
    """Look for new postings and emails without any AI, and file them for the right agent. `everything`: all feeds, not just this hour's."""
    s["last"]["watch"], s["watching"] = now(), True
    save(s)
    crit = json.loads((LEADS_DIR / "criteria.json").read_text())
    for kind, slug in s["boards"]:                           # employers discovered along the way
        if slug not in crit["sources"].setdefault(kind, []):
            crit["sources"][kind].append(slug)
    try:
        research(s, crit)
    except Exception as err:                                 # research must never stop the hourly check
        event(s, "Rickert", f"company research failed: {str(err)[:120]}")
    add_found(crit, companies(s))
    rows = learn.tracker(WORK / "known.md")
    plain = json.loads(json.dumps(crit))                     # Drew's own filter, before any wording being tried
    learn.faded(s)
    phrases = learn.new_titles(s, plain, job_leads.any_match)
    learn.widen(crit, phrases)
    down, ran, clock = [], [], dt.datetime.now().astimezone()
    try:
        job_leads.OPENED = job_leads.fresh_opened(json.loads(OPENED.read_text()))
    except (OSError, ValueError):
        job_leads.OPENED = {}                                # first time, or a damaged file: the postings are simply opened again
    read_at = s.setdefault("read_at", {})
    found, _, feeds = job_leads.collect(crit, down.append, clock.hour, learn.resting(s, clock) | just_read(read_at, clock, everything), ran, everything)
    read_at.update({name: clock.isoformat() for name in ran})
    s["read_at"] = {n: at for n, at in read_at.items() if at > (clock - dt.timedelta(days=7)).isoformat()}
    OPENED.write_text(json.dumps(job_leads.OPENED))
    failed = {n: why for n, _, why in (x.removeprefix("feed failed: ").partition(": ") for x in down)}
    s["near"] = learn.near_misses(found, plain, job_leads.any_match)
    for name in learn.rest(s, ran, failed, clock):
        look_again(s, name)
    today, batch, limit, tries, words = dt.date.today(), [], crit["limits"]["max_age_days"], 0, texts()
    known = {name_key(j["employer"], j["title"]) for j in lately(s)}
    # Jobs already waiting are held to today's filter as well, now that their feed has been read again.
    unfit = {i["url"] for i in found if job_leads.classify(i, crit)[0] is None}
    s["leads"][PILE] = [x for x in s["leads"].get(PILE, []) if learn.link(x) not in unfit and job_leads.classify(as_item(x, words), crit)[0]]
    known |= set(learn.passed_lately(s))
    seen = s["seen"].setdefault("feeds", {})
    for item in found:
        lane, zone, flags = job_leads.classify(item, crit)
        if lane is None or item["id"] in seen or name_key(item["company"], item["title"]) in known:
            continue
        trying = job_leads.classify(item, plain)[0] is None  # only let in by a wording he is trying out
        if trying and tries >= learn.NEW_PER_ROUND:
            continue                                         # the rest wait for the next round
        tries += trying
        seen[item["id"]] = today.isoformat()
        try:
            if (today - dt.date.fromisoformat(item["posted"])).days > limit:
                continue
        except ValueError:
            pass                                             # no date in the feed: the scout checks it
        # The feed already has the posting's text, so keep it: the scout can judge the job without opening a page.
        if item.get("text"):
            words[item["url"]] = re.sub(r"\s+", " ", item["text"])[:3500]
        # Best first, since a scout takes 12 at a time: home area, then remote, then a move; pay shown; newest.
        rank = ({"local": 0, "remote": 1}.get(zone, 2), flags[0] == "pay?", -int((item["posted"] or "0").replace("-", "") or 0))
        batch.append((rank, f"{item['company']} | {item['title'].replace(' | ', ' - ')} | {item['location'][:60].replace(' | ', ', ')} | {' '.join(flags)} | "
            f"posted {item['posted'] or '?'} | {item['url']}" + " | a new kind of title, give it a fair look" * trying))
    for _, text in sorted(batch):                            # one pile for everyone: deal() shares it out evenly
        s["leads"].setdefault(PILE, []).append(text)
    fresh = len(batch)
    try:
        study(s, plain, rows, phrases)
    except Exception as err:                                 # learning is a bonus: it must never stop the hourly check
        event(s, "Rickert", f"couldn't study the results this time: {str(err)[:120]}")
    mail = {}
    for kind, days in (("alerts", 3), ("replies", 3)):
        old = s["seen"].setdefault(kind, {})
        got, problems = job_mail.unseen(kind, days, old)
        down += [f"email {p}" for p in problems]
        for mid, head, text in got:
            old[mid] = today.isoformat()
            s["leads"].setdefault("Puck" if kind == "alerts" else "Schierke", []).append(f"--- {head}\n{text}")
        mail[kind] = len(got)
    # One failed round is a blip. Three in a row means the mail sign-in has ended.
    s["mail_fails"] = s.get("mail_fails", 0) + 1 if any(p.startswith("email") for p in down) else 0
    if s["mail_fails"] >= 3:
        trouble(s, "email", "the email reader has failed three rounds in a row. Sign in again under Settings > Online Accounts on the Fedora PC.")
    elif not s["mail_fails"]:
        fine(s, "email")
    # Keep posting texts and "shown but not judged" counts only for jobs that are still waiting.
    still = {learn.link(x) for lines in s["leads"].values() for x in lines if learn.fields(x)}
    TEXTS.write_text(json.dumps({u: t for u, t in words.items() if u in still}))
    s["shown"] = {u: n for u, n in s.get("shown", {}).items() if u in still}
    cutoff = (today - dt.timedelta(days=120)).isoformat()    # forget very old ids
    s["seen"] = {k: {i: d for i, d in v.items() if d >= cutoff} for k, v in s["seen"].items()}
    s["watching"] = False
    s["watch"] = {"feeds": feeds, "postings": len(found), "down": down, "boards": len(s["boards"])}
    # Two days of rounds, for the chart on the status page.
    s["rounds"] = (s.get("rounds", []) + [{"at": s["last"]["watch"], "new": fresh}])[-48:]
    if fresh or any(mail.values()) or down:
        event(s, "Rickert", f"{fresh} new job{'s' * (fresh != 1)}, {mail['alerts']} new alert emails, "
              f"{mail['replies']} employer emails" + (f". Not answering: {'; '.join(down)[:200]}" if down else ""))
    save(s)


def as_item(line, words):
    """A waiting line turned back into the shape the filter reads, so jobs already in the pile can be checked again."""
    employer, title, place, flags, posted = learn.fields(line)
    pay = re.search(r"\$(\d+)k-(\d+)k", flags)
    return job_leads.lead("pile", learn.link(line), employer, title, place, learn.link(line), words.get(learn.link(line), ""), posted,
                          (int(pay[1]) * 1000, int(pay[2]) * 1000) if pay else None)


def study(s, crit, rows, phrases):
    """Rickert goes over the results so far, then puts the waiting jobs in the order they deserve."""
    fits = lambda title: any(job_leads.any_match(l["title_any"], title.lower()) and not job_leads.any_match(l["title_none"], title.lower())
                             for l in crit["lanes"].values())
    # When the filter is tightened, jobs already waiting are held to it too. Wordings on trial keep their place.
    for who, lines in s["leads"].items():
        if lines and all(map(learn.fields, lines)):
            s["leads"][who] = [x for x in lines if fits(learn.fields(x)[1]) or "a new kind of title" in x]
    more = learn.tracker_more(WORK / "known.md")
    kept = learn.remember(ANSWERS, rows, more)
    facts = learn.evidence(s, *(lambda r, m: (r, fits, m))(*learn.history(rows, more, kept)))
    known = learn.spare_home(learn.opinions(facts), crit, job_leads.any_match)
    known = {t: v for t, v in known.items() if t not in s.get("tuned", {}).get("ignore", {})}
    learn.sort_waiting(s, known, rows, crit["locations"]["local"], crit["limits"]["max_age_days"], more)
    old, new = s.get("learned", {}), learn.summary(s, known, phrases, facts)
    new["answered"] = [dict(zip(("how", "employer", "title", "place"), x.split(" | "))) for x in learn.answered(kept)]
    s["learned"] = new
    s["weights"] = {t: v[0] for t, v in known.items() if abs(v[0]) >= 0.05}   # for the order of the application line
    name = lambda part, src: [x["what"] for x in src.get(part, [])]
    fresh = {part: [x for x in name(part, new) if x not in name(part, old)] for part in ("up", "down", "trying")}
    if any(fresh.values()) and s["last"].get("lesson", "")[:10] != dt.date.today().isoformat():   # one line a day at most
        s["last"]["lesson"] = now()
        event(s, "Rickert", "learned: " + "; ".join(f"{label} {', '.join(fresh[p][:3])}" for p, label in
                                                   (("up", "look first for"), ("down", "leave for last"), ("trying", "try out")) if fresh[p]))


def tune(s, force=False):
    """A Claude model reviews what Rickert has learned and nudges him. It has no tools; learn.take_advice sets the limits.

    Runs only when there are enough new results to be worth reading, and at most a few times a day.
    """
    today = dt.date.today().isoformat()
    past = [x for x in s.setdefault("tuned", {}).get("runs", []) if x[:10] == today]
    since = s["tuned"].get("at", "")
    fresh = [x for x in s.get("lessons", []) if x["at"] > since]
    if not force and (len(fresh) < CFG["tune_after_results"] or len(past) >= CFG["tunes_per_day"]):
        return
    crit = json.loads((LEADS_DIR / "criteria.json").read_text())
    waiting = [x for lines in s["leads"].values() if lines and all(map(learn.fields, lines)) for x in lines][:90]
    says, l = lambda items: ", ".join(f"{x['what']} {x['good']}/{x.get('of', x['good'] + x.get('passed', 0))}" for x in items) or "nothing yet", s.get("learned", {})
    prompt = (HERE / "tune.md").read_text().format(
        rules=(WORK / "rules.md").read_text() if (WORK / "rules.md").exists() else "(missing: change nothing)",
        learned=f"Goes first: {says(l.get('up', []))}\nGoes last: {says(l.get('down', []))}\nTrying out: {says(l.get('trying', []))}",
        lessons="\n".join(f"{x['verdict']} | {x['employer']} | {x['title']} | {x['place']}" for x in fresh[-120:]) or "(none)",
        waiting="\n".join(f"{i}. {' | '.join(x.split(' | ')[:4])}" for i, x in enumerate(waiting, 1)) or "(none)",
        answered="\n".join(learn.answered(learn.remember(ANSWERS, [], {}))) or "(none yet)",
        near="\n".join(s.get("near", [])) or "(none)")
    s["agents"].setdefault("Rickert", {"status": "idle", "doing": "", "since": "", "last": "", "result": ""})
    got = agent(s, "Rickert", "getting a tune-up", prompt, CFG["tune_model"], CFG["limits_usd"]["tune"], [], 10,
                ["--tools", "", "--strict-mcp-config", "--setting-sources", ""])
    if s["agents"]["Rickert"]["status"] == "resting":
        return
    s["tuned"]["runs"] = past + [now()]                      # even after a failure, so it can't loop
    if got is None:
        return save(s)
    done = learn.take_advice(s, got, waiting, crit, job_leads.any_match)
    # What really changed is counted here; the model's own sentence is only its opinion.
    labels = {"try": "new titles to try", "stop": "titles dropped", "ignore": "unfair marks cleared", "first": "jobs moved up", "last": "jobs moved back"}
    did = ", ".join(f"{n} {labels[k]}" for k, n in done.items() if n) or "nothing to change"
    say = str(got.get("say") or "")
    s["tuned"].update(at=now(), did=did, say=say if len(say) <= 300 else say[:300].rsplit(" ", 1)[0] + "...")
    study(s, crit, learn.tracker(WORK / "known.md"), learn.new_titles(s, crit, job_leads.any_match))
    event(s, "Rickert", f"had a tune-up: {did}. {s['tuned']['say']}")


def look_again(s, feed):
    """A company's job feed has failed for days, so put the company back in line to be researched."""
    for name, facts in companies(s).items():
        if facts.get("feed"):
            section, entry = facts["feed"][:2]
            called = f"{section}/{entry}" if isinstance(entry, str) else {"workday": f"workday/{entry.get('tenant')}", "sitemaps": f"site/{entry.get('name')}",
                                                                         "small_boards": f"{entry.get('kind')}/{entry.get('slug')}"}.get(section)
            if called == feed:
                s["companies"][name] = dict(facts, tried="2026-01-01")


name_key = learn.key                                         # the same plain form everywhere


def learn_board(s, url):
    """Remember an employer's public job board, so the free watcher covers it from now on."""
    for kind, pattern in (("greenhouse", r"greenhouse\.io/(?:v1/boards/)?([\w-]+)/jobs"),
                          ("lever", r"jobs\.lever\.co/([\w-]+)/"), ("ashby", r"jobs\.ashbyhq\.com/([\w.-]+)/")):
        m = re.search(pattern, url)
        if m and [kind, m[1].lower()] not in s["boards"]:
            s["boards"].append([kind, m[1].lower()])


def meet_company(s, employer, url):
    """An employer a scout found a job at joins the list, so Rickert works out how to watch it."""
    host = re.sub(r"^https?://(www\.)?", "", url).split("/")[0].lower()
    if employer and host and not find_feeds.fingerprints(url) and employer not in (known := companies(s)) and not same_company(employer, known):
        s.setdefault("met", {})[employer] = host


# ---------- 2. Schierke: records ----------

NOTION, TICK = "mcp__job-notion__notion-", "mcp__job-ticktick__"


def records(s):
    """Employer emails into the tracker, and once a day a fresh copy of the rules for the scouts."""
    letters, daily = s["leads"].get("Schierke", [])[:15], s["last"].get("rules", "")[:10] != dt.date.today().isoformat()
    if not letters and not daily:
        return
    tasks = []
    if daily:
        tasks.append(f"""## Daily copy for the scouts
- Write {WORK}/rules.md: the "Search rules" and "Scoring" sections of Rules & Facts, complete but as short plain lines. Leave out Drew's quotes and dates. Never include his name, contact details, work history or form answers.
- Write {WORK}/known.md: every tracker job added or changed in the last 60 days, one per line, as `employer | title | stage | applied YYYY-MM-DD | response WORD | place CITY, ST` (place "remote" for a remote job). Leave out `| applied ...` for a job never applied to. WORD is exactly one of: none, rejected, interview, reply (a person wrote back, no interview yet).
- Read the TickTick task. Where Drew wrote an answer, add it to {WORK}/learned-answers.md.""")
    if letters:
        tasks.append("## New emails\nUpdate the tracker for receipts, rejections and interviews. Put interview requests, "
                     "employer questions and deadlines at the top of the TickTick task, with their dates. Ignore anything "
                     f"that is not about a job application. Then give each changed job its new stage in {WORK}/known.md "
                     "(add a line if it has none; keep the `| applied ... | response ... | place ...` ending and update the response), so the status page matches the tracker.\n\n" + "\n\n".join(letters))
    tools = ["ToolSearch", "Read", f"Edit(/{WORK}/**)", f"Write(/{WORK}/**)"]
    tools += [NOTION + t for t in ("fetch", "search", "query-data-sources", "update-page")]
    tools += [TICK + t for t in ("get_project_with_undone_tasks", "search_task", "get_task_by_id", "create_task", "update_task")]
    got = agent(s, "Schierke", "sorting employer emails" if letters else "refreshing the rules",
                (HERE / "mail.md").read_text().format(tasks="\n\n".join(tasks)),
                CFG["scout_model"], CFG["limits_usd"]["mail"], tools, 15)
    if got is None:
        return                                               # nothing is lost: she tries again next hour
    if letters:
        s["leads"]["Schierke"] = s["leads"]["Schierke"][len(letters):]
    if daily and (WORK / "rules.md").exists():
        s["last"]["rules"] = now()
    for u in got.get("updates", []):
        s["agents"]["Schierke"]["result"] = f"{u.get('employer')}: {u.get('result')}"
        event(s, "Schierke", " · ".join(x for x in (u.get("employer"), u.get("title"), u.get("result"), u.get("date"), u.get("note")) if x))
        s["replies"] = ([dict(u, at=now())] + s["replies"])[:60]
        for j in s["jobs"]:
            if j["employer"].lower() == str(u.get("employer", "")).lower():
                j["reply"] = u.get("result")
                if u.get("result") in ("interview", "offer"):
                    j[u["result"]] = u.get("date") or now()[:10]
                    score_outcome(j, u["result"])
    save(s)


def score_outcome(job, result):
    """Pass a result to the scorekeeper; it refuses repeats, which is fine."""
    try:
        leaderboard.outcome(job["url"], result)
    except SystemExit as why:
        print("scorekeeper:", why)


def credit_ready(s):
    """Pay the scouts for jobs that are ready to send and only wait for Drew. Each job is looked at once."""
    for j in s["jobs"]:
        if j["result"] == "blocked" and not j.get("credited"):
            j["credited"] = True
            leaderboard.ready(j["url"], j["at"][:10])


# ---------- 3. the scouts ----------

SEARCHES = {
    "Casca": "Search the web for new openings in Atlanta and fully remote US roles.",
    "Guts": "Search the web for new openings in the cities Drew would move to.",
    "Griffith": "Look up employers Drew would like to work for that the lookout can't read by himself.",
    "Isidro": "Find small employers that post jobs only on their own site, and see who is hiring.",
}
# Isidro's days (Drew, 2026-12-24). Rickert reads the big boards for free, so Isidro looks where no board reaches.
STUDIOS = ("video production companies", "creative, advertising and social media agencies", "post-production houses and edit studios", "photo, event and live production companies")
BOARDS_DAY = ("Search HiringCafe, production boards (Mandy, ProductionHUB, Staff Me Up, EntertainmentCareers) and creative staffing agencies "
              "(Creative Circle, Aquent, 24 Seven, Robert Half, Kimble Group at https://kimblegroup.com/jobs?q=video+producer&l=Atlanta%2C+GA). "
              # Kimble joined at Drew's request (2026-12-28). It re-lists other companies' jobs, hence the extra step.
              "Kimble Group lists other companies' jobs: take the employer and title from it, then open the job on the employer's own site.")


def small_hunt(areas, day):
    """Isidro's task for a day. Mondays: staffing agencies and production boards, which Drew's rules still want searched.
    Other days: one kind of small employer in Atlanta and a third of the other cities.

    `areas` is [(city, (lowest pay, ...))]. Three thirds and four kinds share no factor, so the same pair comes
    back only after 12 days, and he doesn't repeat a search he just did.
    """
    if day.weekday() == 0:
        return BOARDS_DAY
    n = day.toordinal()
    cities = "; ".join(f"{name} (at least ${pay[0]:,})" for name, pay in areas[(n + 1) % 3::3])       # one step off Guts, so they never share cities
    return (f"{SEARCHES['Isidro']} Today: {STUDIOS[n % 4]} in Atlanta; {cities}. Search for lists of them in each city, then open the careers page "
            "of the ones that look established. A place that takes applications only by email still counts: say so in \"why\". "
            "Skip freelance rosters and gig calls. In your notes, name the places worth looking at again.")


def search_hour(who, day=None):
    """The hour this searching scout goes out today. The slots swap round daily, so nobody always searches first."""
    names, hours = list(CFG["search_hour"]), sorted(CFG["search_hour"].values())
    day = dt.date.today().toordinal() if day is None else day
    return hours[(names.index(who) + day) % len(names)]


def turns(when=None):
    """The scouts in this round's order. The start moves on one place every round, because the first scout to
    bring a job keeps the credit, and going first must not belong to anyone."""
    names = list(leaderboard.SCOUTS)
    when = dt.datetime.now() if when is None else when
    start = (when.toordinal() * 24 + when.hour) % len(names)
    return names[start:] + names[:start]


def due(s, who, everything=False):
    """True when this scout has something to do now. `everything` sends a searching scout before his hour, but still once a day.

    When the apply queue is empty (`not ready(s)`), searching scouts may take a second fresh-angle sweep 6+ hours
    after their first run of the day so the Skull Knight doesn't sit idle all afternoon.
    """
    last = s["last"].get(who, "")
    if who in SEARCHES:
        ran_today = last[:10] == dt.date.today().isoformat()
        if not ran_today:
            return everything or dt.datetime.now().hour >= search_hour(who)
        if not ready(s) and last:
            return dt.datetime.now().astimezone() - dt.datetime.fromisoformat(last) >= dt.timedelta(hours=6)
        return False
    if not s["leads"].get(who):
        return False
    # Further apart when the allowance is tight, closer together when there is plenty left for the week.
    gap = dt.timedelta(hours=CFG["min_hours_between_mail_scouts"] / ease(s))
    return not last or dt.datetime.now().astimezone() - dt.datetime.fromisoformat(last) >= gap


def many(n, what):
    """"1 crown", "2 crowns"."""
    return f"{n} {what}{'s' * (n != 1)}"


def clear_dead(s):
    """Open the waiting links just before a deal and throw out jobs that have closed. Free: plain page reads, no AI."""
    waiting = [x for x in cards(s)[:60] if learn.fields(x)]
    with ThreadPoolExecutor(6) as pool:                      # few at a time, so no site is hammered
        dead = {x for x, closed in zip(waiting, pool.map(lambda x: job_leads.gone(learn.link(x)), waiting)) if closed}
    if dead:
        s["leads"][PILE] = [x for x in s["leads"][PILE] if x not in dead]
        event(s, "Rickert", f"threw out {many(len(dead), 'closed job')} before the deal: " + ", ".join(sorted({learn.fields(x)[0] for x in dead}))[:150])


def cards(s):
    """The part of the pile worth dealing, best first: one job per employer, and none where an application is already in.

    A job some scout already turned down this month is left out too, whichever site it came from this time.
    So is an employer Drew has ruled out: a new ban must also reach leads that were already waiting.

    Any other card would earn its scout nothing, because only one application a month goes to each employer.
    """
    known = WORK / "known.md"
    crit = json.loads((LEADS_DIR / "criteria.json").read_text())
    firms, out, passed = learn.busy_firms(s, learn.tracker(known), learn.tracker_more(known)), [], learn.passed_lately(s)
    for x in s["leads"].get(PILE, []):
        name, title = learn.fields(x)[:2]
        if name_key(name, title) not in passed and not learn.is_busy(name, firms) and not job_leads.blocked(name, crit):
            firms.append(name)
            out.append(x)
    return out


def hand(s):
    """How many leads each scout would be dealt right now: 0 when it isn't time or there are too few to share.

    A deal runs as soon as there are 2 leads each (10 total) so fresh jobs don't sit idle. After 3 hours 1 each is enough.
    """
    each, last = min(12, len(cards(s)) // len(leaderboard.SCOUTS)), s["last"].get("deal", "")
    waited = dt.datetime.now().astimezone() - dt.datetime.fromisoformat(last) if last else dt.timedelta(days=1)
    if waited < dt.timedelta(hours=CFG["min_hours_between_mail_scouts"] / ease(s)):
        return 0
    return each if each >= 2 or waited >= dt.timedelta(hours=3) else 0


def split(lines, names, each):
    """Deal leads like cards: {scout: his leads}. Everyone gets `each` of them and the same mix of strong and weak.

    The pile is already best first. The order turns round after every card (1 2 3 4 5, 5 4 3 2 1), so nobody always
    gets the better one of a set.
    """
    lines, hands = learn.pick(lines, each * len(names), each * len(names) // 6), {n: [] for n in names}
    for i in range(each):
        row = lines[i * len(names):(i + 1) * len(names)]
        for name, x in zip(names if i % 2 == 0 else names[::-1], row):
            hands[name].append(x)
    return hands


def deal(s):
    """The race: hand all five scouts an equal share of the pile and send them out, one after another."""
    if hand(s):
        clear_dead(s)
    each = hand(s)                                           # counted again: closed jobs may have left
    # Only start when the allowance covers all five, so nobody misses a deal the others got.
    if not each or not room(s, CFG["limits_usd"]["scout"] * len(leaderboard.SCOUTS), "Puck"):
        return
    hands = split(cards(s), turns(), each)
    s["last"]["deal"] = now()
    for who, leads in hands.items():
        if leads:
            scout(s, who, leads)


def scout(s, who, dealt=None):
    """Send one scout out, then queue what it brings back for the Skull Knight.

    With `dealt` it is a race trip: he checks exactly those leads from the shared pile and nothing else.
    Without, he hunts on his own turf, which counts for his career but not for the race.
    """
    table, race = leaderboard.standings(), dealt is not None
    pile = PILE if race else who
    # Every scout gets the same allowance (Drew, 2026-12-23: the contest must be fair to all of them).
    # The leader used to get half as much again and last place less, which let an early lead feed itself.
    limit = CFG["limits_usd"]["scout"]
    leads = dealt if race else learn.pick(s["leads"].get(who, []))
    check = "Check these new leads. Find each promising one on the employer's own site."
    task = "This trip counts for the race. " + check if race else SEARCHES.get(who, check)
    if who == "Guts" and not race:                                      # code picks the cities, so all eight come round every three days
        areas = list(json.loads((LEADS_DIR / "criteria.json").read_text())["locations"]["city_areas"].items())
        first = dt.date.today().toordinal() % 3
        task += " Today's areas, all of them: " + "; ".join(f"{n} (at least ${f:,})" for n, (f, _) in areas[first::3]) + "."
    if who == "Isidro" and not race:
        crit = json.loads((LEADS_DIR / "criteria.json").read_text())
        task = small_hunt(list(crit["locations"]["city_areas"].items()), dt.date.today())
    if who in SEARCHES and not race:
        # Companies whose sites Rickert can't read: Griffith looks up 15 a day by name, so none is forgotten.
        crit = json.loads((LEADS_DIR / "criteria.json").read_text())
        left = unread(companies(s), crit)
        if left and who == "Griffith":
            spot = dt.date.today().toordinal() * 15 % len(left)
            task += " Look for video, producer, photo or AV openings at these companies by name with a web search: " + ", ".join((left + left)[spot:spot + 15]) + "."
        # Rotate search angles so web scouts don't keep hitting the same stale top results every day.
        today_dt = dt.datetime.now()
        month_year = today_dt.strftime("%B %Y")
        angles = (
            f"Prioritize fresh postings from {month_year} on direct ATS boards (Greenhouse, Lever, Ashby, Workday, SmartRecruiters) using plain keywords plus the board name.",
            f"Focus on in-house brand, tech, sports, healthcare, university and corporate creative teams hiring in {month_year}.",
            f"Check production boards and creative staffing agencies (HiringCafe, Mandy, ProductionHUB, Staff Me Up, EntertainmentCareers, Creative Circle, Aquent, 24 Seven, Robert Half, Kimble Group) for fresh {month_year} openings.",
            f"Search adjacent titles that often hide great fits: Content Creator, Brand Producer, Visual Storyteller, Post-Production Specialist, Senior Video Editor, Social Media Producer, and Live Event / Studio AV Technician ({month_year}).",
        )
        angle = angles[(today_dt.toordinal() + today_dt.hour // 6 + list(SEARCHES).index(who)) % len(angles)]
        task += f" {angle} Use plain searches (no `site:` operator) and include date words like \"{month_year}\" or \"posted\" when generic searches return jobs already in the known list."
    if leads:
        task += "\n\nNew leads:\n" + "\n".join(leads)
        words = texts()
        full = [f"### {learn.fields(x)[0]} | {learn.fields(x)[1]}\n{words[learn.link(x)]}" for x in leads if learn.fields(x) and learn.link(x) in words]
        if full:
            task += ("\n\nPosting text for some of these leads, read from the employer's own job board within the last hour. Those jobs are live. "
                     "Judge them from this text, give them \"verified\": true, and don't spend a page read on them. The text may be cut off at the end.\n\n" + "\n\n".join(full))
    note = WORK / "notes" / f"{who}.md"
    read = lambda p: p.read_text() if p.exists() else "(none yet)"
    prompt = (HERE / "scout.md").read_text().format(
        name=who, turf=leaderboard.SCOUTS[who], rules=read(WORK / "rules.md"), notes=read(note), task=task,
        answered="\n".join(learn.answered(learn.remember(ANSWERS, [], {}))) or "(none yet)",
        standings="\n".join(f"{r['race']['place'] or '-'}. {r['scout']}: {r['race']['points']} points this week from {r['race']['leads']} leads, {many(r['crowns'], 'crown')} so far" for r in table),
        known=read(WORK / "known.md") + "\n" + "\n".join(f"{j['employer']} | {j['title']} | {j['result']}" for j in lately(s))
              + "\n" + "\n".join(f"{e} | {t} | passed: {why}" for e, t, why in learn.passed_lately(s).values()),
        searches=int(limit * 25))
    got = agent(s, who, "checking his share of the leads" if race else "searching the web" if who in SEARCHES else "reading job alerts", prompt,
                CFG["scout_model"], limit, ["WebSearch", "WebFetch"], 15,
                ["--tools", "WebSearch,WebFetch", "--strict-mcp-config", "--setting-sources", ""])
    if s["agents"][who]["status"] == "resting":
        return
    if not race:
        s["last"][who] = now()                               # even after a failure, so it can't loop and burn the cap
    if got is None:
        return save(s)
    leaderboard.trip(who, len(dealt) if race else 0)
    # A pass on pay with no posted figure is a guess, so it doesn't count: the job isn't remembered as turned down,
    # and a dealt lead stays in the pile like one he never judged.
    passed = [j for j in got["passed"] if isinstance(j, dict)] if isinstance(got.get("passed"), list) else []
    guessed = [j for j in passed if learn.guessed_pay(j)]
    got["passed"] = [j for j in passed if j not in guessed]
    # Only leads the scout judged leave the list. One it never got to stays for the next trip, twice at most.
    judged = {name_key(str(j.get("employer", "")), str(j.get("title", ""))) for part in ("jobs", "passed")
              for j in (got.get(part) if isinstance(got.get(part), list) else []) if isinstance(j, dict)}
    shown, keep = s.setdefault("shown", {}), []
    for x in s["leads"].get(pile, []):
        f = learn.fields(x) if x in leads else None
        if x in leads and (f is None or name_key(f[0], f[1]) in judged or shown.get(learn.link(x), 0) >= 1):
            continue
        if f:
            shown[learn.link(x)] = shown.get(learn.link(x), 0) + 1
        keep.append(x)
    s["leads"][pile] = keep
    learn.note(s, who, [j for j in got.get("jobs", []) if isinstance(j, dict) and str(j.get("score") or 0).replace(".", "").isdigit() and float(j.get("score") or 0) >= 7], got.get("passed", []))
    note.parent.mkdir(exist_ok=True)
    note.write_text(str(got.get("notes", ""))[:1500])
    rows = learn.tracker(WORK / "known.md")                  # the tracker knows applications sent before this program existed
    known = {name_key(j["employer"], j["title"]) for j in lately(s) + s["queue"] + s.setdefault("later", [])} | {name_key(e, t) for e, t, _ in rows}
    known_urls = {canon_url(j.get("url", "")) for j in lately(s) + s["queue"] + s["later"] if j.get("url")}
    # One application per employer a month: several at once to a small team looks like spam.
    firms = learn.busy_firms(s, rows, learn.tracker_more(WORK / "known.md"))
    added = 0
    for j in got.get("jobs", []):
        if not all(isinstance(j.get(k), str) for k in ("employer", "title", "url")) or not j["url"].startswith("https://"):
            continue
        if float(j.get("score") or 0) < 7 or name_key(j["employer"], j["title"]) in known or canon_url(j["url"]) in known_urls or already_applied(s, j, rows):
            continue
        known.add(name_key(j["employer"], j["title"]))
        known_urls.add(canon_url(j["url"]))
        crit = json.loads((LEADS_DIR / "criteria.json").read_text())
        if job_leads.blocked(j["employer"], crit) or job_leads.thin_pay(j["employer"], str(j.get("pay") or ""), crit):
            continue                                         # Drew ruled this employer out, or wants it only for big money
        learn_board(s, j["url"])
        meet_company(s, j["employer"], j["url"])
        if learn.is_busy(j["employer"], firms):
            s["later"].append(dict(j, scout=who, added=now(), race=race))    # a good job, so it waits its turn (take_later)
            continue
        firms.append(j["employer"])
        s["queue"].append(dict(j, scout=who, added=now(), race=race))
        added += 1
    checked = got.get("checked", 0)
    s["checked"] = s.get("checked", 0) + (checked if isinstance(checked, int) else 0)
    s["agents"][who]["result"] = f"checked {checked}, brought {added}"
    event(s, who, f"checked {checked} jobs, brought back {added}"
          + (f". Thrown out for guessing at pay: {len(guessed)}" if guessed else ""))


# ---------- 4. the Skull Knight ----------

@contextmanager
def screen():
    """An invisible screen for his browser, as the settings that point a program at it.

    Why: a real window on the desktop pushes Kodi out of full screen (Drew, 2026-12-23). The browser is still a
    normal one, not "headless", which many job sites refuse. `cat` keeps the screen open until the pipe closes,
    so it goes away by itself even if this program is killed.
    """
    held = subprocess.Popen([XVFB, "-a", "-s", "-screen 0 1440x1000x24 -nolisten tcp", "/bin/sh", "-c", 'echo "$DISPLAY $XAUTHORITY"; exec cat'],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        where = held.stdout.readline().split()
        if len(where) != 2:
            raise OSError("the invisible screen did not start")
        # The empty Wayland name matters: with the desktop's own, Brave would open there instead.
        yield {"DISPLAY": where[0], "XAUTHORITY": where[1], "WAYLAND_DISPLAY": "", "XDG_SESSION_TYPE": "x11"}
    finally:
        held.stdin.close()
        try:
            held.wait(10)
        except subprocess.TimeoutExpired:
            held.kill()


def held(job):
    """The hiring system on hold that this job goes through, or ''. Emptying hold_sites in config.json releases every job."""
    return next((site for site in CFG.get("hold_sites", []) if job.get("held") == site or site in job["url"].lower()), "")


def top_pay(job):
    """The most a job says it pays in a year, to the nearest $10,000, or 0 when it doesn't say.

    Rounded so a few dollars never outrank a better match, which is the next thing compared.
    """
    pay = job_leads.parse_pay(re.sub(r"(?<![\d$,.])(\d)", r"$\1", str(job.get("pay") or "")))     # scouts often write the $ only once
    return round(pay[1], -4) if pay else 0


def ready(s):
    """The jobs in line that may be applied to now."""
    return [j for j in s["queue"] if not held(j)]


def take_later(s):
    """Move good jobs into line once their employer's month since the last application is over, best score first.

    Nobody waits forever: a job that couldn't go within 60 days is almost surely gone, so it is dropped.
    """
    rows, more = learn.tracker(WORK / "known.md"), learn.tracker_more(WORK / "known.md")
    oldest, wait = (dt.date.today() - dt.timedelta(days=60)).isoformat(), []
    for j in sorted(s.get("later", []), key=lambda j: -float(j.get("score") or 0)):
        if j["added"][:10] < oldest:
            continue
        if learn.is_busy(j["employer"], learn.busy_firms(s, rows, more)):
            wait.append(j)
        else:
            s["queue"].append(dict(j, waited=True))
            event(s, "Skull Knight", f"{j['employer']}, {j['title']}: its month is over, so it is in line now")
    s["later"] = wait


def apply(s):
    """Apply to the best waiting job in a fresh session, then record the result and the points."""
    take_answers(s)
    take_later(s)
    use_dial()                                               # Drew may have moved a slider since the last application
    today = dt.date.today().isoformat()
    if sum(j["at"][:10] == today and j["result"] in ("applied", "unconfirmed") for j in s["jobs"]) >= CFG["max_applications_per_day"]:
        return False
    for j in s["queue"]:
        if held(j):
            j["held"] = held(j)                              # stays on the job after release, so the wait doesn't count against its age
    if not ready(s) or not room(s, CFG["limits_usd"]["apply"]):
        if ready(s):
            s["agents"]["Skull Knight"].update(status="resting", doing="allowance used up")
            save(s)
        return False
    crit = json.loads((LEADS_DIR / "criteria.json").read_text())
    # 1. Jobs Drew answered questions for. 2. Sites that take an application without an account, so work that can finish
    # alone is never stuck behind work that will end up waiting for him (Drew, 2026-12-23). 3. The best score.
    # 4. Between equal scores, the one that can pay the most: Drew wants a real jump in salary (2026-12-24).
    # 5. Then the job most like the ones employers answered.
    s["queue"].sort(key=lambda j: (not (j.get("drew_says") or j.get("signed_in")), bool(WALLED.search(j["url"])), -float(j.get("score") or 0), -top_pay(j),
                                   -learn.odds(s.get("weights", {}), j["title"], j["employer"], j.get("location", ""))))
    job = ready(s)[0]
    s["queue"].remove(job)
    if job_leads.blocked(job["employer"], crit) or job_leads.thin_pay(job["employer"], str(job.get("pay") or ""), crit):
        save(s)
        return False                                         # ruled out after it was queued
    dup_reason = "" if job.get("signed_in") else already_applied(s, job)
    if dup_reason:
        # Free check before any AI: this exact job or URL was already applied to.
        s["jobs"].insert(0, {"at": now(), "scout": job["scout"], "employer": job["employer"], "title": job["title"], "url": job["url"],
                             "location": job.get("location", ""), "pay": job.get("pay", ""), "score": job.get("score"),
                             "result": "duplicate", "note": dup_reason})
        event(s, "Skull Knight", f"{job['employer']}, {job['title']}: duplicate. {dup_reason}")
        return True
    try:
        # Both must work first. Without the home connection he waits rather than apply from the VPN, which looks like a bot.
        with home() as line, screen() as hidden:
            return attempt(s, job, hidden, line)
    except OSError as err:
        # Only the screen or the connection can fail this way before the job is written down. Never fall back to the desktop.
        if any(j["url"] == job["url"] for j in s["jobs"]):
            raise
        s["queue"].append(job)
        trouble(s, "screen", f"the Skull Knight's invisible screen or home connection didn't start ({err}), so he is waiting. The job is still in line.")
        return False


def home():
    """The home connection for his browser, or the PC's usual one when `home_line` is off in config.json."""
    return home_line.home_line() if CFG.get("home_line") else nullcontext("")


def browser_settings(hidden, line=""):
    """Write browser.json for Claude and sync its browser server into Antigravity's mcp_config.json."""
    if not door.SIGNIN.exists():
        door.signin()                                        # the browser tool refuses to start without the file; empty means "sign in nowhere"
    browser_srv = {"command": "/usr/bin/npx", "args": [
        "-y", "@playwright/mcp@0.0.84", "--executable-path", BRAVE, "--user-data-dir", str(WORK / "browser"),
        "--init-script", str(door.SIGNIN),                   # fills in the crew's own login for the job at hand; see door.signin
        *(["--proxy-server", line] if line else [])], "env": hidden}
    (WORK / "browser.json").write_text(json.dumps({"mcpServers": {"browser": browser_srv}}))
    # Keep Antigravity's global MCP config in sync with the live DISPLAY/proxy so agy can drive the same isolated browser.
    if GEMINI_MCP.parent.exists():
        try:
            cur = json.loads(GEMINI_MCP.read_text()) if GEMINI_MCP.exists() and GEMINI_MCP.stat().st_size else {}
            if not isinstance(cur, dict):
                cur = {}
            cur.setdefault("mcpServers", {})["browser"] = browser_srv
            tmp = GEMINI_MCP.with_suffix(".tmp")
            tmp.write_text(json.dumps(cur, indent=2) + "\n")
            os.replace(tmp, GEMINI_MCP)
        except (OSError, ValueError):
            pass


# Typical (median) yearly pay for producers and directors, US Bureau of Labor Statistics, May 2025.
TYPICAL = {"Home": 79950, "Las Vegas": 79970, "DC area": 100270, "Phoenix / Scottsdale": 72740, "Tampa Bay": 74810, "Denver": 80590, "New York City": 108460, "SF Bay Area": 130640, "South Florida": 87980}


def salary_ask(job, crit):
    """The number the Skull Knight enters for this job. Code works it out, so no agent can aim high by himself."""
    where, loc = str(job.get("location") or "").lower(), crit["locations"]
    # Drew's floor for the place; a job in several cities goes by the lowest one.
    areas = [floor for floor, words in loc["city_areas"].values() if job_leads.any_match(words, where)]
    home_ok = "remote" in where or any(w in where for w in loc["local"]) or job_leads.any_match(loc["remote_words"], where.strip())
    floor = crit["lanes"]["creative"]["floor"] if home_ok else min(areas) if areas else loc["relocation_floor"]
    if home_ok and re.search(r"\b(senior|sr|lead|principal)\b", job.get("title", ""), re.I):
        floor = max(floor, 75000)                            # his floor for senior work at home or remote (Rules & Facts)
    text = re.split(r"\bask\b|floor", str(job.get("pay") or ""), flags=re.I)[0]
    if re.search(r"not (?:posted|listed|shown)|\best\b|estimat|guess", text, re.I):
        text = ""                                            # a scout's guess is not the employer's number
    pay = job_leads.parse_pay(re.sub(r"(?<![\d$,.])(\d)", r"$\1", text))
    if not pay and "producer" in job.get("title", "").lower():
        # No posted pay: what producers there typically make, at most 15% over his floor, so he isn't underpaid either.
        area = "Home" if home_ok else next((name for name, (f, words) in loc["city_areas"].items() if f == floor and job_leads.any_match(words, where)), "")
        return max(floor, int(min(TYPICAL.get(area, 0), floor * 1.15) // 1000 * 1000))
    return job_leads.fair_ask(pay, floor)


def too_high(answers, ask):
    """The first salary answer more than 5% above `ask`, or "". Bands the employer wrote himself ("aligned with $110k-$131k?" Yes) don't count."""
    for question, answer in answers or []:
        if re.search(r"salar|compens|desired pay|pay expect|expected pay|\brate\b", str(question), re.I) and not re.search(r"blank|would enter", str(answer), re.I):
            pay = job_leads.parse_pay(re.sub(r"(?<![\d$,.])(\d)", r"$\1", re.sub(r"\b(\d{2,3})(\d{3})\b", r"\1,\2", str(answer))))
            if pay and pay[1] > ask * 1.05:
                return str(answer)[:60]
    return ""


def attempt(s, job, hidden, line=""):
    """One application, in a browser on the invisible screen. True when the next job may follow."""
    # Written down before the attempt: if anything crashes mid-form, this job is never tried twice.
    entry = {"at": now(), "scout": job["scout"], "employer": job["employer"], "title": job["title"],
             "url": job["url"], "location": job.get("location", ""), "pay": job.get("pay", ""),
             "score": job.get("score"), "result": "unconfirmed", "note": "stopped before it reported back"}
    s["jobs"].insert(0, entry)
    save(s)

    browser_settings(hidden, line)
    mail, build = f"python3 {HERE}/job_mail.py", f"python3 {HERE}/build_resume.py"
    # Only these tools are allowed; dontAsk refuses everything else without waiting.
    # No sending email, no general shell, no running code in web pages.
    tools = ["ToolSearch", "WebFetch", "Skill(humanizer)", "Read", f"Edit(/{WORK}/**)", f"Write(/{WORK}/**)",
             f"Bash({build} *)", f"Bash({mail} employer *)", "Bash(pdftotext *)", "Bash(pdftoppm *)", "Bash(pdfinfo *)", "Bash(date)"]
    tools += [NOTION + t for t in ("fetch", "search", "query-data-sources", "create-pages", "update-page")]
    tools += [TICK + t for t in ("get_project_with_undone_tasks", "search_task", "get_task_by_id", "create_task", "update_task")]
    tools += ["mcp__browser__browser_" + t for t in (
        "navigate navigate_back snapshot find click type fill_form select_option press_key hover file_upload tabs "
        "wait_for take_screenshot handle_dialog close").split()]
    ask = salary_ask(job, json.loads((LEADS_DIR / "criteria.json").read_text()))
    prompt = (HERE / "apply.md").read_text().format(
        ask=f"${ask:,}", scout=job["scout"], job=json.dumps({k: job.get(k) for k in ("employer", "title", "location", "pay", "posted", "url", "score", "why", "verified", "signed_in", "drew_says", "held", "waited")}, indent=1),
        hold=", ".join(CFG.get("hold_sites", [])) or "none", bank=PRIVATE / "job-application-profile.md", learned=WORK / "learned-answers.md", facts=PRIVATE / "resume-facts.json",
        packets=WORK / "packets", mail=mail, build=f"{build} --facts {PRIVATE}/resume-facts.json --role <spec.json> --out {WORK}/packets")
    door.signin(job)                                         # his browser may sign in to this employer's account, and no other
    try:
        got = agent(s, "Skull Knight", f"{job['employer']}, {job['title']}", prompt, CFG["apply_model"],
                    CFG["limits_usd"]["apply"], tools, 40,
                    ["--mcp-config", str(WORK / "browser.json"), "--add-dir", str(HERE), str(PRIVATE)])
    finally:
        door.signin()                                        # and to none once he is done
    ran = s.get("ran", {})
    if got is None and (s["agents"]["Skull Knight"]["status"] == "resting" or (ran.get("seconds", 9999) < 120 and not job.get("tries"))):
        # The session ended in under two minutes, far too soon to have reached a form, so nothing can have been
        # submitted. The job goes back in line for one more try, and the round stops applying.
        s["jobs"].remove(entry)
        s["queue"].append(dict(job, tries=1))
        save(s)
        if s["agents"]["Skull Knight"]["status"] != "resting":
            trouble(s, "apply", f"the Skull Knight could not start on {job['employer']} ({ran.get('problem') or 'no answer'}). The job is back in line. "
                                "If this repeats, check that the Fedora PC is logged in to its desktop and run signin.sh again.")
        return False
    if got and got.get("result") == "held" and CFG.get("hold_sites"):
        # The employer's own address led to a hiring system that is on hold. Nothing was sent, so the job goes back in line.
        s["jobs"].remove(entry)
        s["queue"].append(dict(job, held=next((site for site in CFG["hold_sites"] if site in str(got.get("note", "")).lower()), CFG["hold_sites"][0])))
        s["agents"]["Skull Knight"]["result"] = f"{job['employer']}: on hold"
        event(s, "Skull Knight", f"{job['employer']}, {job['title']}: on hold. Its form is on {s['queue'][-1]['held']}")
        save(s)
        return True
    if got and got.get("result") in ("applied", "unconfirmed", "blocked", "dud", "below", "duplicate"):
        entry.update({k: got[k] for k in ("result", "note", "score", "location", "pay", "answers", "needs", "ask", "gaps") if got.get(k) not in (None, "")})
        fine(s, "apply")
        fine(s, "screen")
        fine(s, "silent")
    if entry["result"] == "unconfirmed" and receipt(entry["employer"]):
        entry.update(result="applied", note="receipt email found")
    posted = job_leads.parse_pay(str(entry.get("pay") or ""))   # he may have found pay the scout didn't see
    high = too_high(entry.get("answers"), max(ask, job_leads.fair_ask(posted, ask)))
    if high and entry["result"] in ("applied", "unconfirmed"):
        trouble(s, "ask", f"the application to {entry['employer']} asked for {high}, above the ${ask:,} it should have. Tell Claude to look at it.")
    entry["at"] = now()
    args = (job["scout"], entry["employer"], entry["title"], entry["url"])
    try:                                                     # the script gives the points, not the agents
        if entry["result"] == "dud":
            leaderboard.add(*args, -1, race=bool(job.get("race")))
        elif entry["result"] != "duplicate":
            # Points go by the Skull Knight's own score. The scout's score is passed only to catch overrating.
            leaderboard.add(*args, float(entry["score"] or 0), float(job.get("score") or 0), bool(job.get("race")))
    except (SystemExit, ValueError) as why:
        print("scorekeeper:", why)
    credit_ready(s)
    if entry["result"] == "applied":                         # on its own: a job finished on the second try is already credited, and still earns this
        score_outcome(entry, "applied")
    s["agents"]["Skull Knight"]["result"] = f"{entry['employer']}: {entry['result']}"
    event(s, "Skull Knight", f"{entry['employer']}, {entry['title']}: {entry['result']}. {entry['note']}")
    if got is None:
        # A session that ran for a while and gave no answer may have submitted, so this job is never tried again.
        # Stop applying this round: if the fault is in this PC, the next jobs would be lost the same way.
        trouble(s, "silent", f"the Skull Knight stopped on {entry['employer']} without reporting back ({ran.get('problem') or 'no answer'}). "
                            "Look for a receipt email; the job won't be tried again.")
        return False
    return True


def receipt(employer):
    """True when a receipt from this employer arrived in the last day. No AI."""
    got, _ = job_mail.unseen("replies", 1, ())
    return any(employer.lower() in head.lower() for _, head, _ in got)


# ---------- employers that want an account ----------

def find_doors(s):
    """Grunbeld finds the sign-up page for each job stopped by an account, a few at a time and each job twice at most."""
    if door.from_note(door.waiting(s["jobs"], held)):        # free, and spares him the trip
        save(s)
    todo = [j for j in door.waiting(s["jobs"], held) if not j.get("door") and j.get("door_tries", 0) < 2][:4]
    if not todo:
        return
    try:
        with home() as line, screen() as hidden:
            browser_settings(hidden, line)
            # No tool here can type or fill in a form, so he can't make an account.
            tools = ["ToolSearch"] + ["mcp__browser__browser_" + t for t in "navigate navigate_back snapshot find click tabs wait_for close".split()]
            got = agent(s, "Grunbeld", f"finding {many(len(todo), 'sign-up page')}", door.brief((HERE / "grunbeld.md").read_text(), todo), CFG["scout_model"],
                        CFG["limits_usd"]["door"], tools, 15, ["--mcp-config", str(WORK / "browser.json"), "--strict-mcp-config"])
    except OSError as err:
        return event(s, "Grunbeld", f"couldn't open his browser ({err}). He tries again next round")
    if got is None and s["agents"]["Grunbeld"]["status"] == "resting":
        return                                               # no allowance left: that isn't a try
    found = door.note(todo, got)
    s["agents"]["Grunbeld"]["result"] = f"found {found} of {many(len(todo), 'sign-up page')}"
    event(s, "Grunbeld", f"found the sign-up page for {found} of {many(len(todo), 'job')}")
    save(s)


def drew():
    """Drew's email, name and phone for sign-up forms, from the private resume facts. Empty when they can't be read."""
    try:
        facts = json.loads((PRIVATE / "resume-facts.json").read_text())
        first, _, last = facts["name"].partition(" ")
        phone = "".join(c for c in facts.get("phone", "") if c.isdigit())[-10:]      # ten digits: the forms ask for the country code apart
        return {"email": facts["email"], "first": first, "last": last, "phone": phone}
    except (OSError, ValueError, KeyError):
        return {}


def open_room(s):
    """The sign-up room: Drew goes through the waiting sites on the status page. Uses no AI. Returns how many he finished.

    `--password-store=basic` matches how the Skull Knight's browser is started, so he can use what was saved here.
    """
    jobs = door.waiting(s["jobs"], held)
    if not jobs:
        return 0
    if door.from_note(jobs):                                 # jobs blocked since Grunbeld's last look
        save(s)
    jobs.sort(key=lambda j: (not j.get("door"), -float(j.get("score") or 0)))     # pages Grunbeld found first, then the best jobs

    def done(j):
        """Put a job back in line, at the front."""
        s["jobs"].remove(j)
        s["queue"].append({**{k: j.get(k, "") for k in ("employer", "title", "url", "location", "pay", "score")},
                           "scout": j.get("scout", "Griffith"), "verified": True, "signed_in": True, "added": now()})
        event(s, "Grunbeld", f"{j['employer']}, {j['title']}: you signed in, so it is back in line")
        save(s)

    with home() as line, screen() as hidden:                 # the same connection he applies from, so the site sees one person in one place
        return door.sit(jobs, lambda env: door.Browser(room_browser(line), env), hidden, done, drew())


def room_browser(line):
    """The command that starts the Skull Knight's own browser for the room or for making accounts."""
    return [BRAVE, f"--user-data-dir={WORK / 'browser'}", "--password-store=basic", "--no-first-run", "--window-position=0,0",
            f"--window-size={door.WIDE},{door.HIGH}", *([f"--proxy-server={line}"] if line else [])]


def make_accounts(s):
    """Make the accounts that need nothing from Drew, with no AI: door.auto does the work. Returns how many were made.

    Why here and not in the room: Drew asked for it to be automatic (2026-12-28). What still needs him, a human check
    or an emailed code, stays on his list with the reason, and the room shows it.
    """
    jobs = door.waiting(s["jobs"], held)                     # also the ones with no page yet: a confirmed account frees them too

    def mail():
        """The confirmation links in his inbox, or none when the mail can't be read."""
        try:
            return job_mail.verify_links()
        except Exception as err:                             # mail trouble must never stop a round
            event(s, "Grunbeld", f"couldn't read the confirmation emails ({type(err).__name__})")
            return []

    if not any(j.get("door") and j.get("door_auto", 0) < 2 for j in jobs) and not door.unconfirmed():
        return 0
    jobs.sort(key=lambda j: -float(j.get("score") or 0))

    def done(j):
        """Put a job back in line, at the front."""
        s["jobs"].remove(j)
        s["queue"].append({**{k: j.get(k, "") for k in ("employer", "title", "url", "location", "pay", "score")},
                           "scout": j.get("scout", "Griffith"), "verified": True, "signed_in": True, "added": now()})
        event(s, "Grunbeld", f"{j['employer']}, {j['title']}: he made the account, so it is back in line")
        save(s)

    try:
        with home() as line, screen() as hidden:
            made = door.auto(jobs, lambda env: door.Browser(room_browser(line), env), hidden, done, drew(), mail=mail)
    except OSError as err:
        event(s, "Grunbeld", f"couldn't open his browser to make accounts ({err}). He tries again next round")
        return 0
    left = [j for j in jobs if j in s["jobs"] and j.get("door_note")]
    if made or left:
        event(s, "Grunbeld", f"made {many(made, 'account')}" + (f"; {many(len(left), 'site')} still need you in the sign-up room" if left else ""))
    save(s)
    return made


# ---------- commands ----------

def prepare(s):
    """A one-page prep sheet for the next interview that has none, then a short message to Drew."""
    tools = ["ToolSearch", "Read", "WebSearch", "WebFetch"] + [NOTION + t for t in ("fetch", "search", "query-data-sources")]
    tools += [TICK + t for t in ("search_task", "get_task_by_id")]
    sheet = prep.make(s, learn.tracker(WORK / "known.md"), PREP, agent, (HERE / "prep.md").read_text(), CFG["prep_model"],
                      CFG["limits_usd"]["prep"], tools, ["--add-dir", str(PRIVATE)])
    if sheet:
        event(s, "Schierke", f"made your prep sheet for the {sheet['employer']} interview")
        alert(f"Job autopilot: your prep sheet for the {sheet['employer']} interview is ready. It's under Interviews on the status page.")
    save(s)


def patrol(s, force=False):
    """Irvine's daily round: free checks first, then one short search trip. Drew hears only about something new or ignored."""
    if not force and not irvine.due(s["last"].get("Irvine", "")):
        return
    box, lines, tell = irvine.load(SIGHTINGS), [], []
    try:
        log, tell = irvine.mail(box, job_mail.unseen("privacy", 30, box["mail"])[0])
        lines += [f"answer from {x}" for x in log]
    except (OSError, subprocess.SubprocessError):
        pass                                                 # Rickert already reports email that stopped
    lines += [f"{site} is gone" for site in irvine.recheck(box)]
    tell += irvine.own(box)
    irvine.save(SIGHTINGS, box)
    limit = CFG["limits_usd"]["patrol"]
    got = agent(s, "Irvine", "looking you up like a recruiter would", irvine.prompt(box, (HERE / "irvine.md").read_text(), int(limit * 25)),
                CFG["scout_model"], limit, ["WebSearch", "WebFetch"], 15,
                ["--tools", "WebSearch,WebFetch", "--strict-mcp-config", "--setting-sources", ""])
    if got is not None:
        tell += irvine.settle(box, got)
        irvine.save(SIGHTINGS, box)
    for line in lines + tell:
        event(s, "Irvine", line)
    if tell:                                                 # told even when the search trip failed or he had to rest
        alert("Irvine looked you up online. " + " ".join(tell)[:1200] + " The status page has the links.")
    if s["agents"]["Irvine"]["status"] == "resting":
        return                                               # no allowance left: he tries again next hour
    s["last"]["Irvine"] = now()                              # even after a failure, so it can't loop and burn the cap
    if got is not None:
        s["agents"]["Irvine"]["result"] = f"{many(len(tell), 'thing')} to look at" if tell else "nothing new"
        if not tell:
            missed = irvine.shown(box)["unchecked"]
            event(s, "Irvine", "looked you up: nothing new" + (f". Couldn't check: {', '.join(missed)}" if missed else ""))
    save(s)


def check(s):
    """Test the sign-in, browser, Notion, TickTick, answers and email. Applies to nothing."""
    for path, address in job_mail.accounts():
        job_mail.open_mail(path, address).logout()
        print("email", address, "OK")
    with home() as line, screen() as hidden:
        browser_settings(hidden, line)
        got = agent(s, "Skull Knight", "testing connections", f"""Connection test. Change nothing. Report PASS or the exact error for each.
1. browser: open https://example.com, read the title, close it.  2. notion: fetch https://app.notion.com/p/YOUR_RULES_PAGE_ID
3. ticktick: search_task for "Autopilot needs you".  4. answers: read the first line of {PRIVATE}/job-application-profile.md
End with JSON: {{"browser": "", "notion": "", "ticktick": "", "answers": ""}}""", CFG["scout_model"], 1.0,
                    ["ToolSearch", "Read", NOTION + "fetch", TICK + "search_task", "mcp__browser__browser_navigate",
                     "mcp__browser__browser_snapshot", "mcp__browser__browser_close"], 5,
                    ["--mcp-config", str(WORK / "browser.json"), "--add-dir", str(PRIVATE)])
    print(json.dumps(got, indent=1))


def refresh_page(s):
    """Restart the status page when its code changed since the last round, so synced updates go live by themselves."""
    files = [*HERE.glob("*.py"), HERE / "config.json", LEADS_DIR / "job_leads.py", LEADS_DIR / "find_feeds.py"]
    newest = max(f.stat().st_mtime for f in files)
    if newest > s.get("page_code", 0):
        done = subprocess.run(["systemctl", "--user", "try-restart", "job-status.service"], capture_output=True)
        if done.returncode == 0:
            s["page_code"] = newest
            save(s)


def tick(s, everything=False, asked=False):
    """One hourly round. The free watcher always runs; the AI only in waking hours. `everything` starts all that isn't resting.

    `asked` means Drew pressed "Run now": he is up, so the crew's bedtime doesn't count. The plan's limits and every
    site's pause still do. The tune-up keeps its own daily rhythm, or each press would pay for another one.
    """
    try:
        refresh_page(s)
    except OSError:
        pass                                                 # no systemd here; the page is not worth stopping for
    meter(s)
    watch(s, everything)
    credit_ready(s)
    take_answers(s)
    start, end = CFG["ai_hours"]
    if not asked and not start <= dt.datetime.now().hour < end:
        return
    records(s)
    prepare(s)
    patrol(s)
    find_doors(s)
    make_accounts(s)                                         # no AI; the jobs it frees are applied to further down this same round
    if not (WORK / "rules.md").exists():
        return event(s, "Rickert", "waiting for the rules before sending scouts")
    deal(s)                                                  # the race first, then each scout's own turf
    for who in turns():                                      # a different scout goes first each round
        if due(s, who, everything):
            scout(s, who)
    tune(s, force=everything and not asked)
    until = time.time() + 40 * 60                            # stay clear of the next hourly round
    while time.time() < until and apply(s):
        meter(s)


def main():
    """Take the lock, so two rounds can never apply to the same job, and run one command."""
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    for d in ("logs", "packets", "notes"):
        (WORK / d).mkdir(parents=True, exist_ok=True)
    lock = open(WORK / "lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return print("another round is still running")
    s = load()
    s["watching"] = False
    for a in s["agents"].values():                           # nobody can be working while we hold the lock
        a.update(status="idle", doing="")
    if what == "alert-test":
        return print("sent" if alert("Job autopilot: this is a test alert. Nothing is wrong.") else "no alert went out: no webhook file, or Discord refused it")
    if what == "door":
        if open_room(s):
            # Apply while the sign-ins are fresh, not at the next full hour. The lock goes first, or that round would find it taken.
            lock.close()
            subprocess.run(["systemctl", "--user", "start", "--no-block", "job-autopilot.service"], capture_output=True)
        return
    use_dial()
    if what != "watch" and not TOKEN.exists() and (CFG.get("engine") == "claude" or not agy_available()):
        trouble(s, "start", "the Claude sign-in is missing. Run signin.sh on the Fedora PC.")
        sys.exit(f"not signed in. Run: {HERE}/signin.sh")
    if what in ("tick", "all", "now"):
        # Edits sync here from the Mac and go live at once, so each round first proves the code still works.
        test = subprocess.run([sys.executable, "-B", str(HERE / "selftest.py")], capture_output=True, text=True, timeout=300)
        if test.returncode:
            why = (test.stderr or test.stdout).strip().splitlines()[-1:] or ["no output"]
            trouble(s, "selftest", f"the code failed its self-test after an update, so this round was skipped: {why[0][:160]}")
            sys.exit("self-test failed:\n" + (test.stderr or test.stdout)[-2000:])
        fine(s, "selftest")
    try:
        command(s, what)
    except Exception as err:                                 # tell Drew, then fail loudly so the journal has the details
        trouble(s, "crash", f"a round crashed: {type(err).__name__}: {str(err)[:150]}")
        raise
    if what in ("tick", "all", "now"):
        fine(s, "crash")
    for old in (WORK / "logs").glob("*.log"):                # keep three months of logs
        if time.time() - old.stat().st_mtime > 90 * 86400:
            old.unlink()


def command(s, what):
    """Run the one command that was asked for."""
    if what == "scout" and len(sys.argv) == 3 and sys.argv[2] in leaderboard.SCOUTS:
        scout(s, sys.argv[2])
    elif what == "tune":
        tune(s, force=True)
    elif what == "grunbeld":
        find_doors(s)
    elif what == "accounts":                                 # make the waiting accounts now, then apply while the sign-ins are fresh
        if make_accounts(s):
            until = time.time() + 40 * 60
            while time.time() < until and apply(s):
                meter(s)
    elif what == "irvine":
        if len(sys.argv) > 3:                                # irvine gone MyLife
            box = irvine.load(SIGHTINGS)
            print(irvine.mark(box, " ".join(sys.argv[3:]), sys.argv[2]), "changed")
            irvine.save(SIGHTINGS, box)
        else:
            patrol(s, force=True)
    elif what == "all":
        tick(s, everything=True)
    elif what == "now":
        tick(s, everything=True, asked=True)
    elif what in ("tick", "watch", "apply", "check"):
        {"tick": tick, "watch": watch, "apply": apply, "check": check}[what](s)
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
