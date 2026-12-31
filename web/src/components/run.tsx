// "Run now": starts a full round on the Fedora PC without waiting for the next hour. It sits in the bottom panel (at the top on a phone) and in the search box.
import { Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { send, useHunt } from '@/lib/hunt'

/** Ask the PC for a round and say how it went. True when it started. */
export async function runNow(refresh: () => void) {
  try { await send('/run', {}, 15000); toast.success('The crew is on it', { description: 'A full round usually takes a few minutes, longer when there are applications to send.' }); refresh(); return true }
  catch (err) { console.error(err); toast.error("That didn't start", { description: 'A round may already be running, or the Fedora PC is out of reach.' }); return false }
}

/** The button. It stays off while a round runs, and for the few seconds between the press and the page hearing about it. */
export function RunButton() {
  const { d, refresh } = useHunt(), [asked, ask] = useState(false)
  // The PC tests its own code before each round, so "running" shows up a moment later. After 20 seconds the button comes back by itself.
  useEffect(() => { if (!asked) return; if (d.live) { ask(false); return } const t = setTimeout(() => ask(false), 20000); return () => clearTimeout(t) }, [asked, d.live])
  return <button type="button" className="btn font-bold disabled:text-[#77746a]!" title="Start a full round without waiting for the next hour" disabled={d.live || asked} onClick={async () => { ask(true); if (!await runNow(refresh)) ask(false) }}><Play className="size-4" />{d.live ? 'Running' : asked ? 'Starting' : 'Run now'}</button>
}
