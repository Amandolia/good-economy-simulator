#!/usr/bin/env python3
"""Proves the job autopilot's code still works. hunt.py runs it before every hourly round.

Why: edits made on the Mac sync to the Fedora PC and go live at once. A typo would otherwise break every
round with nobody noticing. If any check here fails, the round is skipped and the user gets an alert.

It uses no network and no AI, and works in a throwaway folder: the real records are never read or written.
Runs in about a second.     python3 selftest.py

Checks, in order:
    1. files     settings and the filter load, every pattern is valid, every prompt fills in
    2. filter    the user's rules keep and drop the right sample postings
    3. learning  no place gets a head start; employer names match across spellings; the tracker copy is read
       plan      the real figure from Claude is read, and stops the crew before the plan is gone
       sliders   a change counts at once; anything out of range is refused
       pacing    today's share fits the week; a plan-limit message makes everyone rest
    4. scouting  a lead the scout never judged stays, and so does one passed on guessed pay; an employer in the tracker is not queued again
    5. applying  a session that never started puts the job back; a silent one is never retried; a duplicate costs nothing
       resumes   pay breaks ties; the screener names real gaps and refuses a proof that isn't on the page
    6. answers   what the user types on the page reaches the right job, once, and nothing else gets in
    7. irvine    only sure, new finds are told once; private details are blanked; gone pages are crossed off
    8. doors     a sign-up page is only taken from a secure address; nothing but a click, a listed key or plain typing gets through
    9. page      the status page's data can be built
       run now   the button starts one round, never two, and works at night; the hourly round still sleeps
"""
import contextlib
import datetime as dt
import io
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
ROOM = tempfile.mkdtemp(prefix="job-selftest-")
os.environ["HOME"] = ROOM                                    # before the imports: they work out their folders from it
os.environ.pop("SCOUTS_FILE", None)
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
import build_resume                                          # noqa: E402
import irvine                                                # noqa: E402
import hunt                                                  # noqa: E402
import job_leads                                             # noqa: E402
import learn                                                 # noqa: E402
import prep                                                  # noqa: E402
import status                                                # noqa: E402

assert str(hunt.WORK).startswith(ROOM), "the self-test must never touch the real records"
TODAY = dt.date.today().isoformat()
CRIT = json.loads((hunt.LEADS_DIR / "criteria.json").read_text())
SENT = []                                                    # alerts that would have gone out
hunt.alert = lambda text: SENT.append(text) or True         # never send a real one from a test
hunt.screen = lambda: contextlib.nullcontext({})              # and no browser screen
hunt.home = lambda: contextlib.nullcontext("")                 # nor the home connection
hunt.receipt = lambda employer: False                        # no mail reading either


def files():
    """Settings, filter and prompts are all usable."""
    for key in ("weekly_cap_usd", "daily_share", "ai_hours", "max_applications_per_day", "limits_usd", "tunes_per_day", "tune_after_results"):
        assert key in hunt.CFG, f"config.json has no {key}"
    for lane in CRIT["lanes"].values():
        for pattern in lane["title_any"] + lane["title_none"]:
            re.compile(pattern)
    fill = {"scout.md": "name turf rules notes task standings known searches answered", "apply.md": "ask scout job bank learned facts packets mail build hold",
            "tune.md": "rules learned lessons waiting near answered", "mail.md": "tasks", "irvine.md": "names known notes searches focus"}
    for name, keys in fill.items():
        (HERE / name).read_text().format(**{k: "x" for k in keys.split()})


def post(title, place, employer="Acme Studios", text=""):
    """One sample posting in the shape the feed readers produce."""
    return job_leads.lead("test", title, employer, title, place, "https://example.com/" + title.replace(" ", "-"), text, TODAY)


def filter_rules():
    """The free filter keeps the user's kind of job and drops what he ruled out."""
    keep = lambda *a: job_leads.classify(post(*a), CRIT)[:2]
    assert keep("Video Producer", "Atlanta, GA") == ("creative", "local"), "a video producer job in Atlanta must be kept"
    assert keep("Video Editor", "Remote") == ("creative", "remote"), "a remote video editor job must be kept"
    assert keep("AV Technician", "Marietta, GA") == ("av", "local"), "a local AV technician job must be kept"
    for title, place, *who in (("Assignment Editor", "Atlanta, GA"), ("Freelance Video Editor", "Atlanta, GA"), ("Senior Booking Producer", "Atlanta, GA"),
                               ("Video Editor - Temp", "Atlanta, GA"), ("Audio Visual Installer", "Atlanta, GA"), ("Videographer", "Dallas, TX"),
                               ("Video Producer", "Atlanta, GA", "Wellstar Health System")):
        assert keep(title, place, *who)[0] is None, f"{title} in {place} {who} must be dropped"
    # Encore, the hotel AV company, is banned. Encore Electric is somebody else.
    assert all(job_leads.blocked(n, CRIT) for n in ("Encore", "Encore Global")) and not job_leads.blocked("Encore Electric, Inc.", CRIT)
    # WSVN is only worth it for big money, and a posting without pay counts as not enough.
    for text, kept in (("", None), ("Pay: $95,000 to $105,000", None), ("Pay: $110,000 to $130,000", "creative")):
        assert job_leads.classify(post("Video Producer", "Miami, FL", "WSVN", text=text), CRIT)[0] == kept, f"WSVN with '{text}'"
    assert job_leads.thin_pay("WSVN 7News", "", CRIT) and not job_leads.thin_pay("WSVN 7News", "$110k-130k", CRIT) and not job_leads.thin_pay("CNN", "", CRIT)


def screening():
    """Rickert throws out short contracts, costly places with thin pay, closed pages and jobs already turned down."""
    why = lambda title, place, text="", kind="": job_leads.classify(dict(post(title, place, text=text), kind=kind), CRIT)[:2]
    assert why("Video Editor", "remote", kind="Contractor") == (None, "contract")
    assert why("Video Producer", "Atlanta, GA", "You will work as an independent contractor.") == (None, "contract")
    assert why("Video Producer", "Atlanta, GA", "This is a 12 month contract position.")[0] == "creative", "a long contract must be kept"
    assert why("Video Producer", "Atlanta, GA", "You will manage contractors and freelance crews.")[0] == "creative", "hiring freelancers is not freelance work"
    assert why("Video Editor", "remote", "A 12 month commitment.", "Volunteer") == (None, "contract")
    assert why("Material Expeditor", "Atlanta, GA")[0] is None, "an expeditor is not an editor"
    assert why("Video Producer", "Internal Studio, Atlanta, GA", kind="Full Time")[0] == "creative"
    assert why("Video Editor", "Burbank, CA", "$70,000 - $80,000") == (None, "pay") and why("Video Editor", "San Francisco, CA", "$100,000 - $120,000")[0] == "creative"
    assert why("Video Editor Dedham MA 02026", "", "$39,000 - $80,000") == (None, "pay"), "with no place given, the title must be read for one"
    keep = job_leads.get_page
    for page, closed in (("<p>This job is no longer accepting applications</p>", True), ("<p>Apply now</p><script>'no longer available'</script>", False)):
        job_leads.get_page = lambda url: page
        assert job_leads.gone("https://example.com/job") is closed
    job_leads.get_page = lambda url: (_ for _ in ()).throw(OSError("offline"))
    assert not job_leads.gone("https://example.com/job"), "network trouble must never throw a job out"
    job_leads.get_page = keep
    again = lambda text: job_leads.classify(hunt.as_item(text, {}), CRIT)[0]
    assert again(line("Acme", "Video Editor", "Remote")) and not again("Acme | Video Editor Dedham MA 02026 |  | $39k-75k | posted ? | https://example.com/x"), "waiting jobs must pass today's filter too"
    s = hunt.load()
    s["jobs"] = [{"employer": "UFC", "title": "Producer", "url": "https://example.com/ufc", "result": "blocked", "at": hunt.now()}]
    s["leads"] = {hunt.PILE: [line("UFC/TKO", "Video Producer", "Remote")]}
    assert not hunt.cards(s), "a job that is waiting for the user must not be dealt again"
    s = hunt.load()
    s["leads"] = {hunt.PILE: [line("Omega Post", "Video Editor", "Remote")]}
    learn.note(s, "Puck", [], [{"employer": "Omega Post", "title": "Video Editor", "why": "closed"}])
    assert not hunt.cards(s), "a job a scout turned down must not be dealt again"


