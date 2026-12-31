// Plain words for dates, counts, verdicts and activity lines. No drawing happens here.
import type { Happening, Job } from '@/types'

export type Tone = 'plain' | 'good' | 'warn' | 'info' | 'quiet' | 'score'
export const many = (n: number, one: string, more = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : more}`
export const clock = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const day = (d: Date) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
/** A date without a time, read as noon so no time zone can move it to the day before. */
export const noon = (text: string) => new Date(text.slice(0, 10) + 'T12:00')
/** "5 min ago" for recent times, the date for older ones. */
export const ago = (t?: string | number) => {
  if (!t) return 'never'
  const d = new Date(t), m = Math.round((Date.now() - +d) / 6e4)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
export const cap = (t = '') => (t ? t[0].toUpperCase() + t.slice(1) : '')
/** Scouts put side remarks in brackets; lists show the text without them. */
export const short = (t?: string) => String(t ?? '').replace(/\s*\([^)]*\)/g, '').trim()
/** Only real web addresses become links, so nothing odd from a job page or email can run. */
export const safe = (url?: string) => (/^https:\/\//.test(url ?? '') ? url : undefined)

type Label = [string, Tone]
export const RESULT: Record<string, Label> = { applied: ['Applied', 'good'], unconfirmed: ['No confirmation seen', 'warn'], blocked: ['Needs you', 'warn'], dud: ['Closed or against the rules', 'plain'], below: ['Scored under 7', 'plain'], duplicate: ['Already applied', 'plain'], skipped: ['You skipped it', 'plain'] }
/** The reason a scout gave for each job it judged. */
export const WHY: Record<string, Label> = { found: ['Good find', 'good'], title: ['Wrong kind of work', 'plain'], management: ['Manages people', 'plain'], newsroom: ['Newsroom', 'plain'], place: ['Wrong place', 'plain'], pay: ['Pay too low', 'plain'], years: ['Too many years', 'plain'], contract: ['Short contract', 'plain'], other: ['Other reason', 'plain'], closed: ['Closed or too old', 'quiet'], known: ['Already known', 'quiet'] }
export const REPLY: Record<string, Label> = { received: ['Received', 'plain'], rejected: ['Rejected', 'quiet'], interview: ['Interview', 'info'], offer: ['Offer', 'good'], question: ['Question', 'warn'] }
export const SIGHT: Record<string, Label> = { open: ['Needs you', 'warn'], asked: ['Removal asked', 'info'], refused: ['They refused', 'warn'], leave: ['Leaving it', 'plain'], gone: ['Gone', 'good'] }
export const label = (from: Record<string, Label>, key = ''): Label => from[key] ?? [cap(key), 'plain']

/** The questions a stuck job is waiting on. The crew names them; older entries only marked them in the list of answers. */
export const missing = (j: Job) => (j.ask?.length ? j.ask : (j.answers ?? []).filter(([, a]) => /^left blank/i.test(String(a)) && /required/i.test(String(a))).map(([q]) => q))
/** A job only Drew can move on: an account, or an "I am human" check. */
export const walled = (j: Job) => j.needs === 'account' || j.needs === 'captcha' || (!j.needs && /account|captcha|sign.?in/i.test(j.note ?? ''))
/** What Drew has to do, in two or three words. */
export const todo = (j: Job) => {
  const note = j.needs ? '' : (j.note ?? '')
  return j.broken ? 'Broken' : j.told ? 'Sent back' : j.result === 'unconfirmed' ? 'Did it go through?' : j.needs === 'captcha' || /captcha/i.test(note) ? "Prove you're human"
    : j.needs === 'account' || /account|sign.?in/i.test(note) ? 'Needs an account' : missing(j).length ? many(missing(j).length, 'question') : 'Needs an answer'
}
/** "feed failed: lever/zoox: timed out" is about zoox; for a job board search it is the board that failed. */
export const siteName = (t: string) => { const [where, name] = t.replace(/^feed failed: /, '').split(': ')[0].split('/'); return cap(!name || ['jobicy', 'himalayas', 'remotive'].includes(where) ? where : name) }

/** Turn one saved activity line into a headline, a label and a detail. Anything unfamiliar is shown as it was written. */
export function read(e: Happening): { title: string; tag?: Label; more?: string } {
  let m: RegExpMatchArray | null
  if (e.who === 'Dale' && (m = e.text.match(/^(\d+) new jobs?, (\d+) new alert emails?, (\d+) employer emails?(?:\. Not answering: (.*))?/s))) {
    const got = [+m[1] && many(+m[1], 'new job'), +m[2] && many(+m[2], 'job alert email'), +m[3] && many(+m[3], 'employer email')].filter(Boolean)
    return { title: got.length ? 'Found ' + got.join(', ') : 'Nothing new', more: m[4] ? "Some sites didn't answer: " + [...new Set(m[4].split('; ').map(siteName))].join(', ') : '' }
  }
  if ((m = e.text.match(/^checked (\d+) jobs?, brought back (\d+)$/))) return { title: +m[2] ? `Brought back ${many(+m[2], 'job')}` : 'Came back empty-handed', more: `${many(+m[1], 'job')} checked` }
  if (e.who === 'Dot') { const bits = e.text.split(' · '), i = bits.findIndex(b => REPLY[b]); if (i > 0) return { title: bits.slice(0, i).join(', '), tag: REPLY[bits[i]], more: bits.slice(i + 1).join(' · ') } }
  if (e.who === 'Ms. Ledger' && (m = e.text.match(/^(.*?): (applied|unconfirmed|blocked|dud|below|duplicate|skipped)\. ?(.*)$/s))) return { title: m[1], tag: RESULT[m[2]], more: m[3] }
  return { title: cap(e.text) }
}
