#!/usr/bin/env python3
"""How Rickert learns. Plain counting, no AI, so it is free and every opinion can be explained.

He learns three things, once an hour, from what really happened to the jobs he found:

    1. What a good job looks like. Every word of a title, every employer and every place gets a score
       from the jobs scouts brought back, applications, interviews, and the jobs scouts passed over.
       The scores decide the ORDER of the waiting list, so scouts read the likeliest jobs first.
    2. New job titles. When scouts bring back good jobs from two employers under a wording his filter
       doesn't know, he starts trying that wording, a few jobs at a time. If scouts keep passing, he stops.
    3. When to leave a site alone. One that keeps failing or says "too many requests" is rested, longer
       each time, and read normally again as soon as it answers.

What he can never do: change Drew's rules. Pay floors, cities, ruled-out employers and ruled-out title words
in criteria.json are checked by job_leads.classify before anything here is asked. A low score only moves a
job down the list. Two of every twelve jobs a scout gets are picked from further down, so a wrong opinion
gets the chance to be corrected.

Up to three times a day a Claude model looks over his shoulder (tune.md, hunt.tune). It only returns suggestions;
take_advice below decides what is allowed, and every one of them expires.

Used by hunt.py; the page shows the result. Everything is worked out again from the saved records each time,
so nothing can be counted twice and no bad guess gets stuck. Standard library only.
"""
import datetime as dt
import json
import random
import re

SMALL = set("and or of the for in on at to a an with by from - i ii iii us usa remote hybrid contract".split())
# How strongly each result counts as good. An application only shows that the job passed the checks,
# so it counts no more than a scout's find. What teaches most is an employer writing back.
WORTH = {"offer": 5, "interview": 3, "applied": 1, "found": 1}
SEEDED, SENT, SILENT, HUMAN, REJECTED = 0.5, 0.5, 0.1, 1.5, -0.5          # an old-system find, a tracker row with no answer yet, a person replied, a rejection. SILENT: no answer after 30 days
ANSWERS = {"none": 0, "": 0, "rejected": 1, "reply": 2, "interview": 3, "offer": 4}   # the furthest an application got
MISFIT = {"title", "management", "newsroom", "place", "pay", "years", "contract", "other"}   # passed over because it didn't suit Drew
MOST_NEW_TITLES, NEW_PER_ROUND = 5, 3
ADVICE_DAYS = 21                                             # a tune-up's suggestions fade, so an old mistake can't stay


def key(employer, title):
    """Employer plus title in a plain form, to spot the same job from two sources."""
    return re.sub(r"[^a-z0-9]+", " ", f"{employer} {title}".lower()).strip()


def words(title):
    """The meaningful words of a title, in order, without what is in brackets."""
    return [w for w in re.findall(r"[a-z][a-z/&]+", re.sub(r"\([^)]*\)", " ", title.lower())) if w not in SMALL]


def traits(title, employer="", place=""):
    """What can be learned from one job: its words, word pairs, employer and place."""
    w = words(title)
    out = {*w, *(f"{a} {b}" for a, b in zip(w, w[1:]))}
    if employer:
        out.add("at " + re.sub(r"[^a-z0-9]+", " ", employer.lower()).strip())
    if place:
        first = re.sub(r"\([^)]*\)|\bremote\b", " ", place.lower()).split(",")[0].strip(" -")
        out.add("in " + first if first else "remote")
    return out


def blame(its, why):
    """The traits a passed job counts against. The wrong city says nothing about the title, for example."""
    kind = lambda t: "place" if t == "remote" or t.startswith("in ") else "employer" if t.startswith("at ") else "pair" if " " in t else "word"
    fair = {"place": {"place"}, "pay": {"employer", "pair"}, "contract": {"employer", "pair"}}.get(why, {"word", "pair", "employer"})
    return {t for t in its if kind(t) in fair}


EXTRA = re.compile(r"\s*\|\s*(applied|response|place)\s+([^|]+?)\s*$", re.I)


def split_row(line):
    """One known.md line without its optional endings, and those endings: {"applied": "2026-12-20", "response": "rejected"}."""
    more = {}
    while m := EXTRA.search(line):
        more[m[1].lower()], line = m[2].lower(), line[:m.start()]
    return line, more