def boards():
    """The readers added for Atlanta employers each turn a sample of their page into a job with a title, a place and a link."""
    page = {
        "icims.com": '<a class="iCIMS_Anchor" title="1" href="https://careers-x.icims.com/jobs/77/video-producer/job?in_iframe=1"><h3>Video Producer</h3></a>',
        "pageuppeople": '<a class="job-link" href="/1/cw/en-us/job/5/videographer">Videographer</a></td><td><span class="location">Atlanta</span></td></tr>',
        "avature": '<h3 class="t"> <a class="link" href="https://x.avature.net/careers/JobDetail/Video-Editor/9"> Video Editor </a> </h3><span class="list-item-location">Atlanta</span>',
        "careerplug": '<a aria-label="Video Editor in Atlanta, GA" href="/jobs/12">'}
    keep, job_leads.get_page = job_leads.get_page, lambda url: next(v for k, v in page.items() if k in url)
    try:
        for kind, slug, title in (("icims", "careers-x", "Video Producer"), ("pageup", "1/cw", "Videographer"), ("avature", "x.avature.net/careers", "Video Editor"), ("careerplug", "x", "Video Editor")):
            got = job_leads.BOARDS[kind]({"kind": kind, "slug": slug, "name": "X"})
            assert len(got) == 1 and got[0]["title"] == title and got[0]["url"].startswith("https://"), kind
    finally:
        job_leads.get_page = keep
    assert job_leads.place_in('"address": {"addressLocality": "Atlanta", "addressRegion": "GA"}') == "Atlanta, GA"
    for address, system in (("staff-emory.icims.com", "icims"), ("careers.pageuppeople.com/1090/cw", "pageup"), ("koch.avature.net/en_US/careers/SearchJobs", "avature")):
        assert hunt.find_feeds.find("X", address)["systems"][0][0] == system, "an address of a hiring system is used as it is"
    # A route shipped with the code still counts when this PC looked earlier and found nothing.
    known = hunt.companies({"companies": {"Kennesaw State": {"site": "kennesaw.edu", "feed": None, "tried": "2026-12-23"}}})
    longer = hunt.companies({"companies": {"Fontainebleau Las Vegas": {"site": "x.com", "feed": None, "tried": "2026-12-24"}, "Applewood Films": {"site": "y.com", "feed": None, "tried": "2026-12-24"}}})
    assert "Fontainebleau Las Vegas" not in longer and "Applewood Films" in longer, "a longer name for a company already read is not a new company"
    assert known["Kennesaw State"]["feed"] and "Kennesaw State" not in hunt.unread(known, CRIT) and "MLS" not in hunt.unread(known, CRIT)


def more_boards():
    """The second batch of readers (GoTo Foods, NAR, World Bank, CARE, Smithsonian, ADT, WSVN) against samples of their answers."""
    pages = {"applicantstack": '<td class=""><a href="https://x.applicantstack.com/x/detail/a1">Video Producer</a></td><td class="">Atlanta, GA</td>',
             "csod.com/ux": '{"token":"abc"}', "wsvn": '<a href="https://wsvn.com/apply/?position=5" class="employment-list__link" a="b">Promotion Producer (2026-79)</a><p>Makes promos.</p></ul>',
             "taleo": '<a href="https://t.net/careers/v2/viewRequisition?org=X&cws=1&rid=8" class="viewJobLink">VIDEO PRODUCER</a><div tabindex="0" >MEDIA</div><div tabindex="0" >US - Atlanta, GA</div><!--/.accordion-head-info -->'}
    answers = {"career-site/": {"myJobsToken": "t"}, "my.adp.com": {"jobRequisitions": [{"reqId": "1", "jobTitle": "Video Editor", "requisitionLocations": [{"nameCode": {"longName": "Atlanta, GA"}}], "postingDate": "2026-12-18T1"}]},
               "csod.com/rec": {"data": {"requisitions": [{"requisitionId": 9, "displayJobTitle": "Video Producer", "locations": [{"city": "Washington, DC", "country": "US"}], "postingEffectiveDate": "12/3/2026"}]}},
               "postings.json": {"data": [{"id": "3", "title": "Videographer", "url": "https://x.org/3", "location": {"name": "Washington, DC"}}]},
               "m-cloud": {"searchResults": [{"job": {"id": "4", "title": "Video Editor", "primary_city": "Boca Raton", "primary_state": "FL", "url": "https://x.com/4", "open_date": "2026-10-14T1"}}]}}
    keep = job_leads.get_page, job_leads.get_json
    pick = lambda table, url: next(v for k, v in table.items() if k in url)
    job_leads.get_page, job_leads.get_json = lambda url: pick(pages, url), lambda url, *a, **k: pick(answers, url)
    try:
        for kind, slug, title, place in (("myjobs", "x", "Video Editor", "Atlanta, GA"), ("applicantstack", "x", "Video Producer", "Atlanta, GA"), ("csod", "x/1", "Video Producer", "Washington, DC, US"),
                                         ("taleo", "x.taleo.net|X|1", "Video Producer", "US - Atlanta, GA"), ("pinpoint", "x.org", "Videographer", "Washington, DC"),
                                         ("mcloud", "x", "Video Editor", "Boca Raton, FL"), ("own", "wsvn", "Promotion Producer", "Miami, FL")):
            got = job_leads.BOARDS[kind]({"kind": kind, "slug": slug, "name": "X"})
            assert [(g["title"], g["location"]) for g in got] == [(title, place)] and got[0]["url"].startswith("https://"), (kind, got)
    finally:
        job_leads.get_page, job_leads.get_json = keep


def new_kinds():
    """Mercedes-Benz, Apple and the employers whose list has only job numbers, against samples of their answers."""
    job = {"id": "7", "postingTitle": "Video Producer", "locations": [{"city": "Culver City", "stateProvince": "California", "countryName": "United States of America"}], "postDateInGMT": "2026-12-23T1"}
    wrap = lambda data: f"<script>window.__staticRouterHydrationData = JSON.parse({json.dumps(json.dumps({'loaderData': data}))});</script>"
    detail = {"jobDetails": {"jobsData": {"jobSummary": "Makes films.", "x": "The base pay range for this role is between $100,000 and $150,000, and more"}}}
    posting = '<script type="application/ld+json">{"@type":"JobPosting","title":"Video Editor","jobLocation":{"address":{"addressLocality":"Tampa","addressRegion":"FL"}}}</script>'
    opened = []
    def page(url):
        """Answer like the real sites: a list, a posting or Apple's search."""
        opened.append(url)
        if "sitemap" in url:
            return "".join(f"<loc>https://jobs.uber.com/en/jobs/{n}/</loc>" for n in range(100, 200))
        return wrap({"search": {"searchResults": [job]}}) if "/search?" in url else wrap(detail) if "/details/" in url else posting
    car = {"PositionID": "m1", "PositionTitle": "Videographer", "PositionURI": "https://jobs.mercedes-benz.com/1", "PositionLocation": [{"CityName": "Sandy Springs, GA"}], "PositionFormattedDescription": [{"Tasks": "<p>Film cars</p>"}]}
    keep, job_leads.OPENED = (job_leads.get_page, job_leads.get_json), {}
    job_leads.get_page, job_leads.get_json = page, lambda *a, **k: {"SearchResult": {"SearchResultItems": [{"MatchedObjectDescriptor": car}] * 2}}
    try:
        for kind, slug, title, place, count in (("mercedes", "483", "Videographer", "Sandy Springs, GA", 1), ("apple", "us", "Video Producer", "Culver City, California, United States of America", 1), ("numbered", "uber", "Video Editor", "Tampa, FL", 40)):
            got = job_leads.BOARDS[kind]({"kind": kind, "slug": slug, "name": "X"})
            assert len(got) == count and (got[0]["title"], got[0]["location"]) == (title, place), (kind, got[:1])
        job_leads.get_json = lambda url, *a, **k: {"data": {"positions": [{"id": 5, "name": "Videographer", "standardizedLocations": ["Marietta, GA, US"], "positionUrl": "/careers/job/5", "efcustomTextCustpayrange": ["$59,900.00 - $111,300.00"]}]}}
        got = job_leads.BOARDS["pcsx"]({"slug": "x/x.com", "name": "X"})
        assert len(got) == 1 and got[0]["pay"] == (59900, 111300) and got[0]["location"] == "Marietta, GA, US", got
        hospital = '<h3 class="h4"> <a href="/careers/job-search/videographer-1/">Videographer</a> </h3> <i class="fa-light fa-location-dot" aria-hidden="true"></i> Aurora </li>'
        for slug, text, spots in (("childrens-colorado", hospital, ["Aurora, CO"]), ("liberty", "we do not have any open positions", [])):
            job_leads.get_page = lambda url, text=text: text
            assert [g["location"] for g in job_leads.BOARDS["own"]({"slug": slug, "name": "X"})] == spots, slug
        jibe = {"jobs": [{"data": {"slug": "7", "title": "Video Producer", "city": "Atlanta", "state": "Georgia", "apply_url": "https://careers-x.icims.com/jobs/7/login", "posted_date": "2026-12-20T00:00:00", "description": "<p>Edit</p>"}}]}
        job_leads.get_json = lambda url, *a, **k: jibe
        job_leads.get_page = lambda url: "User-agent: *\nDisallow: /admin"
        got = job_leads.BOARDS["jibe"]({"slug": "careers.x.com", "name": "X"})
        assert len(got) == 1 and got[0]["location"] == "Atlanta, Georgia" and hunt.held({"url": got[0]["url"]}), got
        job_leads.get_page = lambda url: "User-agent: *\nDisallow: /api"
        try:
            job_leads.BOARDS["jibe"]({"slug": "careers.x.com", "name": "X"})
            raise AssertionError("a site that says no to robots must not be read")
        except ValueError:
            pass
        find_feeds = hunt.find_feeds
        assert find_feeds.entry("X", "", *find_feeds.fingerprints("https://careers.x.com.jibeapply.com/")[0])[1]["slug"] == "careers.x.com"
        job_leads.get_json = lambda url, *a, **k: {"content": {"positions": [{"0": {"id": 9, "title": "Videographer", "location": {"name": "St Petersburg, FL 33711"}, "decoded_description": "<p>Shoot</p>", "created_at": "2026-12-20T00:00:00+00:00"}}]}}
        got = job_leads.BOARDS["exacthire"]({"slug": "eckerd:286", "name": "Eckerd"})
        assert got[0]["url"] == "https://eckerd.exacthire.com/job/9" and got[0]["text"] == "Shoot" and got[0]["posted"] == "2026-12-20", got
        today, old = dt.date.today().isoformat(), "2020-01-01"
        post = lambda guid, day: {"guid": guid, "company_exact": "Delta", "title_exact": "Video Editor", "title_slug": "video-editor", "location_exact": "Atlanta, GA", "description": "<p>Cut</p>", "date_new": day + "T00:00:00Z"}
        asked = []
        job_leads.get_json = lambda url, *a, **k: asked.append(url) or {"jobs": [post("A", today), post("B", old)], "pagination": {"has_more_pages": True}}
        got = job_leads.BOARDS["nlx"]({"slug": "Georgia", "name": "X"})
        assert [g["company"] for g in got] == ["Delta"] and len(asked) == 1 and got[0]["url"] == "https://usnlx.com/atlanta-ga/video-editor/A/job/", (got, "stops at the first old posting")
        shop = '<div data-id="job-card"><a href="/company/%s"></a><a href="/job/video-editor/%s" data-id="job-card-title">Video Editor</a><i class="fa-clock"></i>3 Days Ago<i class="fa-location-dot"></i><span>Atlanta, GA, USA</span>'
        job_leads.get_page = lambda url: shop % ("atlantic-media", 1) + shop % ("someone-else", 2)
        got = job_leads.BOARDS["builtin"]({"slug": "atlantic-media", "name": "The Atlantic"})
        assert [(g["url"], g["location"]) for g in got] == [("https://builtin.com/job/video-editor/1", "Atlanta, GA, USA")] and got[0]["posted"] == (dt.date.today() - dt.timedelta(3)).isoformat(), got
        rest, job_leads.time.sleep = job_leads.time.sleep, lambda seconds: None                # the pauses between searches are for the real sites
        try:
            job_leads.get_page = lambda url: "<rss><channel><item><title>FIU: Video Producer</title><link>https://x.com/job/3/video-producer/?utm=1</link></item></channel></rss>"
            got = job_leads.BOARDS["college"]({"slug": "x.com", "name": "X"})
            assert [(g["company"], g["title"], g["url"]) for g in got] == [("FIU", "Video Producer", "https://x.com/job/3/video-producer/")], got
            job_leads.get_page = lambda url: '<a href="/12-producer-weta" class="position-relative job-item "><h3 class="job-item-title">Producer</h3><div class="job-item-company">WETA</div><li><i class="fal fa-map-marker-alt"></i> Arlington, Virginia</li>Posted January 1</a>'
            got = job_leads.BOARDS["journalism"]({"slug": "journalismjobs", "name": "X"})
            assert [(g["company"], g["location"]) for g in got] == [("WETA", "Arlington, Virginia")] and got[0]["posted"] <= today, got
        finally:
            job_leads.time.sleep = rest
        assert sum(job_leads.its_turn("nlx/Georgia", hour) for hour in range(24)) == 1, "public boards are read once a day"
        job_leads.get_page = page
        assert opened[-40].endswith("/199/") and opened[-1].endswith("/160/"), "newest postings first, and only 40"
        visits = len(opened)
        job_leads.BOARDS["numbered"]({"kind": "numbered", "slug": "uber", "name": "X"})
        assert len(opened) == visits + 1, "the second time only the list may be read, not the 40 postings"
        old = {"a": ["2020-01-01", 1], "b": [dt.date.today().isoformat(), 2]}
        assert list(job_leads.fresh_opened(old)) == ["b"], "a posting may be opened again after a week"
        assert "$100,000" in job_leads.apple_text("https://jobs.apple.com/en-us/details/7/x")
    finally:
        job_leads.get_page, job_leads.get_json = keep


