// Activity Log: one line down each day with a face on it for everything that happened.
// It is dressed as a late-90s music player: the deck on top shows the latest thing as the track that's playing,
// and the bars are the last rounds of the hunt (how many new jobs each one found).
import { useState } from 'react'
import { Face, Panel, Pick, Tag } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { useHunt } from '@/lib/hunt'
import { clock, day, read } from '@/lib/words'
import type { Happening } from '@/types'

const OTHERS = ['Ms. Ledger', 'Dot', 'Dale', 'Ned', 'Otis']                // everyone who isn't a scout
const KINDS: Record<string, (e: Happening) => boolean> = { All: () => true, Applications: e => e.who === 'Ms. Ledger', Replies: e => e.who === 'Dot', Scouts: e => !OTHERS.includes(e.who), Dale: e => e.who === 'Dale', Ned: e => e.who === 'Ned', Otis: e => e.who === 'Otis' }

export function Activity() {
  const { d } = useHunt(), [kind, pick] = useState('All'), [far, more] = useState(20)
  // Applications sent before the log began have no line of their own, so make one from the job record.
  const told = d.events.filter(KINDS.Applications).map(e => e.text), early = d.jobs.filter(j => j.at && j.result /* a record missing either would show as "undefined" or "Invalid Date" */ && !told.some(x => x.startsWith(`${j.employer}, ${j.title}: `))).map(j => ({ at: j.at!, who: 'Ms. Ledger', text: `${j.employer}, ${j.title}: ${j.result}. ${j.note ?? ''}` }))
  const all = [...d.events, ...early].sort((x, y) => +new Date(y.at) - +new Date(x.at)).filter(KINDS[kind]), days: [string, Happening[]][] = []
  for (const e of all.slice(0, far)) { const at = new Date(e.at), name = at.toDateString() === new Date().toDateString() ? 'Today' : day(at); if (days.at(-1)?.[0] !== name) days.push([name, []]); days.at(-1)![1].push(e) }
  const now = all[0], song = now ? `${now.who} - ${read(now).title}` : 'Nothing has happened yet', rounds = d.rounds.slice(-20), most = Math.max(1, ...rounds.map(r => r.new))
  return (<>
    <div className="deck"><div className="deck-lcd"><b>{now ? clock(new Date(now.at)) : '--:--'}</b><small>{all.length} EVENTS · {kind.toUpperCase()}</small></div>
      <div className="deck-song"><span>{`*** ${song} *** ${song} `}</span></div>
      <div className="deck-eq" title="New jobs found in each of the last rounds">{rounds.map((r, i) => <i key={i} style={{ height: `${8 + 92 * r.new / most}%` }} />)}</div></div>
    <Panel title="Playlist">
      <Pick label="Show" value={kind} onPick={k => { pick(k); more(20) }} options={Object.keys(KINDS).map(k => [k, k])} />
      {!all.length && <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet.</p>}
      {days.map(([name, list]) => <section key={name} className="mt-4"><h3 className="mb-3 bg-[#5d6278] px-2 py-0.5 text-sm font-bold text-white">{name}</h3>
        <ul>{list.map((e, i) => { const x = read(e); return <li key={e.at + e.who + i} className="relative grid grid-cols-[44px_minmax(0,1fr)_auto] gap-x-3.5 pb-5 not-last:before:absolute not-last:before:top-12 not-last:before:bottom-1 not-last:before:left-[21px] not-last:before:w-px not-last:before:bg-[#7d7d78]">
          <Face name={e.who} /><div className="pt-0.5"><p className="[overflow-wrap:anywhere]"><strong className="font-bold">{e.who}</strong> {x.title} {x.tag && <Tag tone={x.tag[1]} className="ml-1">{x.tag[0]}</Tag>}</p>{x.more && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{x.more}</p>}</div>
          <time dateTime={e.at} className="pt-1 text-[13px] text-muted-foreground tabular-nums">{clock(new Date(e.at))}</time></li> })}</ul></section>)}
      {all.length > far && <Button variant="outline" className="w-full" onClick={() => more(far + 20)}>Show more</Button>}
    </Panel>
  </>)
}
