#!/usr/bin/env python3
"""Work out how to read a company's job postings, starting from its website.

Steps for each company:
  1. Open the usual careers addresses (careers.X, jobs.X, X/careers) and the home page.
  2. Follow links that look like careers links, a few pages deep, obeying robots.txt.
  3. Look for the fingerprint of a known hiring system in the addresses and page code.
  4. If none shows, open the same page in a real browser, for sites that build it with scripts.
  5. If still none, try the site's public list of open jobs (sitemap).
  6. Prove it: read the jobs through the matching reader in job_leads.py. No jobs, no entry.
A site that refuses robots (robots.txt, or an "access denied" answer) is left alone and reported.

Usage: find_feeds.py results.json < companies.txt      (one "Name|website.com" per line)
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from threading import Semaphore

import job_leads

AGENT = "job-leads/1.0 (personal job search)"
CAREER = re.compile(r"career|\bjobs?\b|join.?(us|our)|employment|work.?(with|for|at).?|opportunit|openings|vacanc|hiring", re.I)

# Hiring system -> pattern that captures what its reader needs. Order matters: first match wins.
# Names are capped at 63 letters: without a cap, long runs of encoded data in a page take minutes to scan.
SYSTEMS = {
    "workday": r"(?<![\w-])([\w-]{1,63})\.(wd\d+)\.myworkday(?:jobs|site)\.com/(?:wday/cxs/[\w-]+/)?(?:[a-z]{2}-[A-Z]{2}/)?(?:recruiting/[\w-]+/)?([\w-]+)",
    "greenhouse": r"(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io/(?:embed/job_board(?:/js)?\?for=)?([\w-]+)|boards-api\.greenhouse\.io/v1/boards/([\w-]+)",
    "lever": r"(?:jobs|api)\.lever\.co/(?:v0/postings/)?([\w.-]+)",
    "ashby": r"(?:jobs\.ashbyhq\.com|api\.ashbyhq\.com/posting-api/job-board)/([\w.%-]+)",
    "smartrecruiters": r"(?:careers|jobs|api)\.smartrecruiters\.com/(?:v1/companies/)?([\w-]+)",
    "oracle": r"(?<![\w.-])([\w.-]{1,80})\.oraclecloud\.com/hcmUI/CandidateExperience/\w+/sites/([\w-]+)",
    "workable": r"apply\.workable\.com/(?:api/v\d/(?:widget/)?accounts/)?([\w-]+)",
    "rippling": r"ats\.rippling\.com/(?:[a-z]{2}-[A-Z]{2}/)?([\w-]+)",
    "bamboohr": r"(?<![\w-])([\w-]{1,63})\.bamboohr\.com",
    "paylocity": r"recruiting\.paylocity\.com/[Rr]ecruiting/[Jj]obs/All/([\w-]{36})",
    "ukg": r"(recruiting\d?\.ultipro\.com/\w+/JobBoard/[\w-]{36}|(?<![\w-])[\w-]{1,63}\.rec\.pro\.ukg\.net/\w+/JobBoard/[\w-]{36})",
    "jazzhr": r"(?<![\w-])([\w-]{1,63})\.applytojob\.com",
    "jobvite": r"jobs\.jobvite\.com/(?:careers/)?([\w-]+)",
    "jibe": r"(?<![\w.-])([\w-]{1,63}(?:\.[\w-]{1,63}){1,3})\.jibeapply\.com",
    "icims": r"(?<![\w-])([\w-]{1,63})\.icims\.com",
    "dayforce": r"jobs\.dayforcehcm\.com/(?:[a-z]{2}-[A-Z]{2}/)?(\w+/\w+)",
    "paycom": r"paycomonline\.net/v4/ats/web\.php/(?:jobs\?clientkey=|portal/)(\w+)",
    "adp": r"(workforcenow\.adp\.com/[^\"'\s<>]*cid=[\w-]+|myjobs\.adp\.com/[\w-]+)",
    "taleo": r"(?<![\w-])([\w-]{1,63})\.taleo\.net",
    "neogov": r"(?:governmentjobs|schooljobs)\.com/careers/([\w-]+)",
    "peopleadmin": r"(?<![\w.-])([\w.-]{1,80}\.peopleadmin\.com)",
    "avature": r"(?<![\w-])([\w-]{1,63}\.avature\.net(?:/[a-z]{2}_[A-Z]{2})?/(?!_)[\w-]+)/(?:SearchJobs|JobDetail|Home)",
    "pageup": r"careers\.pageuppeople\.com/(\d+/\w+)",
    "careerplug": r"(?<![\w-])([\w-]{1,63})\.careerplug\.com",
    "oneusg": r"onehcm\.usg\.edu/[^\"'\s<>]*SiteId=(\d{5})",
    "eightfold": r"(?<![\w-])([\w-]{1,63})\.eightfold\.ai",
    "teamwork": r"teamworkonline\.com/([\w/-]+)",
}
BROWSER = next((b for b in ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/opt/brave.com/brave/brave") if Path(b).exists()), None)
TABS = Semaphore(3)                                       # browsers are heavy: three at a time
SKIP = {"embed", "www", "app", "api", "cdn", "help", "support", "static", "wday", "js", "assets", "resources", "images", "login", "c", "j"}


def fetch(url, timeout=8):
    """Open a page. Returns (final address, text), or (url, '') when it does not answer."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=timeout) as r:
            return r.geturl(), r.read(3_000_000).decode("utf-8", "replace")
    except Exception:
        return url, ""


