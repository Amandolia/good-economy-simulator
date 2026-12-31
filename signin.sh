#!/bin/bash
# One-time sign-in for the job autopilot (Fedora). Do it again only if a run says to.
#
# Why this exists: normal Claude sign-ins are cut off every few days or weeks, and nothing
# on this PC can stretch them. This uses the one-year sign-in made for unattended jobs, and
# connects Notion and TickTick directly, because that sign-in can't use claude.ai connectors.
#
# Steps: 1) Claude, one year  2) Notion  3) TickTick. Steps already done are skipped.
#   signin.sh          do whatever is missing
#   signin.sh again    redo all three
# Employer sites that want an account are handled on the status page, in the sign-up room.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
claude="$HOME/.local/bin/claude"
keys="$HOME/.config/job-autopilot"          # outside the shared folder, readable only by this user
token="$keys/claude-token"
mkdir -p "$keys"; chmod 700 "$keys"
[ "${1:-}" = again ] && rm -f "$token"

echo; echo "1 of 3: Claude"
if [ -s "$token" ]; then
  echo "Already done."
else
  echo "Open the link, approve, and paste the code back here."
  # save_token.py stores the key without ever showing it on screen.
  python3 "$here/save_token.py" "$token" "$claude" setup-token ||
    { echo; echo "That didn't work. Run this again."; exit 1; }
  echo
  date +%F > "$keys/claude-token.date"
fi
if CLAUDE_CODE_OAUTH_TOKEN="$(cat "$token")" timeout 60 "$claude" -p "Reply with only: ok" --model haiku \
     --strict-mcp-config < /dev/null 2>/dev/null | grep -qi ok; then
  echo "Claude works, good for a year."
else
  rm -f "$token"; echo "Claude refused the new sign-in. Run this again."; exit 1
fi

# connect NAME URL PORT: add the service once, then sign in to it.
# The fixed port lets the approval page answer through an SSH connection from another computer.
connect() {
  "$claude" mcp get "$1" >/dev/null 2>&1 ||
    "$claude" mcp add --scope user --transport http --callback-port "$3" "$1" "$2" >/dev/null
  if [ "${again:-}" != again ] && "$claude" mcp get "$1" 2>/dev/null | grep -q "Connected"; then
    echo "Already done."; return
  fi
  echo "Open the link and approve."
  "$claude" mcp login "$1"
}
again="${1:-}"
echo; echo "2 of 3: Notion";   connect job-notion   https://mcp.notion.com/mcp 53111
echo; echo "3 of 3: TickTick"; connect job-ticktick https://mcp.ticktick.com   53112
echo; echo "Finished. You can close this tab."