def tracker(path):
    """Schierke's copy of the Notion tracker as (employer, title, stage) rows.

    A line is `employer | title | stage`, and since 2026-12-23 may end `| applied YYYY-MM-DD | response WORD | place CITY`.
    """
    if not path.exists():
        return []
    lines = [split_row(x)[0] for x in path.read_text().splitlines() if x.count("|") >= 2]
    return [[p.strip() for p in (x.split("|", 1)[0], *x.split("|", 1)[1].rsplit("|", 1))] for x in lines if x.count("|") >= 2]


def tracker_more(path):
    """When each tracker job was applied to and what the employer answered, by job key. Empty for the old line format."""
    if not path.exists():
        return {}
    out = {}
    for x in path.read_text().splitlines():
        line, more = split_row(x)
        if more and line.count("|") >= 2:
            out[key(line.split("|", 1)[0], line.split("|", 1)[1].rsplit("|", 1)[0])] = more
    return out


# ---------- the same employer under two spellings ----------

TAILS = set("inc llc ltd co corp corporation company companies group holdings the of and".split())


def remember(path, rows, more):
    """Keep every employer's answer for good, in answers.json, and return them all: {job key: {...}}.

    known.md holds only the last 60 days and is written afresh each morning by a model. Interviews are the best
    thing Rickert can learn from and there are few of them, so they must survive both. An answer only ever moves
    up: a job that reached an interview still counts as one after it closes.
    """
    try:
        kept = json.loads(path.read_text())
    except (OSError, ValueError):
        kept = {}
    before = json.dumps(kept)
    for employer, title, stage in rows:
        k = key(employer, title)
        said = more.get(k, {})
        answer = "interview" if stage == "Interviewing" else "offer" if stage == "Offer" else said.get("response", "")
        if answer not in ANSWERS or not (said.get("applied") or ANSWERS[answer]):
            continue
        # The tracker words a title differently now and then ("Videographer", "Videographer (304372)"): one job, one entry.
        for other in [o for o in kept if o != k and (o.startswith(k + " ") or k.startswith(o + " "))]:
            same = kept.pop(other)
            mine = kept.setdefault(k, dict(same, employer=employer, title=title))
            mine["response"] = max(mine["response"], same["response"], key=ANSWERS.get)
            for f in ("applied", "place"):
                mine[f] = mine[f] or same[f]
        old = kept.setdefault(k, {"employer": employer, "title": title, "place": "", "applied": "", "response": "none"})
        old["applied"] = said.get("applied") or old["applied"]
        old["place"] = said.get("place") or old["place"]
        if ANSWERS[answer] > ANSWERS[old["response"]]:
            old["response"] = answer
    if json.dumps(kept) != before:
        path.write_text(json.dumps(kept, indent=1))
    return kept


def history(rows, more, kept):
    """The tracker rows and their details, filled up with the answers remembered from before."""
    have = {key(e, t) for e, t, _ in rows}
    more = {**more, **{k: {**more.get(k, {}), **{f: v for f, v in x.items() if v and f in ("applied", "response", "place")}} for k, x in kept.items()}}
    return rows + [[x["employer"], x["title"], "Closed"] for k, x in kept.items() if k not in have], more


def answered(kept):
    """The applications a person answered, furthest first, as plain lines for the scouts."""
    good = sorted((x for x in kept.values() if ANSWERS[x["response"]] >= 2), key=lambda x: (-ANSWERS[x["response"]], x["employer"]))
    return [f"{x['response']} | {x['employer']} | {x['title']} | {x['place'] or '?'}" for x in good[:40]]


def firm(name):
    """An employer's name without brackets, punctuation and endings like Inc or Group."""
    return " ".join(w for w in re.findall(r"[a-z0-9]+", re.sub(r"\([^)]*\)", " ", name.lower())) if w not in TAILS)


def same_firm(a, b):
    """True for "Royal Caribbean" and "Royal Caribbean Group": equal, or one name starts with the whole of the other."""
    a, b = firm(a), firm(b)
    return bool(a and b) and (a == b or (a + " ").startswith(b + " ") or (b + " ").startswith(a + " "))


def busy_firms(s, rows, more=None):
    """Employers that already have an application from the last 30 days or a place in the queue.

    The tracker counts too, because most applications were sent before this program kept its own list.
    A tracker row with no date (the old line format) counts as recent, which errs on the careful side.
    """
    more, month = more or {}, (dt.date.today() - dt.timedelta(days=30)).isoformat()
    out = [j["employer"] for j in s["queue"]]
    out += [j["employer"] for j in s["jobs"] if j["result"] in ("applied", "unconfirmed") and j["at"][:10] > month]
    out += [j["employer"] for j in s["jobs"] if j["result"] == "blocked" and not j.get("done") and j["at"][:10] > month]      # waiting for Drew, but it can't block the employer forever
    out += [e for e, t, stage in rows if stage in ("Applied", "Interviewing") and more.get(key(e, t), {}).get("applied", "9999") > month]
    return out


