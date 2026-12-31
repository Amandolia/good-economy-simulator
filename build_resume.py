#!/usr/bin/env python3
"""Build a one-page tailored resume PDF from an approved fact bank plus a short per-role spec.

    python3 build_resume.py --facts private/facts.json --role private/roles/acme-1234.json --out out/

The fact bank holds every approved bullet once, each with an id. A role spec only picks a headline,
summary, job order and bullet ids, so tailoring can never invent or drift from approved wording.
Rendering uses headless Chrome/Chromium (print-to-PDF). Standard library only.

Fact bank (JSON):
{
  "name": "...", "location": "...", "phone": "...", "email": "...",
  "links": [["Label", "https://..."]],
  "jobs": {"acme": {"employer": "...", "title": "...", "dates": "...", "note": "...",
                    "bullets": {"crew": "Briefed ...", "edit": "Edited ..."}}},
  "skills": {"default": "..."},
  "education": ["...", "..."]
}
Role spec (JSON):
{
  "file_name": "Name - Employer 123 - Resume 2026-01-01 v1",
  "headline": "...", "summary": "...",
  "jobs": [["acme", ["crew", "edit"]], ["other", ["..."]]],
  "skills": "default",          # key into facts.skills, or literal text
  "cover_letter": ["para 1", "para 2"],  # optional; renders a second PDF
  "requirements": [{"need": "5+ years of video", "must": true, "proof": "About six years of professional video"},
                   {"need": "FAA Part 107", "must": false, "proof": ""}]
                                # what the posting asks for, and the exact words on the resume that answer it
}

Why "requirements": hiring systems such as Ashby and Greenhouse check a resume against the employer's list, one
item at a time, and show the recruiter which are met. `screener` does the same first. Each proof must really be on the
finished page, and a real gap is listed as a gap, never papered over.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

CSS = """
@page { size: Letter; margin: 0.45in 0.55in; }
body { font-family: 'Liberation Sans', Arial, sans-serif; font-size: 9.6pt; line-height: 1.28; color: #111; margin: 0; }
h1 { font-size: 19pt; margin: 0 0 1pt 0; }
.headline { font-size: 10.5pt; font-weight: bold; color: #333; margin-bottom: 2pt; }
.contact, .links { font-size: 9.4pt; margin-bottom: 1pt; }
a { color: #0b4f9c; text-decoration: none; }
.summary { margin: 6pt 0 4pt 0; }
h2 { font-size: 10.2pt; letter-spacing: .06em; border-bottom: 1px solid #999; margin: 8pt 0 3pt 0; padding-bottom: 1pt; }
.job { margin-top: 5pt; }
.jobhead { display: flex; justify-content: space-between; font-weight: bold; }
.note { font-style: italic; color: #333; }
ul { margin: 1pt 0 0 0; padding-left: 14pt; }
li { margin: 1pt 0; }
p.sec { margin: 1pt 0 0 0; }
.letter p { margin: 0 0 9pt 0; font-size: 10.5pt; line-height: 1.4; }
"""
e = html.escape
# Stock phrases that make a resume or letter read like a template (the idea is from ApplyPilot's checker).
STOCK = re.compile(r"\b(passionate|spearhead\w*|orchestrated|championed|robust|cutting-edge|state-of-the-art|best-in-class|proven track record|team player|"
                   r"self-starter|synergy|holistic|seamless\w*|detail-oriented|highly motivated|thrives? in|excels? at|adept at|well-versed|i am confident|"
                   r"i am excited|resonat\w+|align(?:s|ed)? with|furthermore|moreover|leverag\w+|utiliz\w+)\b", re.I)


def t(text):
    """Text for the page, with hyphenated words kept whole.

    A line break after a hyphen makes hiring systems read "story-first" as "storyfirst", so a search misses it.
    """
    return re.sub(r"\w+(?:-\w+)+", lambda m: f'<span style="white-space:nowrap">{m[0]}</span>', e(text))


def check(pdf, wanted):
    """Read the PDF back the way a hiring system does: plain text, top to bottom. Stops if anything is lost or out of order."""
    if not shutil.which("pdftotext"):
        return print("Not checked: pdftotext is missing on this computer.")
    raw = subprocess.run(["pdftotext", str(pdf), "-"], capture_output=True, text=True, check=True).stdout
    flat = lambda x: re.sub(r"\W+", " ", x).strip().lower()
    text, at, pages = flat(raw), 0, raw.count("\f")
    if pages != 1:
        sys.exit(f"{pdf.name} is {pages} pages. It must be one: use fewer bullets or a shorter summary.")
    for part in wanted:
        spot = text.find(flat(part), at)
        if spot < 0:
            sys.exit(f"{pdf.name}: a hiring system would not read this part in order: {part[:80]!r}")
        at = spot + len(flat(part))
    stock = sorted({m[0].lower() for m in STOCK.finditer(raw)})
    print("Reads cleanly, one page." + (f" Stock phrases to reword: {', '.join(stock)}" if stock else ""))


def screener(pdf, needs):
    """Go down the employer's list the way a screening system does, and say what the resume answers.

    Stops if a proof isn't on the page word for word: that is a claim the employer would never see.
    """
    if not needs:
        return print("Not screened: the spec has no \"requirements\". List what the posting asks for, with the words that answer each.")
    if not shutil.which("pdftotext"):
        return print("Not screened: pdftotext is missing on this computer.")
    flat = lambda x: f" {re.sub(r'[^a-z0-9+]+', ' ', x.lower()).strip()} "
    page = flat(subprocess.run(["pdftotext", str(pdf), "-"], capture_output=True, text=True, check=True).stdout)
    lost = [n["need"] for n in needs if n.get("proof", "").strip() and flat(n["proof"]) not in page]
    if lost:
        sys.exit(f"{pdf.name}: the proof given for these is not on the resume word for word: {'; '.join(lost)}")
    met = [n for n in needs if n.get("proof", "").strip()]
    must = [n for n in needs if n.get("must")]
    print(f"Screener: {len(met)} of {len(needs)} requirements answered, {sum(n in met for n in must)} of {len(must)} must-haves.")
    for n in needs:
        if n not in met:
            print(f"  Not answered{' (must-have)' if n.get('must') else ''}: {n['need']}")


def header(f, headline):
    """Name, headline, contact line and links, shared by both documents."""
    links = " · ".join(f'<a href="{u}">{e(t)}</a>' for t, u in f.get("links", []))
    return (f'<h1>{e(f["name"])}</h1><div class="headline">{e(headline)}</div>'
            f'<div class="contact">{e(f["location"])} · {e(f["phone"])} · <a href="mailto:{f["email"]}">{e(f["email"])}</a></div>'
            f'<div class="links">{links}</div>')


def resume_html(f, r):
    """Resume page; stops if a bullet id is not in the approved bank."""
    jobs = []
    for job_key, bullet_ids in r["jobs"]:
        j = f["jobs"][job_key]
        missing = [b for b in bullet_ids if b not in j["bullets"]]
        if missing:
            sys.exit(f"Unknown bullet id(s) for {job_key}: {missing}. Add approved wording to the fact bank first.")
        note = f'<div class="note">{e(j["note"])}</div>' if j.get("note") else ""
        lis = "".join(f"<li>{t(j['bullets'][b])}</li>" for b in bullet_ids)
        jobs.append(f'<div class="job"><div class="jobhead"><span>{e(j["employer"])} | {e(j["title"])}</span>'
                    f'<span>{e(j["dates"])}</span></div>{note}<ul>{lis}</ul></div>')
    skills = f.get("skills", {}).get(r.get("skills", "default"), r.get("skills", ""))
    edu = "".join(f'<p class="sec">{e(x)}</p>' for x in f["education"])
    return (f'<!doctype html><html><head><meta charset="utf-8"><title>{e(r["file_name"])}</title><style>{CSS}</style></head><body>'
            f'{header(f, r["headline"])}<div class="summary">{t(r["summary"])}</div>'
            f'<h2>EXPERIENCE</h2>{"".join(jobs)}<h2>SKILLS</h2><p class="sec">{t(skills)}</p>'
            f'<h2>EDUCATION</h2>{edu}</body></html>')


def letter_html(f, r):
    """Cover letter page."""
    ps = "".join(f"<p>{t(p)}</p>" for p in r["cover_letter"])
    return (f'<!doctype html><html><head><meta charset="utf-8"><title>{e(r["file_name"])} - Cover Letter</title><style>{CSS}</style></head>'
            f'<body>{header(f, r["headline"])}<div class="letter" style="margin-top:18pt">{ps}</div></body></html>')


def chrome(folders) -> list:
    """Return the command that starts a Chrome-type browser on this computer (Linux or Mac).

    folders: places the browser must read and write; the Flatpak sandbox blocks them otherwise.
    Brave is left out on purpose: its PDF printing hangs on Fedora (tested December 23, 2026).
    """
    for c in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        if shutil.which(c):
            return [c]
    # Fedora has Chrome as a Flatpak, which is not on PATH.
    if shutil.which("flatpak") and not subprocess.run(
            ["flatpak", "info", "com.google.Chrome"], capture_output=True).returncode:
        return ["flatpak", "run", *(f"--filesystem={d}" for d in folders), "com.google.Chrome"]
    # Mac browsers live inside app bundles, so they are never on PATH either.
    for c in ("Google Chrome", "Chromium"):
        p = Path(f"/Applications/{c}.app/Contents/MacOS/{c}")
        if p.exists():
            return [str(p)]
    sys.exit("Need Chrome or Chromium for PDF rendering.")


def render(doc: str, pdf: Path):
    """Print one HTML document to PDF and report its size and checksum."""
    h = pdf.with_suffix(".html")
    h.write_text(doc, encoding="utf-8")
    pdf.unlink(missing_ok=True)  # so an old copy can never pass for a new one
    # A throwaway profile: without it, an already open browser swallows the command and no PDF appears.
    # It sits next to the PDF so the Flatpak sandbox needs only one folder opened.
    out = pdf.resolve().parent
    with tempfile.TemporaryDirectory(dir=out, ignore_cleanup_errors=True) as profile:
        subprocess.run([*chrome([out]), f"--user-data-dir={profile}", "--headless=new", "--disable-gpu",
                        "--no-first-run", "--password-store=basic", "--no-pdf-header-footer",
                        f"--print-to-pdf={pdf.resolve()}", h.resolve().as_uri()],
                       check=True, capture_output=True, timeout=60)
    digest = hashlib.sha256(pdf.read_bytes()).hexdigest()
    print(f"{pdf}  {pdf.stat().st_size} bytes  sha256 {digest}")


def main():
    """Read the fact bank and role spec, then write the PDFs."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--facts", required=True)
    ap.add_argument("--role", required=True)
    ap.add_argument("--out", default="out")
    a = ap.parse_args()
    f = json.loads(Path(a.facts).read_text())
    r = json.loads(Path(a.role).read_text())
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    resume = out / f"{r['file_name']}.pdf"
    render(resume_html(f, r), resume)
    jobs = [x for k, ids in r["jobs"] for x in (f["jobs"][k]["employer"], *(f["jobs"][k]["bullets"][b] for b in ids))]
    check(resume, [f["name"], r["headline"], f["phone"], f["email"], r["summary"], "EXPERIENCE", *jobs, "SKILLS", "EDUCATION", *f["education"]])
    screener(resume, r.get("requirements"))
    if r.get("cover_letter"):
        render(letter_html(f, r), out / f"{r['file_name'].replace('Resume', 'Cover Letter')}.pdf")
        check(out / f"{r['file_name'].replace('Resume', 'Cover Letter')}.pdf", r["cover_letter"])
    print("Next: open each PDF, check it is one page, and check every link before using it.")


if __name__ == "__main__":
    main()
