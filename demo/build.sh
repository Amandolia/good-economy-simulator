#!/usr/bin/env bash
# Builds the public demo of the status page: the same page, running on made-up data with no server behind it.
#
#   ./build.sh /some/empty/output/folder
#
# Steps: 1. copy web/ to a throwaway folder   2. swap the few private links and place names in that copy
#        3. build it with relative paths      4. add the made-up data (data.json) and the stand-in server (demo.js)
#        (the note in the corner folds down to the one word "Demo" after 8 seconds, so it stops covering window buttons)
#        5. refuse to finish if a private word is found anywhere in the result.
# The real page and the live site/ folder are never touched. data.json here is already made up; it is not a real snapshot.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; job="$(dirname "$here")"; out="${1:?give an output folder}"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
# The output folder is emptied first, so it must be new, empty, or an earlier demo build: never some other folder.
if [ -n "$(ls -A "$out" 2>/dev/null)" ] && [ ! -f "$out/demo.js" ]; then echo "demo: $out has other files in it; give an empty folder" >&2; exit 1; fi
# Without the build tools npx would try to download them, and its question would be hidden. Say what to do instead.
[ -d "$job/web/node_modules" ] || { echo "demo: run 'npm ci' in $job/web first" >&2; exit 1; }
rsync -a --exclude node_modules "$job/web/" "$work/web/"
ln -s "$job/web/node_modules" "$work/web/node_modules"
cd "$work/web"
# 2. Private links and places. Each swap must hit, so a renamed source line fails loudly here instead of leaking.
# (perl, not sed: the Mac's sed and the Fedora PC's take different options, and perl is the same on both.)
swap() { grep -qE "$2" "$1" || { echo "demo: nothing to swap in $1 for $2" >&2; exit 1; }; perl -pi -e "s#$2#$3#g" "$1"; }
swap src/components/palette.tsx "https://ticktick\.com/[^']*" "https://example.com/"
swap src/components/palette.tsx "https://app\.notion\.com/[^']*" "https://example.com/"
swap src/views/watch.tsx "https://app\.notion\.com/[^\"']*" "https://example.com/"
swap src/lib/names.ts "Scout: Atlanta and remote" "Scout: home town and remote"
# Search's "Open the sign-up room" would walk the visitor off the demo page, so the demo's search does not offer it.
swap src/components/palette.tsx "\['Open the sign-up room', '/door', DoorOpen\], " ""
# 3. Build. --base=./ makes every file load from beside the page, wherever it is hosted.
OUT="$work/site" npx --no-install vite build --base=./ >/dev/null
# 4. Assemble, in the throwaway folder: nothing reaches the output folder until the leak check has passed.
final="$out"; out="$work/out"; mkdir -p "$out"
cp -r "$work/site/assets" "$out/assets"; rm -f "$out"/assets/door-*.js
cp "$here/data.json" "$here/demo.js" "$job/icon.svg" "$out/"
# The money helper: the name goes, and so does the home town's name (its row in the city table stays, as "Hometown").
perl -pe "s/\bDrew's\b/the user's/g; s/\bDrew\b/the user/g; s/Woodstock/Hometown/g; s/woodstock/hometown/g" "$job/purse.js" > "$out/purse.js"
python3 - "$work/site/index.html" "$out/index.html" <<'PY'
import re, sys
s = open(sys.argv[1]).read()
def must(a, b):
    global s
    assert a in s, a
    s = s.replace(a, b)
must('content="width=device-width, initial-scale=1, viewport-fit=cover"', 'content="width=device-width, initial-scale=1"')
must('<title>Good Economy Simulator: job hunt</title>', '<title>Good Economy Simulator (demo)</title>\n<meta name="claude:search" content="Good Economy Simulator is a demo of a job-hunt dashboard dressed as a late-1990s computer desktop, with draggable program windows, a crew of office-mate AI agents, a walking pay calculator, a pinball table and a busy trading-terminal screen called LARP Station. All names and numbers in it are made up. It looks like an old Unix and Windows 98 desktop with a CRT filter, in the vein of retro OS parody sites.">')
s = re.sub(r'<link rel="apple-touch-icon"[^>]*>\n?', '', s)
must('href="/icon.svg"', 'href="icon.svg"')
must('<script src="/purse.js" defer></script>', '<script src="demo.js"></script>\n<script src="purse.js" defer></script>\n<style>.demo-note,.demo-tag{position:fixed;z-index:99999;font:13px/1.3 system-ui,sans-serif;color:#fff;background:#1b1e2e;border:1px solid #fff;padding:6px 10px}.demo-note{left:50%;bottom:64px;transform:translateX(-50%)}.demo-tag{right:8px;top:8px;opacity:.85;pointer-events:none;white-space:nowrap}.demo-tag span{display:inline-block;overflow:hidden;vertical-align:bottom;max-width:30em;animation:demo-fold .6s 8s forwards}@keyframes demo-fold{to{max-width:0}}</style>')
must('<body>', '<body><div class="demo-tag">Demo<span>: all the job data is made up</span></div>')
open(sys.argv[2], 'w').write(s)
PY
# 5. The leak check. Add a word here whenever something private turns up.
# One exception, by Drew's choice (December 25, 2026): keygen.exe is his credits screen, so his name, GitHub link and
# website may appear, but only in the exact wording the keygen uses. Those phrases are blanked out before the search,
# so the same name anywhere else (job data, notes, comments) still stops the build.
# The search is done by Python, over every file (pictures too) and every file name. The earlier shell version piped
# sed into "grep -q" under "set -o pipefail": grep quit at the first match, sed died of the closed pipe, and the
# failed pipe read as "nothing found", so a leak in any large file was missed.
python3 - "$out" <<'LEAKS'
import os, re, sys
allowed = [re.compile(rb'(https://)?github\.com/amandolia', re.I), re.compile(rb'(https://)?dola\.media/?', re.I), re.compile(rb'by Drew Amandolia'), re.compile(rb'code: Drew \+ Claude')]
private = re.compile(rb'amandolia|dola\.media|ticktick\.com|notion\.(com|so)|atlanta and remote|ts\.net|\bDrew\b', re.I)
hits = []
for folder, _, names in os.walk(sys.argv[1]):
    for name in names:
        text = open(os.path.join(folder, name), 'rb').read()
        for ok in allowed:
            text = ok.sub(b'', text)
        if private.search(text) or private.search(name.encode()):
            hits.append(os.path.join(folder, name))
if hits:
    sys.exit("demo: private wording found in these files; not safe to share:\n" + "\n".join(hits))
LEAKS
rm -rf "$final"; mkdir -p "$final"; cp -R "$out/." "$final/"; out="$final"
echo "demo built in $out ($(find "$out" -type f | wc -l | tr -d " ") files)"