def prep_sheets():
    """An interview gets one sheet, the sheet is safe to show, and a sheet that keeps failing stops trying."""
    folder = Path(tempfile.mkdtemp()) / "prep"
    soon, today = (dt.date.today() + dt.timedelta(days=9)), dt.date.today().isoformat()
    s = {"replies": [{"employer": "Mu Co", "result": "interview", "date": f"{soon:%b} {soon.day}, {soon.year} 11:45 AM", "at": hunt.now()}]}
    rows = [["Mu Co", "Producer", "Interviewing"], ["Old Co", "Editor", "Interviewing"]]
    good = {"intro": "Hi", "job": "Runs events", "match": [{"want": "a", "you": "b"}] * 9, "questions": [{"ask": "q", "say": "<script>x</script>"}] * 2, "ask": ["What next?"],
            "company": [{"text": "Fact", "source": "javascript:alert(1)"}]}
    answers = [{"intro": "only this"}, good]
    def agent(state, *_):
        state["ran"] = {"usd": 1}
        return answers.pop(0)
    go = lambda: prep.make(s, rows, folder, agent, "{employer} {title} {date}", "m", 1, [], [])
    assert go() is None and go() is None and len(answers) == 1, "a failed sheet waits until tomorrow"
    s["prep_tries"] = {}
    sheet = go()
    assert sheet["day"] == soon.isoformat() and len(sheet["match"]) == 5 and go() is None and not answers
    shown = prep.page(sheet)
    assert "<script>" not in shown and "javascript:" not in shown and "11:45 AM" in shown
    assert prep.interviews(s, rows, folder)[-1]["prep"] == "/prep/mu-co-producer" or prep.interviews(s, rows, folder)[0]["prep"] == "/prep/mu-co-producer"
    assert "../state" not in prep.sheets(folder) and today


def linkedin():
    """The LinkedIn reader takes its turns, reads a card, and lets a refusal through so the site gets rested."""
    cfg, keep, asked = dict(CRIT["sources"]["linkedin"], per_round=1), job_leads.get_page, []
    card = ('<li><div data-entity-urn="urn:li:jobPosting:42"><h3 class="base-search-card__title"> Video &amp; Photo Producer </h3><h4 class="base-search-card__subtitle"><a>Acme</a></h4>'
            '<span class="job-search-card__location">Atlanta, GA</span><time datetime="2026-12-20">')
    job_leads.get_page = lambda url: asked.append(url) or card
    got = job_leads.from_linkedin(cfg, 0, CRIT)[0]
    job_leads.from_linkedin(cfg, 1, CRIT)
    assert (got["company"], got["title"], got["location"], got["posted"], got["url"]) == ("Acme", "Video & Photo Producer", "Atlanta, GA", "2026-12-20", "https://www.linkedin.com/jobs/view/42")
    assert asked[0] != asked[1], "each hour must run a different search"
    assert not job_leads.gone(got["url"]) and len(asked) == 2, "a LinkedIn posting must never be opened"
    def refuse(url):
        raise OSError("HTTP Error 429")
    job_leads.get_page = refuse
    try:
        job_leads.from_linkedin(cfg, 0, CRIT)
        raise AssertionError("a refusal must not be hidden")
    except OSError:
        job_leads.get_page = keep


def line(employer, title, place):
    """One waiting line, as hunt.watch writes it."""
    return f"{employer} | {title} | {place} | pay? | posted {TODAY} | https://example.com/{employer}-{title}".replace(" ", "-").replace("-|-", " | ")


def learning():
    """Scores, employer names and the tracker copy."""
    home = CRIT["locations"]["local"]
    at = lambda place: learn.score(line("Acme", "Video Producer", place), {}, home)
    assert at("Atlanta, GA") == at("Remote") == at("Denver, CO"), "no place may get a head start in the waiting list"
    assert learn.same_firm("Royal Caribbean", "Royal Caribbean Group") and learn.same_firm("Robert Half (client unnamed)", "Robert Half")
    assert not learn.same_firm("Delta Air Lines", "Delta Dental"), "different employers must not match"
    known = hunt.WORK / "known.md"
    known.parent.mkdir(parents=True, exist_ok=True)
    known.write_text(f"Old Co | Editor | Applied\nAcme Studios | Video Producer | Applied | applied {TODAY} | response none\n"
                     f"Sad Co | Videographer | Closed | applied {TODAY} | response rejected\nGlad Co | Videographer | Interviewing | applied {TODAY} | response interview\n")
    rows, more = learn.tracker(known), learn.tracker_more(known)
    assert ["Acme Studios", "Video Producer", "Applied"] in rows and ["Old Co", "Editor", "Applied"] in rows, "both tracker line formats must be read"
    assert more[learn.key("Sad Co", "Videographer")]["response"] == "rejected"
    weight = {frozenset(its) and next(t for t in its if t.startswith("at ")): w for its, w in learn.evidence(hunt.load(), rows, lambda t: True, more)}
    assert weight["at glad co"] > weight["at acme studios"] > 0 > weight["at sad co"], "an interview must count above an application, a rejection below zero"


