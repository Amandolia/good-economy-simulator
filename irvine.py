#!/usr/bin/env python3
"""Irvine keeps an eye on what recruiters find about Drew online. hunt.py sends him out once a day.

One patrol, in order:
    1. mail()     free: did a site answer a removal request, and was it a yes or a refusal? No AI sees the email.
    2. recheck()  free: open the pages on his list; one that is gone, or lost its bad words, is crossed off.
       own()      free: are Drew's own pages up?
    3. patrol()   a cheap model searches Drew's names and reports anything new, or anything still up.
    4. settle()   plain code merges that into the list and says what is worth telling Drew.

He can't remove anything himself: removal forms want a human check, an ID or a login, and deleting is Drew's call.
So every find comes with the site's own removal link.

His list is ~/.local/share/job-autopilot/irvine.json on the Fedora PC, never in Git, because it names the listings:
    names  what to search        notes  his own, from last time      first_page  what recruiters see first
    unchecked  what refused him last time, so "nothing new" is never mistaken for "all clear"
    own    Drew's own pages       down   the ones that were down last time
    blocked    pages on the list that wouldn't open for a check
    mail   answers seen          finds  {address: {site, url, what, kind, fix, status, first, asked, bad}}
A find's status: "open" (needs Drew), "asked" (removal requested), "refused" (the site said no), "gone", or "leave" (Drew is fine with it).
"""
import datetime as dt
from pathlib import Path
import json
import os
import re
import urllib.error
import urllib.request

HOUR = 9                                                     # not before 9 AM, so an alert never wakes Drew
PATIENCE = 14                                                # days a site gets to act on a request before Drew hears it is still up
# Google's own form for hiding a result that shows a phone number or address: the way left when a site refuses.
HIDE = "https://support.google.com/websearch/answer/9673730"
REFUSED = re.compile(r"(?i)(not able|unable) to process|(cannot|can't|will not) (process|honor|remove)|request (was|is|has been) (denied|declined|rejected)")
REMOVED = re.compile(r"(?i)(listings?|records?|profiles?|information|data|results?) (has|have) been (removed|deleted|suppressed)|we('ve| have) (removed|deleted)|request (was|is|has been) approved")
# One extra angle a day (Monday first), so a week covers far more than the same few searches every morning.
FOCUS = ("video and photo sites: Vimeo, YouTube, Flickr, VSCO, 500px, Behance, ProductionHub, IMDb",
         "social profiles: LinkedIn, Facebook, X, Threads, TikTok, Pinterest, Reddit",
         "old usernames on forums, games and comment sections",
         "news, press, credits and school or sports pages",
         "reviews and complaints about him or DOLA",
         "fake or copied profiles using his name, photos or work",
         "old bios, resumes and portfolio pages that are out of date")
KINDS = ("private", "embarrassing", "outdated", "impostor", "other")
# Private details the AI was told not to repeat. Checked again here, because these lines reach Discord.
SECRET = re.compile(r"\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b|\b\d{1,2}/\d{1,2}/\d{2,4}\b|\b\d{2,6} [A-Z]\w+ (?:St|Street|Rd|Road|Ave|Avenue|Dr|Drive|Ln|Lane|Ct|Court|Way|Blvd)\b")


def load(path):
    """His list, with every part present (defaults pulled from profile.json when present)."""
    try:
        box = json.loads(path.read_text())
    except (OSError, ValueError):
        box = {}
    prof_file = Path(__file__).resolve().parent / "profile.json"
    prof = json.loads(prof_file.read_text()) if prof_file.exists() else {}
    names = [prof["name"]] if prof.get("name") else []
    own = [prof["portfolio_url"]] if prof.get("portfolio_url") else []
    for part, empty in {"names": names, "notes": "", "first_page": "", "unchecked": [], "blocked": [], "own": own, "down": [], "mail": {}, "finds": {}}.items():
        box.setdefault(part, empty)
    return box


def save(path, box):
    """Write the list in one step, so the page never reads half a file."""
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(box, indent=1))
    tmp.chmod(0o600)                                         # it names private listings, so only Drew's account may read it
    os.replace(tmp, path)


def key(url):
    """One name per page, whatever the case, "www." or ending slash."""
    return re.sub(r"^https?://(www\.)?", "", str(url).strip().lower()).split("#")[0].rstrip("/")


def clean(text, most=200):
    """One short line with phone numbers, dates and street addresses blanked out."""
    return SECRET.sub("[hidden]", " ".join(str(text or "").split()))[:most]


def due(last, clock=None):
    """True once a day, from HOUR on. `last` is when he last went out."""
    clock = clock or dt.datetime.now()
    return clock.hour >= HOUR and last[:10] != clock.date().isoformat()


