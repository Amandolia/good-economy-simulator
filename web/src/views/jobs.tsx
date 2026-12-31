// Every job in one place: sent, replies, leads, verdicts and the ones that were not sent, with one search box over all of them.
import { Search } from 'lucide-react'
import { useState } from 'react'
import { Ago, Dot, JobRow, Panel, Pick, Rows, Tag } from '@/components/bits'
import { Input } from '@/components/ui/input'
import { needs, useHunt } from '@/lib/hunt'
import { day, label, many, noon, REPLY, RESULT, short, WHY } from '@/lib/words'
import type { Job } from '@/types'

/** What each list holds. Shown as a tooltip on its button: the lists explain themselves, so a sentence above them was noise. */
const HINT: Record<string, string> = { sent: 'Everything Ms. Ledger has sent lately.', replies: 'What employers wrote back, newest first.', leads: 'Likeliest first. Any scout can be dealt any of these.', verdicts: 'What the scouts said about the last jobs they judged.', not: 'Checked and not sent, with the reason.' }

export function Jobs({ sub, pick }: { sub: string; pick: (s: string) => void }) {
  const { d } = useHunt(), { live } = needs(d), [q, ask] = useState(''), words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const sets: Record<string, Job[]> = {
    sent: d.jobs.filter(j => j.result === 'applied' || j.result === 'unconfirmed'), replies: d.replies, leads: d.waiting, verdicts: d.passes, not: d.jobs.filter(j => ['dud', 'below', 'duplicate', 'skipped'].includes(j.result ?? '')),
  }
  const hit = (j: Job) => { const text = [j.employer, j.title, j.location, j.place, j.pay, j.scout, j.who].join(' ').toLowerCase(); return words.every(w => text.includes(w)) }
  const found = Object.fromEntries(Object.entries(sets).map(([k, rows]) => [k, words.length ? rows.filter(hit) : rows])), rows = found[sub] ?? found.sent
  const row = (j: Job, i: number) => { const key = (j.url || j.employer + j.title) + i, posted = /^\d{4}-\d\d-\d\d$/.test(j.posted ?? '') && `posted ${day(noon(j.posted!))}`
    if (sub === 'replies') { const [t, tone] = label(REPLY, j.result); return <JobRow key={key} job={j} side={<Tag tone={tone}>{t}</Tag>} facts={[j.note, <Ago at={j.at} />]} /> }
    if (sub === 'leads') return <JobRow key={key} job={j} facts={[short(j.location), j.flags?.replace('pay?', 'pay not shown'), posted]} />
    if (sub === 'verdicts') { const [t, tone] = label(WHY, j.verdict); return <JobRow key={key} job={j} side={<Tag tone={tone}>{t}</Tag>} facts={[short(j.place), j.who, <Ago at={j.at} />]} /> }
    if (sub === 'not') return <JobRow key={key} job={j} side={<Tag>{RESULT[j.result!][0]}</Tag>} facts={[<Ago at={j.at} />]} />
    const [t, tone] = j.reply && j.reply !== 'received' ? label(REPLY, j.reply) : RESULT[j.result!]
    return <JobRow key={key} job={j} side={live(j) ? <Tag tone="info"><Dot state="on" />Applying now</Tag> : <Tag tone={tone}>{t}</Tag>} facts={[short(j.location), short(j.pay), j.score && `${j.score}/10`, <Ago at={j.at} />]} /> }
  const tally = Object.entries(d.passes.reduce<Record<string, number>>((all, x) => ({ ...all, [x.verdict!]: (all[x.verdict!] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])
  return (
    <Panel>
      <label className="relative mb-4 block"><Search aria-hidden className="absolute top-3.5 left-3.5 size-4 text-muted-foreground" /><Input type="search" value={q} onChange={e => ask(e.target.value)} placeholder="Search by company, title, place or pay" aria-label="Search jobs" className="h-11 pl-10 text-base" /></label>
      <Pick label="Which jobs" value={sub} onPick={pick} hints={HINT} options={[['sent', 'Sent', found.sent.length], ['replies', 'Replies', found.replies.length], ['leads', 'Leads', found.leads.length], ['verdicts', 'Verdicts', found.verdicts.length], ['not', 'Not sent', found.not.length]]} />
      {sub === 'verdicts' && !words.length && <div className="mb-3 flex flex-wrap gap-1.5">{tally.map(([k, n]) => <Tag key={k} tone={k === 'found' ? 'good' : 'plain'}>{label(WHY, k)[0]} {n}</Tag>)}</div>}
      <Rows key={sub + q} id={sub === 'sent' ? 'jobs' : undefined} items={rows} max={10} make={row} empty={words.length ? `Nothing here matches "${q}".` : sub === 'leads' ? 'Nothing waiting. Every lead has been read.' : 'None yet.'} />
      {sub === 'leads' && <p className="mt-3 text-[13px] text-muted-foreground">{many(d.checked, 'job')} checked by the scouts so far.</p>}
    </Panel>
  )
}