def is_busy(employer, firms):
    """True when this employer is one of them, under any spelling."""
    return any(same_firm(employer, f) for f in firms)


# ---------- 1. what a good job looks like ----------

GUESSED = re.compile(r"\b(est|estimate[ds]?|guess\w*|probabl[ey]|likely|unknown|unlisted|unposted|not (posted|listed|stated|given|shown))\b", re.I)


def guessed_pay(j):
    """Whether a scout passed on a job over pay without giving the posted figure.

    Drew's rule is that unknown pay is not a rejection. On December 29, 2026 a scout turned a job down because it
    "probably" paid too little, and a pass hides a job for 30 days, so a pass on pay now needs a number behind it.
    """
    pay = str(j.get("pay") or "")
    return str(j.get("why") or "").strip().lower() == "pay" and (not re.search(r"\d", pay) or bool(GUESSED.search(pay)))


def note(s, who, good, passed):
    """Write down what a scout decided about each job it looked at."""
    now, rows = dt.datetime.now().astimezone().isoformat(timespec="seconds"), []
    for jobs, verdict in ((good, "found"), (passed, None)):
        for j in jobs if isinstance(jobs, list) else []:
            if isinstance(j, dict) and isinstance(j.get("title"), str) and isinstance(j.get("employer"), str):
                rows.append({"at": now, "who": who, "employer": j["employer"][:80], "title": j["title"][:120],
                             "place": str(j.get("location") or "")[:60], "verdict": verdict or str(j.get("why") or "other").lower()[:20]})
    s["lessons"] = (s.get("lessons", []) + rows)[-1500:]


def evidence(s, rows, fits, more=None):
    """One line per job with its latest and most telling result: (traits, weight). Good is above zero, a misfit below.

    What an employer answered counts most: an interview far above an application nobody answered, and a
    rejection a little below zero. `more` is learn.tracker_more: the answers written in known.md.

    `fits(title)` says whether a title is still one Drew wants. Older tracker rows include kinds of work
    he has since ruled out (help desk, for one), and those must not teach anything.
    """
    seen = {}
    for x in s.get("lessons", []):
        if x["verdict"] in ("found", "reply") or x["verdict"] in MISFIT:
            its = traits(x["title"], x["employer"], x["place"])
            found = SEEDED if x["who"] == "history" else 1   # the old system's applications are weaker proof than a checked find
            seen[key(x["employer"], x["title"])] = (its, found) if x["verdict"] == "found" else (its, 3) if x["verdict"] == "reply" else (blame(its, x["verdict"]), -1)
    more = more or {}
    month = (dt.date.today() - dt.timedelta(days=30)).isoformat()
    for employer, title, stage in rows:
        info = more.get(key(employer, title), {})
        said = info.get("response", "")
        worth = (5 if said == "offer" else 3 if stage == "Interviewing" or said == "interview" else HUMAN if said == "reply" else REJECTED if said == "rejected"
                 else SILENT if said == "none" and info.get("applied", "9999") < month else SENT if stage == "Applied" else None)
        if worth and fits(title):
            before = seen.get(key(employer, title), (set(), 0))   # a lesson may know more: the place, or that a person wrote back
            its = traits(title, employer, info.get("place", "")) | (before[0] if before[1] > 0 else set())
            # A rejection says something about the title and the employer, nothing about the place.
            seen[key(employer, title)] = (blame(its, "other"), worth) if worth < 0 else (its, max(worth, before[1]))
    for j in s["jobs"]:                                      # what the Skull Knight found out beats everything else
        stage = "offer" if j.get("offer") else "interview" if j.get("interview") else "rejected" if j.get("reply") == "rejected" else j["result"]
        its = traits(j["title"], j["employer"], j.get("location", ""))
        if stage in WORTH or stage == "below":
            seen[key(j["employer"], j["title"])] = (its, WORTH.get(stage, -1))
        elif stage == "rejected":
            seen[key(j["employer"], j["title"])] = (blame(its, "other"), REJECTED)
    return list(seen.values())