def pacing():
    """Today's share is sane, and Claude's limit message stops Claude-only runs."""
    hunt.set_dial({"engine": "claude"})
    try:
        s = hunt.load()
        assert 0 < hunt.day_cap(s) <= hunt.CFG["weekly_cap_usd"] * hunt.CFG["daily_share"], "today's share must be above zero and inside the daily limit"
        assert hunt.limit_hit("You've hit your session limit · resets 3:45pm") == "session" and hunt.limit_hit("You've hit your weekly limit · resets Mon 12:00am") == "weekly"
        assert hunt.limit_hit("All done, no limit problems") == "", "ordinary text must not look like a limit"
        assert hunt.room(s, 1), "an empty week must have room"
        s["pause"] = {"until": (dt.datetime.now().astimezone() + dt.timedelta(hours=1)).isoformat(timespec="seconds"), "why": "session"}
        assert not hunt.room(s, 1) and not hunt.room(s, 1, "Schierke"), "nobody may run while the plan's limit is reached"
        s["tight"] = hunt.week_start().isoformat()
        assert hunt.week_cap(s) == hunt.CFG["weekly_cap_usd"] / 2, "after a limit the allowance must be halved for the week"
    finally:
        hunt.DIAL.unlink(missing_ok=True)
        hunt.use_dial()


def plan_meter():
    """The real plan figure is read, stops the crew near the end in Claude-only mode, and gives the user's own share of the use."""
    hunt.set_dial({"engine": "claude"})
    try:
        said = '{"type":"system"}\nnot json\n{"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{"five_hour":{"utilization":0.05,"resetsAt":9999999999},"seven_day":{"utilization":0.03,"resetsAt":9999999999}}}}'
        got = hunt.read_meter(said)
        assert got["week"] == 0.03 and got["five"] == 0.05, "the plan figure must be read"
        assert hunt.read_meter("hello") is None and hunt.read_meter('{"type":"rate_limit_event"}') is None
        s = hunt.load()
        s["plan"] = {"at": hunt.now(), **got}
        assert hunt.room(s, 1) and status.pace(s)["read"]["pct"] == 3
        for part, use in (("week", 0.95), ("five", 0.9)):
            s["plan"] = {"at": hunt.now(), **got, part: use}
            assert not hunt.room(s, 1) and status.hold(s), "the crew must stop before the user's plan is used up, and the page must say why"
        ago = lambda h: (dt.datetime.now().astimezone() - dt.timedelta(hours=h)).isoformat(timespec="seconds")
        s["plan"]["at"] = ago(4)
        assert hunt.room(s, 1), "an old reading must not stop anyone"
        s["plan_log"] = [{"at": ago(72), "week": 0.8}, {"at": ago(48), "week": 0.02}, {"at": ago(0), "week": 0.22}]
        s["spend"] = [{"at": ago(24), "who": "Puck", "usd": hunt.PLAN_USD * 0.1}]
        assert abs(hunt.own_use(s) - 5) < 0.2, "20% in two days with 10% from the crew is 5% a day"
    finally:
        hunt.DIAL.unlink(missing_ok=True)
        hunt.use_dial()


def antigravity_engine():
    """Auto mode falls back to Antigravity when Claude is paused, and Antigravity runs count $0 against Claude's cap."""
    s = hunt.load()
    s["agents"]["Puck"] = {"status": "idle", "doing": "", "since": "", "last": "", "result": ""}
    tok = Path(ROOM) / "fake-token"
    tok.write_text("tok")
    keep = (hunt.TOKEN, hunt.agy_bin, hunt.subprocess.run)
    try:
        hunt.TOKEN = tok
        hunt.agy_bin = lambda: "/fake/agy"
        hunt.set_dial({"engine": "auto"})
        assert hunt.pick_engine(s, 1, "Puck") == "claude", "auto must prefer Claude while it has room"
        s["pause"] = {"until": (dt.datetime.now().astimezone() + dt.timedelta(hours=1)).isoformat(timespec="seconds"), "why": "session"}
        assert hunt.pick_engine(s, 1, "Puck") == "antigravity", "auto must switch to Antigravity when Claude is paused"
        assert hunt.room(s, 1, "Puck"), "room must stay True when Antigravity can take over"
        called = []
        class FakeRun:
            returncode = 0
            stderr = ""
            stdout = json.dumps({"status": "SUCCESS", "response": '```json\n{"ok": true}\n```'})
        def fake_run(cmd, **kw):
            called.append(cmd)
            return FakeRun()
        hunt.subprocess.run = fake_run
        got = hunt.agent(s, "Puck", "testing fallback", "hello", "sonnet", 1.2, ["WebSearch"], 5, ["--add-dir", "/tmp/a", "/tmp/b"])
        assert got == {"ok": True}, "Antigravity JSON reply must be parsed"
        assert s["ran"]["engine"] == "antigravity" and s["ran"]["usd"] == 0, "Antigravity runs must count $0 on Claude's ruler"
        assert called and called[0][0] == "/fake/agy" and "--add-dir" in called[0], "agy must be invoked with --add-dir"
        try:
            hunt.set_dial({"engine": "bogus"})
            assert False, "invalid engine must be rejected"
        except ValueError:
            pass
    finally:
        hunt.TOKEN, hunt.agy_bin, hunt.subprocess.run = keep
        hunt.DIAL.unlink(missing_ok=True)
        hunt.use_dial()


def sliders():
    """The page's sliders steer the limits, and nothing odd gets through."""
    before = dict(hunt.CFG)
    hunt.set_dial({"apps": 9})
    hunt.set_dial({"share": 60})
    assert hunt.CFG["max_applications_per_day"] == 9 and abs(hunt.CFG["weekly_cap_usd"] - hunt.PLAN_USD * 0.6) < 0.01, "a slider must change the limits at once"
    for bad in ({"apps": 21}, {"apps": -1}, {"apps": True}, {"apps": 2.5}, {"apps": "9"}, {"apply_model": 1}, {}, []):
        try:
            hunt.set_dial(bad)
        except ValueError:
            continue
        raise AssertionError(f"the sliders accepted {bad}")
    d = status.data()
    assert d["dial"]["apps"] == d["most"] == 9 and d["pace"]["per_app"] > 0, "the page must show what the sliders say"
    hunt.DIAL.write_text('{"apps": 999, "share": "all"}')
    assert hunt.use_dial()["apps"] == before["max_applications_per_day"], "a broken slider file must fall back to config.json"
    hunt.DIAL.unlink()
    hunt.use_dial()
    assert abs(hunt.CFG["weekly_cap_usd"] - before["weekly_cap_usd"]) < 0.01


def answers_kept():
    """An interview is remembered after the tracker copy forgets it, and never slips back."""
    path, long_ago = hunt.WORK / "answers.json", "2026-01-02"
    learn.remember(path, [["Tau College", "Videographer", "Interviewing"]], {learn.key("Tau College", "Videographer"): {"applied": long_ago, "place": "miami, fl"}})
    kept = learn.remember(path, [["Tau College", "Videographer", "Closed"], ["Rho Co", "Video Editor", "Applied"]],
                          {learn.key("Tau College", "Videographer"): {"response": "rejected"}, learn.key("Rho Co", "Video Editor"): {"applied": long_ago, "response": "none"}})
    assert learn.answered(kept) == ["interview | Tau College | Videographer | miami, fl"]
    kept = learn.remember(path, [["Tau College", "Videographer (304372)", "Interviewing"]], {})
    assert learn.answered(kept) == ["interview | Tau College | Videographer (304372) | miami, fl"], "one job under two wordings must count once"
    facts = learn.evidence({"jobs": []}, *(lambda r, m: (r, lambda t: True, m))(*learn.history([], {}, kept)))
    worth = {next(t for t in its if t.startswith("at ")): (w, "in miami" in its) for its, w in facts}
    assert worth["at tau college"] == (3, True) and 0 < worth["at rho co"][0] < learn.SENT, "silence for a month must count for almost nothing"
    path.unlink()


