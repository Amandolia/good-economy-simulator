# job-leads: the no-AI half of the job search

`job_leads.py` holds the readers that the [job autopilot](../../automations/job-autopilot/README.md) uses every hour. Run on its own, by hand, it downloads postings from free public job feeds, drops the obvious no's, and writes a short list to `automations/job-leads/inbox.md`. The `job-search` skill then scores only that list, so AI usage goes to judging real candidates instead of browsing.

| File | What it is |
|---|---|
| `criteria.json` | The numbers and word lists: pay floors, titles, places, employers to watch. The script and the skill both read it, so change things here only. |
| `companies.txt` | Companies to research, one `Name\|website.com` per line. |
| `find_feeds.py` | Works out how to read a company's jobs from its website. |
| `found_feeds.json` | What it has found so far. |
| `job_leads.py` | The script. Python standard library only; nothing to install. |
| `../systemd/job-leads.service` / `.timer` | Ran it daily at 07:15. Off since 2026-12-24 (the user): the job autopilot's hourly rounds read the same sites, so this was a second full pass every day. |
| `../../automations/job-leads/inbox.md` | Output: up to 40 leads, best first. Rewritten each run. |
| `../../automations/job-leads/reviewed.txt` | Written by the skill: `date id score` for every lead it scored, so nothing is scored twice. |

## What gets dropped, in order

0. **Blocked employers** (`blocked_employers`, e.g. Wellstar) never get through. An entry starting with `=` must be the whole name: `=encore` leaves Encore Electric alone. **Big pay only** (`big_pay_only`, e.g. WSVN) get through when the posting shows at least that much.
0b. **Short contracts**: contract, freelance and temporary work with no sign of 6 months or more.
1. **Title** is not in a lane's `title_any` list, or hits its `title_none` list (senior, manager, intern, ...).
2. **Location** is outside the US.
3. **Pay**: the top of the published range is under the lane floor. For a job that needs a move (anywhere that is not near Hometown or US-remote) the floor is that city's own number in `city_areas` (the user's eight approved areas), or `relocation_floor` anywhere else. Unpublished pay is kept and flagged `pay?`, except for moves outside `city_areas`.
4. **Years**: the posting asks for at least `drop_if_years_required_at_least` years.
5. **Duplicates**, anything already in `reviewed.txt`, and postings published (or, with no date, first seen) more than `max_age_days` ago.

The first line of the inbox shows how many were dropped for each reason. If a rule looks too strict, that count is where it shows.

## Install on Fedora (once)

```bash
cd ~/Documents/ai-stack && git pull --ff-only
```

```bash
python3 tools/job-leads/job_leads.py --dry-run
```

```bash
cp tools/systemd/job-leads.service tools/systemd/job-leads.timer ~/.config/systemd/user/
```

```bash
systemctl --user daemon-reload
```

```bash
systemctl --user start job-leads.service && journalctl --user -u job-leads.service -n 5 --no-pager
```

The last command should end with a line like `ok: 37 leads, 1279 fetched, 0 feeds down`. The daily timer is off on purpose (see Files above), so don't enable it without asking the user. If it is ever on, check the schedule with `systemctl --user list-timers job-leads.timer`. Turn it off with `systemctl --user disable --now job-leads.timer`.

## Add an employer

Easiest: add a line `Name|website.com` to `companies.txt`. The autopilot researches six companies an hour with `find_feeds.py`: it opens the company's site, follows the careers link, recognizes the hiring system (in a real browser if the page needs one), and only keeps a route after reading real jobs through it. Employers the scouts find jobs at join the list by themselves. `found_feeds.json` holds the routes found so far; later finds are kept in the autopilot's own state.

A company whose own site refuses robots can be listed by its hiring system instead, as in `Emory University|staff-emory.icims.com`. Those are tried every day until they answer. Teams that post on TeamWork Online carry `"via"` in `found_feeds.json`, because Rickert already searches that whole board.

**When a site's address can't be found.** The VPN's name server gets no answer for some companies (Cox Enterprises). `second_lookup` in `job_leads.py` then asks Cloudflare's public one. No network setting is changed.

**Public boards.** Many employers that refuse robots still send their openings to a board that allows them. Each is read once a day, under these kinds in `small_boards`:

