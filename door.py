"""Grunbeld's work: sign-up pages for employers that want an account, and the room where Drew makes the accounts.

Two halves:
    1. Grunbeld (cheap model, during a round) walks from each stuck job to the employer's real sign-up or sign-in page and
       writes the address down. He is given no tool that can type, so he can't create an account even by mistake.
    2. The sign-up room (`hunt.py door`, no AI) opens those pages one after another in the Skull Knight's own browser on
       the invisible screen. status.py shows that screen on the page /door and passes on Drew's clicks and typing.
       fill.js opens the sign-up form, fills in his email and name, ticks the terms and presses the last button.
       He enters any code. "Done" puts the job back in line.
    3. Accounts without Drew (`auto`, no AI, since 2026-12-28, his request: "I want that to be automatic"). During a round
       the same pages are opened with nobody watching. Plain code makes a random password, saves it in accounts.json,
       types it into the form and presses Create Account. An "I am human" check or an emailed code still waits for Drew
       in the room. accounts_to_bitwarden.py, run on the Mac, copies the accounts into his Bitwarden vault.

Why it works this way: no AI model ever sees a password. They are made, kept and typed by this file and fill.js only,
and accounts.json lives outside every folder an agent may read. CAPTCHAs and codes stay Drew's. Making the account in
this browser means the sign-in is there when the Skull Knight applies. What Drew types in the room goes straight to the
browser: it is never saved, logged or put in a program's arguments, where other programs could see it.

The room and the status page are two programs. They talk through three small files in the work folder:
    room.json   what is open now (written by the room, removed when it closes)
    room-say    the last button Drew pressed: next, skip or close (written by the page, removed once read)
    room-seen   touched while Drew has the page open, so a forgotten room closes by itself
"""
import fcntl
import json
import os
import re
import secrets
import select
import string
import subprocess
import time
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
WORK = Path.home() / ".local/share/job-autopilot"
ROOM, SAY, SEEN = WORK / "room.json", WORK / "room-say", WORK / "room-seen"
# The accounts the crew made: site, login and password. Outside WORK and the repo on purpose, so no agent's tools reach it.
VAULT = Path.home() / ".config/job-autopilot/accounts.json"
# Bitwarden: VISIT is touched when Drew looks at the room with accounts not yet in his vault; ASKED when this Mac was told.
VISIT, ASKED = WORK / "bitwarden-visit", WORK / "bitwarden-asked"
SIGNIN = VAULT.parent / "signin.js"                          # what signs the Skull Knight's browser in for the job at hand; see `signin`
SIGNS = "!#%*-_"                                             # the signs every hiring system seen so far allows in a password
WIDE, HIGH = 1440, 1000                                      # the invisible screen, as hunt.screen() makes it
IDLE, LONGEST = 600, 5400                                    # seconds: nobody watching, and the most one sitting may hold up the crew
WALL = re.compile(r"account|sign.?in|log.?in|password", re.I)
# Hiring systems many employers use. On any other address the room tells Drew to check it before typing a password.
SYSTEMS = ("myworkdayjobs.com", "myworkdaysite.com", "successfactors.com", "successfactors.eu", "sapsf.com", "oraclecloud.com", "taleo.net",
           "njoyn.com", "peopleadmin.com", "greenhouse.io", "lever.co", "ashbyhq.com", "smartrecruiters.com", "paradox.ai", "oli.vi",
           "ultipro.com", "ukg.com", "adp.com", "jobvite.com", "workable.com", "bamboohr.com", "dayforcehcm.com", "paycomonline.net", "paylocity.com")
# What an unattended try ended with, and the words the page shows for it.
ENDS = {"in": "", "human": "It asks for an \"I am human\" check.", "code": "The account is made. It wants a code or link from your email.",
        "refused": "The site refused the form. Maybe there is an account already.", "stuck": "Otis found no sign-up form he could finish on this page."}
