#!/usr/bin/env python3
"""Read job-related email for the autopilot. Read-only: it cannot send, delete, move or mark mail.

    python3 job_mail.py alerts [--days 7]          job alerts (LinkedIn, Indeed, ...) with their links
    python3 job_mail.py replies [--days 14]        receipts and employer replies
    python3 job_mail.py employer "Acme" [--days 90]  anything about one employer (applied already?)
    python3 job_mail.py check                      is the connection healthy? opens no mail

How it works: Drew's Google accounts are already connected in Fedora's Settings > Online
Accounts. That service renews its own access, so there is no sign-in to expire here. This asks
it for a short-lived pass, opens Gmail with it, and prints matching messages.

Why there is no free search: the autopilot reads web pages written by strangers. If one ever
tricked it, it still could not go looking through Drew's private mail. Python standard library
plus `gdbus`, which comes with GNOME.
"""
import argparse
import email
import email.policy
import html
import imaplib
import re
import subprocess
import sys

BUS = "org.gnome.OnlineAccounts"
ALERTS = ("from:(linkedin.com OR indeed.com OR glassdoor.com OR ziprecruiter.com OR hiring.cafe OR "
          "hiringcafe.com OR simplify.jobs OR builtin.com OR wellfound.com OR staffmeup.com OR "
          "productionhub.com OR mandy.com OR entertainmentcareers.net) "
          "(job OR jobs OR hiring OR role)")
REPLIES = ("{from:greenhouse from:greenhouse-mail.io from:lever.co from:ashbyhq.com from:myworkday.com "
           "from:icims.com from:smartrecruiters.com from:workable from:rippling.com from:bamboohr.com "
           "from:jobvite.com from:paylocity.com from:ultipro.com "
           "\"thank you for applying\" \"your application\" subject:interview} -in:sent")
# Answers to requests to take Drew's details off a site (Irvine). hunt.py reads them with fixed rules; no AI sees them.
PRIVACY = ("{from:truepeoplesearch.com from:usphonebook.com from:mylife.com from:flickr.com from:whitepages.com from:spokeo.com "
           "subject:\"removal request\" subject:\"privacy request\" subject:\"opt out\" subject:\"results about you\"} -in:sent")
# The "confirm your new account" email Workday sends. Only its link is used, by plain code in door.py; no AI reads it.
VERIFY = 'from:otp.workday.com subject:"Verify your candidate account"'
CODES = re.compile(r"(?i)(security|verification|one.time|sign.?in|login) (code|passcode|link)|reset your password")


def gdbus(path, method, *args):
    """Call the desktop's account service and return its raw answer."""
    return subprocess.run(["gdbus", "call", "--session", "--dest", BUS, "--object-path", path,
                           "--method", method, *args], capture_output=True, text=True, timeout=30, check=True).stdout


def accounts():
    """List (object path, address) for each connected Google account with mail turned on."""
    raw = gdbus("/org/gnome/OnlineAccounts", "org.freedesktop.DBus.ObjectManager.GetManagedObjects")
    out = []
    for path in sorted(set(re.findall(r"/org/gnome/OnlineAccounts/Accounts/\w+", raw))):
        def prop(iface, name):
            """Read one setting of this account, or '' if it has none."""
            try:
                got = gdbus(path, "org.freedesktop.DBus.Properties.Get", f"{BUS}.{iface}", name)
            except subprocess.CalledProcessError:
                return ""
            return (re.search(r"'([^']*)'", got) or [None, ""])[1]
        if prop("Account", "ProviderType") == "google" and prop("Mail", "ImapUserName"):
            out.append((path, prop("Mail", "ImapUserName")))
    return out


def open_mail(path, address):
    """Open one account's All Mail folder in read-only mode."""
    gdbus(path, f"{BUS}.Account.EnsureCredentials")
    token = re.search(r"'([^']+)'", gdbus(path, f"{BUS}.OAuth2Based.GetAccessToken"))[1]
    box = imaplib.IMAP4_SSL("imap.gmail.com", timeout=30)
    box.authenticate("XOAUTH2", lambda _: f"user={address}\1auth=Bearer {token}\1\1".encode())
    box.select('"[Gmail]/All Mail"', readonly=True)      # readonly: Gmail refuses any change
    return box


def body(msg, links):
    """Plain text of a message; with links=True, the web addresses in it are kept."""
    part = msg.get_body(preferencelist=("html", "plain") if links else ("plain", "html"))
    text = part.get_content() if part else ""
    if part and part.get_content_type() == "text/html":
        text = re.sub(r"(?is)<(style|script|head).*?</\1>", " ", text)
        if links:
            text = re.sub(r'(?is)<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', r"\2 <\1> ", text)
        text = html.unescape(re.sub(r"(?s)<(?!https?:)[^>]+>", " ", text))
    # Tracking codes after "?" are long and useless, so links are cut there.
    return re.sub(r"\s+", " ", re.sub(r"(https?://[^\s>?]+)\?[^\s>]*", r"\1", text)).strip()


