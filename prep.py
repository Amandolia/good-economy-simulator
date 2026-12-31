"""Interview prep sheets: one page per interview, made as soon as an employer asks to talk.

How it works:
  1. `wanted` finds the next interview that has no sheet yet.
  2. `make` has a Claude session read the posting, the resume that was sent and Drew's own notes, and hand back facts.
  3. `clean` checks and trims them, so the page always has the same parts and fits one sheet of paper.
  4. `page` turns them into HTML. status.py shows it at /prep/<name>, only to Drew.

The sheets hold private notes, so they live in ~/.local/share/job-autopilot/prep and never in Git.
Standard library only.
"""
import datetime as dt
import html
import json
import re

TRIES = 3                                                    # a sheet that keeps failing must not eat the allowance
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
A_DATE = re.compile(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})\b(?:,? (\d{4}))?"
                    r"(?:,? (?:at )?(\d{1,2}(?::\d\d)?(?: ?[-–] ?\d{1,2}(?::\d\d)?)? ?[ap]m))?", re.I)
# Each part of the sheet: heading, the words inside each row, and the most rows that still fit on one page.
PARTS = {"match": ("What they want, and what you've done", ("want", "you"), 5), "questions": ("They'll probably ask", ("ask", "say"), 5),
         "gaps": ("If they push on a gap", ("gap", "say"), 3), "ask": ("Ask them", ("text",), 5),
         "company": ("Know this about them", ("text", "source"), 5), "unknown": ("Not known yet", ("text",), 3)}


def when(reply):
    """The interview day and time in an email note, as (2027-01-06, 11:45 AM). The latest date named wins,
    because notes also mention the day an email came or a booking was made."""
    wrote, best = dt.date.fromisoformat(reply["at"][:10]), ("", "")
    for month, day, year, clock in A_DATE.findall(reply.get("date") or ""):
        try:
            d = dt.date(int(year or wrote.year), MONTHS.index(month.lower()) + 1, int(day))
            if not year and (wrote - d).days > 180:          # "Jan 6" written in December means next January
                d = d.replace(year=d.year + 1)
        except ValueError:
            continue
        best = max(best, (d.isoformat(), clock))
    return best


def name(employer, title):
    """The file name and web address of a sheet: plain letters, digits and dashes only."""
    return re.sub(r"[^a-z0-9]+", "-", f"{employer} {title}".lower()).strip("-")[:90]


def sheets(folder):
    """Every finished sheet: {name: file}. The page looks names up here, so a visitor can never ask for another file."""
    return {f.stem: f for f in folder.glob("*.json")}


def interviews(s, rows, folder):
    """Everything at the interview stage, next one first, with the date from the employer's emails and its prep sheet."""
    out, ready = [], sheets(folder)
    for employer, title, stage in rows:
        if stage != "Interviewing":
            continue
        mail = [r for r in s["replies"] if r.get("result") == "interview" and str(r.get("employer", "")).lower() == employer.lower()]
        day, clock = max(map(when, mail), default=("", ""))
        key = name(employer, title)
        out.append({"employer": employer, "title": title, "day": day, "time": clock, "heard": max((r["at"][:10] for r in mail), default=""),
                    "prep": f"/prep/{key}" if key in ready else ""})
    today = dt.date.today().isoformat()
    return sorted(out, key=lambda i: (i["day"] < today, i["day"]))


def wanted(s, rows, folder):
    """The next interview that needs a sheet, or None. A second interview, on a later day, gets a fresh one."""
    today, ready = dt.date.today(), sheets(folder)
    for i in interviews(s, rows, folder):
        # Coming up, or just invited with no date yet. Old undated rows are left alone.
        if not (i["day"] >= today.isoformat() if i["day"] else i["heard"] > (today - dt.timedelta(days=14)).isoformat()):
            continue
        key = name(i["employer"], i["title"])
        if key in ready:
            had = json.loads(ready[key].read_text()).get("day", "")
            if not (had and had < today.isoformat() and i["day"] > had):
                continue
        tried = s.setdefault("prep_tries", {}).get(f"{key} {i['day']}", [])
        if len(tried) < TRIES and today.isoformat() not in tried:
            return i
    return None


def clean(got, job):
    """The session's answer as a safe, fixed shape, or None when a part that matters is missing."""
    if not isinstance(got, dict):
        return None
    short = lambda x, most=420: re.sub(r"\s+", " ", str(x or "")).strip()[:most]
    out = {k: short(got.get(k), 700 if k == "intro" else 420) for k in ("who", "format", "job", "pay", "intro", "practice")}
    for part, (_, words, most) in PARTS.items():
        rows = got.get(part) if isinstance(got.get(part), list) else []
        rows = [{words[0]: r} if isinstance(r, str) else r for r in rows]
        out[part] = [{w: short(r.get(w)) for w in words} for r in rows if isinstance(r, dict) and short(r.get(words[0]))][:most]
    if not (out["intro"] and out["job"] and len(out["match"]) >= 2 and len(out["questions"]) >= 2 and out["ask"]):
        return None
    return {**out, "employer": job["employer"], "title": job["title"], "day": job["day"], "time": job["time"],
            "made": dt.datetime.now().astimezone().isoformat(timespec="seconds")}