# Looks at the open page without touching it: password boxes showing, a human check, and words about confirming an email.
PROBE = """(() => { const seen = e => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 8 && getComputedStyle(e).visibility !== 'hidden'; };
  const text = (document.body ? document.body.innerText : '').slice(0, 6000);
  return {boxes: [...document.querySelectorAll('input[type=password]')].filter(seen).length,
          human: [...document.querySelectorAll('iframe')].filter(seen).some(f => /captcha|challenge|incapsula|turnstile/i.test(f.src + f.title)),
          code: /verif(y|ication) (my |your |the |this )?(e-?mail|code|account|identity|link)|(e-?mail|account) verification|verification e-?mail|confirm your e-?mail|check your (e-?mail|inbox)|activation (link|code)|one-time (code|passcode)/i.test(text)}; })()"""
# Hiring systems whose sign-in page only shows when you come from a job's own Apply button. SuccessFactors gives the very same
# address to its job search, so opening the saved address shows no form at all (Cox Media and The Free Press, 2026-12-28).
VIA_POSTING = ("sapsf.com", "successfactors.com", "successfactors.eu")
# Presses that Apply button, once. It fills in nothing.
APPLY = """(() => { if (window.__applied) return {}; const go = [...document.querySelectorAll('a.dialogApplyBtn, a[href*="/talentcommunity/apply/"]')].find(e => e.getClientRects().length);
  if (go) { window.__applied = true; go.click(); } return {}; })()"""
KINDS = ("new", "signin", "code", "closed", "none")
# The keys the page may press, by their browser name.
KEYS = {"Enter": "Return", "Tab": "Tab", "BackTab": "shift+Tab", "Backspace": "BackSpace", "Delete": "Delete", "Escape": "Escape", "ArrowUp": "Up",
        "ArrowDown": "Down", "ArrowLeft": "Left", "ArrowRight": "Right", "Home": "Home", "End": "End", "SelectAll": "ctrl+a", "Back": "alt+Left"}


def waiting(jobs, held=lambda j: ""):
    """The jobs stopped by an account or sign-in, leaving out finished ones and hiring systems on hold."""
    return [j for j in jobs if j.get("result") == "blocked" and not j.get("done") and j.get("reply") in (None, "", "question") and not held(j)
            and (j.get("needs") == "account" or not j.get("needs") and WALL.search(j.get("note", "")))]


def host(url):
    """The site name of a secure web address, or "" for anything else."""
    try:
        parts = urlsplit(str(url))
        return (parts.hostname or "").lower() if parts.scheme == "https" and not parts.username else ""
    except ValueError:
        return ""


def trusted(url, employer):
    """True for a well-known hiring system, or a site with the employer's name in its own domain."""
    name = host(url)
    if any(name == s or name.endswith("." + s) for s in SYSTEMS):
        return True
    own = name.split(".")[-2:-1]                             # "bowdoin" in careers.bowdoin.edu, so a look-alike subdomain doesn't count
    return bool(own) and own[0] in re.sub(r"[^a-z0-9 ]", "", employer.lower()).split()


def way_in(j):
    """The page to open first: the job posting on systems in VIA_POSTING, else the sign-up page itself."""
    name = host(j.get("door"))
    posting = j.get("door_from") or j["url"]
    return posting if any(name == s or name.endswith("." + s) for s in VIA_POSTING) and host(posting) else j.get("door") or j["url"]


# ---------- Grunbeld ----------

def brief(text, jobs):
    """Grunbeld's instructions, filled in with the jobs to look at."""
    return text.format(jobs=json.dumps([{k: j.get(k, "") for k in ("employer", "title", "location", "url", "note")} for j in jobs], indent=1))


def note(jobs, got):
    """Write what Grunbeld found onto each job. Returns how many pages he found. Every job counts as tried, found or not."""
    found = 0
    answers = {d.get("url"): d for d in (got or {}).get("doors", []) if isinstance(d, dict)}
    for j in jobs:
        d = answers.get(j["url"], {})
        j["door_tries"] = j.get("door_tries", 0) + 1
        if d.get("kind") in KINDS:
            j["door_kind"], j["door_steps"] = d["kind"], str(d.get("steps") or "")[:200]
        if host(d.get("door")):
            j["door"], found = d["door"], found + 1
        if host(d.get("from")):
            j["door_from"] = d["from"]
    return found