def unseen(kind, days, seen):
    """Messages of one kind ('alerts', 'replies' or 'privacy') that are not in `seen`, for hunt.py.

    Returns a list of (message id, one-line header, text). An account that can't be opened is
    reported as an error line instead of stopping the rest.
    """
    query, limit = {"alerts": (ALERTS, 5000), "privacy": (PRIVACY, 2000)}.get(kind, (REPLIES, 1500))
    out, problems, had = [], [], set(seen)
    for path, address in accounts():
        try:
            box = open_mail(path, address)
        except (subprocess.CalledProcessError, imaplib.IMAP4.error, OSError) as err:
            problems.append(f"{address}: {type(err).__name__}")
            continue
        for msg in fetch(box, f"{query} newer_than:{days}d"):
            mid = str(msg["Message-ID"] or f"{msg['Date']}{msg['Subject']}").strip()
            if mid in had:
                continue
            had.add(mid)                                 # both accounts often hold the same email
            out.append((mid, f"{msg['Date']} | {msg['From']} | {msg['Subject']}",
                        body(msg, links=kind == "alerts")[:limit]))
        box.logout()
    return out, problems


def verify_links(days=2):
    """The confirmation links from Workday's "Verify your candidate account" emails, newest first.

    Why here and whole: `body` cuts links at "?", which is right for showing mail to an AI but breaks these. door.py
    opens one only on the site of an account the crew itself made. A mailbox that can't be opened is skipped.
    """
    out = []
    for path, address in accounts():
        try:
            box = open_mail(path, address)
        except (subprocess.CalledProcessError, imaplib.IMAP4.error, OSError):
            continue
        for msg in fetch(box, f"{VERIFY} newer_than:{days}d"):
            part = msg.get_body(preferencelist=("html", "plain"))
            out += re.findall(r"""https://[\w.-]+\.myworkdayjobs\.com/[^\s"'<>]*?/activate/[^\s"'<>]+""", html.unescape(part.get_content() if part else ""))
        box.logout()
    return list(dict.fromkeys(out))                      # both mailboxes often hold the same email


def fetch(box, query):
    """Run one Gmail search and yield its newest 60 messages, leaving them unread."""
    quoted = '"' + query.replace("\\", "\\\\").replace('"', '\\"') + '"'
    ids = box.uid("SEARCH", "X-GM-RAW", quoted)[1][0].split()
    for uid in reversed(ids[-60:]):
        raw = box.uid("FETCH", uid, "(BODY.PEEK[])")[1][0][1]     # PEEK: stays unread
        msg = email.message_from_bytes(raw, policy=email.policy.default)
        if not CODES.search(str(msg["Subject"])):                 # sign-in codes are never shown to an AI
            yield msg


def main():
    """Pick the fixed search for the chosen command and print what it finds."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["alerts", "replies", "employer", "check"])
    ap.add_argument("name", nargs="?", default="")
    ap.add_argument("--days", type=int, default=0)
    a = ap.parse_args()
    found = accounts()
    if not found:
        sys.exit("No Google account with mail is connected in Settings > Online Accounts.")
    if a.what == "check":
        for path, address in found:
            try:
                gdbus(path, f"{BUS}.Account.EnsureCredentials")
                print(address, "OK")
            except subprocess.CalledProcessError as err:
                print(address, "NEEDS SIGN-IN:", err.stderr.strip()[-160:])
        return
    if a.what == "employer":
        # Letters, digits and spaces only, so a name can't smuggle in search operators.
        name = " ".join(re.sub(r"[^\w\s&'-]", " ", a.name).split())
        if len(name) < 3:
            sys.exit("Give the employer's name.")
        query = f'"{name}" (application OR applying OR applied OR interview OR position OR role) newer_than:{min(a.days or 90, 180)}d'
    else:
        query = f"{ALERTS if a.what == 'alerts' else REPLIES} newer_than:{min(a.days or (7 if a.what == 'alerts' else 14), 60)}d"
    limit = 6000 if a.what == "alerts" else 1500
    for path, address in found:
        try:
            box = open_mail(path, address)
        except (subprocess.CalledProcessError, imaplib.IMAP4.error, OSError) as err:
            print(f"## {address}: could not open ({type(err).__name__})")
            continue
        print(f"## {address}, newest first")
        for msg in fetch(box, query):
            print(f"\n--- {msg['Date']} | {msg['From']} | {msg['Subject']}")
            print(body(msg, links=a.what == "alerts")[:limit])
        box.logout()


if __name__ == "__main__":
    main()
