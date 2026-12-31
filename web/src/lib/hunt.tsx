// The page's connection to the Fedora PC: fresh data every 5 seconds, and the only things the page can change.
// Data is renamed into office names the moment it arrives (lib/names.ts); nothing is renamed on the way back.
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { office } from '@/lib/names'
import type { Hunt, Interview, Job } from '@/types'

/** What the side panel shows: one job, or one member of the crew. */
export type Detail = { job: Job | Interview; need?: boolean } | { mate: string } | null
type Shared = { d: Hunt; seen: number; refresh: () => void; detail: Detail; show: (x: Detail) => void; go: (tab: string, sub?: string) => void }
const Context = createContext<Shared | null>(null)
export const useHunt = () => useContext(Context)!
export const Provider = ({ value, children }: { value: Shared; children: ReactNode }) => <Context value={value}>{children}</Context>

/** Send one change. Throws when the PC refuses it or can't be reached, so the caller can say so. */
export async function send(path: '/answer' | '/dial' | '/door' | '/run', body: unknown, wait = 8000) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(wait) })
  if (!r.ok) throw new Error(`refused: ${r.status}`)
}

/** Ask for data every 5 seconds while the tab is showing, and at once when it comes back. Never asks twice at the same time. */
export function useData() {
  const [d, set] = useState<Hunt | null>(null), [seen, saw] = useState(0), [failed, fail] = useState(false), asking = useRef(false)
  const refresh = useCallback(async () => {
    if (asking.current || document.hidden) return
    asking.current = true
    try { set(office(await (await fetch('/data', { signal: AbortSignal.timeout(8000) })).json())); saw(Date.now()); fail(false) }
    catch (err) { console.error(err); fail(true) }
    asking.current = false
  }, [])
  useEffect(() => {
    refresh()
    const every = setInterval(refresh, 5000), on: [EventTarget, string][] = [[document, 'visibilitychange'], [window, 'online'], [window, 'pageshow']]
    on.forEach(([who, what]) => who.addEventListener(what, refresh))
    return () => { clearInterval(every); on.forEach(([who, what]) => who.removeEventListener(what, refresh)) }
  }, [refresh])
  return { d, seen, failed, refresh }
}
/** Redraws the caller on a timer, for clocks and "x min ago". */
export function useTick(ms: number) { const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick(n => n + 1), ms); return () => clearInterval(t) }, [ms]) }

/** Half-typed answers survive a reload and closing the tab by accident. They are kept in this browser only. */
export const draft = (k: string) => { try { return localStorage.getItem('draft ' + k) ?? '' } catch { return '' } }
export const keep = (k: string, v: string) => { try { v ? localStorage.setItem('draft ' + k, v) : localStorage.removeItem('draft ' + k) } catch { /* private window */ } }

/** Jobs that need Drew, split into real questions and plain sign-ups. Broken things go first. */
export function needs(d: Hunt) {
  const sk = d.crew.find(a => a.name === 'Ms. Ledger'), live = (j: Job) => sk?.status === 'working' && sk.doing === `${j.employer}, ${j.title}`
  // An application that stopped with no confirmation is never tried again, so it goes to Drew until a receipt email turns up.
  const unsure = d.jobs.filter(j => j.result === 'unconfirmed' && !j.reply && !live(j)).map(j => ({ ...j, note: 'Ms. Ledger stopped before a confirmation showed, and a job is never tried twice. Look for a receipt email, or apply by hand.' }))
  const broken: Job[] = d.trouble.map(t => ({ employer: 'Something is broken', title: t.text, url: '', broken: true, at: t.at, note: 'It clears by itself once it works again.' }))
  return { asks: [...broken, ...d.needs.filter(j => !j.signup || j.told), ...unsure], signs: d.needs.filter(j => j.signup && !j.told), live }
}
/** When the next hourly round starts: five past the hour. */
export const nextRound = (d: Hunt) => { const r = new Date(d.now); r.setMinutes(5, 0, 0); if (r <= new Date(d.now)) r.setHours(r.getHours() + 1); return r }