def fairness():
    """Everyone is dealt the same, nobody has a standing first turn, and the week's winner gets the crown."""
    names, L = list(hunt.leaderboard.SCOUTS), hunt.leaderboard
    firsts = {hunt.turns(dt.datetime(2026, 12, 23, h))[0] for h in range(7, 12)}
    assert firsts == set(names), "every scout must get a turn at going first"
    slots = hunt.CFG["search_hour"]
    for who in slots:
        assert {hunt.search_hour(who, d) for d in range(len(slots))} == set(slots.values()), "search slots must swap round daily"
    assert "1.5, 1.2" not in (HERE / "hunt.py").read_text(), "the leader must not get a bigger allowance"

    pile = [line(f"Studio{i:02} Films", "Video Producer", "Remote") for i in range(23)]
    hands = hunt.split(pile, names, 4)
    assert {len(h) for h in hands.values()} == {4} and len({x for h in hands.values() for x in h}) == 20, "equal shares, and no lead dealt twice"
    ranks = [sum(pile.index(x) for x in h[:2]) for h in hunt.split(pile[:10], names, 2).values()]
    assert len(set(ranks)) == 1, "the mix of strong and weak leads must be equal too"
    s = hunt.load()
    s["leads"] = {hunt.PILE: [line("Studio Films", f"Video Producer {i}", "Remote") for i in range(9)]}
    assert len(hunt.cards(s)) == 1, "one employer's jobs can't fill a deal"
    s["leads"] = {"Griffith": pile[:12], "Isidro": pile[12:]}
    hunt.save(s)
    s = hunt.load()
    assert len(s["leads"][hunt.PILE]) == 23 and not s["leads"].get("Griffith"), "old leads must move to the shared pile"
    went = {}
    keep, hunt.agent = hunt.agent, lambda s, who, *rest: went.update({who: rest[1].count("| posted")+0}) or s["agents"][who].update(status="idle") or {"checked": 4, "jobs": [], "passed": []}
    hunt.job_leads.gone = lambda url: False                  # the self-test never goes online
    hunt.deal(s)
    hunt.agent = keep
    assert set(went.values()) == {4} and set(went) == set(names), "a deal must send all five out with the same number of leads"
    assert {r["leads"] for r in L.race()} == {4} and not hunt.hand(s), "the shares must be counted, and the next deal must wait"
    assert not any(s["last"].get(n) for n in names), "a race trip must not use up a scout's own daily search"

    L.add("Guts", "Theta Media", "Editor", "https://example.com/fair-1", 8, 8)
    assert not any(r["points"] for r in L.race()), "a find on a scout's own turf must not count for the race"
    L.add("Puck", "Kappa Films", "Editor", "https://example.com/fair-2", 8, 8, True)
    L.outcome("https://example.com/fair-2", "applied")
    top = L.standings()[0]
    assert (top["scout"], top["race"]["place"], top["race"]["points"]) == ("Puck", 1, 8) and L.race()[1]["place"] == L.race()[4]["place"] == 2, "points decide the place, and level scouts share one"
    assert not L.crowns(), "nobody wins before the week is over"
    data, finds, old = L.outings(), L.load(), (dt.date.today() - dt.timedelta(days=7)).isoformat()
    data["dealt"] = {L.monday(old): data["dealt"][L.monday()]}
    Path(L.TRIPS).write_text(json.dumps(data))
    for f in finds:
        f["when"] = {k: old for k in f["when"]}
    L.save(finds)
    assert L.crowns()[0]["scouts"] == ["Puck"] and L.standings()[0]["race"]["place"] == 0, "last week's winner keeps the crown, and the new week starts at zero"


def scouting():
    """Unjudged leads and guesses about pay stay, and the tracker stops a second application to the same employer."""
    s = hunt.load()
    a, b, c = line("Beta Films", "Video Producer", "Atlanta, GA"), line("Gamma Media", "Videographer", "Remote"), line("Delta Post", "Video Editor", "Denver, CO")
    s["leads"] = {hunt.PILE: [a, b, c]}
    answer = {"checked": 2, "jobs": [{"employer": "Beta Films", "title": "Video Producer", "url": "https://example.com/beta", "score": 8},
                                     {"employer": "Acme Studios Inc", "title": "Videographer", "url": "https://example.com/acme", "score": 9}],
              "passed": [{"employer": "Gamma Media", "title": "Videographer", "location": "Remote", "why": "pay", "pay": "$45,000-$52,000"},
                         {"employer": "Delta Post", "title": "Video Editor", "location": "Denver, CO", "why": "pay", "pay": "probably under $80,000"}], "notes": ""}
    hunt.agent = lambda s, who, *rest: s["agents"][who].update(status="idle") or answer
    hunt.scout(s, "Griffith", list(s["leads"][hunt.PILE]))
    assert s["leads"][hunt.PILE] == [c], "a lead passed on guessed pay stays, one passed on posted pay goes"
    turned_down = {e for e, _, _ in hunt.learn.passed_lately(s).values()}
    assert "Gamma Media" in turned_down and "Delta Post" not in turned_down, "a guess about pay must not hide a job for a month"
    for pay, guess in (("", True), (None, True), ("not posted", True), ("est. $90k", True), ("$90k-$110k", False), ("$38/hr", False)):
        assert hunt.learn.guessed_pay({"why": "pay", "pay": pay}) == guess, f"pay read wrongly: {pay}"
    assert not hunt.learn.guessed_pay({"why": "title"}), "only passes on pay need a figure"
    assert [j["employer"] for j in s["queue"]] == ["Beta Films"], "an employer with a recent application in the tracker must not be queued"
    hunt.agent = lambda s, who, *rest: s["agents"][who].update(status="idle") or {"checked": 0, "jobs": [], "passed": []}
    hunt.scout(s, "Griffith", list(s["leads"][hunt.PILE]))
    assert s["leads"][hunt.PILE] == [], "a lead shown twice and never judged must leave the list"
    return s


def applying(s):
    """Fast failures put the job back, silent ones never retry, duplicates cost nothing."""
    job = dict(s["queue"][0])
    fail = lambda seconds: lambda s, who, *rest: s.update(ran={"seconds": seconds, "problem": "could not run: Test"}) or s["agents"][who].update(status="idle")
    hunt.agent = fail(5)
    assert hunt.apply(s) is False and s["queue"][0].get("tries") == 1 and not s["jobs"], "a session that never started must put the job back in line"
    hunt.agent = fail(900)
    assert hunt.apply(s) is False and s["jobs"][0]["result"] == "unconfirmed" and not s["queue"], "a session that ran and went silent must never be retried"
    assert any("without reporting back" in t for t in SENT), "a silent application must alert the user"
    s["queue"].append(dict(job, employer="Zeta Works", url="https://example.com/zeta"))
    hunt.agent = lambda s, who, *rest: s["agents"][who].update(status="idle") or {"result": "applied", "score": 8, "note": "confirmation page"}
    assert hunt.apply(s) is True and s["jobs"][0]["result"] == "applied", "a confirmed application must be recorded as applied"
    s["queue"].append(dict(job, employer="Eta Pictures", url="https://example.com/eta", score=9))
    hunt.agent = lambda s, who, *rest: s["agents"][who].update(status="idle") or {"result": "below", "score": 6, "note": "weaker than the scout said"}
    hunt.apply(s)
    board = {r["scout"]: r for r in hunt.leaderboard.standings()}["Griffith"]
    # Expected: 3 for a checked find, 3 + 5 for the find that was applied to, minus 1 for the overrated one.
    assert board["overrated"] == 1 and board["points"] == 3 + (3 + 5) - 1, "points must come from the check and the result, and overrating must cost a point"

    def never(*a):
        raise AssertionError("a job already in the tracker must not start an AI session")
    hunt.agent = never
    s["queue"].append(dict(job, employer="Acme Studios", title="Video Producer"))
    first = dict(job, employer="Upsilon", url="https://acme.wd5.myworkdayjobs.com/x/job/1", score=9), dict(job, employer="Acme Studios", title="Video Producer", score=7)
    s["queue"][:] = first
    assert hunt.apply(s) is True and [j["employer"] for j in s["queue"]] == ["Upsilon"], "a site that needs an account must wait behind one that doesn't"
    s["queue"][:] = first[1:]
    s["jobs"].pop(0)
    assert hunt.apply(s) is True and s["jobs"][0]["result"] == "duplicate", "a job already in the tracker must be marked duplicate"


def pay_first():
    """Between equal scores the better paid job goes first; a better score still beats money."""
    assert [hunt.top_pay({"pay": p}) for p in ("$85k-95k", "95,000 - 120,000", "$66,900–111,500", "", None, "not posted")] == [100000, 120000, 110000, 0, 0, 0], "pay is misread"


def screened():
    """The resume builder answers an employer's list honestly: gaps are shown, and a proof that isn't on the page stops it."""
    def run(needs, page="About six years of professional video. EXPERIENCE Video editing in Premiere Pro"):
        """Screen a pretend page and return what was printed."""
        out = io.StringIO()
        with mock.patch.object(build_resume.shutil, "which", return_value="x"), mock.patch.object(
                build_resume.subprocess, "run", return_value=mock.Mock(stdout=page)), contextlib.redirect_stdout(out):
            build_resume.screener(Path("test.pdf"), needs)
        return out.getvalue()
    said = run([{"need": "5+ years", "must": True, "proof": "about six years of\nprofessional video"}, {"need": "Part 107", "must": True, "proof": ""}])
    assert "1 of 2 requirements" in said and "1 of 2 must-haves" in said and "Not answered (must-have): Part 107" in said, "the screener must count what is met and name the gaps"
    try:
        run([{"need": "Part 107", "must": True, "proof": "FAA Part 107 certified"}])
    except SystemExit:
        return
    raise AssertionError("a proof that is not on the resume must stop the build")