def opinions(facts):
    """Score every trait from -1 (scouts pass) to +1 (goes well): {trait: (score, good jobs, all jobs)}.

    Good and passed jobs are first given equal total weight, because the tracker starts with many good ones and
    no passed ones. The +2 underneath keeps opinions mild until there is real evidence, and a trait seen
    only once has no say at all. A trait that went well at least half the time never counts against a job:
    "editor" must not sink because a few editor jobs were at the wrong place.
    """
    good = sum(w for _, w in facts if w > 0)
    bad = -sum(w for _, w in facts if w < 0)
    if not good or not bad:
        return {}
    level, plus, minus, count = max(0.25, min(3, bad / good)), {}, {}, {}
    for its, w in facts:
        for t in its:
            (plus if w > 0 else minus)[t] = (plus if w > 0 else minus).get(t, 0) + abs(w)
            count[t] = count.get(t, 0) + 1
    out = {}
    for t, n in count.items():
        if n >= 2:
            g, b = plus.get(t, 0) * level, minus.get(t, 0)
            wins = sum(1 for its, w in facts if w > 0 and t in its)
            value = round((g - b) / (g + b + 2), 3)
            out[t] = (max(0, value) if wins * 2 >= n else min(0, value), wins, n)
    return out


def spare_home(known, crit, any_match):
    """Drew's home area, approved cities and remote work are never marked down, whatever happened to jobs there."""
    loc = crit["locations"]
    cities = [p for _, names in loc["city_areas"].values() for p in names]
    mine = lambda place: any(h.split(",")[0] in place for h in loc["local"]) or any_match([p.split(",")[0] for p in cities], place)
    return {t: v for t, v in known.items() if v[0] >= 0 or not (t == "remote" or t.startswith("in ") and mine(t[3:]))}


def fields(line):
    """(employer, title, place, flags, posted) from one waiting line, or None for an email."""
    p = [x.strip() for x in line.split(" | ")]
    return (p[0], p[1], p[2], p[3], p[4].removeprefix("posted ")) if len(p) >= 6 and not line.startswith("---") else None


def link(line):
    """The posting's address in a waiting line."""
    return line.split(" | ")[5].strip()


def odds(weights, title, employer, place):
    """What he learned about one job, added up: above zero looks like the jobs that went well."""
    return max(-1.5, min(1.5, sum(weights.get(t, 0) for t in traits(title, employer, place))))


def passed_lately(s, days=30):
    """Jobs a scout already turned down in the last month: {job key: (employer, title, why)}. Nobody needs to look twice."""
    since = (dt.datetime.now().astimezone() - dt.timedelta(days=days)).isoformat()
    return {key(x["employer"], x["title"]): (x["employer"], x["title"], x["verdict"]) for x in s.get("lessons", [])
            if x["who"] != "history" and x["at"] > since and x["verdict"] not in ("found", "reply")}


def score(line, known, home=(), tips={}):
    """How promising a waiting job looks: what he learned from results, a little for published pay, and a
    little less for each day of age.

    No place gets a head start (Drew, 2026-12-23: the scoring should be fair). Home, remote and the cities
    he approved all pass the same filter first; after that only real results move a place up, through
    `known`. `home` is still accepted so callers need not change.
    """
    employer, title, place, flags, posted = fields(line)
    learned = sum(known[t][0] for t in traits(title, employer, place) if t in known)
    try:
        age = (dt.date.today() - dt.date.fromisoformat(posted)).days
    except ValueError:
        age = 15
    return tips.get(link(line), 0) + max(-1.5, min(1.5, learned)) + 0.2 * ("pay?" not in flags) - 0.01 * age


def sort_waiting(s, known, rows, home, max_age, more=None):
    """Best first, minus jobs that are too old, listed twice, or already in the tracker.

    An employer that already has an application or a place in the queue goes to the end: only one
    application a month goes to each, so reading more of its jobs now would be wasted.
    """
    done = {key(e, t) for e, t, _ in rows} | {key(j["employer"], j["title"]) for j in s["jobs"] + s["queue"]}
    firms = busy_firms(s, rows, more)
    # Held inside today's limits, so a move made under the older, larger ones can't outweigh what he learned.
    tips = {url: max(-1.5, min(1, t["by"])) for url, t in s.get("tuned", {}).get("jobs", {}).items()}
    dropped = 0
    for who, lines in s["leads"].items():
        if not lines or not all(map(fields, lines)):
            continue                                         # emails keep their order
        keep, listed = [], set()
        for line in lines:
            employer, title, _, _, posted = fields(line)
            k = key(employer, title)
            try:
                old = (dt.date.today() - dt.date.fromisoformat(posted)).days > max_age
            except ValueError:
                old = False
            if old or k in done or k in listed:
                dropped += 1
                continue
            listed.add(k)
            keep.append(line)
        s["leads"][who] = sorted(keep, key=lambda x: (is_busy(fields(x)[0], firms), -score(x, known, home, tips)))
    return dropped