def make(s, rows, folder, agent, prompt, model, limit, tools, extra):
    """Make one sheet if one is needed. `agent` is hunt.agent. Returns the finished sheet, or None."""
    job = wanted(s, rows, folder)
    if not job:
        return None
    key = name(job["employer"], job["title"])
    got = agent(s, "Schierke", f"preparing you for {job['employer']}",
                prompt.format(employer=job["employer"], title=job["title"], date=f"{job['day']} {job['time']}".strip() or "not set yet"),
                model, limit, tools, 20, extra)
    if (s.get("ran") or {}).get("usd") or got:               # she really tried, so it counts; an empty allowance doesn't
        s["prep_tries"].setdefault(f"{key} {job['day']}", []).append(dt.date.today().isoformat())
    sheet = clean(got, job)
    if sheet:
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{key}.json").write_text(json.dumps(sheet, indent=1))
    return sheet


def page(sheet):
    """The sheet as one printable page. Every word is escaped, so nothing in it can act as code."""
    e = html.escape
    day = dt.date.fromisoformat(sheet["day"]) if sheet.get("day") else None
    at = f"{day:%A, %B} {day.day}" + (f", {sheet['time']}" if sheet.get("time") else "") if day else "No date yet"

    def part(key):
        """One section, or nothing when it is empty."""
        heading, words, _ = PARTS[key]
        rows = []
        for r in sheet.get(key, []):
            if key == "company":
                link = f' <a href="{e(r["source"])}" target="_blank" rel="noopener noreferrer">source</a>' if r["source"].startswith("https://") else ""
                rows.append(f"<li>{e(r['text'])}{link}</li>")
            elif len(words) == 1:
                rows.append(f"<li>{e(r['text'])}</li>")
            else:
                rows.append(f"<dt>{e(r[words[0]])}</dt><dd>{e(r[words[1]])}</dd>")
        tag = "ul" if len(words) == 1 or key == "company" else "dl"
        return f"<section><h2>{heading}</h2><{tag}>{''.join(rows)}</{tag}></section>" if rows else ""

    facts = "".join(f"<p><b>{label}</b> {e(sheet[k])}</p>" for k, label in (("who", "Who"), ("format", "How"), ("job", "The job"), ("pay", "Pay")) if sheet.get(k))
    practice = f'<p class="practice"><b>Practice once out loud:</b> {e(sheet["practice"])}</p>' if sheet.get("practice") else ""
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(sheet['employer'])} interview</title><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon.png"><style>
:root{{color-scheme:light dark;--ink:#1c1a18;--dim:#625c55;--line:#d8d2c8;--bg:#faf8f4;--mark:#8d1f1f}}
@media (prefers-color-scheme:dark){{:root{{--ink:#ece7df;--dim:#a79f94;--line:#3a3530;--bg:#141210;--mark:#e0705f}}}}
body{{margin:0 auto;max-width:1040px;padding:20px 16px 40px;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,sans-serif}}
h1{{font-size:24px;line-height:1.2;margin:0}} .when{{color:var(--mark);font-weight:600;margin:4px 0 10px}} p{{margin:4px 0}}
.intro{{border-left:3px solid var(--mark);padding:2px 0 2px 12px;margin:14px 0}} .intro b{{display:block}}
.cols{{columns:2;column-gap:28px}} section{{break-inside:avoid;margin:0 0 16px}} h2{{font-size:16px;margin:0 0 6px;border-bottom:1px solid var(--line);padding-bottom:3px}}
ul{{margin:0;padding-left:18px}} li{{margin:3px 0}} dl{{margin:0}} dt{{font-weight:600}} dd{{margin:0 0 7px;color:var(--ink)}} a{{color:var(--dim)}}
@media (max-width:720px){{.cols{{columns:1}}}}
@media print{{@page{{size:letter;margin:.4in}}:root{{--ink:#000;--dim:#444;--line:#aaa;--bg:#fff;--mark:#7a1717}}body{{font-size:8.6pt;line-height:1.27;padding:0;max-width:none}}.cols{{columns:2;column-gap:18px}}h1{{font-size:14pt}}h2{{font-size:10pt}}section{{margin-bottom:7px}}dd{{margin-bottom:4px}}.intro{{margin:6px 0}}a{{display:none}}}}
</style></head><body><h1>{e(sheet['employer'])}: {e(sheet['title'])}</h1><p class="when">{e(at)}</p>{facts}
<p class="intro"><b>Open with</b>{e(sheet['intro'])}</p>
<div class="cols">{''.join(part(k) for k in ("match", "questions", "gaps", "ask", "company", "unknown"))}</div>{practice}</body></html>"""
