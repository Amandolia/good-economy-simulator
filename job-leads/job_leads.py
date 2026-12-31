#!/usr/bin/env python3
"""
job_leads.py: the cheap, no-AI half of the job search.

What it's for
    Pull postings from free public job feeds, throw away the obvious no's
    (wrong title, wrong place, pay below the floor, too many years required,
    already seen), and leave a short list for the job-search skill to score.
    The AI then reads about 40 lines instead of browsing hundreds of postings.

Steps, in order
    1. Load criteria.json (titles, locations, pay floors, list of employers).
    2. Fetch each feed. One feed failing never stops the others.
    3. Filter every posting: title -> location -> pay -> years required.
    4. Remove duplicates and anything the AI already scored (reviewed.txt).
    5. Write automations/job-leads/inbox.md, best leads first.

The job autopilot uses these readers every hour. The daily job-leads.timer
is off (2026-12-24), so inbox.md changes only on a run by hand. Python standard
library only, so there is nothing to install. Safe to run by hand any time:
    python3 job_leads.py            # normal run
    python3 job_leads.py --dry-run  # print the inbox, write nothing
"""
import argparse
import datetime as dt
import html
import json
import os
import queue
import re
import socket
import sys
import threading
import time
import urllib.parse
import urllib.error
import urllib.request
import urllib.robotparser
import zlib
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from email.utils import parsedate_to_datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]                                  # ~/Documents/ai-stack
OUT_DIR = REPO / "automations" / "job-leads"           # synced by autosync
STATE = Path.home() / ".local/state/job-leads/seen.json"   # stays on this PC
KEYS = Path.home() / ".config/job-leads/keys.json"         # optional, never in Git
TODAY = dt.date.today()


# ---------- small helpers ----------