def pick(lines, n=12, wild=2):
    """What a scout reads next: the most promising jobs, plus two from further down to test his opinions."""
    if len(lines) <= n or not all(map(fields, lines)):
        return lines[:n]
    return lines[:n - wild] + random.sample(lines[n - wild:], wild)


# ---------- 2. new job titles ----------

def new_titles(s, crit, any_match):
    """Wordings worth trying: {phrase: (good jobs, passed jobs)}. Found by scouts at two employers or more, unknown to the filter.

    Words Drew ruled out can never come back this way: a phrase is refused if the filter's own "none of these"
    lists or never_learn in criteria.json match it.
    """
    known, banned = gate(crit, any_match)
    good, passed = {}, {}
    jobs = [(x["employer"], x["title"], x["verdict"]) for x in s.get("lessons", [])]
    jobs += [(j["employer"], j["title"], "found") for j in s["jobs"] if j["result"] == "applied"]
    for employer, title, verdict in jobs:
        w = words(title)
        for phrase in {" ".join(w[i:i + n]) for n in (2, 3, 4) for i in range(len(w) - n + 1)} if verdict != "found" else {f"{a} {b}" for a, b in zip(w, w[1:])} | {p for p in s.get("tuned", {}).get("try", {}) if p in " ".join(w)}:
            if verdict == "found" and not known(title.lower()) and not banned(title.lower()):
                good.setdefault(phrase, set()).add(employer.lower())
            elif verdict in MISFIT:
                passed.setdefault(phrase, set()).add(key(employer, title))
    out = {p: (len(e), len(passed.get(p, ()))) for p, e in good.items() if len(e) >= 2 and not known(p) and not banned(p)}
    for p in s.get("tuned", {}).get("try", {}):              # suggested by a tune-up, held to the same rules
        if not known(p) and not banned(p):
            out.setdefault(p, (len(good.get(p, ())), len(passed.get(p, ()))))
    out = {p: v for p, v in out.items() if v[1] < 3 or v[1] < v[0]}              # three misses and more misses than hits: stop
    return dict(sorted(out.items(), key=lambda x: (x[1][1] - x[1][0], x[0]))[:MOST_NEW_TITLES])


def gate(crit, any_match):
    """Two checks for a wording: does the filter know it already, and has Drew ruled it out?"""
    lanes = crit["lanes"].values()
    known = lambda text: any(any_match(l["title_any"], text) for l in lanes)
    banned = lambda text: any_match(crit.get("never_learn", []), text) or any(any_match(l["title_none"], text) for l in lanes)
    return known, banned


CLOSE = re.compile(r"video|media|content|creative|film|studio|broadcast|visual|camera|photo|edit|stream|production|event|audio|\bav\b|story")


def near_misses(found, crit, any_match, most=80):
    """Titles the filter turned away that sound close to Drew's work, most common first. Only a tune-up reads them."""
    known, banned = gate(crit, any_match)
    count = {}
    for item in found:
        t = item["title"].lower()
        if CLOSE.search(t) and not known(t) and not banned(t):
            plain = " ".join(words(t))[:80]
            count[plain] = count.get(plain, 0) + 1
    return sorted(count, key=lambda t: (-count[t], t))[:most]


def widen(crit, phrases):
    """Let the filter accept the wordings being tried. Everything else about a job is still checked."""
    crit["lanes"]["creative"]["title_any"] += [r"\b" + r"\W+".join(map(re.escape, p.split())) + r"\b" for p in phrases]


# ---------- 3. when to leave a site alone ----------

def resting(s, now):
    """Sites to skip this round."""
    return {name for name, f in s.setdefault("feeds", {}).items() if f.get("until", "") > now.isoformat()}