def on_hold(s):
    """A job on a held hiring system stays in line, is never opened, and goes as soon as the hold ends."""
    keep, hunt.CFG["hold_sites"], line, done = hunt.CFG.get("hold_sites"), ["icims.com"], s["queue"], list(s["jobs"])
    job = {"scout": "Griffith", "employer": "Hold Co", "title": "Video Editor", "url": "https://careers-x.iCIMS.com/jobs/1/job", "score": 9}
    s["queue"] = [dict(job)]
    hunt.agent = lambda *a: (_ for _ in ()).throw(AssertionError("a held job must not start an AI session"))
    assert hunt.apply(s) is False and s["queue"][0]["held"] == "icims.com" and s["jobs"] == done
    s["queue"].append(dict(job, employer="Own Site Co", url="https://jobs.example.com/1", score=8))
    hunt.agent = lambda s, who, *rest: s["agents"][who].update(status="idle") or {"result": "held", "note": "form is on careers-y.icims.com"}
    assert hunt.apply(s) is True and [j["held"] for j in s["queue"]] == ["icims.com"] * 2 and s["jobs"] == done, "a form found on a held site puts the job back in line"
    assert hunt.apply(s) is False and status.data()["queue"][0]["held"] == "icims.com"
    hunt.CFG["hold_sites"] = []
    assert len(hunt.ready(s)) == 2, "ending the hold must release the jobs"
    hunt.CFG["hold_sites"], s["queue"] = keep, line
    hunt.save(s)


def fair_numbers():
    """Salary answers are the middle of the posted range, near the bottom of a huge one, his floor or typical pay without one, and a high one raises an alarm."""
    crit = json.loads((hunt.LEADS_DIR / "criteria.json").read_text())
    for pay, place, ask in (("$72,500-$180,700", "Atlanta, GA (remote anywhere in US)", 83000), ("$114k-$234k", "Atlanta, GA", 131000), ("$89k-165k", "Atlanta, GA", 102000),
                            ("$65,000-$75,000", "Kennesaw, GA", 75000), ("$65k-$95k", "Remote", 80000), ("$104k-143k", "Washington, DC", 123000), ("$98,960-$148,440", "New York, NY (hybrid)", 125000), ("$87k-$135k", "New York, NY / Washington, DC", 111000),
                            ("not posted; estimated $75k-95k", "Fort Lauderdale, FL", 95000), ("not listed (ask $140,000)", "Atlanta, GA", 65000), ("", "Remote US", 65000)):
        assert hunt.salary_ask({"pay": pay, "location": place}, crit) == ask, (pay, place, hunt.salary_ask({"pay": pay, "location": place}, crit))
    for place, ask in (("Atlanta, GA", 74000), ("Las Vegas, NV", 79000), ("Phoenix, AZ", 75000), ("Washington, DC", 100000), ("Tampa, FL", 75000), ("Denver, CO", 80000), ("New York, NY", 125000)):
        assert hunt.salary_ask({"title": "Video Producer", "pay": "", "location": place}, crit) == ask, (place, hunt.salary_ask({"title": "Video Producer", "pay": "", "location": place}, crit))
    assert hunt.salary_ask({"title": "Creative Services Lead", "pay": "", "location": "Atlanta, GA"}, crit) == 75000
    assert set(hunt.TYPICAL) == {"Home", *crit["locations"]["city_areas"]}, "typical pay and the city list must match"
    assert hunt.too_high([["Desired salary", "140000"]], 83000) and hunt.too_high([["Salary expectations", "$130k"]], 83000)
    assert not hunt.too_high([["Desired salary", "$83,000"], ["Are you aligned with the compensation band $110,000-$131,500?", "Yes"], ["Salary", "left blank: optional"]], 83000)


def lookup_backup():
    """A name this PC can't find is asked of the public server; home names never are."""
    real, opener = job_leads.SYSTEM_LOOKUP, job_leads.urllib.request.urlopen
    asked = []

    def lost(host, *rest, **more):
        """A name server that only knows numbers."""
        if host != "104.18.20.249":
            raise job_leads.socket.gaierror(-3, "no answer")
        return [host]

    def public(req, timeout=0):
        """Cloudflare's answer."""
        asked.append(req.full_url)
        return io.BytesIO(b'{"Answer": [{"type": 5, "data": "x."}, {"type": 1, "data": "104.18.20.249"}]}')
    job_leads.SYSTEM_LOOKUP, job_leads.urllib.request.urlopen = lost, public
    try:
        assert job_leads.second_lookup("jobs.example.com", 443) == job_leads.second_lookup("jobs.example.com", 443) == ["104.18.20.249"]
        try:
            job_leads.second_lookup("host.example.ts.net", 443)
            raise AssertionError("home names must not be asked outside")
        except job_leads.socket.gaierror:
            pass
        assert len(asked) == 1
    finally:
        job_leads.SYSTEM_LOOKUP, job_leads.urllib.request.urlopen = real, opener
        job_leads.FOUND_OUTSIDE.clear()


def isidro_turf():
    """Mondays he does the agencies; other days small studios, with every city and kind paired once in 12 days, never Guts' cities."""
    areas = [(f"City{n}", (70000 + n, "")) for n in range(8)]
    monday = dt.date(2026, 12, 28)
    assert "Creative Circle" in hunt.small_hunt(areas, monday)
    assert "Kimble Group" in hunt.small_hunt(areas, monday)          # the user asked for it, 2026-12-28
    days = [monday + dt.timedelta(n) for n in range(1, 85)]
    studio = [d for d in days if d.weekday()]
    seen = {(kind, city) for d in studio for kind in hunt.STUDIOS for city, _ in areas if kind in (task := hunt.small_hunt(areas, d)) and city in task}
    assert len(seen) == len(hunt.STUDIOS) * len(areas), "every kind is looked for in every city"
    for d in studio:
        assert not any(city in hunt.small_hunt(areas, d) for city, _ in areas[d.toordinal() % 3::3]), "Guts is in those cities today"


def easy_does_it(s):
    """Each feed is read once in four hours, an extra round repeats nothing, and one application never shuts out an employer for good."""
    crit, ran = {"sources": {"greenhouse": [f"b{n}" for n in range(80)]}}, []
    keep, job_leads.from_greenhouse = job_leads.from_greenhouse, lambda b, c: []
    try:
        for hour in range(4):
            job_leads.collect(crit, print, hour, (), ran)
    finally:
        job_leads.from_greenhouse = keep
    assert len(ran) == len(set(ran)) == 80, "over four hours every board is read exactly once"
    visits = lambda name: sum(job_leads.its_turn(name, hour) for hour in range(24))
    assert {visits(n) for n in job_leads.ONCE_A_DAY} == {1} and visits("greenhouse/x") == 6 and visits("linkedin") == 24
    ran = []
    job_leads.from_greenhouse = lambda b, c: []
    try:
        job_leads.collect(crit, print, 0, {"greenhouse/b1"}, ran, True)
    finally:
        job_leads.from_greenhouse = keep
    assert len(ran) == 79, "a round for everything reads all but the skipped ones"
    clock = dt.datetime.now().astimezone()
    ago = lambda hours: (clock - dt.timedelta(hours=hours)).isoformat()
    assert hunt.just_read({"a": ago(1), "b": ago(4), "linkedin": ago(1)}, clock) == {"a"}
    assert hunt.just_read({"nlx/Georgia": ago(6), "teamwork": ago(13)}, clock) == {"nlx/Georgia"}, "read by hand at noon, not again tonight"
    assert hunt.just_read({"a": ago(3.5), "teamwork": ago(13)}, clock, True) == {"a", "teamwork"}
    saved = {k: s.get(k, []) for k in ("jobs", "queue", "later")}
    day = lambda n: (clock - dt.timedelta(days=n)).isoformat()
    sent = lambda n: {"at": day(n), "employer": "Omega Films", "title": "Editor", "url": "https://example.com/o", "result": "applied"}
    wait = {"employer": "Omega Films", "title": "Producer", "url": "https://example.com/p", "score": 8, "scout": "Guts", "added": day(20)}
    s.update(jobs=[sent(10)], queue=[], later=[wait, dict(wait, title="Old", added=day(70))])
    hunt.take_later(s)
    assert not s["queue"] and [j["title"] for j in s["later"]] == ["Producer"], "within the month the job waits, and one that waited 60 days is dropped"
    s["jobs"] = [sent(31)]
    hunt.take_later(s)
    assert s["queue"][0]["waited"] and not s["later"], "after a month the next job at that employer goes in line"
    s["jobs"] = [sent(91)]
    assert not hunt.lately(s), "after 90 days even the same title may be tried again"
    s.update(saved)
    hunt.save(s)


def answers(s):
    """the user's answers put a stuck job at the front; one that may be submitted already can't be sent again."""
    stuck = {"at": hunt.now(), "scout": "Griffith", "employer": "Lambda Co", "title": "Video Producer", "url": "https://example.com/lambda", "score": 7, "result": "blocked", "note": "needs a start date"}
    maybe = dict(stuck, employer="Mu Co", url="https://example.com/mu", result="unconfirmed")
    s["jobs"][:0] = [stuck, maybe, dict(stuck, employer="Nu Co", url="https://example.com/nu")]
    s["queue"] = [dict(stuck, employer="Best Co", url="https://example.com/best", score=10)]
    hunt.save(s)
    say = lambda url, action, *pairs: hunt.put_answer(s, {"url": "https://example.com/" + url, "action": action, "answers": list(pairs)})
    for bad in (("lambda", "answer"), ("lambda", "answer", ["q", " "]), ("lambda", "answer", ["q", "x" * 6001]), ("lambda", "submit"), ("nowhere", "skip"), ("mu", "answer", ["q", "a"])):
        try:
            say(*bad)
        except ValueError:
            continue
        raise AssertionError(f"the page accepted {bad[:2]}")
    say("lambda", "answer", ["Start date?", "January 11"]); say("mu", "applied"); say("nu", "skip")
    assert {j["employer"]: j["told"] for j in status.data()["needs"] if j.get("told")} == {"Lambda Co": "answer", "Nu Co": "skip"}, "the page must show that it has the answers"
    seen = []
    hunt.agent = lambda s, who, doing, prompt, *rest: seen.append(prompt) or s["agents"][who].update(status="idle") or {"result": "applied", "score": 7, "note": "ok"}
    hunt.CFG["max_applications_per_day"] = 20
    hunt.BASE["apps"] = 20
    hunt.apply(s)
    assert "Lambda Co" in seen[0] and "January 11" in seen[0], "the answered job must go first, with the answers"
    now = {j["employer"]: j["result"] for j in s["jobs"]}
    assert (now["Lambda Co"], now["Mu Co"], now["Nu Co"]) == ("applied", "applied", "skipped") and not hunt.inbox(), "every answer must be used exactly once"


