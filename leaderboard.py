#!/usr/bin/env python3
"""Scorekeeper for the job scouts: who finds jobs that turn into interviews?

    leaderboard.py add SCOUT EMPLOYER TITLE URL SCORE   a find the lead has checked (SCORE 0-10)
    leaderboard.py dud SCOUT EMPLOYER TITLE URL         a find that was dead, too old or broke a rule
    leaderboard.py outcome URL_OR_EMPLOYER RESULT       RESULT: applied, interview, offer
    leaderboard.py show                                 the table, as Markdown

Why a script: the scouts are AI helpers and would happily grade themselves. The lead records
facts, and the points always come from the same table below. Points reward results over volume:
one interview beats several applications, and sending junk costs points.

Two different numbers, kept apart on purpose (Drew, 2026-12-23):
    the match score (0-10)  says how well a JOB fits Drew. The Skull Knight works it out himself for every
                            job, and it alone decides whether an application goes out.
    points                  say how well a SCOUT is doing. The score a scout gives his own find earns him
                            nothing. Points come only from the Skull Knight's check and from what the
                            employer does next. A scout who rates a job 2 or more above what the check
                            finds loses a point, so honest scoring is the way to win.

Data: ~/.local/share/job-autopilot/scouts.json (or $SCOUTS_FILE for tests). Standard library only.
"""
import datetime
import json
import os
import re
import sys

SCOUTS = {"Puck": "email job alerts", "Casca": "Atlanta and remote", "Guts": "cities Drew would move to",
          "Griffith": "target employers", "Isidro": "small studios and agencies"}
POINTS = {"dud": -1, "overrated": -1, "found": 3, "applied": 5, "interview": 20, "offer": 50}
OVER = 2                                                     # a scout's score this far above the check counts as overrated
STAGES = ["found", "applied", "interview", "offer"]      # a job earns every stage it has reached
FILE = os.environ.get("SCOUTS_FILE") or os.path.expanduser("~/.local/share/job-autopilot/scouts.json")
# The race (Drew, 2026-12-23: it must be fair, and there is a prize). The scouts hunt in different places, and
# those places are not equally rich, so only one thing counts for the race: the shared pile of leads, which
# hunt.deal() hands out like cards. Everyone gets the same number and the same mix, at the same time.
# What a scout finds on his own turf still earns points, but those only count toward his career total.
# A race runs Monday to Sunday. Points belong to the week they were earned in, so a finished week never
# changes, and the winner takes the crown. Ranked by points per lead dealt, which only differs from
# points when somebody's trip failed and he saw fewer leads than the rest.
TRIPS = re.sub(r"\.json$", "", FILE) + "-outings.json"


def monday(day=None):
    """The Monday that a day's race started on, as text. Today's race when no day is given."""
    day = datetime.date.fromisoformat(day) if day else datetime.date.today()
    return (day - datetime.timedelta(days=day.weekday())).isoformat()


def outings():
    """The trip count: {"since": day counting began, "trips": {scout: all trips}, "dealt": {monday: {scout: leads}}}."""
    try:
        with open(TRIPS) as f:
            return {"dealt": {}, **json.load(f)}
    except FileNotFoundError:
        return {"since": datetime.date.today().isoformat(), "trips": {}, "dealt": {}}


def trip(scout, dealt=0):
    """Count one completed trip, and the leads he was dealt when it was part of the race. Failed trips don't count."""
    data = outings()
    if dealt:
        week = data["dealt"].setdefault(monday(), {})
        week[scout] = week.get(scout, 0) + dealt
    data["trips"][scout] = data["trips"].get(scout, 0) + 1
    with open(TRIPS + ".tmp", "w") as f:
        json.dump(data, f, indent=1)
    os.replace(TRIPS + ".tmp", TRIPS)


def load():
    """Read all recorded finds; none yet is fine."""
    try:
        with open(FILE) as f:
            return json.load(f)
    except FileNotFoundError:
        return []


