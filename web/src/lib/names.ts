// The office the page shows. Behind the page the crew still has its original names (hunt.py, the saved files,
// the log), and nothing there changes. The moment data arrives, office() swaps every crew name for its office
// name, so the rest of the page only ever sees Dale, Pip and the others.
import type { Hunt, Job } from '@/types'

/** Real crew name -> the name on screen. */
export const ALIAS: Record<string, string> = { Rickert: 'Dale', Puck: 'Pip', Griffith: 'Sterling', Casca: 'Marge', Guts: 'Boone', Isidro: 'Kiki', 'Skull Knight': 'Ms. Ledger', Irvine: 'Ned', Grunbeld: 'Otis', Schierke: 'Dot' }
/** Each one's job title on screen, in place of the server's plain description of what they do. */
export const TITLE: Record<string, string> = { 'Ms. Ledger': 'Sends applications', Dot: 'Reads employer email', Ned: 'Checks what is online about you', Otis: 'Fills in sign-up forms', Pip: 'Reads job alert emails', Marge: 'Scout: local and remote', Boone: 'Scout: jobs worth moving for', Sterling: 'Scout: big companies', Kiki: 'Scout: small shops', Dale: 'Watches employer sites' }
/** One name field. Anything that isn't a crew name ("Pile", an employer) comes back unchanged. */
export const nick = (name?: string) => (name && ALIAS[name]) || name || ''

// Crew names inside a sentence. Two of them are also real places and companies, so "Irvine, CA" and
// "Griffith Park" are left alone. "the Skull Knight" loses its "the", because nobody says "the Ms. Ledger".
const NAMES = /\b(?:[Tt]he )?(Skull Knight)\b|\b(Rickert|Schierke|Grunbeld|Casca|Isidro|Guts|Puck|Griffith(?! (?:Foods|Park|University|Observatory|College))|Irvine(?!,? (?:CA|Calif|Company|Spectrum|Ranch)))\b/g
/** A sentence the crew wrote, with their names swapped. */
export const retell = <T extends string | undefined>(text: T): T => (text ? text.replace(NAMES, (_, a, b) => ALIAS[a ?? b]) : text) as T

// Ms. Ledger's and Dot's log lines start with "Employer, Title", and other code matches that start against the job
// itself, so only the part after it is retold. For the same reason Ms. Ledger's "doing" is left exactly as sent.
const CUT: Record<string, RegExp> = { 'Skull Knight': /: (applied|unconfirmed|blocked|dud|below|duplicate)\./, Schierke: / · / }
const said = (who: string, text: string) => { const at = CUT[who] ? text.search(CUT[who]) : -1; return at < 0 ? retell(text) : text.slice(0, at) + retell(text.slice(at)) }
const job = <J extends Job>(j: J): J => ({ ...j, scout: j.scout && nick(j.scout), who: j.who && nick(j.who), note: retell(j.note), why: retell(j.why), held: retell(j.held) })
/** Everything from the Fedora PC, renamed. Employers, places, links and Drew's own words are never touched. */
export function office(d: Hunt): Hunt {
  return {
    ...d, hold: retell(d.hold)?.replace(/\bHe\b/g, 'Ms. Ledger'),                // the server's one pronoun for whoever applies
    crew: d.crew.map(a => ({ ...a, name: nick(a.name), role: TITLE[nick(a.name)] ?? a.role, doing: a.name === 'Skull Knight' ? a.doing : retell(a.doing), result: retell(a.result), hold: retell(a.hold), next: retell(a.next) })),
    needs: d.needs.map(job), jobs: d.jobs.map(job), queue: d.queue.map(job), waiting: d.waiting.map(job), passes: d.passes.map(job), replies: d.replies.map(job), interviews: d.interviews.map(job),
    events: d.events.map(e => ({ ...e, who: nick(e.who), text: said(e.who, e.text) })), trouble: d.trouble.map(t => ({ ...t, text: retell(t.text) })),
    board: d.board.map(r => ({ ...r, scout: nick(r.scout) })), crowns: d.crowns.map(c => ({ ...c, scouts: c.scouts.map(nick) })),
    spend: { week: d.spend.week.map(s => ({ ...s, who: nick(s.who) })), today: d.spend.today.map(s => ({ ...s, who: nick(s.who) })) },
    learned: { ...d.learned, tuned_did: retell(d.learned.tuned_did), tuned_say: retell(d.learned.tuned_say) },
  }
}
