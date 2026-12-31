#!/usr/bin/env python3
"""The status page: the hunt from postings to interviews, who is working, what is waiting, and plan use.

Serves the pages in site/ (built from web/, see "Changing the page" in README.md), and /data with the numbers they show. The one thing the page can change is the
slider (POST /dial: applications a day, share of the plan) and Drew's answers about a job that is
stuck (POST /answer). Both wait in their own files for hunt.py. "Run now" (POST /run) starts a round at once. The sign-up room (/door, see door.py) shows
the Skull Knight's browser and passes Drew's clicks and typing on to it; typing is never kept. Only devices signed in to Drew's own Tailscale account get in. That check
matters because this PC is also shared with someone else's account.

Two doors:
    https://<this PC>:8457   the page. Tailscale Serve handles HTTPS, passes requests to 127.0.0.1:8471
                             and names the visitor in a header. Set up once, and kept across restarts:
                             tailscale serve --bg --https=8457 http://127.0.0.1:8471
    http://<this PC>:8470    the old address. It only sends Drew's devices on to the new one.
 Run by tools/systemd/job-status.service. Standard library only.
"""
import datetime as dt
import fcntl
import functools
import gzip
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
import door                                                  # noqa: E402
import irvine                                                # noqa: E402
import hunt                                                  # noqa: E402
import leaderboard                                           # noqa: E402
import learn                                                 # noqa: E402
import prep                                                  # noqa: E402
import setup_api                                             # noqa: E402

PORT, INSIDE, SECURE = 8470, 8471, 8457                   # old http door, behind Tailscale Serve, https
HOME = ""                                                  # the https address, filled in at start
OWNER, HOSTS, VISITORS, LOCAL_MODE = None, set(), {}, False  # filled in at start
OWN = set()                                                  # this PC's own addresses, filled in by own()
TYPING = threading.Lock()
SITE = HERE / "site"                                        # the built pages: index.html, door.html and assets/
# What may be served from assets/. The .png files are the pixel mouse cursors: the security rule below refuses pictures packed into the code.
KINDS = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png"}
SAVING = threading.Lock()
# Drew's own pictures, if he adds any: ~/.local/share/job-autopilot/faces/guts.jpg, skull-knight.jpg ...
FACES = {f"/face/{n}.jpg": hunt.WORK / "faces" / f"{n}.jpg"
         for n in (name.lower().replace(" ", "-") for name in [*hunt.CREW, "Rickert"])}


def running():
    """True while a round is going: hunt.py holds this lock for as long as it lives."""
    hunt.WORK.mkdir(parents=True, exist_ok=True)
    try:
        with open(hunt.WORK / "lock", "w") as f:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return False
    except BlockingIOError:
        return True


def next_time(s, who):
    """Plain words for when an agent works next."""
    if who in hunt.SEARCHES:
        hour = hunt.search_hour(who)
        done = s["last"].get(who, "")[:10] == dt.date.today().isoformat()
        return f"{'Tomorrow' if done else 'Today'} after {hour % 12 or 12} {'AM' if hour < 12 else 'PM'}"
    if who == "Irvine":
        return f"{'Tomorrow' if s['last'].get(who, '')[:10] == dt.date.today().isoformat() else 'Today'} after {irvine.HOUR} AM"
    if who == "Grunbeld":
        todo = len(door.waiting(s["jobs"], hunt.held))
        return f"{todo} site{'s' * (todo != 1)} for you to sign up on" if todo else "When a job needs an account"
    waiting = len(hunt.ready(s)) if who == "Skull Knight" else len(s["leads"].get(who, []))
    what = {"Skull Knight": "job", "Schierke": "email", "Puck": "email"}.get(who, "lead")
    return f"{waiting} {what}{'s' * (waiting != 1)} waiting" if waiting else "When something new comes in"