def save(finds):
    """Write through a temporary file, so a crash can't leave half a scoreboard."""
    with open(FILE + ".tmp", "w") as f:
        json.dump(finds, f, indent=1)
    os.replace(FILE + ".tmp", FILE)


def key(url):
    """Same posting, same key: ignore tracking codes, http/https, www and a trailing slash.
    Codes that name the job itself (gh_jid, jk and similar) are kept."""
    base, _, query = url.strip().partition("?")
    ids = sorted(p for p in query.split("&") if re.match(r"(gh_jid|jk|jobid|job_id|id|req)=", p, re.I))
    return re.sub(r"^https?://(www\.)?", "", base).rstrip("/").lower() + "?" * bool(ids) + "&".join(ids)


def add(scout, employer, title, url, score, claimed=None, race=False):
    """Record one find. The first scout to bring a job keeps the credit.

    `score` is the Skull Knight's own match score. `claimed` is what the scout said; it is only used to
    spot a find that was rated far too high. `race` marks a job from the shared pile, the only kind the race counts.
    """
    if scout not in SCOUTS:
        sys.exit(f"Unknown scout. Use one of: {', '.join(SCOUTS)}")
    finds = load()
    for f in finds:
        if key(f["url"]) == key(url):
            sys.exit(f"Already credited to {f['scout']}.")
    # Under 7 and honestly close: no points either way. Under 7 and rated far higher by the scout: a point off.
    stage = "found" if score >= 7 else "dud" if score < 0 else "overrated" if claimed is not None and claimed - score >= OVER else "below"
    today = datetime.date.today().isoformat()
    finds.append({"date": today, "scout": scout, "employer": employer, "title": title, "url": url, "score": max(score, 0),
                  "stage": stage, "when": {stage: today}, "race": race, **({} if claimed is None else {"claimed": claimed})})
    save(finds)
    print(f"{scout}: {employer}, {title}: {stage}")


def outcome(which, result):
    """Move a job forward. Going backwards, or guessing between two jobs, is refused."""
    if result not in STAGES[1:]:
        sys.exit("RESULT must be applied, interview or offer.")
    finds = load()
    live = [f for f in finds if f["stage"] in STAGES]
    hits = [f for f in live if key(f["url"]) == key(which)] or \
           [f for f in live if f["employer"].lower() == which.strip().lower()]
    if len(hits) != 1:
        sys.exit("No scout found that job." if not hits else "Several jobs match. Use the job's URL.")
    job = hits[0]
    if STAGES.index(result) <= STAGES.index(job["stage"]):
        sys.exit(f"Already at {job['stage']}.")
    # Every stage passed on the way counts as earned today, so skipping one can't lose him points.
    for s in STAGES[STAGES.index(job["stage"]) + 1:STAGES.index(result) + 1]:
        job.setdefault("when", {})[s] = datetime.date.today().isoformat()
    job["stage"] = result
    save(finds)
    print(f"{job['scout']}: {job['employer']} is now {result}")


def ready(url, day):
    """Give a find its application points on `day`, because only Drew's part is missing: an account, a code, an answer.

    Why: whether an employer wants an account is luck, not scouting (Drew, 2026-12-24: make it fair). The points move
    forward; they are never paid twice. Returns whether anything changed.
    """
    finds = load()
    job = next((f for f in finds if key(f["url"]) == key(url)), None)
    if not job or job["stage"] != "found" or "ready" in job.get("when", {}):
        return False
    job.setdefault("when", {})["ready"] = day                # finds from before December 23 have no dates
    save(finds)
    return True


def worth(find, stage):
    """Points for one step of one find. An application that was paid for when it got ready earns nothing more when it goes out."""
    return 0 if stage == "applied" and "ready" in find.get("when", {}) else POINTS["applied"] if stage == "ready" else POINTS.get(stage, 0)


def points(find):
    """Points for one find: every stage reached so far, or the dud penalty."""
    if find["stage"] in STAGES:
        return sum(POINTS[s] for s in STAGES[:STAGES.index(find["stage"]) + 1]) + (POINTS["applied"] if find["stage"] == "found" and "ready" in find.get("when", {}) else 0)
    return POINTS.get(find["stage"], 0)