def fetch(url):
    """(status, text) of a page; status 0 when it can't be reached."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=15) as page:
            return page.status, page.read(600_000).decode("utf-8", "replace")
    except urllib.error.HTTPError as err:
        return err.code, ""
    except (OSError, ValueError):
        return 0, ""


def recheck(box, get=fetch):
    """Cross off pages that are really gone. Returns the sites.

    A refusal (403) or network trouble proves nothing, so those sites go in box["blocked"] and the page names them.
    """
    gone, box["blocked"] = [], []
    for f in box["finds"].values():
        if f["status"] not in ("open", "asked", "refused"):
            continue
        code, text = get(f["url"])
        if code in (404, 410) or (code == 200 and f.get("bad") and f["bad"].lower() not in text.lower()):
            f["status"] = "gone"
            gone.append(f["site"])
        elif code != 200:
            box["blocked"].append(f["site"])
    return gone


def own(box, get=fetch):
    """Drew's own pages that are down, each told once per outage: a dead portfolio is the worst thing a recruiter can find."""
    down = [url for url in box["own"] if (code := get(url)[0]) in (404, 410) or code >= 500]
    new = [url for url in down if url not in box["down"]]
    box["down"] = down
    return [f"your own page {url} is down." for url in new]


def verdict(text):
    """What a site's answer means: "refused", "removed", or "" when it only says the request arrived."""
    text = " ".join(str(text).split())
    return "refused" if REFUSED.search(text) else "removed" if REMOVED.search(text) else ""


def mail(box, letters):
    """Read answers to removal requests with plain rules, so no AI sees the email.

    `letters` is [(id, "date | sender | subject", text)]. Returns (lines for the log, lines worth telling Drew).
    A subject can mislead: TruePeopleSearch calls a refusal "Privacy Request Processed", so the text decides.
    """
    log, tell = [], []
    for mid, head, text in letters:
        if mid in box["mail"]:
            continue
        _, sender, subject = (head.split(" | ", 2) + ["", ""])[:3]
        name, said = clean(sender.split("<")[0].strip(' "'), 60), verdict(text)
        box["mail"][mid] = clean(f"{name}: {subject}{f' ({said})' if said else ''}", 160)
        log.append(box["mail"][mid])
        domain = sender.rsplit("@", 1)[-1].strip("> ").lower()
        for f in box["finds"].values():
            host = key(f["url"]).split("/")[0]
            if said == "refused" and f["status"] == "asked" and (domain == host or domain.endswith("." + host)):
                f.update(status="refused", fix=HIDE)
        if said:
            tell.append(f"{name} {'refused the removal request. Google can still hide the result.' if said == 'refused' else 'says it removed the listing.'}")
    return log, tell


def mark(box, site, status):
    """Set a find's status by site name, for `hunt.py irvine gone MyLife`. Returns how many changed."""
    hits = [f for f in box["finds"].values() if f["site"].lower() == site.lower()] if status in ("open", "asked", "refused", "leave", "gone") else []
    for f in hits:
        f["status"] = status
        if status == "asked":
            f["asked"] = dt.date.today().isoformat()
    return len(hits)


def prompt(box, words, searches, today=None):
    """His instructions for today, filled in. Pages already gone are listed too, since search engines show old copies for weeks."""
    known = "\n".join(f"- {f['site']}: {f['url']} ({f['status']})" for f in box["finds"].values())
    return words.format(names="\n".join(f"- {n}" for n in box["names"]), known=known or "(nothing yet)",
                        notes=box["notes"] or "(none yet)", searches=searches,
                        focus=FOCUS[(today or dt.date.today()).weekday()])


def settle(box, got, today=None):
    """Merge a patrol's answer into the list. Returns the lines worth telling Drew: new finds, and requests with no result."""
    today, tell = today or dt.date.today(), []
    finds = got.get("finds") if isinstance(got.get("finds"), list) else []
    for f in finds:
        if not isinstance(f, dict) or not str(f.get("url", "")).startswith("https://") or f.get("sure") is False:
            continue
        old = box["finds"].get(key(f["url"]))
        if old and old["status"] != "gone":
            continue                                         # already on the list
        fix = str(f.get("fix") or "")
        new = {"site": clean(f.get("site") or key(f["url"]).split("/")[0], 60), "url": f["url"], "what": clean(f.get("what")),
               "kind": f.get("kind") if f.get("kind") in KINDS else "other", "fix": fix if fix.startswith("https://") else "",
               "status": "open", "first": today.isoformat()}
        box["finds"][key(f["url"])] = new
        tell.append(f"{new['site']}: {new['what']}{' It was gone and came back.' if old else ''}")
    # Most of these sites block programs, so "still up" can't be seen from here. Silence for this long is worth a look by hand.
    for f in box["finds"].values():
        if f["status"] == "asked" and (today - dt.date.fromisoformat(f["asked"])).days >= PATIENCE:
            f["status"] = "open"
            tell.append(f"{f['site']}: no sign it came down, {PATIENCE} days after the removal request. Open it and look.")
    missed = got.get("unchecked") if isinstance(got.get("unchecked"), list) else []
    box["unchecked"] = [clean(x, 80) for x in missed[:12]]
    box["notes"] = clean(got.get("notes"), 800)
    box["first_page"] = clean(got.get("first_page"), 240)
    return tell


def shown(box):
    """What the status page needs: finds with the ones that need Drew first, and what recruiters see first."""
    order = {"open": 0, "refused": 1, "asked": 2, "leave": 3, "gone": 4}
    return {"finds": sorted(box["finds"].values(), key=lambda f: (order.get(f["status"], 9), f["site"])),
            "first_page": box["first_page"], "unchecked": list(dict.fromkeys(box["blocked"] + box["unchecked"])), "mail": list(box["mail"].values())[-5:][::-1]}