def from_note(jobs):
    """Take the sign-up page from the Skull Knight's own note when Grunbeld hasn't looked yet. Returns how many it filled in.

    Why: a job blocked late in a round reached the room before Grunbeld's turn, so the room had no page to work with.
    Nothing was filled in and no account was written down; Drew signed in by hand, his browser forgot that when it
    closed, and the application stopped at the same sign-in again (2026-12-31).
    Only a known site counts, because the note is an AI's text. Where the crew already has a working account, Grunbeld
    looks instead: making a second one there would only be refused.
    """
    found = 0
    for j in jobs:
        if j.get("door"):
            continue
        links = [u.rstrip(".,;:)]'\"") for u in re.findall(r"https://[^\s<>\"]+", str(j.get("note") or ""))]
        link = next((u for u in links if trusted(u, j["employer"])), "")
        if link and accounts().get(page({**j, "door": link}), {}).get("state") != "made":
            j.update(door=link, door_kind="new", door_steps="Let Otis fill this in: a sign-in you do by hand is forgotten when the room closes.")
            found += 1
    return found


# ---------- the accounts the crew made ----------

def accounts():
    """Every account in the book, as {"site employer": {...}}. Empty when there is none or the file can't be read."""
    try:
        return json.loads(VAULT.read_text())
    except (OSError, ValueError):
        return {}


def keep(book):
    """Save the book, readable only by this user."""
    VAULT.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    write(VAULT, json.dumps(book, indent=1))


def password():
    """A new random password: 16 characters, starting with a letter, with a capital, a small letter, a digit and a sign."""
    letters = string.ascii_letters + string.digits + SIGNS
    while True:
        p = "".join(secrets.choice(letters) for _ in range(16))
        if p[0].isalpha() and all(any(c in group for c in p) for group in (string.ascii_lowercase, string.ascii_uppercase, string.digits, SIGNS)):
            return p


def page(j):
    """The book's name for this job's account: the site and the employer, because many employers share one hiring system."""
    return f"{host(j.get('door', ''))} {j['employer']}"


def account(j, me):
    """This job's account from the book, written down now if it is new. Saved before it is typed anywhere, so a password is never lost."""
    book = accounts()
    if page(j) not in book:
        book[page(j)] = {"employer": j["employer"], "url": j["door"], "email": me["email"], "user": re.sub(r"[^a-z0-9]", "", (me["first"] + me["last"]).lower()),
                         "login": "", "password": password(), "state": "new", "at": time.strftime("%Y-%m-%d %H:%M")}
        keep(book)
    return book[page(j)]


def unconfirmed():
    """The accounts whose emailed confirmation link has not been opened yet, as {name in the book: account}."""
    return {k: a for k, a in accounts().items() if a.get("state") in ("sent", "made") and not a.get("confirmed")}


def confirm(browser, links, pause):
    """Open the emailed confirmation link of each account that has one. Returns the employers confirmed.

    A link is only opened when it is on the exact site of an account the crew made, so a stranger's email can't
    send the browser anywhere else.
    """
    out = []
    for name, a in unconfirmed().items():
        link = next((l for l in links if host(l) and host(l) == host(a["url"]) and "/activate/" in l), None)
        if link:
            browser.open(link)
            pause(6)
            book = accounts()
            book[name].update(state="made", confirmed=True)
            keep(book)
            out.append(a["employer"])
    return out


def owed():
    """How many finished accounts are not in Drew's Bitwarden vault yet."""
    return sum(1 for a in accounts().values() if a.get("state") == "made" and not a.get("saved"))


def visit(who):
    """Drew is looking at the room page from the device at address `who`. With accounts owed, that asks for a copy
    into Bitwarden on that same device, at most once in half an hour."""
    if owed() and (not ASKED.exists() or time.time() - ASKED.stat().st_mtime > 1800):
        write(VISIT, who)


def wanted(who):
    """True once per visit, and only for the device that made it: the one Drew is sitting at gets the prompt.

    The M3 asks this once a minute (accounts_to_bitwarden.py --if-wanted); the status page asks it for the Fedora PC itself.
    """
    if VISIT.exists() and owed() and VISIT.read_text() == who:
        VISIT.unlink()
        ASKED.touch()
        return True
    return False