def race(week=None):
    """One week's race, best first: [{scout, place, points, leads, rate, found, applied, interview, offer, misses}].

    Scouts who are level on rate and on misses share a place. place is 0 until somebody has been dealt a lead.
    """
    week = week or monday()
    dealt, rows = outings()["dealt"].get(week, {}), []
    finds = [f for f in load() if f.get("race")]
    for scout in SCOUTS:
        steps = [(f, stage) for f in finds if f["scout"] == scout for stage, day in f["when"].items() if monday(day) == week]
        got, total, leads = [stage for _, stage in steps], sum(worth(f, stage) for f, stage in steps), dealt.get(scout, 0)
        rows.append({"scout": scout, "points": total, "leads": leads, "rate": round(total / max(leads, 1), 4),
                     **{x: got.count(x) for x in STAGES}, "ready": sum(x == "ready" and f["stage"] == "found" for f, x in steps), "misses": got.count("dud") + got.count("overrated")})
    rows.sort(key=lambda r: (-r["rate"], r["misses"], r["scout"]))
    for i, r in enumerate(rows):
        level = i and (r["rate"], r["misses"]) == (rows[i - 1]["rate"], rows[i - 1]["misses"])
        r["place"] = 0 if not any(dealt.values()) else rows[i - 1]["place"] if level else i + 1
    return rows


def crowns():
    """Every finished race that had a winner, newest first: [{week, scouts, points}]. A dead heat crowns both."""
    weeks = {w for w in outings()["dealt"]} | {monday(d) for f in load() if f.get("race") for d in f["when"].values()}
    out = []
    for week in sorted(weeks - {monday()}, reverse=True):
        first = [r for r in race(week) if r["place"] == 1 and r["points"] > 0]
        if first:
            out.append({"week": week, "scouts": [r["scout"] for r in first], "points": first[0]["points"]})
    return out


def standings():
    """This week's race in order, each row with the scout's career beside it."""
    finds, count, won, rows = load(), outings(), crowns(), []
    for r in race():
        mine = [f for f in finds if f["scout"] == r["scout"]]
        reached = [sum(f["stage"] in STAGES[i:] for f in mine) for i in range(4)]
        rows.append({"scout": r["scout"], "turf": SCOUTS[r["scout"]], "points": sum(map(points, mine)), "found": reached[0],
                     "applied": reached[1], "interview": reached[2], "offer": reached[3],
                     "duds": sum(f["stage"] == "dud" for f in mine), "overrated": sum(f["stage"] == "overrated" for f in mine),
                     "outings": count["trips"].get(r["scout"], 0), "crowns": sum(r["scout"] in w["scouts"] for w in won), "race": r})
    return rows


def show():
    """Print this week's race as a Markdown table."""
    print("| Place | Scout | Points this week | Leads dealt | Good finds | Applied | Interviews | Offers | Misses | Career points | Crowns |")
    print("|---|---|---|---|---|---|---|---|---|---|---|")
    for r in standings():
        x = r["race"]
        print("|", " | ".join(str(v) for v in (x["place"] or "-", r["scout"], x["points"], x["leads"], x["found"], x["applied"], x["interview"], x["offer"], x["misses"], r["points"], r["crowns"])), "|")


def main():
    """Read the command line and run one command."""
    a = sys.argv[1:]
    if len(a) == 6 and a[0] == "add":
        try:
            score = float(a[5])
        except ValueError:
            sys.exit("SCORE must be a number.")
        if not 0 <= score <= 10:
            sys.exit("SCORE must be 0 to 10.")
        add(*a[1:5], score)
    elif len(a) == 5 and a[0] == "dud":
        add(*a[1:5], -1)
    elif len(a) == 3 and a[0] == "outcome":
        outcome(*a[1:])
    elif a == ["show"]:
        show()
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