| Kind | Board | Reaches |
|---|---|---|
| `nlx` | National Labor Exchange (usnlx.com): one search of the whole country, one for each state the user would work in | Delta, SAIC, KPMG, Meta, Walmart, Goldman Sachs, UCHealth, BayCare, US Chamber, Yancey Bros, Publicis (Moxie), and thousands more. Also American Heart, NYU and some of Chick-fil-A while iCIMS is down |
| `college` | Inside Higher Ed and the Chronicle | Part of George Washington's and FIU's jobs, and most colleges |
| `builtin` | Built In, one employer's page | The Atlantic |
| `journalism` | JournalismJobs | WETA, public TV, newspapers |

An employer reached this way carries the board's name as `"via"`. Proven on 2026-12-24 by finding its postings there.

By hand instead:

Open its careers page and look at the address of any job:

- `job-boards.greenhouse.io/NAME/...` or `boards.greenhouse.io/NAME/...`: add `NAME` to `greenhouse`.
- `jobs.lever.co/NAME/...`: add to `lever`.
- `jobs.ashbyhq.com/NAME/...`: add to `ashby`.
- `SOMETHING.wdN.myworkdayjobs.com/SITE/...`: add a `workday` entry (host, tenant = first word of the host, site).

- `jobs.smartrecruiters.com/NAME/...`: add to `smartrecruiters`.
- `SOMETHING.oraclecloud.com/.../sites/SITE/...`: add an `oracle` entry (host without `.oraclecloud.com`, site, name).
- University sites with `/postings/123` (PeopleAdmin): add a `news_feeds` entry with kind `atom` and the campus city as `place`. SuccessFactors sites (`/job/City-Title/123/`): kind `rss`.
- `apply.workable.com/NAME`, `ats.rippling.com/NAME`, `NAME.bamboohr.com`: add a `small_boards` entry.

- Anything else big: try `https://CAREERS-SITE/sitemap.xml`. If it lists job addresses with the title in them, add a `sitemaps` entry (name, url). The script opens only postings whose title fits, up to 40 a run, every four hours.

If a Workday site name is unclear, `https://HOST/robots.txt` lists the real ones. Amazon, Fox and TeamWork Online (pro sports) have their own readers and only take search words. TeamWork Online refuses fast visitors, so it is read one page at a time, every four hours.

Run `--dry-run` afterwards. A wrong name shows up as `feed failed: ...` and does no harm.

## Optional: search every employer near home (Adzuna, free)

The feeds above only cover employers on the list. Adzuna searches all employers by distance from Hometown. Create a free key at developer.adzuna.com, then save it outside Git:

```bash
mkdir -p ~/.config/job-leads && nano ~/.config/job-leads/keys.json
```

Contents: `{"adzuna_app_id": "...", "adzuna_app_key": "..."}`, then `chmod 600 ~/.config/job-leads/keys.json`. The script uses it automatically on the next run. This part was written from Adzuna's documentation and has not been run with a real key yet (2026-11-30).

## Limits

- No free feed: LinkedIn, Indeed and Simplify. Job-alert emails and the scouts' web searches cover those.
- Some companies turn robots away or offer no open list (Paycom allows single postings but not its list; Dayforce, SAIC, UCHealth, KPMG and Yancey Bros refuse; George Washington and FIU say no in robots.txt). They have `"feed": null` in `found_feeds.json`, and the searching scouts look for them by name. Employers whose own page is the whole list (WSVN, 49ers, Fontainebleau) are in `OWN_PAGES` in `job_leads.py`: an address, a place and a pattern. Employers whose list shows only job numbers (Uber, University of Colorado) are in `NUMBERED`: the newest 40 postings are opened every four hours, because new jobs get the highest numbers. Mercedes-Benz and Apple have a reader each. Eckerd College uses ExactHire (kind `exacthire`: subdomain and site number). Kind `ucal` is the University of California's shared list: Berkeley, Davis, Merced and others. Lockheed Martin uses Eightfold's newer system (kind `pcsx`). Georgia Public Broadcasting posts on the state's Workday board.
- iCIMS (Emory, Piedmont, Northside, Chick-fil-A and others) took all its products offline on 2026-12-17 over a security incident. Those companies stay listed and are tried daily. AARP, PetSmart and Rollins run on its sister product Jibe (kind `jibe`, found through their web address `NAME.jibeapply.com`), so they wait for the same thing; that reader is untested until the sites are back. The Carter Center hires through Emory's board.
- Remote postings limited to certain states are not detected here; the skill checks that when it scores.
- Pay and years are read with simple pattern matching, so the script only drops on clear numbers and flags the rest.