def saved(names):
    """Note which accounts are in the vault now. The Mac calls this over SSH after a copy."""
    book = accounts()
    for name in names:
        if name in book:
            book[name]["saved"] = True
    keep(book)


def mark(j, **change):
    """Note something about a job's account: how far it got, or the login name the form took."""
    book = accounts()
    if page(j) in book:
        book[page(j)].update(change)
        keep(book)


# The Skull Knight's browser runs this in every page (Playwright's --init-script). It holds one account at most, acts only
# on that account's own site, and only on a sign-in form: one password box. It fills the form; he presses the button.
# The name box is the one in the password's own form: CGI shows a "Create profile" email box above it.
# Workday serves one employer at two addresses (acme.wd5.myworkdayjobs.com and wd5.myworkdaysite.com/recruiting/acme/...): `also` is the second.
SIGNER = """(() => { const a = ACCOUNT; if (!a || window.top !== window) return;
  if (location.host !== a.host && !(a.also && location.host === a.also.host && location.pathname.includes(a.also.path))) return;
  const seen = e => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 8 && getComputedStyle(e).visibility !== 'hidden'; };
  const put = (box, words) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, words); for (const what of ['input', 'change', 'blur']) box.dispatchEvent(new Event(what, {bubbles: true})); };
  const about = b => [b.name, b.id, b.autocomplete, b.placeholder, b.getAttribute('aria-label'), ...[...(b.labels || [])].map(l => l.innerText)].filter(Boolean).join(' ');
  setInterval(() => { const secret = [...document.querySelectorAll('input[type=password]')].filter(seen);
    if (secret.length !== 1 || secret[0].value) return;
    const names = [...document.querySelectorAll('input:not([type]), input[type=text], input[type=email]')].filter(seen).filter(b => /e-?mail|user|login/i.test(about(b)));
    const name = names.find(b => b.form && b.form === secret[0].form) || names[0];
    if (!name) return;
    if (!name.value) put(name, a.login);
    put(secret[0], a.password); }, 1000); })()"""


def signin(job=None):
    """Set which account the Skull Knight's browser may sign in to: the one the crew made for this job's employer, or none.

    Why: his browser forgets a sign-in when it closes, and he may never type a password. So hunt.py calls this before each
    application and again, with nothing, after it. The file is outside every folder he can read. True when an account was set.
    """
    own = next((a for a in accounts().values() if job and a["employer"] == job["employer"] and a.get("state") == "made"), None)
    VAULT.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    workday = re.fullmatch(r"([\w-]+)\.(wd\d+)\.myworkdayjobs\.com", host(own["url"])) if own else None
    write(SIGNIN, SIGNER.replace("ACCOUNT", json.dumps(own and {
        "host": host(own["url"]), "login": own.get("login") or own["email"], "password": own["password"],
        "also": workday and {"host": f"{workday[2]}.myworkdaysite.com", "path": f"/recruiting/{workday[1]}/"}}), 1))
    return bool(own)


# ---------- the room ----------

def view():
    """What the room shows now, or None when it is closed. A room that crashed counts as closed."""
    try:
        now = json.loads(ROOM.read_text())
        os.kill(now["pid"], 0)
        return now
    except (OSError, ValueError, KeyError):
        return None


def write(path, text):
    """Save a small file in one step, readable only by this user."""
    tmp = path.with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
        f.write(text)
    os.replace(tmp, path)


def say(what):
    """Pass a button press from the page to the room."""
    if what not in ("next", "skip", "close"):
        raise ValueError(what)
    write(SAY, what)


def heard():
    """The button Drew pressed since last time, or ""."""
    try:
        what = SAY.read_text()
        SAY.unlink()
        return what
    except OSError:
        return ""