def rest(s, ran, down, now):
    """Learn from this round which sites to leave alone, and for how long. Returns those failing for days.

    When many fail at once the trouble is this PC's own connection, so nothing is learned.
    """
    if not ran or len(down) > max(20, len(ran) * 0.2):
        return []
    feeds, lost = s.setdefault("feeds", {}), []
    for name in ran:
        if name not in down:
            feeds.pop(name, None)                            # it answered: start fresh
            continue
        f = feeds.setdefault(name, {"fails": 0, "since": now.isoformat()})
        f["fails"], f["why"] = f["fails"] + 1, down[name][:80]
        if "429" in down[name]:                              # "too many requests": back off at once, cap at 48h so LinkedIn doesn't stay dark all week
            hours = min(48, 12 * 2 ** (f["fails"] - 1))
        else:                                                # a blip is normal, so the first two are free
            hours = {1: 0, 2: 0, 3: 6, 4: 24, 5: 72}.get(f["fails"], 168)
        f["until"] = (now + dt.timedelta(hours=hours)).isoformat() if hours else ""
        if f["fails"] == 5 and "429" not in down[name]:
            lost.append(name)
    return lost


# ---------- 4. the tune-up ----------

def faded(s):
    """Forget suggestions older than ADVICE_DAYS."""
    oldest = (dt.date.today() - dt.timedelta(days=ADVICE_DAYS)).isoformat()
    tuned = s.setdefault("tuned", {})
    for part in ("try", "ignore", "jobs"):
        tuned[part] = {k: v for k, v in tuned.get(part, {}).items() if (v["at"] if isinstance(v, dict) else v) >= oldest}
    return tuned


def take_advice(s, got, waiting, crit, any_match):
    """Accept what a tune-up may change and quietly refuse the rest. Returns counts of what was accepted.

    It may suggest wordings that really appeared in turned-away titles, mute a belief he really holds, and move
    waiting jobs up or down. It can't touch criteria.json, remove a job, or get a ruled-out title through.
    """
    tuned, today = faded(s), dt.date.today().isoformat()
    known, banned = gate(crit, any_match)
    texts = lambda part: [re.sub(r"\s+\d+/\d+$", "", x.lower().strip()) for x in got.get(part) or [] if isinstance(x, str)] if isinstance(got.get(part), list) else []
    done = {"try": 0, "stop": 0, "ignore": 0, "first": 0, "last": 0}
    for p in texts("stop"):
        done["stop"] += tuned["try"].pop(p, None) is not None
    for p in texts("try")[:3]:
        fits = 2 <= len(p.split()) <= 4 and " ".join(words(p)) == p and any(p in t for t in s.get("near", []))
        if fits and not known(p) and not banned(p) and len(tuned["try"]) < MOST_NEW_TITLES:
            tuned["try"][p] = today
            done["try"] += 1
    held = {x["what"] for part in ("up", "down") for x in s.get("learned", {}).get(part, [])}
    for t in texts("ignore")[:4]:
        if t in held:
            tuned["ignore"][t] = today
            done["ignore"] += 1
    # No larger than what he can learn from results (1.5 either way), so a tune-up nudges the order and never overrules the evidence.
    for part, by, most in (("last", -1.5, 15), ("first", 1, 8)):
        numbers = got.get(part) if isinstance(got.get(part), list) else []
        for n in [n for n in numbers if type(n) is int and 1 <= n <= len(waiting)][:most]:
            tuned["jobs"][link(waiting[n - 1])] = {"by": by, "at": today}
            done[part] += 1
    return done


# ---------- what the page shows ----------

def summary(s, known, phrases, facts):
    """The strongest opinions in plain form, for the page and the activity list."""
    says = lambda t: {"what": t, "good": known[t][1], "of": known[t][2]}
    single = sorted(known, key=lambda t: (-abs(known[t][0]), -known[t][2], t))
    up, down = [], []
    for t in single:
        side = up if known[t][0] >= 0.15 else down if known[t][0] <= -0.15 else None
        # Skip a word already covered by a stronger phrase in the same list, such as "video" after "video producer".
        if side is not None and len(side) < 8 and not any(t in x["what"] or x["what"] in t for x in side):
            side.append(says(t))
    tuned = s.get("tuned", {})
    return {"tuned_at": tuned.get("at", ""), "tuned_say": tuned.get("say", ""), "tuned_did": tuned.get("did", ""), "up": up, "down": down, "trying": [{"what": p, "good": g, "passed": b} for p, (g, b) in phrases.items()],
            "jobs": len(facts), "passed": sum(w < 0 for _, w in facts), "resting": sum(bool(f.get("until")) for f in s.get("feeds", {}).values())}