def refused(url):
    """True when the site answers but turns robots away. Those are left alone, not retried in a browser."""
    try:
        urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=8).close()
        return False
    except urllib.error.HTTPError as err:
        return err.code in (401, 403, 429)
    except Exception:
        return False


def render(url):
    """The page as a browser sees it after its scripts ran, using a throwaway profile. '' when it fails."""
    if not BROWSER:
        return ""
    with TABS:
        profile = tempfile.mkdtemp(prefix="find-feeds-")
        try:
            return subprocess.run([BROWSER, "--headless=new", f"--user-data-dir={profile}", "--no-first-run", "--disable-sync", "--mute-audio",
                                   "--virtual-time-budget=9000", "--timeout=15000", "--dump-dom", url],
                                  capture_output=True, text=True, errors="replace", timeout=30).stdout
        except Exception:
            return ""
        finally:
            shutil.rmtree(profile, ignore_errors=True)


def allowed(url, seen):
    """True when the site's robots.txt lets us open this address. One robots.txt read per host."""
    host = urllib.parse.urlsplit(url).netloc
    if host not in seen:
        rules = urllib.robotparser.RobotFileParser()
        rules.parse(fetch(f"https://{host}/robots.txt", 5)[1].splitlines())
        seen[host] = rules
    return seen[host].can_fetch("job-leads", url)


def fingerprints(text):
    """Every known hiring system mentioned in a page: [(system, tuple of captured names)]."""
    text = urllib.parse.unquote(text.replace("\\/", "/").replace("&amp;", "&"))
    hits = []
    for system, pattern in SYSTEMS.items():
        for m in re.finditer(pattern, text):
            names = tuple(g for g in m.groups() if g)
            if names and names[0].lower() not in SKIP and (system, names) not in hits:
                hits.append((system, names))
    return hits


def find(name, site, budget=45):
    """Follow a company's site to its job postings. Returns {name, site, systems, pages, sitemap}."""
    start, robots, seen, hits, pages = time.time(), {}, set(), [], []
    root = site.split("/")[0].removeprefix("www.")
    if direct := fingerprints("https://" + site + "/"):       # companies.txt already names the hiring system itself
        return {"name": name, "site": site, "systems": direct, "pages": [], "direct": True}
    queue = [f"https://{site}"] if "/" in site else []
    queue += [f"https://careers.{root}", f"https://jobs.{root}", f"https://www.{root}/careers", f"https://www.{root}/jobs", f"https://www.{root}"]
    while queue and len(seen) < 16 and time.time() - start < budget:
        url = queue.pop(0)
        if url in seen:
            continue
        seen.add(url)
        if not allowed(url, robots):
            continue
        final, text = fetch(url)
        if not text:
            continue
        pages.append(final)
        for hit in fingerprints(final + " " + text):
            if hit not in hits:
                hits.append(hit)
        if hits:
            break
        links = []
        for href, label in re.findall(r'<a\b[^>]{0,600}?href=["\']([^"\'#]{1,500})["\'][^>]{0,600}>(.{0,400}?)</a>', text, re.S | re.I):
            if CAREER.search(href) or CAREER.search(re.sub(r"<[^>]+>", " ", label)[:80]):
                link = urllib.parse.urljoin(final, href.strip())
                if link.startswith("http") and link not in seen and link not in links and not re.search(r"facebook|linkedin|instagram|twitter|youtube|indeed|glassdoor", link):
                    links.append(link)
        queue = links[:5] + queue                       # a real careers link beats a guessed address
    out = {"name": name, "site": site, "systems": hits[:6], "pages": pages[-3:]}
    looked = [p for p in dict.fromkeys(reversed(pages)) if CAREER.search(p)][:2]
    if not pages and refused(f"https://www.{root}/careers"):
        out["refused"] = True
    elif not hits:
        for url in looked or [f"https://www.{root}/careers"]:
            text = render(url) if allowed(url, robots) else ""
            hits += [h for h in fingerprints(text) if h not in hits]
            if not hits:                                  # one more step: the page's own "search jobs" button
                more = [urllib.parse.urljoin(url, h) for h in re.findall(r'<a\b[^>]{0,600}?href=["\']([^"\'#]{1,500})', text) if re.search(r"search|opening|current|view.?(all|jobs)|/jobs", h, re.I)]
                for link in list(dict.fromkeys(m for m in more if m.startswith("http")))[:2]:
                    if allowed(link, robots):
                        final, page = fetch(link)
                        pages.append(final)
                        hits += [h for h in fingerprints(final + " " + (page or "")) if h not in hits] or fingerprints(render(link))
            if hits:
                break
        out["systems"], out["browser"] = hits[:6], True
    if not hits:
        for host in dict.fromkeys(urllib.parse.urlsplit(p).netloc for p in reversed(pages)):
            # robots.txt often names the list; the usual address is the fallback. A list of lists is proved later.
            named = re.findall(r"(?im)^\s*sitemap:\s*(https?://\S+)", fetch(f"https://{host}/robots.txt", 5)[1])[:2]
            for url in dict.fromkeys(named + [f"https://{host}/sitemap.xml"]):
                text = fetch(url, 10)[1]
                if len(re.findall(r"<loc>[^<]*/jobs?/[^<]*-[^<]*</loc>", text)) >= 10 or ("<sitemapindex" in text and re.match(r"(careers?|jobs?)\.", host)):
                    out["sitemap"] = url
                    break
            if out.get("sitemap"):
                break
    return out