def get_json(url, body=None, timeout=25, headers=None):
    """Fetch a URL and parse JSON. POSTs when a body is given."""
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers={
        "User-Agent": "job-leads/1.0 (personal job search)",
        "Accept": "application/json",
        "Content-Type": "application/json", **(headers or {}),
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.load(resp)


def plain(text):
    """Turn HTML (sometimes double-escaped) into one line of plain text."""
    text = html.unescape(html.unescape(text or ""))
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def any_match(patterns, text):
    """True when any regex in the list is found in the text."""
    return any(re.search(p, text) for p in patterns)


def lead(src, key, company, title, location, url, text="", posted="", pay=None, kind=""):
    """One posting in the common shape every feed is converted to. `kind` is the feed's own word for full time, contract and so on."""
    return {"id": f"{src}:{key}", "company": company.strip(), "title": title.strip(),
            "location": (location or "").strip(), "url": url, "text": text,
            "posted": (posted or "")[:10], "pay": pay, "kind": str(kind or "")}


# ---------- reading pay and experience out of free text ----------

def parse_pay(text):
    """Return (low, high) yearly dollars found in the text, or None.

    Hourly rates are turned into a yearly figure at 40 h x 52 weeks. Numbers
    outside $20k-$400k are ignored so bonuses and company revenue don't count.
    """
    found = []
    for m in re.finditer(r"\$\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:/|per|an)\s*(?:hr|hour)", text, re.I):
        found.append(float(m.group(1)) * 2080)
    for m in re.finditer(r"\$\s?(\d{2,3}),(\d{3})", text):
        found.append(float(m.group(1) + m.group(2)))
    for m in re.finditer(r"\$\s?(\d{2,3}(?:\.\d)?)\s?k\b", text, re.I):
        found.append(float(m.group(1)) * 1000)
    found = [v for v in found if 20000 <= v <= 400000]
    return (int(min(found)), int(max(found))) if found else None


def fair_ask(pay, floor):
    """The salary to ask for: a number that can't cost Drew the job (his words, 2026-12-24: don't ask for the top).

    The middle of the posted range (his choice, 2026-12-24: fair pay, never the top). When the top is more than 1.6 times
    the bottom, the range covers several job levels and its middle is somebody else's pay, so it stops 15% above the
    bottom. A job that tops out at $75k or less gets its top: there is little room, and it is still modest pay
    (Drew, 2026-12-24). Never under his floor or the bottom of the range, never over the top.
    Without posted pay it is his floor. purse.js has the same sum for the money helper.
    """
    if not pay:
        return floor
    low, high = pay
    if high <= 75000:
        return high
    # Never under the bottom of the range either: rounding down to $1,000 once turned a posted $77,800 into an ask of $77,000.
    return min(high, max(floor, low, int((low * 1.15 if high > low * 1.6 else (low + high) / 2) // 1000 * 1000)))


def parse_years(text):
    """Largest 'N years of experience' the posting asks for (0 if none found)."""
    hits = re.findall(r"(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?years?[’']?\s+(?:of\s+)?(?:[\w/-]+\s+){0,4}?experience",
                      text, re.I)
    years = [int(h) for h in hits if int(h) <= 20]
    return max(years) if years else 0


# ---------- the filter ----------

# Contract work counts only when the posting says 6 months or longer, or contract-to-hire (Drew's rule).
SHORT_TITLE = re.compile(r"\b(contract|contractor|freelancer?|temporary|temp|project[- ]based|per diem|paid task|seasonal|intern|internship|volunteer|"
                         r"expression of interest|talent (?:pool|community|network))\b", re.I)
SHORT_KIND = re.compile(r"contract|freelance|temporary|volunteer|intern(?!ation)", re.I)
SHORT_TEXT = re.compile(r"\bas an independent contractor\b|\bindependent contractor (?:role|position|basis|opportunity)|\bfreelance (?:position|role|basis|opportunity)|"
                        r"\b1099 (?:contractor|position|role|basis)|\bthis is an? (?:\w+ ){0,2}?(?:contract|freelance|temporary) ", re.I)
LONG_ENOUGH = re.compile(r"\b(?:[6-9]|1\d|2\d|six|nine|twelve|eighteen)\s*\+?[\s-]*(?:months?|mos?)\b|\b(?:contract|temp)[\s-]+to[\s-]+(?:hire|perm)|"
                         r"\b(?:one|two|1|2)[\s-]years? (?:contract|assignment|term)", re.I)


def short_contract(item):
    """True for contract, freelance or temporary work whose posting never says it lasts 6 months or more.

    When anything in the posting hints at a longer stay it is kept, because a scout reads it anyway.
    """
    text = f"{item['title']} {item['text']}"
    said = SHORT_TITLE.search(item["title"]) or SHORT_KIND.search(item.get("kind", "")) or SHORT_TEXT.search(item["text"])
    unpaid = re.search(r"\bvolunteer|\bintern(?:ship)?\b", f"{item['title']} {item.get('kind', '')}", re.I)      # never, however long
    return bool(unpaid) or bool(said) and not LONG_ENOUGH.search(text)


# What a closed posting says about itself. Only plain statements, so an open job is never thrown out by accident.
CLOSED = re.compile(r"no longer (?:accepting applications|available|active|open|posted)|(?:position|job|role|requisition|posting) (?:has been|is|was) (?:filled|closed|removed|expired)|"
                    r"(?:job|posting|position) (?:has|is) (?:expired|closed)|this job (?:doesn.t|does not) exist|job (?:posting )?not found", re.I)


def gone(url):
    """True only when the posting's own page clearly says the job is closed. Any doubt or network trouble counts as open."""
    at = urllib.parse.urlparse(url)
    if at.netloc.endswith("linkedin.com"):
        return False                                         # LinkedIn postings are never opened; the scout finds the employer's own page
    try:
        if at.netloc.endswith(".myworkdayjobs.com"):         # the page itself is empty without JavaScript, so ask Workday's data address
            path = [p for p in at.path.split("/") if p and not re.fullmatch(r"[a-z]{2}-[A-Z]{2}", p)]
            info = get_json(f"https://{at.netloc}/wday/cxs/{at.netloc.split('.')[0]}/{'/'.join(path)}").get("jobPostingInfo") or {}
            return info.get("canApply") is False or info.get("posted") is False
        page = get_page(url)
    except urllib.error.HTTPError as err:
        return err.code in (404, 410)
    except Exception:
        return False
    # Scripts are cut out first: many sites carry every possible message, "no longer available" too, inside them.
    seen = plain(re.sub(r"(?s)<(script|style|noscript|template)\b.*?</\1>", " ", page))
    return bool(CLOSED.search(seen[:3000]))

def blocked(employer, crit):
    """True for an employer Drew has ruled out (blocked_employers in criteria.json).

    A plain entry matches any part of the name. One that starts with = must be the whole name, for short
    names that other companies share: "=encore" leaves Encore Electric alone.
    """
    name = employer.lower().strip()
    return any(name == b[1:] if b.startswith("=") else b in name for b in crit.get("blocked_employers", []))


def thin_pay(employer, pay, crit):
    """True for an employer Drew only wants for big money (big_pay_only in criteria.json) when the pay is lower or not shown.

    `pay` is (low, high), None, or the words a scout wrote, such as "$110k-130k".
    """
    need = next((n for name, n in crit.get("big_pay_only", {}).items() if name in employer.lower()), 0)
    if need and isinstance(pay, str):                        # scouts often write the $ only once
        pay = parse_pay(re.sub(r"(?<![\d$,.])(\d)", r"$\1", pay))
    return bool(need and not (pay and pay[1] >= need))


def city_area(where, crit):
    """Which of Drew's approved move areas a location is in: (name, pay floor), or (None, general floor)."""
    loc = crit["locations"]
    for name, (floor, words) in loc["city_areas"].items():
        if any_match(words, where.lower()):
            return name, floor
    return None, loc["relocation_floor"]


def classify(item, crit):
    """Decide keep or drop for one posting.

    Returns (lane, zone, flags) to keep it, or (None, reason, None) to drop it.
    Order matters: the cheapest checks run first.
    """
    if blocked(item["company"], crit):
        return None, "blocked", None
    title = item["title"].lower()
    lane = None
    for name in crit["lanes"]:                         # in file order: the first lane wins ties
        rules = crit["lanes"][name]
        if any_match(rules["title_any"], title) and not any_match(rules["title_none"], title):
            lane = name
            break
    if not lane:
        return None, "title", None

    if short_contract(item):
        return None, "contract", None

    loc = crit["locations"]
    # Some feeds leave the place out and put it in the title ("Editor Dedham MA"), so the title stands in.
    where = (item["location"].strip() or item["title"]).lower()
    if any(w in where for w in loc["local"]):
        zone = "local"
    elif any_match(loc["not_us"], where):
        return None, "location", None
    elif any_match(loc["remote_words"], where.strip()):
        zone = "remote"
    elif any_match(loc.get("no_move", []), where):
        return None, "location", None  # a place Drew has ruled out moving to
    else:
        zone = "move"                  # anywhere else in the US means relocating

    rules = crit["lanes"][lane]
    pay = item["pay"] or parse_pay(item["text"])
    if thin_pay(item["company"], pay, crit):
        return None, "pay", None
    area, city_floor = city_area(where, crit)
    floor = city_floor if zone == "move" else rules["floor"]
    if zone == "move" and not area and any_match(loc.get("costly", []), where):
        floor = loc["costly_floor"]        # "higher where living costs more" (Rules & Facts)
    if pay and pay[1] < floor:
        return None, "pay", None
    # Unpublished pay is fine at home and in the cities Drew approved; the AI step estimates it
    # (Drew, 2026-12-21). Any other city needs a published number, or newsroom jobs flood the list.
    if zone == "move" and not pay and not area:
        return None, "pay", None

    years = parse_years(item["text"])
    if years >= rules["drop_if_years_required_at_least"]:
        return None, "years", None

    flags = []
    flags.append(f"${pay[0]//1000}k-{pay[1]//1000}k" if pay else "pay?")
    if pay and pay[0] < floor:
        flags.append("floor-inside-range")
    if years:
        flags.append(f"{years}y")
    return lane, zone, flags


OPENED = {}                                        # {address: [day, what it said]}; hunt.py keeps it between rounds
KEEP_OPENED = 7                                    # days before a posting may be opened again


def once(url, read):
    """Open a posting once, then answer from memory, so no employer sees us open the same page every few hours."""
    if url not in OPENED:
        OPENED[url] = [dt.date.today().isoformat(), read(url)]
    return OPENED[url][1]


def fresh_opened(saved):
    """The remembered postings that are still young enough to trust."""
    oldest = (dt.date.today() - dt.timedelta(days=KEEP_OPENED)).isoformat()
    return {u: x for u, x in saved.items() if x[0] > oldest}


def worth_reading(item, crit):
    """True when title and place could fit, so the full posting is worth one more request.

    A "pay" drop still counts: pay is usually printed in the description, not in the list.
    """
    lane, why, _ = classify(dict(item, text="", pay=None), crit)
    return lane is not None or why == "pay"


# ---------- the feeds (each returns a list of leads) ----------

def from_greenhouse(board, crit):
    """Greenhouse public board API: the short list first, then the full text of jobs that might fit."""
    base, out = f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs", []
    for j in get_json(base).get("jobs", []):
        item = lead("gh", f"{board}:{j['id']}", j.get("company_name") or board, j["title"],
                    (j.get("location") or {}).get("name", ""), j["absolute_url"], "",
                    j.get("first_published") or j.get("updated_at"))
        if worth_reading(item, crit):
            try:
                item["text"] = once(f"{base}/{j['id']}", lambda u: plain(get_json(u).get("content")))
            except Exception:
                pass                                         # keep it without the description
        out.append(item)
    return out


def from_smartrecruiters(company, searches, crit):
    """SmartRecruiters public postings API, one search per term, full text only for jobs that might fit."""
    base, out, done = f"https://api.smartrecruiters.com/v1/companies/{company}/postings", [], set()
    for term in searches:
        for j in get_json(f"{base}?limit=100&q={urllib.parse.quote(term)}").get("content", []):
            if j["id"] in done:
                continue
            done.add(j["id"])
            place = j.get("location") or {}
            where = (place.get("fullLocation") or place.get("city") or "") + (" remote" if place.get("remote") else "")
            item = lead("sr", f"{company}:{j['id']}", (j.get("company") or {}).get("name") or company, j["name"], where,
                        f"https://jobs.smartrecruiters.com/{company}/{j['id']}", "", j.get("releasedDate"))
            if worth_reading(item, crit):
                try:
                    parts = lambda u: ((get_json(u).get("jobAd") or {}).get("sections") or {}).values()
                    item["text"] = once(f"{base}/{j['id']}", lambda u: plain(" ".join((v or {}).get("text") or "" for v in parts(u) if isinstance(v, dict))))
                except Exception:
                    pass
            out.append(item)
    return out


def from_himalayas(term):
    """Himalayas remote-jobs search, US only, newest two pages."""
    out = []
    for page in (1, 2):
        q = urllib.parse.urlencode({"q": term, "country": "US", "page": page})
        for j in get_json("https://himalayas.app/jobs/api/search?" + q).get("jobs", []):
            yearly = j.get("salaryPeriod") == "annual" and j.get("minSalary") and j.get("maxSalary")
            out.append(lead("himalayas", j["guid"], j["companyName"], j["title"], "remote", j["applicationLink"],
                            plain(j.get("description")), dt.date.fromtimestamp(j["pubDate"]).isoformat(),
                            (int(j["minSalary"]), int(j["maxSalary"])) if yearly else None, j.get("employmentType")))
    return out


def from_jobicy(term):
    """Jobicy remote-jobs API, US only."""
    q = urllib.parse.urlencode({"count": 50, "geo": "usa", "tag": term})
    return [lead("jobicy", j["id"], j["companyName"], html.unescape(j["jobTitle"]), "remote", j["url"],
                 plain(j.get("jobDescription")), j.get("pubDate"),
                 (int(j["salaryMin"]), int(j["salaryMax"])) if j.get("salaryPeriod") == "yearly" and j.get("salaryMin") and j.get("salaryMax") else None, j.get("jobType"))
            for j in get_json("https://jobicy.com/api/v2/remote-jobs?" + q).get("jobs", [])]


def from_lever(company):
    """Lever public postings API. Pay comes as a structured range when the employer filled it in."""
    out = []
    for j in get_json(f"https://api.lever.co/v0/postings/{company}?mode=json"):
        cats, rng = j.get("categories") or {}, j.get("salaryRange") or {}
        pay = (int(rng["min"]), int(rng["max"])) if rng.get("min") and rng.get("max") else None
        posted = dt.date.fromtimestamp(j["createdAt"] / 1000).isoformat() if j.get("createdAt") else ""
        where = " ".join(filter(None, [cats.get("location"), j.get("workplaceType")]))
        out.append(lead("lever", f"{company}:{j['id']}", company, j["text"], where, j["hostedUrl"],
                        (j.get("descriptionPlain") or "") + " " + (j.get("additionalPlain") or ""), posted, pay, cats.get("commitment")))
    return out


def from_ashby(org):
    """Ashby public job board API, with the pay summary when shown."""
    out = []
    for j in get_json(f"https://api.ashbyhq.com/posting-api/job-board/{org}?includeCompensation=true").get("jobs", []):
        comp = (j.get("compensation") or {}).get("compensationTierSummary") or ""
        where = (j.get("location") or "") + (" remote" if j.get("isRemote") else "")
        out.append(lead("ashby", f"{org}:{j['id']}", urllib.parse.unquote(org), j["title"], where, j["jobUrl"],
                        comp + " " + (j.get("descriptionPlain") or ""), j.get("publishedAt"), None, j.get("employmentType")))
    return out


def from_workday(site, searches, crit):
    """Workday career site search.

    The search result has no description, so the full posting is fetched only
    for the few results that already pass the title and location checks.
    """
    base = f"https://{site['host']}/wday/cxs/{site['tenant']}/{site['site']}"
    out, done = [], set()
    for term in searches:
        # Read up to 2 pages (40 results) per search term so large employers don't hide roles past #20.
        for offset in (0, 20):
            body = {"appliedFacets": {}, "limit": 20, "offset": offset, "searchText": term}
            postings = get_json(base + "/jobs", body).get("jobPostings", [])
            for j in postings:
                path = j.get("externalPath")
                if not path or path in done:
                    continue
                done.add(path)
                item = lead("wd", f"{site['tenant']}:{path.rsplit('_', 1)[-1]}", site["name"], j.get("title", ""),
                            j.get("locationsText", ""), f"https://{site['host']}/{site['site']}{path}")
                if "locations" in item["location"].lower():      # "2 Locations": can't judge yet
                    item["location"] += " georgia" if site["tenant"] == "georgia" else ""
                if not worth_reading(item, crit):
                    continue
                try:
                    info = once(base + path, lambda u: {k: v for k, v in get_json(u).get("jobPostingInfo", {}).items() if k in ("jobDescription", "startDate", "location")})
                    item["text"] = plain(info.get("jobDescription"))
                    item["posted"] = (info.get("startDate") or "")[:10]
                    item["location"] = info.get("location") or item["location"]
                except Exception:
                    pass                                         # keep it without the description
                out.append(item)
            if len(postings) < 20:
                break
    return out


def from_amazon(term):
    """Amazon's own job search, US only."""
    q = urllib.parse.urlencode({"base_query": term, "loc_query": "United States", "country": "USA", "result_limit": 50, "sort": "recent"})
    out = []
    for j in get_json("https://www.amazon.jobs/en/search.json?" + q).get("jobs") or []:
        try:
            posted = dt.datetime.strptime(j["posted_date"], "%B %d, %Y").date().isoformat()
        except (KeyError, ValueError):
            posted = ""
        out.append(lead("amazon", j["id_icims"], "Amazon", j["title"], j.get("normalized_location") or j.get("location"),
                        "https://www.amazon.jobs" + j["job_path"],
                        plain(" ".join(str(j.get(k) or "") for k in ("description", "basic_qualifications", "preferred_qualifications"))), posted))
    return out


def from_oracle(site, term):
    """Oracle career sites (Marriott, Hilton, JPMorgan). The list has no pay, so the scout reads the posting."""
    # Stanford runs Oracle under its own address, so a host that is already whole is used as it is.
    base = f"https://{site['host']}" + ("" if site["host"].endswith((".edu", ".com", ".org")) else ".oraclecloud.com")
    got = get_json(f"{base}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList"
                   f"&finder=findReqs;siteNumber={site['site']},keyword={urllib.parse.quote(term)},limit=200,sortBy=POSTING_DATES_DESC")
    return [lead("oracle", f"{site['host']}:{j['Id']}", site["name"], j["Title"], j.get("PrimaryLocation"),
                 f"{base}/hcmUI/CandidateExperience/en/sites/{site['site']}/job/{j['Id']}", plain(j.get("ShortDescriptionStr")), j.get("PostedDate"))
            for j in ((got.get("items") or [{}])[0].get("requisitionList") or []) if j.get("PrimaryLocationCountry") in (None, "US")]


def get_page(url):
    """One web page as text, for career sites that have no data feed."""
    req = urllib.request.Request(url, headers={"User-Agent": "job-leads/1.0 (personal job search)"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read().decode("utf-8", "replace")


def with_text(item, crit, read=None):
    """Open the posting for a job that could fit, because these lists show no pay or description."""
    if worth_reading(item, crit):
        try:
            def look(url):
                """The posting's words, and its town from the structured data."""
                raw = (read or get_page)(url)
                return [plain(re.sub(r"(?s)<(script|style|nav|footer)\b.*?</\1>", " ", raw)), place_in(raw)]
            item["text"], town = once(item["url"], look)
            if not item["location"] or item["location"].lower().startswith("multiple"):          # the list had no place, so take it from the posting
                item["location"] = town
            item["pay"] = item["pay"] or parse_pay(item["text"])
        except Exception:
            pass                                   # still a lead; the scout opens the page itself
    return item


def from_teamwork(terms, crit):
    """TeamWork Online: the job board of pro teams, leagues and arenas.

    One page at a time with a pause: the site turns away anyone who asks faster (seen 2026-12-23).
    """
    out = []
    for n, (term, page) in enumerate((t, p) for t in terms for p in (1, 2)):
        time.sleep(4 if n else 0)
        q = urllib.parse.urlencode({"employment_opportunity_search[query]": term, "employment_opportunity_search[sort_by]": "most_recent", "page": page})
        cards = get_page("https://www.teamworkonline.com/jobs-in-sports?" + q).split('<div class="browse-jobs-card">')[1:]
        for card in cards:
            link = re.search(r'content--title" href="([^"]+)"', card)
            org = re.search(r'content--organization">(.*?)</div>', card, re.S)
            title = re.search(r'margin-none">(.*?)</div>', card, re.S)
            if not (link and org and title):
                continue
            bottom = card.split("bottom_row", 1)[-1]
            place = re.search(r'content--small">(.*?)</div>', bottom, re.S)
            age = re.search(r"(\d+) (day|week|month)", re.sub(r"(?<=\d) (?=\d)", "", plain(bottom)))
            days = int(age[1]) * {"day": 1, "week": 7, "month": 30}[age[2]] if age else 0
            out.append(with_text(lead("teamwork", link[1].rsplit("-", 1)[-1], plain(org[1]).strip(), plain(title[1]).strip(),
                                      plain(place[1]).strip() if place else "", "https://www.teamworkonline.com" + link[1], "",
                                      (dt.date.today() - dt.timedelta(days)).isoformat()), crit))
    return out


def from_fox(term, crit):
    """Fox: the network, Fox News, Fox Sports and the local FOX stations (three pages of ten)."""
    out = []
    for page in (0, 1, 2):
        for card in get_page(f"https://www.foxcareers.com/Search/SearchResults?keyword={urllib.parse.quote(term)}&page={page}").split('class="jobListing"')[1:]:
            link = re.search(r'href="(/Search/JobDetail/([^/"]+)/[^"]*)"[^>]*>(.*?)</a>', card, re.S)
            if not link:
                continue
            brand, place = re.search(r'ResultBrand">(.*?)</p>', card, re.S), re.search(r"<span>(.*?)</span>", card, re.S)
            day = re.search(r"Posting Date: (\w+ \d+, \d{4})", card)
            out.append(with_text(lead("fox", link[2], plain(brand[1]).strip() if brand else "Fox", re.sub(r"\s*\(R\d+\)\s*$", "", plain(link[3])).strip(),
                                      plain(place[1]).strip() if place else "", "https://www.foxcareers.com" + link[1], "",
                                      dt.datetime.strptime(day[1], "%B %d, %Y").date().isoformat() if day else ""), crit))
    return out


def place_in(page):
    """The town in a posting's structured data, or ''."""
    spots = []
    for part in re.findall(r'"address"\s*:\s*\{(.*?)\}', page, re.S)[:4]:
        bits = [re.search(rf'"{k}"\s*:\s*"([^"]*)"', part) for k in ("addressLocality", "addressRegion", "addressCountry")]
        spots.append(", ".join(b[1] for b in bits if b and b[1]))
    return " / ".join(dict.fromkeys(x for x in spots if x))


def job_page(url):
    """Read one posting's structured data (the block employers publish for Google Jobs): title, place, date, text."""
    page = get_page(url)
    named = re.search(r'og:title" content="([^"]*)"', page)
    for block in re.findall(r"<script[^>]*ld\+json[^>]*>(.*?)</script>", page, re.S):
        try:
            data = json.loads(html.unescape(block) if "&quot;" in block else block, strict=False)
        except ValueError:
            continue
        for j in (data if isinstance(data, list) else data.get("@graph", [data])):
            if not isinstance(j, dict) or j.get("@type") != "JobPosting":
                continue
            spots = j.get("jobLocation") or []
            places = []
            for spot in (spots if isinstance(spots, list) else [spots])[:4]:
                a = spot.get("address") if isinstance(spot, dict) else None
                if isinstance(a, dict):
                    places.append(", ".join(str(a[k]) for k in ("addressLocality", "addressRegion", "addressCountry") if isinstance(a.get(k), str) and a[k]))
            pay = (j.get("baseSalary") or {}).get("value") if isinstance(j.get("baseSalary"), dict) else None
            money = ""
            if isinstance(pay, dict) and pay.get("minValue") and pay.get("maxValue"):
                money = f"${float(pay['minValue']):,.2f} - ${float(pay['maxValue']):,.2f} per {str(pay.get('unitText', 'year')).lower()} "
            return {"title": plain(j.get("title")).strip(), "place": " / ".join(places) + (" remote" if j.get("jobLocationType") == "TELECOMMUTE" else ""),
                    "posted": str(j.get("datePosted") or "")[:10], "text": money + plain(j.get("description"))}
    if "taleo.net" in url:                         # Taleo keeps the title in a tag and the text in coded form
        return {"title": html.unescape(named[1]) if named else "", "place": "", "posted": "", "text": plain(urllib.parse.unquote(page.replace("%5C:", ":")))}
    return {"title": "", "place": "", "posted": "", "text": plain(re.sub(r"(?s)<(script|style|nav|footer)\b.*?</\1>", " ", page))}


def from_sitemap(site, crit):
    """Big employers with no job feed still publish a list of every open job for search engines (a sitemap).

    1. Read the list. 2. Take the title out of each address. 3. Open only the ones that could fit, home first.
    Their robots.txt files allow this; their search pages are often off limits, so those are never used.
    """
    listed = get_page(site["url"])
    urls = re.findall(r"<loc>\s*(?:<!\[CDATA\[)?\s*(.*?)\s*(?:\]\]>)?\s*</loc>", listed)
    if "<sitemapindex" in listed:
        urls = [u for part in [u for u in urls if u.startswith("http")][:8]
                for u in re.findall(r"<loc>\s*(.*?)\s*</loc>", get_page(part))]
    found, listed_jobs = {}, 0
    for url in urls:
        bits = [urllib.parse.unquote(b) for b in urllib.parse.urlparse(url).path.split("/") if b]
        if "job" not in bits and "jobs" not in bits and "job-opening" not in bits:
            continue
        words = [b for b in bits if "-" in b or "_" in b]
        if not words:
            continue
        slug = max(words, key=len)
        listed_jobs += 1
        title = re.sub(r"^\d{6,} ", "", re.sub(r"[-_]+", " ", slug))         # Google puts a long number in front
        city = bits[bits.index("job") + 1].replace("-", " ") if "job" in bits and bits.index("job") + 2 < len(bits) and not re.search(r"\d", bits[bits.index("job") + 1]) else ""
        if worth_reading(lead("site", url, site["name"], title, "", url, "", ""), crit):
            found[slug + city] = (not any(w in city for w in crit["locations"]["local"]), url, title, city)
    if listed_jobs < 10:                       # an empty or changed list must show up as down, not as "no jobs"
        raise ValueError(f"only {listed_jobs} jobs in the list")
    site["listed"] = listed_jobs
    out = []
    for _, url, title, city in sorted(found.values())[:40]:
        try:
            page = once(url, job_page)
        except Exception:
            continue
        out.append(lead("site", url, site["name"], page["title"] or title.title(), page["place"] or city.title(), url, page["text"], page["posted"]))
    return out




def from_ukg(site):
    """UKG / UltiPro boards (Gray Media, McClatchy, Arizona Cardinals). slug = the address up to the board id."""
    body = {"opportunitySearch": {"Top": 100, "Skip": 0, "QueryString": "", "Filters": [],
                                  "OrderBy": [{"Value": "postedDateDesc", "PropertyName": "PostedDate", "Ascending": False}]}}
    out = []
    for j in get_json(f"https://{site['slug']}/JobBoardView/LoadSearchResults", body).get("opportunities", []):
        places = []
        for spot in j.get("Locations") or []:
            a = spot.get("Address") or {}
            places.append(", ".join(x for x in (a.get("City"), (a.get("State") or {}).get("Name"), (a.get("Country") or {}).get("Name")) if x))
        out.append(lead("ukg", j["Id"], site["name"], j["Title"], " / ".join(p for p in places if p),
                        f"https://{site['slug']}/OpportunityDetail?opportunityId={j['Id']}", plain(j.get("BriefDescription")), (j.get("PostedDate") or "")[:10]))
    return out


def from_adp(site):
    """ADP Workforce Now boards (WABE, Las Vegas Raiders, Tampa Bay Times). slug = the cid in the address."""
    base, out = "https://workforcenow.adp.com/mascsr/default/", []
    for j in get_json(f"{base}careercenter/public/events/staffing/v1/job-requisitions?cid={site['slug']}&lang=en_US&$top=100").get("jobRequisitions", []):
        place = " / ".join(str((x.get("nameCode") or {}).get("shortName") or "") for x in j.get("requisitionLocations") or [])
        strings = {(f.get("nameCode") or {}).get("codeValue"): f.get("stringValue") for f in (j.get("customFieldGroup") or {}).get("stringFields", [])}
        ref = strings.get("ExternalJobID") or j["itemID"]
        item = lead("adp", f"{site['slug']}:{ref}", site["name"], j.get("requisitionTitle") or "", place,
                    f"{base}mdf/recruitment/recruitment.html?cid={site['slug']}&jobId={ref}&lang=en_US", "", (j.get("postDate") or "")[:10])
        grade = j.get("payGradeRange") or {}
        low, high = ((grade.get(k) or {}).get("amountValue") for k in ("minimumRate", "maximumRate"))
        if low and high:
            unit = "per hour" if high < 500 else "per year"
            item["pay"] = parse_pay(f"${low:,.2f} - ${high:,.2f} {unit}")
        out.append(item)
    return out


def from_paylocity(site):
    """Paylocity boards (Inter Miami, Tampa General). The page carries its job list as data."""
    page = get_page(f"https://recruiting.paylocity.com/recruiting/jobs/All/{site['slug']}")
    data = json.loads(re.search(r"window\.pageData\s*=\s*(\{.*?\});", page, re.S)[1])
    out = []
    for j in data.get("Jobs", []):
        a = j.get("JobLocation") or {}
        place = ", ".join(x for x in (a.get("City"), a.get("State"), a.get("Country")) if x) or j.get("LocationName") or ""
        out.append(lead("paylocity", j["JobId"], site["name"], j["JobTitle"], "Remote, " + place if j.get("IsRemote") else place,
                        f"https://recruiting.paylocity.com/Recruiting/Jobs/Details/{j['JobId']}", "", (j.get("PublishedDate") or "")[:10]))
    return out


def from_jobvite(site):
    """Jobvite boards (Opus Agency, Pinnacle Live)."""
    page = get_page(f"https://jobs.jobvite.com/{site['slug']}/search?q=")
    return [lead("jobvite", ref.rsplit("/", 1)[-1], site["name"], plain(title).strip(), re.sub(r"\s+", " ", plain(place)).strip(), "https://jobs.jobvite.com" + ref, "", "")
            for ref, title, place in re.findall(r'job-list-name">\s*<a href="([^"]+)">(.*?)</a>.*?job-list-location">(.*?)</td>', page, re.S)]


def from_neogov(site):
    """NEOGOV: counties, cities, colleges and tourism boards (Cobb County, LVCVA). Three pages, newest first."""
    out = []
    for n in (1, 2, 3):
        req = urllib.request.Request(f"https://www.governmentjobs.com/careers/home/index?agency={site['slug']}&sort=PostingDate&isDescendingSort=true&page={n}",
                                     headers={"User-Agent": "job-leads/1.0 (personal job search)", "X-Requested-With": "XMLHttpRequest"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            cards = resp.read().decode("utf-8", "replace").split("data-job-id=")[1:]
        for card in cards:
            link = re.search(r'class="item-details-link"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', card, re.S)
            facts = [re.sub(r"\s+", " ", plain(x)).strip() for x in re.findall(r"<li[^>]*>(.*?)</li>", card, re.S)]
            if link:
                item = lead("neogov", f"{site['slug']}:{link[1].split('/')[4]}", site["name"], plain(link[2]).strip(), facts[0] if facts else "",
                            "https://www.governmentjobs.com" + link[1], " ".join(facts[1:2]), "")
                out.append(item)
        if len(cards) < 10:
            break
    return out


def from_eightfold(site):
    """Eightfold career sites (Insight). slug = subdomain/company-domain."""
    host, domain = site["slug"].split("/")
    out = {}
    for term in ("video", "producer", "photographer"):
        for j in get_json(f"https://{host}.eightfold.ai/api/apply/v2/jobs?domain={domain}&query={term}&num=50").get("positions", []):
            out[j["id"]] = lead("eightfold", j["id"], site["name"], j["name"], j.get("location"), j.get("canonicalPositionUrl") or f"https://{host}.eightfold.ai/careers/job/{j['id']}",
                                plain(j.get("job_description")), dt.date.fromtimestamp(j["t_create"]).isoformat() if j.get("t_create") else "")
    return list(out.values())


def from_pcsx(site):
    """Eightfold's newer career sites (Lockheed Martin), ten best matches per search phrase. slug = subdomain/company-domain."""
    host, domain = site["slug"].split("/")
    out = {}
    for term in SHORT_TERMS:
        ask = urllib.parse.urlencode({"domain": domain, "query": term, "start": 0})
        for j in get_json(f"https://{host}.eightfold.ai/api/pcsx/search?{ask}")["data"]["positions"]:
            pay = parse_pay(" ".join(f"{p} per year" for p in j.get("efcustomTextCustpayrange") or []))
            out[j["id"]] = lead("pcsx", f"{host}:{j['id']}", site["name"], j["name"], " / ".join(j.get("standardizedLocations") or j.get("locations") or []),
                                f"https://{host}.eightfold.ai{j['positionUrl']}", "", dt.date.fromtimestamp(j["postedTs"]).isoformat() if j.get("postedTs") else "", pay)
    return list(out.values())


def from_icims(site):
    """iCIMS boards (Emory, Piedmont, Northside, Chick-fil-A). slug = the board's subdomain, like careers-heart.

    The list only gives titles, so the place comes from the posting itself, opened for titles that could fit.
    """
    out = {}
    for term in SHORT_TERMS:
        page = get_page(f"https://{site['slug']}.icims.com/jobs/search?ss=1&searchKeyword={urllib.parse.quote(term)}&in_iframe=1")
        for num, slug, inside in re.findall(r'<a[^>]+href="https?://[^"/]+/jobs/(\d+)/([^"/]+)/job[^"]*"[^>]*>(.*?)</a>', page, re.S):
            shown = re.search(r"<h\d[^>]*>(.*?)</h\d>", inside, re.S)
            title = plain(shown[1]).strip() if shown else urllib.parse.unquote(slug).replace("-", " ").title()
            out[num] = lead("icims", f"{site['slug']}:{num}", site["name"], title, site.get("place", ""),
                            f"https://{site['slug']}.icims.com/jobs/{num}/{slug}/job?in_iframe=1")
    return list(out.values())


def from_jibe(site):
    """iCIMS's larger career sites, which run on the employer's own address (AARP, PetSmart, Rollins). slug = that address.

    Written from memory of the format while iCIMS was offline (December 2026), so it has never met the real thing.
    The link is the application's own address, so a hold on iCIMS applications covers these jobs too.
    """
    rules = urllib.robotparser.RobotFileParser()
    rules.parse(get_page(f"https://{site['slug']}/robots.txt").splitlines())
    if not rules.can_fetch("job-leads", f"https://{site['slug']}/api/jobs"):
        raise ValueError("robots.txt says no")
    out = {}
    for term in SHORT_TERMS:
        for j in get_json(f"https://{site['slug']}/api/jobs?keywords={urllib.parse.quote(term)}&page=1")["jobs"]:
            j = j["data"]
            out[j["slug"]] = lead("jibe", f"{site['slug']}:{j['slug']}", site["name"], j["title"],
                                  j.get("full_location") or ", ".join(filter(None, (j.get("city"), j.get("state")))),
                                  j.get("apply_url") or f"https://{site['slug']}/jobs/{j['slug']}", plain(j.get("description")), str(j.get("posted_date") or "")[:10])
    return list(out.values())


def from_exacthire(site):
    """ExactHire boards (Eckerd College). slug = subdomain:site number. The list carries the full text."""
    host, number = site["slug"].split(":")
    out = []
    for page in range(1, 6):
        got = [p["0"] for p in get_json(f"https://api.exacthire.com/api/public/career_sites/{number}/positions?criteria=%7B%7D&page={page}")["content"]["positions"]]
        out += [lead("exacthire", f"{host}:{j['id']}", site["name"], j["title"], (j.get("location") or {}).get("name"),
                     f"https://{host}.exacthire.com/job/{j['id']}", plain(j.get("decoded_description")), j.get("created_at")) for j in got]
        if len(got) < 20:                          # a short page is the last one
            break
    return out


def from_pageup(site):
    """PageUp boards (SCAD). slug = the part between the host and the language, like 1090/cw."""
    out = {}
    for term in SHORT_TERMS:
        page = get_page(f"https://careers.pageuppeople.com/{site['slug']}/en-us/search/?search-keyword={urllib.parse.quote(term)}")
        for ref, num, title, rest in re.findall(r'class="job-link" href="([^"]*/job/(\d+)/[^"]*)"[^>]*>(.*?)</a>(.*?)</tr>', page, re.S):
            place = re.search(r'class="location">(.*?)</span>', rest, re.S)
            out[num] = lead("pageup", f"{site['slug']}:{num}", site["name"], plain(title).strip(), plain(place[1]).strip() if place else "",
                            "https://careers.pageuppeople.com" + ref)
    return list(out.values())


def from_avature(site):
    """Avature boards (Koch and Georgia-Pacific, Bloomberg). slug = the address up to the portal, like koch.avature.net/en_US/careers."""
    out = {}
    for term in SHORT_TERMS:
        page = get_page(f"https://{site['slug']}/SearchJobs/{urllib.parse.quote(term)}")
        for url, num, title, rest in re.findall(r'<h3[^>]*>\s*<a[^>]+href="([^"]+/JobDetail/[^"]*?/(\d+))"[^>]*>(.*?)</a>(.*?)(?=<h3|\Z)', page, re.S):
            place = re.search(r'list-item-location[^>]*>(.*?)</span>', rest, re.S)
            out[num] = lead("avature", f"{site['slug'].split('.')[0]}:{num}" if "deloitte" in site["slug"] else num, site["name"], plain(title).strip(), re.sub(r"\s+", " ", plain(place[1])).strip() if place else "", url)
    return list(out.values())


def from_careerplug(site):
    """CareerPlug boards (Primrose Schools)."""
    page = get_page(f"https://{site['slug']}.careerplug.com/jobs")
    return [lead("careerplug", num, site["name"], html.unescape(title), html.unescape(place), f"https://{site['slug']}.careerplug.com/jobs/{num}")
            for title, place, num in re.findall(r'aria-label="([^"]+) in ([^"]+)" href="/jobs/(\d+)"', page)]


# Two state university systems on the same software. The site number goes on the end.
CAMPUSES = {"oneusg": "https://careers.hprod.onehcm.usg.edu/psc/careers/CAREERS/HRMS/c/HRS_HRAM_FL.HRS_CG_SEARCH_FL.GBL?FOCUS=Applicant&Action=U&SiteId=",
            "ucal": "https://careerspub.universityofcalifornia.edu/psc/ucb/EMPLOYEE/HRMS/c/HRS_HRAM_FL.HRS_CG_SEARCH_FL.GBL?FOCUS=Applicant&Action=U&SiteId="}


def from_oneusg(site):
    """Public universities of Georgia (kind oneusg) and California (kind ucal, Berkeley and its sister campuses). slug = the site number.

    The system only shows the 50 newest jobs and hides the rest behind buttons, which is enough for a reader that
    comes back every few hours. A posting needs the cookies from the list, so both are read with one visitor.
    """
    kind = site.get("kind", "oneusg")
    base = CAMPUSES[kind] + site["slug"]
    visitor, out = urllib.request.build_opener(urllib.request.HTTPCookieProcessor()), []
    def read(url):
        """One page, with this visitor's cookies."""
        with visitor.open(urllib.request.Request(url, headers={"User-Agent": "job-leads/1.0 (personal job search)"}), timeout=30) as resp:
            return resp.read().decode("utf-8", "replace")
    page = read(base + "&Page=HRS_APP_SCHJOB_FL")
    cell = lambda name, n: (re.search(rf"id='{re.escape(name)}\${n}'[^>]*>(.*?)</span>", page, re.S) or ["", ""])[1]
    for n in range(page.count("id='SCH_JOB_TITLE$")):
        num, day = plain(cell("HRS_APP_JBSCH_I_HRS_JOB_OPENING_ID", n)).strip(), plain(cell("SCH_OPENED", n)).strip()
        posted = "-".join((day[6:], day[:2], day[3:5])) if re.fullmatch(r"\d\d/\d\d/\d{4}", day) else ""
        place = plain(cell("LOCATION", n)).strip()
        if kind == "ucal" and not re.search("remote|washington", place, re.I):    # it says "Main Campus-Berkeley" or "DAVIS", with no state
            place = place.replace("Main Campus-", "").removesuffix("-Campus").title() + ", CA"
        out.append(lead(kind, num, site["name"], plain(cell("SCH_JOB_TITLE", n)).strip(), place,
                        f"{base}&Page=HRS_APP_JBPST_FL&JobOpeningId={num}&PostingSeq=1", "", posted))
    if not out:
        raise ValueError("no jobs in the list")
    site["read"] = read                                      # with_text opens the ones that could fit
    return out


def from_myjobs(site):
    """ADP's newer job sites (GoTo Foods). slug = the name after myjobs.adp.com/. The page hands every visitor a pass for the list."""
    home = get_json(f"https://myjobs.adp.com/public/staffing/v1/career-site/{site['slug']}")
    got = get_json("https://my.adp.com/myadp_prefix/mycareer/public/staffing/v1/job-requisitions/apply-custom-filters?$select=reqId,jobTitle,publishedJobTitle,"
                   "jobDescription,workLocations,postingDate&$top=100&$filter=&tz=America/New_York", headers={"myjobstoken": home["myJobsToken"], "rolecode": "manager"})
    return [lead("myjobs", f"{site['slug']}:{j['reqId']}", site["name"], j.get("publishedJobTitle") or j["jobTitle"],
                 " / ".join((p.get("nameCode") or {}).get("longName") or "" for p in j.get("requisitionLocations") or []),
                 f"https://myjobs.adp.com/{site['slug']}/cx/job-details?reqId={j['reqId']}", plain(j.get("jobDescription")), str(j.get("postingDate"))[:10])
            for j in got["jobRequisitions"]]


def from_applicantstack(site):
    """ApplicantStack boards (National Association of Realtors): one table with every job."""
    page = get_page(f"https://{site['slug']}.applicantstack.com/x/openings")
    return [lead("applicantstack", num, site["name"], plain(title).strip(), plain(place).strip(), f"https://{site['slug']}.applicantstack.com/x/detail/{num}")
            for num, title, place in re.findall(r'/x/detail/(\w+)">(.*?)</a></td>\s*<td[^>]*>(.*?)</td>', page, re.S)]


def from_isolved(site):
    """isolved boards (Rocky Mountain PBS). slug = subdomain/board number. An empty board is normal here: small employers often have nothing open."""
    host, number = site["slug"].split("/")
    got = get_json(f"https://{host}.isolvedhire.com/core/jobs/{number}?getParams=%7B%7D")
    if not got.get("success"):
        raise ValueError(got.get("message"))
    return [lead("isolved", f"{host}:{j['id']}", site["name"], j["title"], ("Remote, " if j.get("workplaceType") == "Remote" else "") + (j.get("jobLocation") or ""), j["jobUrl"])
            for j in got["data"]["jobs"]]


def from_csod(site):
    """Cornerstone boards (World Bank). slug = company/site number. The home page hands every visitor a pass for the list."""
    corp, number = site["slug"].split("/")
    token = re.search(r'"token":"([^"]+)"', get_page(f"https://{corp}.csod.com/ux/ats/careersite/{number}/home?c={corp}"))[1]
    out = {}
    for term in SHORT_TERMS:
        got = get_json("https://us.api.csod.com/rec-job-search/external/jobs", {"careerSiteId": int(number), "careerSitePageId": int(number), "pageNumber": 1, "pageSize": 25,
                       "cultureId": 1, "cultureName": "en-US", "searchText": term}, headers={"Authorization": "Bearer " + token})
        for j in got["data"]["requisitions"]:
            place = " / ".join(", ".join(x for x in (p.get("city"), p.get("state"), p.get("country")) if x) for p in j.get("locations") or [])
            m = re.match(r"(\d+)/(\d+)/(\d{4})", j.get("postingEffectiveDate") or "")
            out[j["requisitionId"]] = lead("csod", f"{corp}:{j['requisitionId']}", site["name"], j["displayJobTitle"], place,
                                           f"https://{corp}.csod.com/ux/ats/careersite/{number}/home/requisition/{j['requisitionId']}?c={corp}",
                                           plain(j.get("externalDescription")), f"{m[3]}-{int(m[1]):02}-{int(m[2]):02}" if m else "")
    return list(out.values())


def from_taleo_small(site):
    """Taleo's edition for smaller employers (CARE). slug = the address up to /careers/v2, then organization and board number."""
    base, org, board = site["slug"].split("|")
    page = get_page(f"https://{base}/careers/v2/searchResults?org={org}&cws={board}")      # the ten newest; the rest load while scrolling
    out = []
    for num, title, rest in re.findall(r'viewRequisition\?[^"]*rid=(\d+)" class="viewJobLink">(.*?)</a>(.*?)accordion-head-info', page, re.S):
        cells = [plain(c).strip() for c in re.findall(r'<div tabindex="0"\s*>(.*?)</div>', rest, re.S)]
        out.append(lead("taleo", f"{org}:{num}", site["name"], plain(title).strip().title(), cells[1] if len(cells) > 1 else "",
                        f"https://{base}/careers/v2/viewRequisition?org={org}&cws={board}&rid={num}"))
    if not out:
        raise ValueError("no jobs in the list")
    return out


def from_pinpoint(site):
    """Pinpoint boards (Smithsonian): the whole list with full text in one file. slug = the site's address."""
    out = []
    for j in get_json(f"https://{site['slug']}/postings.json")["data"]:
        text = " ".join(plain(j.get(k)) for k in ("description", "key_responsibilities", "skills_knowledge_expertise", "compensation"))
        remote = "Remote, " if j.get("workplace_type") == "remote" else ""
        out.append(lead("pinpoint", j["id"], site["name"], j["title"], remote + ((j.get("location") or {}).get("name") or ""), j["url"], text))
    return out


def from_mcloud(site):
    """Career sites built on Symphony Talent (ADT). slug = the company number in the page's own settings."""
    out = {}
    for term in SHORT_TERMS:
        got = get_json(f"https://jobsapi-google.m-cloud.io/api/job/search?pageSize=20&offset=0&companyName=companies/{site['slug']}&query={urllib.parse.quote(term)}")
        for j in (x["job"] for x in got.get("searchResults") or []):
            out[j["id"]] = lead("mcloud", j["id"], site["name"], j["title"], ", ".join(x for x in (j.get("primary_city"), j.get("primary_state")) if x),
                                j["url"], plain(j.get("description")), str(j.get("open_date"))[:10])
    return list(out.values())


def from_mercedes(site):
    """Mercedes-Benz's own job search. slug = the number of the company inside the group (483 = Mercedes-Benz USA, Sandy Springs)."""
    ask = {"LanguageCode": "EN", "SearchParameters": {"FirstItem": 1, "CountItem": 200}, "SearchCriteria": [{"CriterionName": "ParentOrganization", "CriterionValue": [site["slug"]]}]}
    out = {}
    for hit in get_json("https://jobs.api.mercedes-benz.com/search/", ask)["SearchResult"]["SearchResultItems"]:
        j = hit["MatchedObjectDescriptor"]
        words = " ".join(str(v) for part in j.get("PositionFormattedDescription") or [] for v in part.values() if v)
        # The same job is listed once per language under two numbers, so the job code is what counts.
        out[j["PositionID"]] = lead("mercedes", j["PositionID"], site["name"], j["PositionTitle"], " / ".join(p.get("CityName", "") for p in j.get("PositionLocation") or []),
                                    j["PositionURI"], plain(words), (j.get("PublicationChannel") or [{}])[0].get("StartDate", ""))
    return list(out.values())


def apple_data(url):
    """The data Apple puts inside its own job pages (the visible page is empty until a browser runs it)."""
    found = re.search(r'__staticRouterHydrationData = JSON\.parse\((".*?")\);', get_page(url), re.S)
    return json.loads(json.loads(found[1]))["loaderData"]


def apple_text(url):
    """One Apple posting as text, with the pay range."""
    job = apple_data(url)["jobDetails"]["jobsData"]
    parts = [job.get(k) for k in ("jobSummary", "description", "responsibilities", "minimumQualifications", "preferredQualifications")]
    parts += [f.get("content") for f in job.get("postingSupplementalFooter", {}).get("content", []) if isinstance(f, dict)] if isinstance(job.get("postingSupplementalFooter"), dict) else []
    text = "\n".join(str(p) for p in parts if p)
    pay = re.search(r"base pay range for this role is between \$[\d,.]+ and \$[\d,.]+", json.dumps(job))
    return html.escape(text + ("\n" + pay[0] if pay and pay[0] not in text else ""))


def from_apple(site):
    """Apple's job search, US only, newest 20 per search phrase."""
    out = {}
    for term in SHORT_TERMS:
        q = urllib.parse.urlencode({"search": term, "location": "united-states-USA", "sort": "newest"})
        for j in apple_data("https://jobs.apple.com/en-us/search?" + q)["search"]["searchResults"]:
            num = j.get("positionId") or j["id"]
            place = " / ".join(", ".join(x for x in (p.get("city") or p.get("name"), p.get("stateProvince"), p.get("countryName")) if x) for p in j.get("locations") or [])
            out[num] = lead("apple", num, site["name"], j["postingTitle"], place, f"https://jobs.apple.com/en-us/details/{num}/{j.get('transformedPostingTitle', '')}", "",
                            (j.get("postDateInGMT") or "")[:10])
    site["read"] = apple_text
    return list(out.values())


# Employers whose public list has only job numbers, no titles: address of the list, the number in it, the place if the posting names none.
NUMBERED = {
    "uber": ("https://jobs.uber.com/en/jobs/sitemap.xml", r"/jobs/(\d+)/", ""),
    "cu": ("https://cu.taleo.net/careersection/sitemap.jss?portalCode=2&lang=en", r"job=(\d+)", "Aurora, CO"),
}


def from_numbered(site):
    """Read the newest postings of an employer in NUMBERED.

    The list gives no titles, so each posting has to be opened. New jobs get the highest numbers, so the
    newest 40 every four hours catches them. Each is opened once and remembered (once), so only new ones cost a visit.
    """
    address, number, place = NUMBERED[site["slug"]]
    links = {int(re.search(number, u)[1]): html.unescape(u.strip()) for u in re.findall(r"<loc>\s*([^<]*)", get_page(address)) if re.search(number, u)}
    if len(links) < 10:                        # an empty or changed list must show up as down, not as "no jobs"
        raise ValueError(f"only {len(links)} jobs in the list")
    out, last = [], None
    for num in sorted(links, reverse=True)[:40]:
        try:
            page = once(links[num], job_page)
        except Exception as err:
            last = err
            continue
        if page["title"]:
            out.append(lead("numbered", f"{site['slug']}:{num}", site["name"], page["title"], page["place"] or place, links[num], page["text"], page["posted"]))
    if not out:
        raise last or ValueError("no posting could be read")
    return out


# Employers whose own page is the whole list. pattern: link, title and, when the page has it, the text of the posting.
OWN_PAGES = {
    "wsvn": ("https://wsvn.com/employment/", "Miami, FL", r'<a href="(?P<url>[^"]+)" class="employment-list__link"[^>]*>(?P<title>.*?)</a>(?P<text>.*?)(?=employment-list__item|</ul>|\Z)'),
    "49ers": ("https://www.49ers.com/employment/", "Santa Clara, CA", r'href="(?P<url>https://career4[^"]+)" title="(?P<title>[^"]+)"(?P<text>)'),
    "tampa-airport": ("https://www.tampaairport.com/business/career-opportunities/open-positions", "Tampa, FL",
                      r'<li class="v-job">.*?<h2><span>(?P<title>.*?)</span>(?P<text>.*?)<a href="(?P<url>https://tampaairport\.taleo[^"]+)"'),
    "fontainebleau": ("https://careers.fontainebleaulasvegas.com/job-search/?keyword={term}", "Las Vegas, NV", r'id="jd-title" href="(?P<url>[^"]+)"[^>]*>(?P<title>.*?)</a>(?P<text>)'),
    "gaia": ("https://www.gaia.com/careers/list", "Louisville, CO", r'job__title">(?P<title>.*?)</p>(?P<text>).*?href="(?P<url>/careers/[^"]+)"'),
    "childrens-colorado": ("https://www.childrenscolorado.org/careers/job-search/?q={term}", "{}, CO",
                           r'<h3 class="h4">\s*<a href="(?P<url>/careers/job-search/[^"]+)">(?P<title>.*?)</a>(?P<text>).*?fa-location-dot"[^>]*></i>\s*(?P<place>[^<]*?)\s*<'),
    "liberty": ("https://www.libertymedia.com/careers", "Englewood, CO", r'<a[^>]+href="(?P<url>[^"]*/careers/job/[^"]+)"[^>]*>(?P<title>.*?)</a>(?P<text>)'),
    "clark-atlanta": ("https://www.cau.edu/about/offices-resources/human-resources/employment-information/open-positions", "Atlanta, GA",
                      r'<a href="(?P<url>[^"]*/sites/default/files/[^"]+\.pdf)"[^>]*>(?P<title>[^<]*\(\d+-\d+\))</a>(?P<text>)'),
}
OPENABLE = {"fontainebleau", "gaia", "childrens-colorado", "liberty"}                          # their postings are normal pages, so the text is read from there


def from_own_page(site):
    """Employers in OWN_PAGES, each with one page and one pattern."""
    address, place, pattern = OWN_PAGES[site["slug"]]
    out = {}
    for term in SHORT_TERMS if "{term}" in address else ("",):
        page = get_page(address.format(term=urllib.parse.quote(term)))
        if "do not have any open positions" in page:         # Liberty Media says so when it has none
            return []
        for m in re.finditer(pattern, page, re.S):
            url = urllib.parse.urljoin(address, html.unescape(m["url"]))
            title = re.sub(r"\s*\((?:20)?\d\d\d?-\d+\)$", "", plain(m["title"]).strip())       # WSVN and Clark Atlanta end titles with a file number
            out[url] = lead("own", f"{site['slug']}:{url.split('?')[-1][:160]}", site["name"], title, place.format(m.groupdict().get("place", "")), url, plain(m["text"]))
    if not out and "{term}" not in address:
        raise ValueError("no jobs in the list")
    if site["slug"] not in OPENABLE:                      # the others link to forms (the 49ers' refuse robots), so the text on the list is all there is
        site["read"] = lambda url: html.escape(out[url]["text"])
    return list(out.values())


# ---------- public job boards: how Rickert reaches employers whose own sites refuse robots ----------

# Titles asked of the exchange. "producer" alone also brings every produce clerk in the country, so its forms are spelled out.
NLX_TITLES = ('title:(video OR videographer OR videography OR photographer OR multimedia OR editor OR "audio visual" OR "media production" OR "post production" OR "drone pilot" OR '
              + " OR ".join(f'"{kind} producer"' for kind in ("content", "creative", "associate", "senior", "digital", "media", "field", "event", "show", "branded")) + ")")


NLX_LINE = threading.Lock()                                # one search at a time, even when several states are read in the same round


def from_nlx(site):
    """National Labor Exchange (usnlx.com): the board big employers and federal contractors send their openings to.

    slug = a state or city, or "everywhere". Newest first, 15 to a page, with the full text, so no posting is opened.
    Many postings there are years old, so reading stops at the first one past 30 days.
    Its robots.txt allows this address (only its /feed/ pages are off limits) and its terms allow looking for your own work.
    """
    out, oldest = [], (dt.date.today() - dt.timedelta(30)).isoformat()
    for page in range(1, 11 if site["slug"] == "everywhere" else 4):
        ask = {"q": NLX_TITLES, "sort": "date", "page": page, "num_items": 15}
        if site["slug"] != "everywhere":
            ask["location"] = site["slug"]
        with NLX_LINE:
            found = get_json("https://usnlx.com/api/v1/solr/search?" + urllib.parse.urlencode(ask))
            time.sleep(1.5)
        for j in found["jobs"]:
            if j["date_new"][:10] < oldest:
                return out
            town = re.sub(r"[^a-z0-9]+", "-", j["location_exact"].lower()).strip("-") or "usa"
            out.append(lead("nlx", j["guid"], j["company_exact"], j["title_exact"], j["location_exact"],
                            f"https://usnlx.com/{town}/{j['title_slug']}/{j['guid']}/job/", plain(j["description"]), j["date_new"]))
        if not found["pagination"].get("has_more_pages"):
            break
    return out


def from_college(site):
    """Inside Higher Ed and the Chronicle: job boards colleges pay to post on. slug = the board's address.

    Titles read "Employer: Title". The feed names no town, so the text is left out and with_text opens the few that could fit.
    """
    out = {}
    for n, term in enumerate(SHORT_TERMS):
        time.sleep(3 if n else 0)
        for item in ET.fromstring(get_page(f"https://{site['slug']}/jobsrss/?keywords={urllib.parse.quote(term)}").encode()).iter("item"):
            employer, _, title = (item.findtext("title") or "").partition(": ")
            url = (item.findtext("link") or "").split("?")[0]
            if title and url:
                out[url] = lead("college", url.split("/job/")[-1].split("/")[0], employer, title, "", url, "",
                                parsedate_to_datetime(item.findtext("pubDate")).date().isoformat() if item.findtext("pubDate") else "")
    return list(out.values())


def days_ago(words):
    """'22 Hours Ago', 'Yesterday' or '3 Days Ago' as a date, or ''."""
    age = re.search(r"(\d+|an?)\s+(hour|day|week|month)", words, re.I)
    if not age:
        return (dt.date.today() - dt.timedelta(1)).isoformat() if "yesterday" in words.lower() else ""
    count = int(age[1]) if age[1].isdigit() else 1
    return (dt.date.today() - dt.timedelta(count * {"hour": 0, "day": 1, "week": 7, "month": 30}[age[2].lower()])).isoformat()


def from_builtin(site):
    """Built In's page for one employer (The Atlantic). slug = the company in builtin.com/company/SLUG.

    An employer with nothing open is shown other companies' jobs, so only cards carrying its own link count.
    """
    out = []
    for card in get_page(f"https://builtin.com/company/{site['slug']}/jobs").split('data-id="job-card"')[1:]:
        link = re.search(r'<a href="(/job/[^"]+/(\d+))"[^>]*data-id="job-card-title"[^>]*>(.*?)</a>', card, re.S)
        if not link or f'href="/company/{site["slug"]}"' not in card:
            continue
        spot = card.split("fa-location-dot", 1)[-1]
        several = re.search(r'data-bs-title="([^"]*)"', spot[:900])
        place = re.sub(r"<[^>]+>", " / ", html.unescape(several[1])) if several else (re.search(r"<span[^>]*>(.*?)</span>", spot, re.S) or ["", ""])[1]
        place = " / ".join(x.strip() for x in place.split(" / ") if x.strip())
        if re.search(r'text-gray-04">\s*Remote\s*<', card):
            place = "Remote, " + place
        age = re.search(r"fa-clock[^>]*></i>([^<]*)", card)
        out.append(lead("builtin", link[2], site["name"], plain(link[3]).strip(), place, "https://builtin.com" + link[1], "", days_ago(age[1] if age else "")))
    return out


def from_journalism(site):
    """JournalismJobs.com: public TV, newspapers and nonprofits (WETA posts there). Its robots.txt lets everyone but AI trainers in."""
    out = {}
    for n, term in enumerate(("video", "producer", "photographer")):
        time.sleep(3 if n else 0)
        for url, card in re.findall(r'<a href="(/\d+-[^"]+)" class="[^"]*job-item\b[^"]*">(.*?)</a>', get_page("https://www.journalismjobs.com/job-listings?keywords=" + term), re.S):
            part = lambda pattern: plain((re.search(pattern, card, re.S) or ["", ""])[1]).strip()
            day, posted = part(r"Posted ([A-Z][a-z]+ \d+)"), ""
            if day:                                        # no year is shown, so a date ahead of today was last year's
                when = dt.datetime.strptime(f"{day} {dt.date.today().year}", "%B %d %Y").date()
                posted = (when if when <= dt.date.today() else when.replace(year=when.year - 1)).isoformat()
            out[url] = lead("journalism", url[1:].split("-")[0], part(r'job-item-company">(.*?)</div>'), part(r'job-item-title">(.*?)</h3>'),
                            part(r"fa-map-marker-alt\"></i>(.*?)</li>"), "https://www.journalismjobs.com" + url, "", posted)
    return list(out.values())


def from_remoteok(site):
    """RemoteOK public JSON feed: newest 100 remote jobs with full text and salary when posted."""
    out = []
    for j in get_json("https://remoteok.com/api")[1:]:
        if not isinstance(j, dict) or not j.get("position"):
            continue
        low, high = j.get("salary_min") or 0, j.get("salary_max") or 0
        pay = (int(low), int(high)) if low and high and 20000 <= high <= 400000 else None
        where = "remote " + (j.get("location") or "")
        out.append(lead("remoteok", str(j.get("id") or j.get("slug")), j.get("company") or "?", j["position"], where,
                        j.get("apply_url") or j.get("url") or "", plain(j.get("description")), str(j.get("date") or "")[:10], pay))
    return out


def from_weworkremotely(site):
    """We Work Remotely public RSS feed: newest 100 remote jobs with full text and region."""
    root = ET.fromstring(get_page("https://weworkremotely.com/remote-jobs.rss").encode("utf-8", "replace"))
    out = []
    for item in root.iter("item"):
        raw_title = (item.findtext("title") or "").strip()
        company, sep, title = raw_title.partition(": ")
        if not sep:
            company, title = "?", raw_title
        region = (item.findtext("region") or "").strip()
        kind = (item.findtext("type") or "").strip()
        url = (item.findtext("link") or "").strip()
        try:
            posted = parsedate_to_datetime(item.findtext("pubDate")).date().isoformat() if item.findtext("pubDate") else ""
        except ValueError:
            posted = ""
        if title and url:
            out.append(lead("wwr", url.rstrip("/").rsplit("/", 1)[-1], company, title, f"remote {region}".strip(),
                            url, plain(item.findtext("description")), posted, None, kind))
    return out


SHORT_TERMS = ("video", "producer", "editor", "photographer", "multimedia", "audio visual")   # for boards that search one phrase at a time
BOARDS = {"isolved": from_isolved, "myjobs": from_myjobs, "applicantstack": from_applicantstack, "csod": from_csod, "taleo": from_taleo_small, "pinpoint": from_pinpoint,
          "mcloud": from_mcloud, "own": from_own_page, "icims": from_icims, "pageup": from_pageup, "avature": from_avature, "careerplug": from_careerplug, "oneusg": from_oneusg, "ucal": from_oneusg, "jibe": from_jibe, "exacthire": from_exacthire, "ukg": from_ukg, "adp": from_adp, "paylocity": from_paylocity, "jobvite": from_jobvite, "neogov": from_neogov, "eightfold": from_eightfold,
          "pcsx": from_pcsx, "mercedes": from_mercedes, "apple": from_apple, "numbered": from_numbered,
          "nlx": from_nlx, "college": from_college, "builtin": from_builtin, "journalism": from_journalism,
          "remoteok": from_remoteok, "weworkremotely": from_weworkremotely}


def from_small_board(site, crit):
    """Hiring systems used by smaller employers. The ones in BOARDS have a reader each; the short ones are here."""
    slug, kind, out = site["slug"], site["kind"], []
    if kind in BOARDS:
        site = dict(site)                                    # a reader may leave its own page opener in here
        found = BOARDS[kind](site)
        return [i if len(i["text"]) > 1500 else with_text(i, crit, site.get("read") or get_page) for i in found]
    if kind == "workable":
        for j in get_json(f"https://apply.workable.com/api/v1/widget/accounts/{slug}").get("jobs", []):
            place = ", ".join(x for x in (j.get("city"), j.get("state"), j.get("country")) if x)
            out.append(lead(kind, f"{slug}:{j['shortcode']}", site["name"], j["title"], "Remote, " + place if j.get("telecommuting") else place, j["url"], "", j.get("published_on")))
    elif kind == "rippling":
        for j in get_json(f"https://api.rippling.com/platform/api/ats/v1/board/{slug}/jobs"):
            out.append(lead(kind, j["uuid"], site["name"], j["name"], (j.get("workLocation") or {}).get("label", ""), j["url"], "", ""))
    else:
        for j in get_json(f"https://{slug}.bamboohr.com/careers/list").get("result", []):
            spot = j.get("atsLocation") or {}
            place = ", ".join(x for x in (spot.get("city"), spot.get("state"), spot.get("country")) if x)
            out.append(lead(kind, f"{slug}:{j['id']}", site["name"], j["jobOpeningName"], "Remote, " + place if j.get("locationType") == "1" else place, f"https://{slug}.bamboohr.com/careers/{j['id']}", "", ""))
    return [with_text(i, crit) for i in out]


def from_news_feed(site, term):
    """Career sites that publish an RSS or Atom feed: SuccessFactors (Paramount) and PeopleAdmin (universities)."""
    path = "/services/rss/job/?locale=en_US&keywords=(%s)" if site["kind"] == "rss" else "/postings/search.atom?query=%s"
    req = urllib.request.Request(f"https://{site['host']}" + path % urllib.parse.quote(term), headers={"User-Agent": "job-leads/1.0 (personal job search)"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        root = ET.fromstring(resp.read())
    out = []
    for node in root.iter():
        if node.tag.rsplit("}", 1)[-1] not in ("item", "entry"):
            continue
        part = {c.tag.rsplit("}", 1)[-1]: c for c in node}
        text = lambda k: (part[k].text or "") if k in part else ""
        url, title = text("link").strip() or part["link"].get("href", ""), text("title").strip()
        place = re.search(r"\(([^()]*)\)\s*$", title)           # SuccessFactors puts the city in the title
        try:
            posted = parsedate_to_datetime(text("pubDate")).date().isoformat() if text("pubDate") else text("published")
        except ValueError:
            posted = ""
        out.append(lead("feed", url, site["name"], title[:place.start()] if place else title, place[1] if place else site.get("place", ""),
                        url, plain(text("description") or text("content")), posted))
    return out


def from_linkedin(cfg, turn, crit):
    """LinkedIn's public job search, the one anyone can see without signing in. Idea from ApplyPilot (AGPL-3.0).

    It covers small employers in every city Drew approved, which no other free source does. Kept deliberately light:
    it gives its real name, reads `per_round` result lists an hour, never opens a posting and never uses Drew's account.
    A refusal (429) is passed on, and learn.rest then leaves LinkedIn alone for 12 hours or more. `turn` is a running
    hour count, so the searches take turns and each comes round about every two days.
    """
    pairs = [(term, place) for place in cfg["places"] for term in cfg["terms"]]
    out = []
    for i in range(cfg["per_round"]):
        if i:
            time.sleep(8)
        term, place = pairs[(turn * cfg["per_round"] + i) % len(pairs)]
        ask = {"keywords": term, "location": "United States" if place == "remote" else place, "f_TPR": "r604800", "f_JT": "F", "start": 0}
        if place == "remote":
            ask["f_WT"] = 2                                  # LinkedIn's own filter for remote work
        page = get_page("https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?" + urllib.parse.urlencode(ask))
        for card in page.split("<li>")[1:]:
            grab = lambda pattern: plain((re.search(pattern, card, re.S) or ["", ""])[1])
            num, title, firm = grab(r"jobPosting:(\d+)"), grab(r'base-search-card__title">(.*?)</h3>'), grab(r'base-search-card__subtitle">(.*?)</h4>')
            if num and title and firm:
                where = grab(r'job-search-card__location">(.*?)</span>')
                out.append(lead("li", num, firm, title, f"{where} (remote)" if place == "remote" else where,
                                f"https://www.linkedin.com/jobs/view/{num}", "", grab(r'<time[^>]*datetime="([\d-]+)"')))
    return out


def from_remotive(term):
    """Remotive remote-jobs API (free; they ask for light use, so one call per search term)."""
    url = "https://remotive.com/api/remote-jobs?limit=40&search=" + urllib.parse.quote(term)
    return [lead("remotive", j["id"], j["company_name"], j["title"],
                 "remote " + (j.get("candidate_required_location") or ""), j["url"],
                 (j.get("salary") or "") + " " + plain(j.get("description")), j.get("publication_date"), None, j.get("job_type"))
            for j in get_json(url).get("jobs", [])]


def from_adzuna(cfg, keys, term):
    """Adzuna search near home. Optional: only runs when a free key is saved.

    Not tested on 2026-11-30 (no key yet). Estimated salaries are ignored
    because they are Adzuna's guess, not the employer's number.
    """
    q = urllib.parse.urlencode({"app_id": keys["adzuna_app_id"], "app_key": keys["adzuna_app_key"],
                                "results_per_page": 50, "what": term, "where": cfg["where"],
                                "distance": cfg["distance_km"], "max_days_old": 14,
                                "content-type": "application/json"})
    out = []
    for j in get_json("https://api.adzuna.com/v1/api/jobs/us/search/1?" + q).get("results", []):
        real = str(j.get("salary_is_predicted", "1")) == "0" and j.get("salary_min") and j.get("salary_max")
        pay = (int(j["salary_min"]), int(j["salary_max"])) if real else None
        out.append(lead("adzuna", j["id"], (j.get("company") or {}).get("display_name", "?"), plain(j.get("title")),
                        (j.get("location") or {}).get("display_name", ""), j.get("redirect_url", ""),
                        plain(j.get("description")), j.get("created"), pay))
    return out


# ---------- a second place to look up addresses ----------

SYSTEM_LOOKUP = socket.getaddrinfo
FOUND_OUTSIDE = {}                                        # {site: address} from the public lookup


def own_lookup(host, *rest, **more):
    """This PC's own lookup, given 5 seconds. A name it can't find keeps it waiting for a minute, which held up the whole round."""
    got = queue.SimpleQueue()

    def work():
        """Hand back the answer or the error."""
        try:
            got.put((SYSTEM_LOOKUP(host, *rest, **more), None))
        except Exception as err:
            got.put((None, err))
    threading.Thread(target=work, daemon=True).start()         # left behind when it hangs; it ends by itself
    try:
        answer, err = got.get(timeout=5)
    except queue.Empty:
        raise socket.gaierror(socket.EAI_AGAIN, "no answer about " + str(host)) from None
    if err:
        raise err
    return answer


def second_lookup(host, *rest, **more):
    """Find a site's address; when this PC's own lookup fails, ask Cloudflare's public one.

    Why: the VPN's name server gets no answer about coxenterprises.com, so Cox looked offline for a day while its
    site was fine (2026-12-24). This only helps Python find the address; it changes no network or VPN setting.
    """
    if host in FOUND_OUTSIDE:
        return SYSTEM_LOOKUP(FOUND_OUTSIDE[host], *rest, **more)
    try:
        return own_lookup(host, *rest, **more)
    except socket.gaierror:
        if not isinstance(host, str) or "." not in host or host.endswith((".ts.net", ".local", ".lan")) or host == "cloudflare-dns.com":
            raise                                              # home names are nobody else's business
        ask = urllib.request.Request("https://cloudflare-dns.com/dns-query?type=A&name=" + urllib.parse.quote(host), headers={"Accept": "application/dns-json"})
        try:
            with urllib.request.urlopen(ask, timeout=8) as resp:
                found = [a["data"] for a in json.load(resp).get("Answer", []) if a.get("type") == 1]
        except (OSError, ValueError):
            found = []
        if not found:
            raise                                              # really gone: report the first error
        FOUND_OUTSIDE[host] = found[0]                         # for the rest of this round, so only the first page waits
        return SYSTEM_LOOKUP(found[0], *rest, **more)


socket.getaddrinfo = second_lookup

# ---------- main ----------

# These told us to slow down even at one visit every four hours, so each is read once a day (Drew, 2026-12-24).
# A whole kind can be named too: the public boards cover many employers in one visit, so once a day is enough.
ONCE_A_DAY = {"teamwork", "eightfold/netflix/netflix.com", "pcsx/lockheedmartin/lockheedmartin.com", "nlx", "college", "builtin", "journalism"}


def hours_apart(name):
    """How many hours lie between two reads of a feed: 24 for ONCE_A_DAY, 1 for LinkedIn, else 4."""
    return 1 if name == "linkedin" else 24 if name in ONCE_A_DAY or name.split("/")[0] in ONCE_A_DAY else 4


def its_turn(name, hour):
    """Whether a feed is read in this hour of the day. The name picks the hour, so the load is spread evenly."""
    every = hours_apart(name)                    # LinkedIn's hourly search moves on to the next title and city each time
    return zlib.crc32(name.encode()) % every == hour % every


def collect(crit, log, hour=None, skip=(), ran=None, everything=False):
    """Run the configured feeds and return all postings found.

    With `hour`, each feed is read in one hour out of four, picked by its name. So no employer hears from us
    more than six times a day, and the load is spread evenly (Drew, 2026-12-24: don't spam them).
    The few in ONCE_A_DAY get one hour a day.

    With `everything` the hour doesn't matter: a round started by hand reads all feeds but those in `skip`.

    `skip` names feeds to leave alone this time; the names of those read are added to the list `ran`.
    """
    src = crit["sources"]
    jobs = [(f"greenhouse/{b}", lambda b=b: from_greenhouse(b, crit)) for b in src.get("greenhouse", [])]
    jobs += [(f"lever/{c}", lambda c=c: from_lever(c)) for c in src.get("lever", [])]
    jobs += [(f"ashby/{o}", lambda o=o: from_ashby(o)) for o in src.get("ashby", [])]
    terms = src.get("workday_searches", [])
    jobs += [(f"smartrecruiters/{c}", lambda c=c: from_smartrecruiters(c, terms, crit)) for c in src.get("smartrecruiters", [])]
    jobs += [(f"workday/{s['tenant']}", lambda s=s: from_workday(s, terms, crit))
             for s in src.get("workday", [])]
    jobs += [(f"amazon/{t}", lambda t=t: from_amazon(t)) for t in src.get("amazon_searches", [])]
    jobs += [(f"site/{x['name']}", lambda x=x: from_sitemap(x, crit))
             for x in src.get("sitemaps", [])]
    if src.get("teamwork_searches"):
        jobs.append(("teamwork", lambda: from_teamwork(src["teamwork_searches"], crit)))
    jobs += [(f"fox/{t}", lambda t=t: from_fox(t, crit)) for t in src.get("fox_searches", [])]
    jobs += [(f"{b['kind']}/{b['slug']}", lambda b=b: from_small_board(b, crit)) 
             for b in src.get("small_boards", [])]
    for kind, read in (("oracle", from_oracle), ("news_feeds", from_news_feed)):
        jobs += [(f"{kind}/{s['name']}/{t}", lambda s=s, t=t, read=read: read(s, t)) for s in src.get(kind, []) for t in src.get("direct_searches", [])]
    jobs += [(f"himalayas/{t}", lambda t=t: from_himalayas(t)) for t in src.get("remote_board_searches", [])]
    jobs += [(f"jobicy/{t}", lambda t=t: from_jobicy(t)) for t in src.get("remote_board_searches", [])]
    jobs += [(f"remotive/{t}", lambda t=t: from_remotive(t)) for t in src.get("remotive_searches", [])]
    if src.get("linkedin", {}).get("on") and hour is not None:                   # only in the hourly rounds, so it is never read twice
        jobs.append(("linkedin", lambda: from_linkedin(src["linkedin"], int(time.time() // 3600), crit)))
    if KEYS.exists() and src.get("adzuna"):
        keys = json.loads(KEYS.read_text())
        jobs += [(f"adzuna/{t}", lambda t=t: from_adzuna(src["adzuna"], keys, t)) for t in src["adzuna"]["searches"]]

    jobs = [j for j in jobs if j[0] not in skip and (hour is None or everything or its_turn(j[0], hour))]
    if ran is not None:
        ran += [j[0] for j in jobs]

    def attempt(job):
        """Fetch one feed; hand back its postings or the error."""
        try:
            return job[1](), None
        except Exception as err:                 # a dead feed is logged, never fatal
            return [], err

    # Twenty at a time: one slow employer no longer holds up the rest. Results keep the feed order.
    found, failed = [], []
    with ThreadPoolExecutor(20) as pool:
        for (name, _), (items, err) in zip(jobs, pool.map(attempt, jobs)):
            found += items
            if err:
                failed.append(name)
                log(f"feed failed: {name}: {err}")
    return found, failed, len(jobs)


def main():
    """Fetch, filter, de-duplicate and write the inbox."""
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--dry-run", action="store_true", help="print the inbox, write nothing")
    ap.add_argument("--out", type=Path, default=OUT_DIR, help="folder for inbox.md")
    args = ap.parse_args()
    log = lambda msg: print(msg, file=sys.stderr)

    crit = json.loads((HERE / "criteria.json").read_text())
    found, failed, feeds = collect(crit, log)

    # Safety: if nothing at all came back the network is probably down.
    # Keep yesterday's inbox instead of replacing it with an empty one.
    if not found:
        log("ERROR: no postings fetched from any feed; inbox left as it was")
        return 1

    # Postings the AI already scored are listed in reviewed.txt (written by the skill).
    reviewed_file = args.out / "reviewed.txt"
    reviewed = set()
    if reviewed_file.exists():
        reviewed = {ln.split()[1] for ln in reviewed_file.read_text().splitlines() if len(ln.split()) > 1}

    # seen.json remembers the day each posting first showed up, so the inbox can
    # mark new ones and let old ones age out.
    seen = json.loads(STATE.read_text()) if STATE.exists() else {}
    limits = crit["limits"]
    dropped = {"blocked": 0, "title": 0, "contract": 0, "location": 0, "pay": 0, "years": 0, "duplicate": 0, "reviewed": 0, "old": 0}
    kept, names = [], set()
    for item in found:
        lane, zone, flags = classify(item, crit)
        if lane is None:
            dropped[zone] += 1
            continue
        # The same job is often listed twice (two feeds, or reposted). Company+title+place is the key.
        name = re.sub(r"[^a-z0-9]+", " ", f"{item['company']} {item['title']} {item['location'][:12]}".lower()).strip()
        if name in names:
            dropped["duplicate"] += 1
            continue
        names.add(name)
        if item["id"] in reviewed:
            dropped["reviewed"] += 1
            continue
        first = seen.setdefault(item["id"], TODAY.isoformat())
        # The employer's own posting date beats the day we first saw it: old jobs often look new here.
        try:
            first = min(first, dt.date.fromisoformat(str(item.get("posted") or first)[:10]).isoformat())
        except ValueError:
            pass                           # unreadable date: fall back to the day we first saw it
        age = (TODAY - dt.date.fromisoformat(first)).days
        if age > limits["max_age_days"]:
            dropped["old"] += 1
            continue
        # Order: no-move jobs before relocation, lanes in file order, published pay before unknown, newest first.
        rank = (1 if zone == "move" else 0, list(crit["lanes"]).index(lane), 0 if flags[0] != "pay?" else 1, age)
        kept.append((rank, lane, zone, flags, age, item))
    kept.sort(key=lambda k: k[0])
    extra = max(0, len(kept) - limits["max_leads"])
    kept = kept[:limits["max_leads"]]

    lines = [f"# Job leads inbox: {TODAY.isoformat()}",
             f"{len(kept)} to score ({extra} more held back). Fetched {len(found)} from {feeds - len(failed)}/{feeds} feeds. "
             + "Dropped: " + ", ".join(f"{k} {v}" for k, v in dropped.items() if v) + ".",
             ("Feeds down: " + ", ".join(failed)) if failed else "All feeds answered.",
             "", "id | lane | where | company | title | location | flags | url"]
    for _, lane, zone, flags, age, it in kept:
        new = "NEW " if age == 0 else ""
        lines.append(f"{it['id']} | {lane} | {zone} | {it['company']} | {it['title']} | {it['location'][:40]} | {new}{' '.join(flags)} | {it['url']}")
    text = "\n".join(lines) + "\n"

    if args.dry_run:
        print(text)
        return 0
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "inbox.md").write_text(text)
    STATE.parent.mkdir(parents=True, exist_ok=True)
    cutoff = (TODAY - dt.timedelta(days=120)).isoformat()         # forget very old ids
    STATE.write_text(json.dumps({k: v for k, v in seen.items() if v >= cutoff}))
    print(f"ok: {len(kept)} leads, {len(found)} fetched, {len(failed)} feeds down")   # one line for the journal
    return 0


if __name__ == "__main__":
    sys.exit(main())