def lookout():
    """Irvine reports each new thing once, hides private details, waits on requests and crosses off what is gone."""
    day, box = dt.date(2027, 1, 20), irvine.load(Path(ROOM) / "none.json")
    find = {"site": "Finder", "url": "https://www.finder.example/drew/", "kind": "private", "what": "Shows 555-123-4567 and 12 Oak Street", "fix": "javascript:x", "sure": True}
    tell = irvine.settle(box, {"finds": [find, dict(find, url="https://unsure.example", sure=False), dict(find, url="http://plain.example"), "junk"]}, day)
    kept = box["finds"]["finder.example/drew"]
    assert len(tell) == 1 and "555" not in tell[0] and "Oak" not in tell[0] and not kept["fix"], "one find, private details blanked, no odd link"
    assert irvine.settle(box, {"finds": [find]}, day) == [], "the same find is told only once"
    irvine.settle(box, {"unchecked": ["Finder"]}, day)
    assert irvine.shown(box)["unchecked"] == ["Finder"], "what he couldn't check is shown"
    kept.update(status="asked", asked="2027-01-10")
    assert irvine.settle(box, {}, day) == [], "a site gets time to act"
    assert len(irvine.settle(box, {}, day + dt.timedelta(days=9))) == 1 and kept["status"] == "open", "a request with no result comes back"
    kept.update(status="asked")
    no = "We have reviewed your request. We are not able\n to process the request at this time."
    letters = [("id0", "Thu | noreply@finder.example | Privacy Request Processed", no), ("id2", "Thu | x@other.example | Request received", "We got it.")]
    log, tell = irvine.mail(box, letters)
    assert len(log) == 2 and len(tell) == 1 and "refused" in tell[0] and kept["status"] == "refused" and kept["fix"] == irvine.HIDE, "a refusal is seen behind a cheerful subject"
    assert irvine.verdict("Your information has been removed.") == "removed" and irvine.verdict("We received your request.") == "", "answers are told apart"
    box["own"] = ["https://portfolio.example"]
    assert len(irvine.own(box, lambda u: (500, ""))) == 1 and irvine.own(box, lambda u: (500, "")) == [] and irvine.own(box, lambda u: (0, "")) == [], "a dead portfolio is told once"
    assert irvine.recheck(box, lambda u: (403, "")) == [] and box["blocked"] == ["Finder"] and irvine.recheck(box, lambda u: (404, "")) == ["Finder"], "a refusal proves nothing; a 404 does"
    letters = [("id1", "Thu | \"Finder\" <a@finder.example> | Your request is done", "")]
    assert irvine.mail(box, letters) == (["Finder: Your request is done"], []) and irvine.mail(box, letters) == ([], []), "an answer is noted once"
    assert irvine.mark(box, "finder", "leave") == 1 and irvine.mark(box, "finder", "nonsense") == 0, "the user can correct the list"
    assert irvine.due("2027-01-19T09:00", dt.datetime(2027, 1, 20, 9)) and not irvine.due("2027-01-20T09:00", dt.datetime(2027, 1, 20, 12)) and not irvine.due("", dt.datetime(2027, 1, 20, 8)), "once a day, from 9"


def doors(s):
    """Grunbeld's finds land on the right job, look-alike addresses are flagged, and the room refuses odd orders."""
    door = hunt.door
    j = {"url": "https://jobs.example/1", "employer": "Bowdoin College", "title": "Editor", "result": "blocked", "needs": "account"}
    assert door.waiting([dict(j, reply="question")]) and status.settled(dict(j, reply="rejected"), []) and not status.settled(dict(j, reply="question"), []), "an email that asks the user to finish keeps the job on his list"
    other = [dict(j, done=True), dict(j, reply="rejected"), dict(j, needs="fact", note="needs an account"), dict(j, result="applied")]
    assert door.waiting([j, *other]) == [j] and door.waiting([j], lambda j: "icims.com") == [], "only jobs that wait for an account, none on hold"
    good = {"url": j["url"], "door": "https://careers.bowdoin.edu/login", "kind": "new", "steps": "Press Create Account"}
    assert door.note([j], {"doors": [dict(good, door="javascript:x"), "junk"]}) == 0 and "door" not in j and door.note([j], None) == 0 and j["door_tries"] == 2, "a bad address is dropped, a try is counted"
    assert door.note([j], {"doors": [good]}) == 1 and j["door"] == good["door"] and j["door_kind"] == "new", "a good one is kept"
    assert door.trusted(j["door"], j["employer"]) and door.trusted("https://citi.wd5.myworkdayjobs.com/x", "Citigroup"), "known sites"
    assert not any(door.trusted(u, j["employer"]) for u in ("https://bowdoin.evil.example/", "https://myworkdayjobs.com.evil.example", "http://careers.bowdoin.edu", "https://a@careers.bowdoin.edu")), "look-alikes are flagged"
    assert door.orders({"text": "Pa$s w0rd"})[1] == "Pa$s w0rd" and "Pa$s w0rd" not in door.orders({"text": "Pa$s w0rd"})[0], "typing never shows in a program's arguments"
    assert door.orders({"x": 5.7, "y": 9})[0] == ["mousemove", "5", "9", "click", "1"] and door.orders({"key": "Enter"})[0][-1] == "Return", "clicks and keys"
    for bad in ({}, {"x": -1, "y": 2}, {"x": True, "y": 2}, {"x": "1;ls", "y": 2}, {"x": float("nan"), "y": 2}, {"key": "ctrl+t"}, {"text": ""}, {"text": "a\nb"}, {"text": "x" * 301}, {"text": 5}):
        try:
            door.orders(bad)
        except ValueError:
            continue
        raise AssertionError(f"an odd order got through: {bad}")
    assert door.view() is None and door.heard() == "", "the room is closed until it is opened"
    door.say("next")
    assert door.heard() == "next" and door.heard() == "", "a press counts once"
    assert "{jobs}" not in door.brief((HERE / "grunbeld.md").read_text(), [j]), "Grunbeld's instructions fill in"
    # Two sites in the room: the first is done, then the room is closed.
    stops, seen, opened, press = [j, dict(j, title="Second")], [], [], iter(["", "next", "close"])
    fake = mock.Mock(open=opened.append, **{"run.poll.return_value": None, "fill.return_value": {}})
    with mock.patch.object(door, "heard", lambda: next(press)):
        assert door.sit(stops, lambda env: fake, {"DISPLAY": ":0", "XAUTHORITY": ""}, seen.append) == 1 and seen == [j] and len(opened) == 2, "only a finished site goes back in line"
    # SuccessFactors shows its sign-in form only to someone who came through the posting's Apply button.
    sap = dict(j, url="https://careers.cmg.com/job/1/", door="https://career41.sapsf.com/careers?company=x")
    assert door.way_in(j) == j["door"] and door.way_in(sap) == sap["url"], "only that system is entered by the posting"
    assert door.way_in(dict(sap, door_from="https://careers.paramount.com/job/2/")) == "https://careers.paramount.com/job/2/", "the employer's own posting wins over a job board's"
    his = {"email": "a@b.example", "first": "A", "last": "B"}
    assert '"create": true' in door.filler(j, his) and "= ME" not in door.filler(j, his), "his details are filled in on a known site"
    assert not any(door.filler(x, his) for x in (dict(j, door_kind="signin"), dict(j, door="https://bowdoin.evil.example/"), {**j, "door": ""})), "and nowhere else"
    assert not door.ROOM.exists(), "the room cleans up after itself"
    # A job blocked after Grunbeld's turn: the page comes from the note, but only on a known site.
    late = dict(url="https://jobs.example/9", employer="Citigroup", title="Editor", note="Sign-in page https://citi.wd5.myworkdayjobs.com/en-US/2/job/x/apply/applyManually. It stayed empty.")
    fake_site = dict(late, note="Sign in at https://myworkdayjobs.com.evil.example/x")
    assert door.from_note([late, fake_site, dict(late, note="needs an account")]) == 1 and "door" not in fake_site, "only a known site is taken from a note"
    assert late["door"].endswith("/applyManually") and '"create": true' in door.filler(late, his), "and the room can fill that page in"
    assert door.from_note([late]) == 0, "a page already found stays"
    known = {k: v for k, v in late.items() if not k.startswith("door")}
    with mock.patch.object(door, "accounts", lambda: {door.page(late): {"state": "made"}}):
        assert door.from_note([known]) == 0, "no second account where the crew has one"
    door.keep({k: a for k, a in door.accounts().items() if k != door.page(late)})      # the tests below count the accounts
    # The crew's own passwords: strong, written down before use, the same one every time, and in a file only the user's account can read.
    assert str(door.VAULT).startswith(ROOM), "the self-test never touches the real account book"
    own = door.accounts()[door.page(j)]
    assert len(own["password"]) == 16 and own["password"] != door.password() and own["password"] in door.filler(j, his) and own["user"] == "ab", "one password per site, kept"
    assert all(any(c in g for c in own["password"]) for g in ("abcdefghijklmnopqrstuvwxyz", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "0123456789", door.SIGNS)), "a password every site accepts"
    assert oct(door.VAULT.stat().st_mode)[-3:] == "600", "only this user can read the book"
    # Making accounts unattended. Site one goes through; site two shows a human check and waits for the user; neither is tried a third time.
    one, two = dict(j), dict(j, employer="Citigroup", door="https://citi.wd5.myworkdayjobs.com/x")
    says = {one["door"]: [{"did": "filled", "login": "ab"}, {"did": "sent"}], two["door"]: [{"did": "human"}]}
    seen, at = [], []
    fake = mock.Mock(open=at.append, look=lambda: {"boxes": 0, "human": False, "code": False}, fill=lambda site, script: says[at[-1]].pop(0), **{"run.poll.return_value": None})
    clock = iter(range(0, 10000, 5))
    with mock.patch.object(door.time, "time", lambda: next(clock)):
        assert door.auto([one, two], lambda env: fake, {"DISPLAY": ":0", "XAUTHORITY": ""}, seen.append, his, pause=lambda t: None) == 1, "one account made"
    assert seen == [one] and not one["door_note"] and "human" in two["door_note"] and two["door_auto"] == 1, "the other waits for the user, with the reason"
    assert door.accounts()[door.page(one)]["state"] == "made" and door.accounts()[door.page(one)]["login"] == "ab", "the book knows which account works"
    assert "\"signin\": true" in door.filler(dict(one, door_kind="signin"), his), "and the crew can sign in to its own account later"
    # Signing the Skull Knight's browser in: only the account for the job at hand is handed over, and it is taken back afterwards.
    assert door.signin(one) and own["password"] in door.SIGNIN.read_text() and '"host": "careers.bowdoin.edu"' in door.SIGNIN.read_text(), "the job's own account is set"
    door.account(two, his); door.mark(two, state="made")
    assert door.signin(two) and '"host": "wd5.myworkdaysite.com", "path": "/recruiting/citi/"' in door.SIGNIN.read_text(), "Workday's second address counts as the same site"
    door.mark(two, state="new")
    assert oct(door.SIGNIN.stat().st_mode)[-3:] == "600" and not door.signin(two) and not door.signin(), "nothing for an unfinished account"
    assert own["password"] not in door.SIGNIN.read_text() and "const a = null" in door.SIGNIN.read_text(), "and it is taken back"
    # An emailed confirmation link is opened only on the account's own site, once, and its waiting job goes back in line.
    three = dict(j, employer="Xcel Energy", door="https://xcel.wd1.myworkdayjobs.com/x", door_auto=2)
    door.account(three, his); door.mark(three, state="sent")
    links = ["https://evil.example/External/activate/abc", "http://xcel.wd1.myworkdayjobs.com/External/activate/abc", "https://xcel.wd1.myworkdayjobs.com/External/activate/abc/?redirect=x"]
    seen.clear(); at.clear()
    assert door.auto([three], lambda env: fake, {"DISPLAY": ":0", "XAUTHORITY": ""}, seen.append, his, pause=lambda t: None, mail=lambda: links) == 1, "confirmed"
    assert at == [links[2]] and seen == [three] and door.accounts()[door.page(three)]["confirmed"], "only the link on the account's own secure site"
    assert door.auto([three], lambda env: fake, {"DISPLAY": ":0", "XAUTHORITY": ""}, seen.append, his, mail=lambda: links) == 0 and len(at) == 1, "and never twice"
    # Bitwarden: a look at the room asks the Mac once; after the copy nothing is owed.
    assert door.owed() == 2 and not door.wanted("m3"), "nothing is asked before the user looks"
    door.visit("m3"); door.visit("m3")
    assert not door.wanted("fedora") and door.wanted("m3") and not door.wanted("m3"), "one visit, one prompt, on the device he is at"
    door.visit("m3")
    assert not door.wanted("m3"), "not again within half an hour"
    door.saved(list(door.accounts())); door.ASKED.unlink()
    assert door.owed() == 0 and (door.visit("m3") or not door.wanted("m3")), "nothing owed after the copy"
    two["door_auto"] = 2
    assert door.auto([two], lambda env: fake, {"DISPLAY": ":0", "XAUTHORITY": ""}, seen.append, his) == 0 and not door.ROOM.exists(), "two tries at most, and it cleans up"