class Browser:
    """The Skull Knight's browser with a private line to it, for opening pages and filling in Drew's email and name.

    The line is a pair of pipes only this program holds, so nothing else on the PC or the network can use it.
    """

    def __init__(self, command, env):
        """Start it. Chromium-style browsers listen on file 3 and answer on file 4; the small shell line puts the pipes there."""
        hear, tell = os.pipe(), os.pipe()
        high = [fcntl.fcntl(fd, fcntl.F_DUPFD, 20) for fd in (hear[0], tell[1])]
        self.run = subprocess.Popen(["bash", "-c", f'exec "$@" 3<&{high[0]} 4>&{high[1]}', "bash", *command, "--remote-debugging-pipe", "about:blank"],
                                    env=env, pass_fds=high, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for fd in (*high, hear[0], tell[1]):
            os.close(fd)
        self.out, self.back, self.last, self.tab = os.fdopen(hear[1], "wb", 0), tell[0], 0, ""
        self.rest = b""

    def ask(self, method, session="", **params):
        """Give one order and wait for its answer, ten seconds at most. {} when it failed: Drew can always do the step by hand."""
        self.last += 1
        order = {"id": self.last, "method": method, "params": params, **({"sessionId": session} if session else {})}
        until = time.time() + 10
        try:
            self.out.write(json.dumps(order).encode() + b"\0")
            while time.time() < until:
                while b"\0" in self.rest:
                    line, self.rest = self.rest.split(b"\0", 1)
                    got = json.loads(line)
                    if got.get("id") == self.last:
                        return got.get("result", {})
                if select.select([self.back], [], [], 0.5)[0]:
                    more = os.read(self.back, 1 << 16)
                    if not more:
                        break
                    self.rest += more
        except (OSError, ValueError):
            pass
        return {}

    def open(self, url):
        """Show one page and close every other tab, the ones left from earlier applications too."""
        new = self.ask("Target.createTarget", url=url).get("targetId", "")
        for t in self.ask("Target.getTargets").get("targetInfos", []):
            if new and t["type"] == "page" and t["targetId"] != new:
                self.ask("Target.closeTarget", targetId=t["targetId"])
        self.tab = self.ask("Target.attachToTarget", targetId=new, flatten=True).get("sessionId", "") if new else ""

    def forget(self, site):
        """Drop this browser's cookies for one site, so it is signed out there."""
        self.ask("Storage.clearDataForOrigin", self.tab, origin=f"https://{site}", storageTypes="cookies")

    def fill(self, site, script):
        """Fill in the open page, but only while it is still on the site Grunbeld found. Returns what fill.js says it did, {} for nothing."""
        where = self.ask("Runtime.evaluate", self.tab, expression="location.host", returnByValue=True).get("result", {}).get("value", "")
        if self.tab and where and where == site:
            did = self.ask("Runtime.evaluate", self.tab, expression=script, returnByValue=True).get("result", {}).get("value")
            return did if isinstance(did, dict) else {}
        return {}

    def look(self):
        """What the open page shows now (see PROBE), or {} when it can't be read, such as in the middle of loading."""
        got = self.ask("Runtime.evaluate", self.tab, expression=PROBE, returnByValue=True).get("result", {}).get("value") if self.tab else None
        return got if isinstance(got, dict) else {}

    def close(self):
        """A polite stop, so the browser saves its sign-ins first."""
        self.run.terminate()
        try:
            self.run.wait(15)
        except subprocess.TimeoutExpired:
            self.run.kill()
        self.out.close()
        os.close(self.back)


def filler(j, me):
    """The script that fills in Drew's details on this job's page, or "" when his details don't belong there.

    A new account gets a password from the book. A sign-in page is only filled when the book holds an account the crew
    finished making there: an account Drew made himself, maybe under another email, is his to sign in to. Never on a site that isn't known.
    """
    kind = j.get("door_kind")
    if not me.get("email") or not trusted(j.get("door", ""), j["employer"]):
        return ""
    if kind == "signin" and accounts().get(page(j), {}).get("state") != "made":
        return ""
    if kind not in ("new", "code", "signin"):
        return ""
    own = account(j, me) if kind != "code" else {}
    details = {**me, "user": own.get("user", ""), "login": own.get("login", ""), "password": own.get("password", ""), "create": kind == "new", "signin": kind == "signin"}
    return (HERE / "fill.js").read_text().replace("ME,", json.dumps(details) + ",", 1)


def attempt(browser, j, script, wait, pause):
    """Make one account with nobody watching. Returns how it ended, one of ENDS.

    Steps: open the page, let fill.js fill and send the form, then only watch. After the form is sent nothing is filled
    in again, so a refused form is never sent twice. No password box left means he is in.
    """
    site, first = host(j["door"]), way_in(j)
    sent, until = 0, time.time() + wait + (40 if first != j["door"] else 0)      # going by the posting is three slow pages more
    browser.open(first)
    if first != j["door"]:
        browser.forget(site)                                 # employers share one address there: still signed in at Cox Media, he got no form for Paramount
    while time.time() < until:
        pause(1.5)
        if not sent:
            if first != j["door"]:
                browser.fill(host(first), APPLY)             # does nothing once he is past the posting
            did = browser.fill(site, script)
            if did.get("login"):
                mark(j, login=did["login"])
            if did.get("did") == "human" or (not did.get("did") and browser.look().get("human")):
                return "human"                               # also a check that stands in front of the whole site (Bowdoin's)
            if did.get("did") in ("sent", "signed"):
                sent = time.time()
                mark(j, state="sent")
            continue
        now = browser.look()
        if now.get("human"):
            return "human"
        if now and time.time() - sent > 4:
            if now.get("boxes", 0) < 2 and now.get("code"):  # the sign-up form is gone and the page asks to confirm an email
                return "code"
            if not now.get("boxes"):                         # no form at all: he is in
                return "in"
            if time.time() - sent > 15:
                return "refused"
    return "refused" if sent else "stuck"


def auto(jobs, start, hidden, done, me, wait=50, pause=time.sleep, mail=lambda: []):
    """Make the accounts that need nothing from Drew, one site after another. Returns how many it finished.

    `mail` gives the confirmation links from his inbox (job_mail.verify_links). They are opened before the sign-ups, for
    accounts from an earlier round, and once more after them, for the ones just made. A waiting job whose account
    got confirmed goes back in line.

    Each job is tried twice at most (`door_auto`), and what stopped it is written on the job (`door_note`) for the room.
    While it works, room.json says so, which lets the status page show the browser live and keeps the room shut.
    """
    # Not a second sign-up where the crew's account already stands: that job only waits for its confirmation link.
    todo = [j for j in jobs if j.get("door") and j.get("door_auto", 0) < 2 and j.get("door_kind") in ("new", "signin")
            and not (j["door_kind"] == "new" and accounts().get(page(j), {}).get("state") == "made") and filler(j, me)]
    links = mail() if todo or unconfirmed() else []
    if not todo and not any(host(l) == host(a["url"]) for a in unconfirmed().values() for l in links):
        return 0
    made, sent, back = 0, False, []
    SEEN.touch()
    browser = start({**os.environ, **hidden})

    def confirmed():
        """Open the links that have come, and put the waiting jobs of those accounts back in line."""
        count = 0
        for name in confirm(browser, links, pause):
            for j in [j for j in jobs if j["employer"] == name and j not in back]:
                j["door_note"] = ""
                back.append(j)
                done(j)
                count += 1
        return count

    try:
        made += confirmed()
        for i, j in enumerate(todo):
            write(ROOM, json.dumps({"pid": os.getpid(), "display": hidden["DISPLAY"], "xauthority": hidden["XAUTHORITY"], "at": i + 1, "of": len(todo), "auto": True,
                                    "employer": j["employer"], "title": j["title"], "site": host(j["door"]), "known": True, "found": True,
                                    "kind": j["door_kind"], "steps": "Otis is doing this one by himself.", "setup": False}))
            j["door_auto"] = j.get("door_auto", 0) + 1
            end = attempt(browser, j, filler(j, me), wait, pause)
            j["door_note"] = ENDS[end]
            sent = sent or end != "human" and accounts().get(page(j), {}).get("state") == "sent"
            if end in ("in", "code"):
                mark(j, state="made")
            if end == "in":
                back.append(j)
                done(j)
                made += 1
            elif end == "code":
                j["door_kind"] = "code"                      # the account exists: what is left is the code, in the room
            if browser.run.poll() is not None:
                break
        if sent and browser.run.poll() is None:              # a form went off just now: give its email a moment to arrive
            ROOM.unlink(missing_ok=True)
            pause(25)
            links = mail()
            made += confirmed()
        return made
    finally:
        ROOM.unlink(missing_ok=True)
        browser.close()


def sit(jobs, start, hidden, done, me=None):
    """Open each job's sign-up page in turn until Drew has been through them all, closes the room, or walks away.

    `start(env)` starts the browser, `hidden` is the invisible screen, `me` his email and name, and `done(job)` puts a job
    back in line. Steps: open the page, tell status.py what is showing, keep filling in what appears, wait for a button, repeat.
    Returns how many Drew finished.
    """
    began, finished = time.time(), 0
    heard()                                                  # a press left over from last time doesn't count
    SEEN.touch()
    browser = start({**os.environ, **hidden})
    try:
        for i, j in enumerate(jobs):
            url, script, looked = j.get("door") or j["url"], filler(j, me or {}), 0
            sent = False                                     # once the form went off nothing is filled in again, so a refused form isn't sent twice
            first = way_in(j)
            browser.open(first)
            write(ROOM, json.dumps({"pid": os.getpid(), "display": hidden["DISPLAY"], "xauthority": hidden["XAUTHORITY"], "at": i + 1, "of": len(jobs),
                                    "employer": j["employer"], "title": j["title"], "site": host(url), "known": bool(j.get("setup")) or trusted(url, j["employer"]),
                                    "found": bool(j.get("door")), "kind": j.get("door_kind", ""), "setup": bool(j.get("setup")),
                                    "steps": " ".join(filter(None, [j.get("door_note", ""), j.get("door_steps", "")]))}))
            while not (what := heard()):
                if time.time() - SEEN.stat().st_mtime > IDLE or time.time() - began > LONGEST or browser.run.poll() is not None:
                    return finished
                if script and not sent and time.time() - looked > 1.5:
                    if first != url:
                        browser.fill(host(first), APPLY)
                    did = browser.fill(host(url), script) or {}
                    if did.get("login"):
                        mark(j, login=did["login"])
                    if did.get("did") in ("sent", "signed"):
                        sent = True
                        mark(j, state="made")                # Drew is watching: he presses "next" only if it worked
                    looked = time.time()
                time.sleep(0.3)
            if what == "close":
                return finished
            if what == "next" and not j.get("setup"):
                done(j)
                finished += 1
        return finished
    finally:
        ROOM.unlink(missing_ok=True)
        browser.close()


def number(value, most):
    """A place on the screen as a whole number. Anything else is refused."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= most:
        raise ValueError("not on the screen")
    return str(int(value))


def orders(sent):
    """One click, scroll, key or piece of typing from the page, as (xdotool arguments, text for its input)."""
    if "text" in sent:
        text = sent["text"]
        if not isinstance(text, str) or not 0 < len(text) <= 300 or not text.isprintable():
            raise ValueError("not typing")
        return ["type", "--clearmodifiers", "--delay", "12", "--file", "-"], text      # through its input, so it shows in no process list
    if "key" in sent:
        if sent["key"] not in KEYS:
            raise ValueError("not a key")
        return ["key", "--clearmodifiers", KEYS[sent["key"]]], ""
    move = ["mousemove", number(sent.get("x"), WIDE - 1), number(sent.get("y"), HIGH - 1)]
    if sent.get("scroll") in ("up", "down"):
        return [*move, "click", "--repeat", "4", "--delay", "10", "4" if sent["scroll"] == "up" else "5"], ""
    return [*move, "click", "1"], ""


def screen_env(now):
    """The settings that point a program at the invisible screen."""
    return {**os.environ, "DISPLAY": now["display"], "XAUTHORITY": now["xauthority"]}


def press(now, sent):
    """Do on the invisible screen what Drew did on the page."""
    args, text = orders(sent)
    subprocess.run(["xdotool", *args], input=text, text=True, env=screen_env(now), timeout=15, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def film(now):
    """A program that sends the invisible screen as a stream of pictures, five a second."""
    return subprocess.Popen(["ffmpeg", "-loglevel", "quiet", "-f", "x11grab", "-framerate", "5", "-video_size", f"{WIDE}x{HIGH}", "-i", now["display"],
                             "-q:v", "5", "-f", "mpjpeg", "-"], env=screen_env(now), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