def entry(name, site, system, names):
    """Turn a fingerprint into (section of criteria.json "sources", entry), or None when there is no reader for it."""
    first = names[0]
    if system == "workday" and len(names) == 3:
        return "workday", {"host": f"{first}.{names[1]}.myworkdayjobs.com", "tenant": first, "site": names[2], "name": name}
    if system in ("greenhouse", "lever", "ashby", "smartrecruiters"):
        return system, first
    if system == "oracle" and len(names) == 2:
        return "oracle", {"host": first, "site": names[1], "name": name}
    if system == "peopleadmin":
        return "news_feeds", {"kind": "atom", "host": first, "name": name}
    if system == "adp":
        cid = re.search(r"cid=([\w-]+)", first)
        return ("small_boards", {"kind": "adp", "slug": cid[1], "name": name}) if cid else None
    if system == "eightfold":
        return "small_boards", {"kind": system, "slug": f"{first}/{site.split('/')[0]}", "name": name}
    if system in ("jibe", "icims", "avature", "pageup", "careerplug", "oneusg", "ukg", "paylocity", "jobvite", "neogov", "workable", "rippling", "bamboohr"):
        return "small_boards", {"kind": system, "slug": first, "name": name}
    return None


def ours(name, site, system, names):
    """Guard against another company's board linked from the page: its name must resemble this company's."""
    if system in ("adp", "ukg", "paylocity", "oracle"):
        return True                                       # these use codes, not names
    slug = re.sub(r"[^a-z0-9]", "", "".join(names).lower())
    words = [w for w in re.findall(r"[a-z0-9]+", name.lower()) if w not in ("the", "of", "and", "university", "atlanta", "group")]
    root = re.sub(r"[^a-z0-9]", "", site.split("/")[0].removeprefix("www.").rsplit(".", 1)[0])
    return root[:5] in slug or any(len(w) > 2 and w[:6] in slug for w in words) or "".join(w[0] for w in words) == re.sub(r"[^a-z0-9]", "", names[0].lower())


def prove(found, crit):
    """Read real jobs through every entry that could be right and keep the fullest one. Adds found["feed"] = [section, entry, how many jobs]."""
    options = [entry(found["name"], found["site"], *hit) for hit in found["systems"] if found.get("direct") or ours(found["name"], found["site"], *hit)]
    if found.get("sitemap"):
        options.append(("sitemaps", {"name": found["name"], "url": found["sitemap"]}))
    for option in filter(None, options):
        section, value = option
        try:
            if section == "workday":
                jobs = job_leads.get_json(f"https://{value['host']}/wday/cxs/{value['tenant']}/{value['site']}/jobs", {"appliedFacets": {}, "limit": 1, "offset": 0, "searchText": ""})["total"]
            elif section == "sitemaps":
                check = dict(value)
                job_leads.from_sitemap(check, crit)
                jobs = check["listed"]
            elif section == "oracle":
                jobs = len(job_leads.from_oracle(value, ""))
            elif section == "news_feeds":
                jobs = len(job_leads.from_news_feed(value, ""))
            elif section == "small_boards":
                jobs = len(job_leads.from_small_board(value, crit))
            else:
                reader = getattr(job_leads, "from_" + section)
                jobs = len(reader(value, crit) if section == "greenhouse" else job_leads.get_json(f"https://api.smartrecruiters.com/v1/companies/{value}/postings?limit=10")["content"] if section == "smartrecruiters" else reader(value))
        except Exception as err:
            found["error"] = f"{section}: {str(err)[:60]}"
            continue
        if jobs > found.get("feed", [0, 0, 0])[2]:
            found["feed"] = [section, value, jobs]
    return found


def main():
    """Read companies from standard input and write what was found."""
    companies = [line.strip().split("|") for line in sys.stdin if "|" in line]
    crit = json.loads((Path(__file__).parent / "criteria.json").read_text())
    done = []
    with ThreadPoolExecutor(12) as pool:
        for job in as_completed([pool.submit(lambda c: prove(find(*c[:2]), crit), c) for c in companies]):
            done.append(job.result())
            Path(sys.argv[1]).write_text(json.dumps(done, indent=1))      # saved as it goes, so a stop loses nothing
    print(sum("feed" in f for f in done), "of", len(done), "readable")


if __name__ == "__main__":
    main()