def fair_pay():
    """A find that waits on the user earns its application points once: when it is ready, not again when it goes out."""
    board, day = hunt.leaderboard, dt.date.today().isoformat()
    with contextlib.redirect_stdout(io.StringIO()):
        for n in "12":
            board.add("Puck", f"Fair {n}", "Editor", f"https://fair.example/{n}", 8, 8, True)
    finds = board.load()                                     # an old find without dates must not stop a round
    finds.append({"date": day, "scout": "Puck", "employer": "Old", "title": "Editor", "url": "https://old.example", "score": 8, "stage": "found"})
    board.save(finds)
    assert board.ready("https://old.example", day) and board.points(board.load()[-1]) == 8, "a find without dates counts too"
    row = lambda: next(r for r in board.race() if r["scout"] == "Puck")
    before = row()["points"]
    s = {"jobs": [{"url": "https://fair.example/1", "result": "blocked", "at": day}, {"url": "https://nobody.example", "result": "blocked", "at": day}]}
    hunt.credit_ready(s)
    hunt.credit_ready(s)
    assert row()["points"] == before + 5 and row()["ready"] == 1 and not board.ready("https://fair.example/1", day), "paid once when ready"
    with contextlib.redirect_stdout(io.StringIO()):
        for n in "12":
            board.outcome(f"https://fair.example/{n}", "applied")
    assert row()["points"] == before + 10 and row()["ready"] == 0, "a job that waited and one that didn't end up equal"
    finds = [board.points(f) for f in board.load() if f["employer"].startswith("Fair")]
    assert finds == [8, 8], "and equal in the career total"


def page(s):
    """The status page can build its data, trouble included."""
    hunt.save(s)
    d = status.data()
    json.dumps(d)
    assert "trouble" in d and "leads" in d and "hold" in d, "the page's data is missing parts"
    for name in ("index.html", "door.html"):                 # every file a built page asks for came along with it
        asks = re.findall(r'(?:src|href)="/(assets/[^"]+)"', (status.SITE / name).read_text())
        assert asks and all((status.SITE / f).exists() for f in asks), f"site/{name} is missing a file. Build it again."


def run_button():
    """"Run now" starts one round and never a second, and only a round the user asked for uses the AI at night."""
    calls, keep = [], (status.running, status.subprocess.run, hunt.CFG["ai_hours"])
    parts = ("refresh_page", "meter", "watch", "credit_ready", "take_answers", "records", "prepare", "patrol", "find_doors", "make_accounts", "deal", "due", "tune", "apply")
    real = {n: getattr(hunt, n) for n in parts}
    try:
        status.subprocess.run = lambda cmd, **more: calls.append(cmd) or type("Done", (), {"returncode": 0})
        status.running = lambda: True
        assert not status.run_now() and not calls, "a second round must not start while one is going"
        status.running = lambda: False
        assert status.run_now() and calls[0][-1] == "now", "the button must start a round"
        did = []
        for n in parts:                                      # each step only writes down that it was reached
            setattr(hunt, n, lambda *a, n=n, **more: did.append((n, more)) and None)
        (hunt.WORK / "rules.md").touch()
        hunt.CFG["ai_hours"] = [0, 0]                        # always bedtime
        hunt.command({}, "tick")
        assert "deal" not in [n for n, _ in did], "the hourly round must leave the AI alone at night"
        hunt.command({}, "now")
        assert "deal" in [n for n, _ in did] and ("tune", {"force": False}) in did, "a round the user asked for runs at night, without a paid tune-up each time"
    finally:
        status.running, status.subprocess.run, hunt.CFG["ai_hours"] = keep
        for n, f in real.items():
            setattr(hunt, n, f)


try:
    files()
    filter_rules()
    learning()
    screening()
    linkedin()
    boards()
    more_boards()
    new_kinds()
    prep_sheets()
    pay_first()
    screened()
    answers_kept()
    pacing()
    plan_meter()
    antigravity_engine()
    sliders()
    fairness()
    state = scouting()
    applying(state)
    on_hold(state)
    fair_numbers()
    lookup_backup()
    isidro_turf()
    easy_does_it(state)
    answers(state)
    lookout()
    doors(state)
    fair_pay()
    page(state)
    run_button()
    print("self-test passed")
finally:
    shutil.rmtree(ROOM, ignore_errors=True)
