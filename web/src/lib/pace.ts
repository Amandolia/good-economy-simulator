// Where the week's plan use ends at a given setting. It assumes the most applications every day, so the truth is usually lower.
import type { Pace } from '@/types'

/** Each setting is a pair: applications a day, and the most of the weekly plan the crew may use. */
export const GEARS: [string, number, number][] = [['Easy', 2, 20], ['Steady', 4, 40], ['Hard', 8, 60], ['All out', 15, 80]]
export const round = (n: number) => (n > 0 && n < 1 ? 'under 1' : String(Math.round(n)))
export function estimate(p: Pace, tight: boolean, apps: number, share: number) {
  const pct = p.plan_usd / 100, cap = share * pct * (tight ? 0.5 : 1), most = cap * p.daily_share
  const now = p.read ? p.read.pct + p.read.since / pct : p.used / pct, whole = Math.min(apps * p.per_app + p.other, most)
  const today = p.awake_left ? Math.min(Math.max(0, apps - p.sent_today) * p.per_app + p.other * p.awake_left, most) : 0
  // The crew stops at its own share, and in any case when the whole plan is nearly gone.
  const mine = p.own * p.days_left, crew = Math.min(Math.max(0, Math.min(today + p.full_days * whole, cap - p.used)) / pct, Math.max(0, p.stop - now)), end = now + mine + crew
  const out = new Date(Date.now() + (p.days_left * 864e5 * Math.max(0, 100 - now)) / Math.max(0.01, crew + mine)).toLocaleString([], { weekday: 'long' })
  return { now, more: crew + mine, end, full: Math.min(p.stop, Math.min(cap, 7 * whole) / pct + p.own * 7), bad: end >= 100,
    verdict: now >= 100 ? 'Your week is used up.' : end >= 100 ? `You could run out ${out}.` : end >= 85 ? 'This will be close.' : "You won't run out." }
}