def next_deal(s):
    """The race's next deal: how many leads are in the pile, how many each scout would get, and when, in plain words."""
    pile, five = len(hunt.cards(s)), len(leaderboard.SCOUTS)
    each, last, clock = min(12, pile // five), s["last"].get("deal", ""), dt.datetime.now().astimezone()
    gap = dt.timedelta(hours=hunt.CFG["min_hours_between_mail_scouts"] / hunt.ease(s) if each >= 4 else 6)
    at = max(clock, dt.datetime.fromisoformat(last) + gap) if last else clock
    at = at.replace(minute=5, second=0, microsecond=0) + dt.timedelta(hours=at.minute >= 5)      # rounds start five past
    first, end = hunt.CFG["ai_hours"]
    if at.hour >= end:
        at += dt.timedelta(days=1)
    if not first <= at.hour < end:
        at = at.replace(hour=first)
    return {"pile": pile, "each": each, "at": at.isoformat() if each else ""}


def back_at(s):
    """When someone out of allowance can work again: tomorrow, or when the plan's week starts over."""
    if hunt.spent(s, hunt.week_start()) + hunt.CFG["limits_usd"]["apply"] + hunt.CFG["limits_usd"]["mail"] > hunt.CFG["weekly_cap_usd"]:
        return (hunt.week_start() + dt.timedelta(days=7)).astimezone().strftime("%A")
    return f"tomorrow, {hunt.CFG['ai_hours'][0]} AM"


def tracker():
    """The tracker's last 60 days as (employer, title, stage) rows, and when Schierke last wrote them down."""
    known = hunt.WORK / "known.md"
    if not known.exists():
        return [], ""
    return learn.tracker(known), dt.datetime.fromtimestamp(known.stat().st_mtime).astimezone().isoformat(timespec="seconds")


def settled(job, rows):
    """True when a job that needed Drew no longer does: the employer wrote back, or the tracker moved it on.

    The tracker may word a title a little differently, so one title starting with the other is a match.
    """
    if job.get("done") or job.get("reply") not in (None, "", "question"):   # an email that asks him to finish settles nothing
        return True
    name, title = job["employer"].lower(), job["title"].lower()
    return any(e.lower() == name and (t.lower().startswith(title) or title.startswith(t.lower()))
               and stage in ("Applied", "Interviewing", "Closed") for e, t, stage in rows)


FAILED = [0, False]                                          # when the service was last asked, and its answer


def round_failed():
    """True when the last hourly round ended in an error. Asked at most once a minute."""
    if time.time() - FAILED[0] > 60:
        try:
            out = subprocess.run(["systemctl", "--user", "is-failed", "job-autopilot.service"], capture_output=True, text=True, timeout=5).stdout
            FAILED[:] = [time.time(), out.strip() == "failed"]
        except (OSError, subprocess.SubprocessError):       # no systemd here
            FAILED[:] = [time.time(), False]
    return FAILED[1]


def troubles(s):
    """What is broken right now, newest first: what hunt.py wrote down, plus a round that died before it could write anything."""
    out = [dict(v, kind=k) for k, v in s.get("trouble", {}).items()]
    if round_failed() and not any(t["kind"] in ("crash", "selftest") for t in out):
        out.append({"kind": "crash", "at": s["last"].get("watch", ""), "text": "the last hourly round failed to run. The error is in the journal on the Fedora PC."})
    return sorted(out, key=lambda t: t.get("at", ""), reverse=True)


def watchdog():
    """Alert Drew when rounds stop altogether, the one failure hunt.py can't report because it isn't running.

    Checks every ten minutes and sends at most one alert a day.
    """
    told = ""
    while True:
        time.sleep(600)
        try:
            s, today = hunt.load(), dt.date.today().isoformat()
            last = s["last"].get("watch", "")
            quiet = bool(last) and dt.datetime.now().astimezone() - dt.datetime.fromisoformat(last) > dt.timedelta(hours=2.5)
            said = any(t.get("told") == today for k, t in s.get("trouble", {}).items() if k in ("crash", "selftest"))
            FAILED[0] = 0
            if told != today and (quiet or (round_failed() and not said)):
                what = f"no hourly round has finished its watch since {last[11:16]}" if quiet else "the last hourly round failed to run"
                if hunt.alert(f"Job autopilot: {what}. Something is wrong on the Fedora PC. The status page has the details."):
                    told = today
        except Exception:                                    # the page must stay up whatever happens here
            pass


def waiting(s):
    """How many leads wait for each scout, and the waiting jobs in Rickert's order. Emails are only counted, never shown."""
    count, jobs = {}, []
    for who, lines in s["leads"].items():
        count[who] = len(lines)
        for line in lines:
            f = learn.fields(line)
            if f:
                jobs.append({"scout": who, "employer": f[0], "title": f[1], "location": f[2], "flags": f[3], "posted": f[4], "url": learn.link(line)})
    return count, jobs[:300]


def hold(s):
    """Why the Skull Knight can't apply right now, in plain words, or "" when nothing is in his way.

    The same three checks hunt.apply and hunt.tick make, so the page can say why a ready job is still waiting.
    """
    eng = hunt.pick_engine(s, hunt.CFG["limits_usd"]["apply"])
    if not eng:
        if hunt.CFG.get("engine") == "antigravity" and hunt.agy_paused(s):
            return f"Antigravity hit its quota, so the crew rests until {hunt.agy_paused(s)[11:16]}."
        if hunt.paused(s):
            return f"Your Claude plan hit its limit, so the whole crew rests until {hunt.paused(s)[11:16]}. It starts again by itself."
        if hunt.nearly_full(s):
            return ("Your Claude plan is nearly used up for the week, so the crew leaves the rest to you." if hunt.nearly_full(s) == "week"
                    else "You're close to Claude's five-hour limit, so the crew is waiting to stay out of your way.")
    if not hunt.ready(s):
        return "Every job in line goes through a site that's on hold." if s["queue"] else ""
    today, most, (start, end) = dt.date.today().isoformat(), hunt.CFG["max_applications_per_day"], hunt.CFG["ai_hours"]
    if sum(j["at"][:10] == today and j["result"] in ("applied", "unconfirmed") for j in s["jobs"]) >= most:
        return f"Today's {most} applications are used up. He starts again tomorrow."
    if not eng:
        return f"Not enough allowance left for an application. He is back {back_at(s)}."
    if not start <= dt.datetime.now().hour < end:
        return f"He sleeps until {start} AM."
    return ""


def pace(s):
    """The numbers behind the page's "will I run out?" estimate. The page does the sum itself, so it moves with the sliders.

    What an application costs counts the jobs he opened and turned down too, because those use the plan as well.
    The scouts' and Schierke's daily cost is their average over the last week.
    """
    clock, start = dt.datetime.now().astimezone(), hunt.week_start()
    reset = start + dt.timedelta(days=7)
    first, last = hunt.CFG["ai_hours"]
    opened = [j for j in s["jobs"][:40] if j["result"] != "duplicate"]
    sent = [j for j in opened if j["result"] in ("applied", "unconfirmed")]
    crew = [x for x in s["spend"] if x["who"] not in ("Skull Knight", "First run") and dt.datetime.fromisoformat(x["at"]) >= clock - dt.timedelta(days=7)]
    days = max(1, (clock - dt.datetime.fromisoformat(crew[0]["at"])).total_seconds() / 86400) if crew else 1
    m, own = s.get("plan") or {}, hunt.own_use(s)
    fresh = bool(m) and dt.datetime.fromisoformat(m["at"]) >= start   # a figure from before the week started over says nothing
    return {
        "plan_usd": hunt.PLAN_USD, "daily_share": hunt.CFG["daily_share"], "used": hunt.spent(s, start),
        "per_app": round(hunt.typical_apply(s) * min(3, len(opened) / len(sent) if sent else 1), 3),
        "other": round(sum(x["usd"] for x in crew) / days, 3) if crew else 3,
        "sent_today": sum(j["at"][:10] == clock.date().isoformat() for j in sent),
        "awake_left": max(0, min(1, (last - clock.hour - clock.minute / 60) / (last - first))),
        # Whole working days after today. The week starts over at 4 AM, before anyone is up, so that day isn't one of them.
        "full_days": max(0, (reset.astimezone().date() - clock.date()).days - 1),
        "days_left": (reset - clock).total_seconds() / 86400,
        # The real figure from Claude, and what the crew has used since it was read.
        "read": {"pct": 100 * m["week"], "at": m["at"], "since": hunt.spent(s, dt.datetime.fromisoformat(m["at"]))} if fresh else None,
        "own": 5 if own is None else own, "own_known": own is not None, "stop": 100 * hunt.FULL["week"],
    }


def spending(s, since):
    """Estimated dollars and trips for each crew member since a moment, biggest first."""
    out = {}
    for x in s["spend"]:
        if dt.datetime.fromisoformat(x["at"]) >= since:
            row = out.setdefault(x["who"], {"who": x["who"], "usd": 0, "trips": 0})
            row["usd"], row["trips"] = round(row["usd"] + x["usd"], 3), row["trips"] + 1
    return sorted(out.values(), key=lambda r: -r["usd"])


def rounds(s):
    """New jobs per hourly round. Before the watcher kept this list, the activity lines had the same counts."""
    kept = s.get("rounds", [])
    first = kept[0]["at"] if kept else "9999"
    old = [{"at": e["at"], "new": int(m[1])} for e in reversed(s["events"])
           if e["who"] == "Rickert" and e["at"] < first and (m := re.match(r"(\d+) new jobs?,", e["text"]))]
    return old + kept


def version():
    """Changes whenever the page itself does, so a tab that was left open knows to reload."""
    return "-".join(str((HERE / f).stat().st_mtime_ns) for f in ("site/index.html", "purse.js") if (HERE / f).exists())


@functools.lru_cache(maxsize=40)
def packed(path, changed):
    """A file squeezed for slow phone connections. Kept in memory until the file changes."""
    return gzip.compress(path.read_bytes())


def watching(s):
    """What Rickert reads: employers by name, job-board searches and alert-email senders."""
    src = json.loads((hunt.LEADS_DIR / "criteria.json").read_text())["sources"]
    known = hunt.companies(s)
    hunt.add_found({"sources": src}, known)
    looking = sorted(n for n, f in known.items() if not f.get("feed") and not f.get("via"))
    slugs = {x.lower() for kind in ("greenhouse", "lever", "ashby", "smartrecruiters") for x in src.get(kind, [])} | {b[1] for b in s["boards"]}
    names = sorted({*(x.replace("-", " ").title() for x in slugs), *(w["name"] for kind in ("workday", "oracle", "news_feeds", "small_boards", "sitemaps") for w in src.get(kind, [])), "Amazon", "Fox", "TeamWork Online (pro sports)"}, key=str.lower)
    boards = [f"Remotive: {t}" for t in src.get("remotive_searches", [])] + [f"{b}: {t}" for b in ("Himalayas", "Jobicy") for t in src.get("remote_board_searches", [])]
    return {"looking": looking, "employers": len(names), "names": names, "boards": boards, "mail": ["LinkedIn", "Indeed", "Glassdoor", "ZipRecruiter", "HiringCafe and other boards"]}


def floors():
    """Drew's own pay floor for each area, from criteria.json, so the money helper never suggests asking for less."""
    crit = json.loads((hunt.LEADS_DIR / "criteria.json").read_text())
    return {"Home": crit["lanes"]["creative"]["floor"], **{name: area[0] for name, area in crit["locations"]["city_areas"].items()}}


def with_pay(rows, jobs):
    """The interviews with their place and pay: from the application if this crew sent it, else from the prep sheet."""
    out, ready = [], prep.sheets(hunt.PREP)
    for i in rows:
        job = next((j for j in jobs if (j["employer"], j["title"]) == (i["employer"], i["title"])), None)
        sheet = json.loads(ready[i["prep"][6:]].read_text()) if not job and i["prep"][6:] in ready else {}
        out.append({**i, "location": job.get("location", "") if job else "",   # a prep sheet records no place (its "job" is a description)
                     "pay": job.get("pay", "") if job else sheet.get("pay", "")})
    return out


def data():
    """Everything the page shows, worked out fresh from the saved files."""
    s, live, dial = hunt.load(), running(), hunt.use_dial()
    told = {given["url"]: given["action"] for _, given in hunt.inbox()}   # answered on the page, not picked up yet
    for j in s["jobs"]:
        if hunt.stuck(s, j["url"]) is j and j["url"] in told:
            j["told"] = told[j["url"]]
    monday = (dt.date.today() - dt.timedelta(days=6)).isoformat()
    jobs, today = s["jobs"], dt.date.today().isoformat()
    sent = [j for j in jobs if j["result"] in ("applied", "unconfirmed")]
    crew = []
    for name in hunt.CREW:
        a = dict(s["agents"][name], name=name, next=next_time(s, name),
                 role={"Skull Knight": "applies to the jobs", "Schierke": "employer emails and records", "Irvine": "watches what recruiters find about you online",
                       "Grunbeld": "finds the sign-up pages for jobs that need an account"}.get(name) or leaderboard.SCOUTS[name])
        if a["status"] == "working" and not live:            # a crash can't leave someone "working" forever
            a.update(status="idle", doing="")
        crew.append(a)
    seen_at = s["last"].get("watch", "")
    crew.append({"name": "Rickert", "role": "keeps watch every hour for free, with a few short AI tune-ups a day", "next": "Every hour, day and night",
                 "status": "working" if live and s.get("watching") else "idle", "doing": "checking feeds and email", "last": seen_at,
                 "result": f"{s.get('watch', {}).get('postings', 0):,} postings checked" if seen_at else ""})
    for a in crew:                                           # his picture if there is one, else the portrait in faces.js
        path = f"/face/{a['name'].lower().replace(' ', '-')}.jpg"
        a["face"] = f"{path}?{FACES[path].stat().st_mtime_ns}" if FACES[path].exists() else ""
        if a["status"] == "resting":
            a["next"] = back_at(s)
    rows, read_at = tracker()
    midnight = dt.datetime.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
    start, end = hunt.CFG["ai_hours"]
    leads, lined_up = waiting(s)
    clock = dt.datetime.now().astimezone().isoformat()
    return {
        # Added for the end-to-end view. The page copes without them, so an older copy of this file still works.
        "leads": leads, "waiting": lined_up, "hold": hold(s), "trouble": troubles(s),
        "passes": [x for x in s.get("lessons", []) if x["who"] != "history"][-80:][::-1],
        "spend": {"week": spending(s, hunt.week_start()), "today": spending(s, max(midnight, hunt.week_start()))},
        "resting": [{"name": n, "why": f.get("why", ""), "until": f["until"]} for n, f in s.get("feeds", {}).items() if f.get("until", "") > clock],
        "online": dict(irvine.shown(irvine.load(hunt.SIGHTINGS)), at=s["last"].get("Irvine", "")),
        "now": hunt.now(), "version": version(), "live": live, "watch": dict(s.get("watch", {}), at=s["last"].get("watch", "")),
        "asleep": not start <= dt.datetime.now().hour < end, "crew": crew, "watching": watching(s), "board": leaderboard.standings(), "crowns": leaderboard.crowns()[:12], "deal": next_deal(s),
        "race_ends": (dt.date.fromisoformat(leaderboard.monday()) + dt.timedelta(days=6)).isoformat(),
        "today": sum(j["at"][:10] == today for j in sent), "week": sum(j["at"][:10] >= monday for j in sent), "most": hunt.CFG["max_applications_per_day"],
        "stages": {k: sum(r[2] == k for r in rows) for k in ("Applied", "Interviewing", "Closed")}, "tracker_at": read_at,
        "interviews": with_pay(prep.interviews(s, rows, hunt.PREP), jobs), "floors": floors(), "rounds": rounds(s), "learned": s.get("learned") or {"up": [], "down": [], "trying": [], "jobs": 0, "passed": 0, "resting": 0}, "checked": s.get("checked", 0),
        "used": hunt.spent(s, hunt.week_start()), "cap": hunt.week_cap(s), "share": hunt.CFG["plan_share"],
        "used_today": hunt.spent(s, max(midnight, hunt.week_start())), "cap_today": hunt.day_cap(s) or 0.01,
        "tight": s.get("tight") == hunt.week_start().isoformat(),
        "dial": dial, "pace": pace(s),
        "engine": hunt.CFG.get("engine", "auto"), "agy_available": hunt.agy_available(),
        "setup_needed": setup_api.setup_needed(),
        "resets": (hunt.week_start() + dt.timedelta(days=7)).isoformat(),
        "needs": [{**j, "signup": bool(door.waiting([j], hunt.held))} for j in jobs if j["result"] == "blocked" and not settled(j, rows)],
        "queue": sorted(({**j, "held": hunt.held(j)} for j in s["queue"]), key=lambda j: (bool(j["held"]), not j.get("drew_says"), -float(j.get("score") or 0))), "jobs": jobs[:40], "replies": s["replies"][:12], "events": s["events"][:80],
    }


def login(address):
    """The Tailscale account behind an address, or None. Shared-in people have a different one."""
    try:
        out = subprocess.run(["tailscale", "whois", "--json", address], capture_output=True, text=True, timeout=5, check=True).stdout
        return json.loads(out)["UserProfile"]["LoginName"] or None
    except (subprocess.SubprocessError, ValueError, KeyError, TypeError):
        return None


def allowed(address):
    """True for Drew's own devices. Answers are kept for five minutes; anything unclear is a no."""
    known, until = VISITORS.get(address, (False, 0))
    if time.time() > until:
        known = OWNER is not None and login(address) == OWNER
        VISITORS[address] = (known, time.time() + 300)
    return known


def me():
    """The words behind the sign-up room's buttons: Drew's details, for a box the filler missed."""
    his = hunt.drew()
    return {"My email": his["email"], "First name": his["first"], "Last name": his["last"]} if his else {}


def own():
    """This PC's own addresses: a visit from one of them means Drew is sitting at the Fedora PC. Worked out once."""
    if not OWN:
        OWN.update({"127.0.0.1", "::1"})
        try:
            OWN.update(subprocess.run(["tailscale", "ip"], capture_output=True, text=True, timeout=5).stdout.split())
        except (subprocess.SubprocessError, OSError):
            pass
    return OWN


def room(who=""):
    """What the sign-up room page shows. Asking also tells the room that Drew is still there.

    With accounts not in Bitwarden yet it also asks for the copy on the device he is looking from (`who`, its address):
    here on the Fedora PC it starts the copier, which shows its own password box; the M3 picks its turn up by asking /door/owed.
    """
    now = door.view()
    if who:
        if who in own() and not running() and door.wanted(who):
            # Not during a round: the vault is never open while an agent's browser is running on this PC.
            subprocess.run(["systemd-run", "--user", "--collect", "--unit=job-bitwarden", sys.executable, "-B", str(HERE / "accounts_to_bitwarden.py")],
                           capture_output=True, timeout=10)
    if now:
        door.SEEN.touch()
        return {"open": True, "me": me(), **{k: v for k, v in now.items() if k not in ("pid", "display", "xauthority")}}
    return {"open": False, "busy": running(), "unsaved": door.owed(), "waiting": len(door.waiting(hunt.load()["jobs"], hunt.held))}


def run_now():
    """Start a round at once, for the "Run now" button. False when one is already going."""
    if running():
        return False
    try:
        done = subprocess.run(["systemd-run", "--user", "--collect", "--unit=job-autopilot-now", "-p", "RuntimeMaxSec=4h",
                               sys.executable, "-B", str(HERE / "hunt.py"), "now"], capture_output=True, timeout=10)
        return done.returncode == 0
    except FileNotFoundError:
        # macOS / non-systemd Linux fallback: launch a detached background hunt process.
        subprocess.Popen([sys.executable, "-B", str(HERE / "hunt.py"), "now"], start_new_session=True)
        return True


def room_order(sent):
    """Carry out one order from the sign-up room: open it, a button, or a click or typing for the browser. ValueError if it is neither."""
    if not isinstance(sent, dict):
        raise ValueError("not an order")
    now, what = door.view(), sent.get("do")
    if what == "open":
        if not now and not running():
            # Its own service, so restarting this page never closes the room.
            subprocess.run(["systemd-run", "--user", "--collect", "--unit=job-door", sys.executable, "-B", str(HERE / "hunt.py"), "door"],
                           capture_output=True, timeout=10)
    elif now and what:
        door.say(what)
    elif now:
        door.press(now, sent)
    return {"ok": True}


class Page(BaseHTTPRequestHandler):
    """The page and its data, as Tailscale Serve asks for them."""

    def visitor(self):
        """The address of the device asking. Tailscale Serve passes it along in X-Forwarded-For; a direct visit shows it itself."""
        return (self.headers.get("X-Forwarded-For") or self.client_address[0]).split(",")[0].strip()

    def welcome(self):
        """True for the local user (in standalone mode) or for the Tailscale owner (when behind Tailscale Serve)."""
        if LOCAL_MODE:
            return self.client_address[0] in ("127.0.0.1", "::1")
        return OWNER is not None and self.headers.get("Tailscale-User-Login") == OWNER

    def do_HEAD(self):
        """The same checks without the content: Drew's homepage uses this to see that the page is up."""
        self.do_GET()

    def do_GET(self):
        """Answer one request, and never leave it hanging: anything that goes wrong inside becomes a plain 503.

        Without this, a file caught half-written (a prep sheet being saved, site/ in the middle of a rebuild) dropped
        the connection with no reply, and the page said the PC could not be reached."""
        try:
            self.send_get()
        except (BrokenPipeError, ConnectionResetError):
            pass                                             # the visitor left; nothing to tell them
        except Exception as err:                             # noqa: BLE001
            print(f"status: {self.path}: {type(err).__name__}: {err}", file=sys.stderr, flush=True)
            try:
                self.send_error(503)
            except OSError:
                pass

    def send_get(self):
        """Send the page, the data, a picture, or a refusal."""
        host = self.headers.get("Host", "").rsplit(":", 1)[0].lower()
        # The name check stops a hostile website from reading this page through Drew's own browser.
        if host not in HOSTS or not self.welcome():
            return self.send_error(403)
        if self.path.partition("?")[0] == "/door/screen":
            return self.stream()
        keep, squeezed = "no-store", False
        if self.path == "/door":
            # Loading the page is "Drew opened the room". The page's own once-a-second questions are not, so a room
            # left open never asks for Bitwarden again by itself.
            door.visit(self.visitor())
            body, kind = (SITE / "door.html").read_bytes(), "text/html; charset=utf-8"
        elif self.path == "/door/state":
            body, kind = json.dumps(room(self.visitor())).encode(), "application/json"
        elif self.path == "/door/owed":                      # asked once a minute by the Mac's Bitwarden watcher
            body, kind = json.dumps({"owed": door.owed(), "wanted": door.wanted(self.visitor())}).encode(), "application/json"
        elif self.path == "/":
            body, kind = (SITE / "index.html").read_bytes(), "text/html; charset=utf-8"
        elif asset := next((f for f in (SITE / "assets").glob("*") if self.path == f"/assets/{f.name}" and f.suffix in KINDS), None):
            body, kind = asset.read_bytes(), KINDS[asset.suffix]          # matched against the folder's own list, never a path from the visitor
            if asset.suffix in (".js", ".css") and "gzip" in self.headers.get("Accept-Encoding", ""):   # fonts and pictures are already packed
                body, squeezed = packed(asset, asset.stat().st_mtime_ns), True
            keep = "private, max-age=31536000, immutable"                 # the name changes whenever the content does
        elif self.path == "/data":
            body, kind = json.dumps(data()).encode(), "application/json"
            # Asked for every 5 seconds by every open tab, and it shrinks to about a seventh: worth packing each time.
            if "gzip" in self.headers.get("Accept-Encoding", ""):
                body, squeezed = gzip.compress(body, 3), True
        elif self.path == "/api/setup":
            body, kind = json.dumps(setup_api.get_state()).encode(), "application/json"
        elif self.path in ("/icon.svg", "/icon.png", "/favicon.ico"):    # the icon in the browser tab; some browsers only ask for the last one
            vector = self.path == "/icon.svg"
            body, kind = (HERE / ("icon.svg" if vector else "icon.png")).read_bytes(), "image/svg+xml" if vector else "image/png"
        elif self.path in ("/faces.js", "/purse.js"):
            body, kind = (HERE / self.path[1:]).read_bytes(), "text/javascript; charset=utf-8"
        elif (face := FACES.get(self.path.partition("?")[0])) and face.exists():
            body, kind = face.read_bytes(), "image/jpeg"     # only these fixed file names, never a path from the visitor
        elif self.path.startswith("/prep/") and (sheet := prep.sheets(hunt.PREP).get(self.path[6:])):
            body, kind = prep.page(json.loads(sheet.read_text())).encode(), "text/html; charset=utf-8"
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", keep)
        if squeezed:
            self.send_header("Content-Encoding", "gzip")
        # Scripts only from this server's own files (styles may still be written inline: the page's components do that).
        self.send_header("Content-Security-Policy", "default-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def stream(self):
        """The invisible screen as moving pictures, for as long as the visitor watches."""
        now = door.view()
        if not now or self.command == "HEAD":
            return self.send_error(404)
        film = door.film(now)
        try:
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=ffmpeg")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")      # no other website may show it
            self.end_headers()
            while part := film.stdout.read1(65536):
                self.wfile.write(part)
        except OSError:                                      # he closed the page
            pass
        finally:
            film.kill()
            film.wait()

    def do_POST(self):
        """Save sliders, answers, setup/resume, or start a round. Origin-checked so other websites cannot post here."""
        host = self.headers.get("Host", "").rsplit(":", 1)[0].lower()
        size = self.headers.get("Content-Length", "")
        origin = self.headers.get("Origin", "").lower().rstrip("/")
        allowed_origins = {HOME.rstrip("/").lower()} | ({f"http://127.0.0.1:{INSIDE}", f"http://localhost:{INSIDE}"} if LOCAL_MODE else set())
        ctype = self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        if host not in HOSTS or not self.welcome() or origin not in allowed_origins or ctype != "application/json":
            return self.send_error(403)
        max_bytes = 8_000_000 if self.path == "/api/resume" else 60_000
        if self.path not in ("/dial", "/answer", "/door", "/run", "/api/setup", "/api/resume") or not size.isdecimal() or int(size) > max_bytes:
            return self.send_error(400)
        try:
            if self.path == "/door":
                with TYPING:                                 # clicks and letters must arrive in order
                    body = json.dumps(room_order(json.loads(self.rfile.read(int(size))))).encode()
                return self.answer(body)
            if self.path == "/run":
                self.rfile.read(int(size))                   # nothing in it matters: the button has no settings
                return self.answer(b'{"ok": true}') if run_now() else self.send_error(409)
            with SAVING:                                     # two quick changes must not overwrite each other
                sent = json.loads(self.rfile.read(int(size)))
                if self.path == "/api/setup":
                    body = json.dumps(setup_api.save_setup(sent)).encode()
                elif self.path == "/api/resume":
                    body = json.dumps(setup_api.save_resume(sent)).encode()
                elif self.path == "/dial":
                    body = json.dumps(hunt.set_dial(sent)).encode()
                else:
                    body = json.dumps(hunt.put_answer(hunt.load(), sent)).encode()
        except subprocess.SubprocessError:
            return self.send_error(503)
        except ValueError as err:                            # not JSON, not a setting, or invalid setup input
            return self.answer(json.dumps({"error": str(err)}).encode(), code=400)
        self.answer(body)

    def answer(self, body, code=200):
        """Send a short JSON reply."""
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        """Stay quiet: the page asks for data every few seconds."""


class OldDoor(Page):
    """The plain http address: checks the visitor the same way, then points them to https."""

    def do_POST(self):
        """Nothing can be changed through the old address."""
        self.send_error(403)

    def do_GET(self):
        """Send Drew's devices to the https page; everyone else gets a refusal."""
        host = self.headers.get("Host", "").rsplit(":", 1)[0].lower()
        if host not in HOSTS or not allowed(self.client_address[0]):
            return self.send_error(403)
        self.send_response(302)                              # not permanent, so browsers never remember it
        self.send_header("Location", HOME)
        self.send_header("Content-Length", "0")
        self.end_headers()


if __name__ == "__main__":
    # Use Tailscale Serve when running on a Tailscale-hosted box; otherwise run cleanly on 127.0.0.1 for local desktop use.
    use_ts = bool(shutil.which("tailscale")) and os.environ.get("GES_LOCAL") != "1"
    if use_ts:
        try:
            address = subprocess.run(["tailscale", "ip", "-4"], capture_output=True, text=True, check=True, timeout=3).stdout.split()[0]
            OWNER = login(address)
            if OWNER is not None:
                name = json.loads(subprocess.run(["tailscale", "status", "--json"], capture_output=True, text=True,
                                                 check=True, timeout=3).stdout)["Self"]["DNSName"].rstrip(".").lower()
                HOSTS = {address, name, name.split(".")[0]}
                HOME = f"https://{name}:{SECURE}/"
                threading.Thread(target=ThreadingHTTPServer((address, PORT), OldDoor).serve_forever, daemon=True).start()
                threading.Thread(target=watchdog, daemon=True).start()
                ThreadingHTTPServer(("127.0.0.1", INSIDE), Page).serve_forever()
        except Exception:
            pass
    LOCAL_MODE = True
    HOSTS = {"127.0.0.1", "localhost"}
    HOME = f"http://127.0.0.1:{INSIDE}/"
    print(f"Good Economy Simulator ready at {HOME}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", INSIDE), Page).serve_forever()
