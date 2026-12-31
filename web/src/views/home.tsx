// The first view: four figures, then what needs Drew, the sign-ups and interviews beside the race and what is next.
import { CalendarDays, DoorOpen, FileText } from 'lucide-react'
import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Ago, Crown, Dot, Face, Fold, ink, JobRow, Num, Panel, Rows, Tag, WASH } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { needs, nextRound, useHunt } from '@/lib/hunt'
import { estimate } from '@/lib/pace'
import { clock, day, many, noon, short, todo } from '@/lib/words'

/** One figure. Pressing it opens the part behind it. */
function Figure({ name, value, note, bar, bad, onClick }: { name: string; value: ReactNode; note: string; bar?: number; bad?: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="panel flex flex-col gap-1.5 p-3 text-left">
    <span className="text-sm font-bold">{name}</span><span className="led text-[44px]">{value}</span>
    {bar !== undefined && <span className="track h-3.5 w-full" style={ink(bad ? 'var(--bad)' : undefined)}><motion.span className="fill" initial={{ width: 0 }} animate={{ width: `${Math.min(100, bar)}%` }} transition={{ type: 'spring', bounce: 0, duration: 0.9 }} /></span>}
    <span className={cn('mt-auto text-[13px]', bad ? 'text-bad' : 'text-muted-foreground')}>{note}</span>
  </button>
}

/** This week's race: places, points, and the proof that everyone was dealt the same. */
function Race() {
  const { d, show } = useHunt(), rows = d.board, order = rows.map(r => r.scout).join('|'), on = rows.some(r => r.race.leads), top = Math.max(1, ...rows.map(r => r.race.points)), dealt = rows.map(r => r.race.leads), even = Math.min(...dealt) === Math.max(...dealt)
  const left = Math.round((+noon(d.race_ends) - +noon(d.now)) / 864e5), lead = rows.filter(r => r.race.place === 1 && r.race.points > 0).map(r => r.scout), at = d.deal.at && new Date(d.deal.at)
  const soon = at && (at.toDateString() === new Date(d.now).toDateString() ? `around ${clock(at)}` : `${day(at)}, around ${clock(at)}`)
  return (
    <Panel id="race" className="order-3" title="This week's race" note={left ? `Ends Sunday night, ${many(left, 'day')} left` : 'Ends tonight'}>
      <p className="mb-3 flex items-center gap-2.5 text-sm"><Crown />{lead.length > 1 ? `${lead.join(' and ')} are level for the crown.` : lead.length ? `${lead[0]} is on course for the crown.` : on ? 'The crown is up for grabs. Nobody has scored yet.' : "The crown goes to Sunday's winner. Everyone starts at zero."}</p>
      <ol className="well space-y-1 p-1">{rows.map(r => {
        const x = r.race, a = d.crew.find(c => c.name === r.scout)!, first = x.place === 1 && x.points > 0
        const did = [x.found && many(x.found, 'good find'), x.applied && many(x.applied, 'application'), x.ready && `${x.ready} waiting on you`, x.interview && many(x.interview, 'interview'), x.offer && many(x.offer, 'offer'), x.misses && many(x.misses, 'miss', 'misses')].filter(Boolean).join(', ')
        // The rows slide to their new places when the standings change. `layoutDependency` limits that to a change of order:
        // without it the rows also "slid" every time the window itself was dragged, and trailed far behind it.
        return <motion.li layout layoutDependency={order} key={r.scout} transition={{ type: 'spring', bounce: 0.15, duration: 0.6 }}>
          <button type="button" onClick={() => show({ mate: r.scout })} className={cn('grid w-full grid-cols-[18px_auto_minmax(0,1fr)_auto] items-center gap-3 border border-transparent p-2 text-left focus-visible:outline-2 focus-visible:outline-black focus-visible:outline-dotted', first && 'border-black bg-[#ffffe1] py-3')}>
            <span className={cn('text-center font-semibold text-muted-foreground', first && 'text-lg text-foreground')}>{x.place || '–'}</span><Face name={r.scout} className={first ? 'size-24' : 'size-12'} />
            <span className="min-w-0"><span className="flex flex-wrap items-center gap-x-2"><strong className="font-semibold">{r.scout}</strong>{Array.from({ length: Math.min(5, r.crowns) }, (_, i) => <Crown key={i} className="h-3 w-4" />)}{a.status === 'working' && <span className="text-[13px] text-muted-foreground"><Dot state="on" />{a.doing}</span>}{a.status === 'resting' && <span className="text-[13px] text-muted-foreground">Resting until {a.next}</span>}</span>
              <span className="track my-1.5 h-3.5" style={ink(WASH[r.scout])}><motion.span className="fill" initial={{ width: 0 }} animate={{ width: `${Math.max(0, (100 * x.points) / top)}%` }} transition={{ type: 'spring', bounce: 0, duration: 1 }} /></span>
              <span className="block text-[13px] text-muted-foreground">{did || (on ? 'Nothing scored yet' : 'Waiting for the first deal')}</span></span>
            <span className="min-w-12 text-right"><span className={cn('led text-3xl', first && 'text-4xl')}><Num n={x.points} /></span><span className="text-xs text-muted-foreground">{x.points === 1 ? 'point' : 'points'}</span></span>
          </button></motion.li> })}</ol>
      <p className="mt-3 text-[13px] text-muted-foreground">{!on ? '' : even ? `Dealt so far: ${many(dealt[0], 'lead')} each. ` : `Dealt so far: ${rows.map(r => `${r.scout} ${r.race.leads}`).join(', ')}. A trip failed, so places go by points per lead. `}{d.deal.each ? `Next deal ${soon}, ${many(d.deal.each, 'lead')} each${d.deal.each < 12 ? ' or more' : ''}.` : 'The next deal starts once there are enough leads for everyone.'}</p>
      <Fold title="How it stays fair, and how points work"><p className="mb-2">New leads go into one pile and are dealt like cards. All five get the same number, the same mix of strong and weak ones and the same allowance, and only those leads count for the race. What a scout finds on home turf earns career points only.</p><p>Good find 3, application 5 more, interview 20 more, offer 50 more. The application points come as soon as a job is ready and only your part is missing. A dead job costs 1, and so does one rated 2 or more too high. Ms. Ledger checks every find personally, so no scout can score their own work.</p></Fold>
    </Panel>
  )
}

export function Home() {
  const { d, go, show } = useHunt(), { asks, signs } = needs(d), today = d.now.slice(0, 10), sent = d.pace.sent_today /* the server's own count; the job list here is cut to the latest 40, so counting it could come up short */
  const coming = d.interviews.find(i => (i.day ?? '') >= today), e = estimate(d.pace, d.tight, d.dial.apps, d.dial.share), knight = d.crew.find(a => a.name === 'Ms. Ledger')!, at = nextRound(d)
  const busy = asks.length + signs.length > 0                                       // with nothing to ask, the left column has room for one box more
  const next = (
    <Panel title="Applying to next" className="order-3 lg:grow" note={d.queue.length ? 'Best score first' : undefined}>
            <button type="button" onClick={() => show({ mate: 'Ms. Ledger' })} className="panel mb-2 flex w-full items-center gap-3 p-2 text-left"><Face name="Ms. Ledger" /><span className="min-w-0 text-sm"><strong className="block text-[15px] font-bold">Ms. Ledger</strong><span className="text-muted-foreground">{knight.status === 'working' ? <><Dot state="on" />{knight.doing}</> : knight.result ? <>Last: {knight.result}, <Ago at={knight.last} /></> : knight.next}</span></span></button>
            <Rows items={d.queue} empty="Nothing in line. The scouts are still looking." make={j => <JobRow key={j.url} job={j} side={<Tag tone="score">{j.score}/10</Tag>} facts={[j.held && `On hold: ${j.held}`, short(j.location), short(j.pay)]} />} />
            <p className="pt-3 text-sm">{d.live ? <><Dot state="on" />A round is running now.</> : <>Next round at {clock(at)}. {d.hold ? <span className={/sleeps until/.test(d.hold) ? '' : 'text-bad'}>{d.hold}</span> : d.asleep ? 'Only Dale works overnight.' : d.queue.length ? `Ms. Ledger takes ${d.queue[0].employer} first.` : ''}</>}</p>
          </Panel>
  )
  // Wide screens get two columns that fill up on their own, so a short box never leaves a hole beside a tall one. Both are
  // half the page, which lines them up with the four figures, and the last box in each grows so the bottoms meet.
  // On a phone the columns dissolve ("contents") and the order numbers put what needs Drew first.
  const column = 'contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4'
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2">
      <section aria-label="At a glance" className="order-2 grid grid-cols-2 gap-4 lg:order-none lg:col-span-2 lg:grid-cols-4">
        <Figure name="Sent today" value={<><Num n={sent} /><small className="text-2xl text-[#b9b6ab]"> of {d.most}</small></>} bar={(100 * sent) / Math.max(1, d.most)} note={`${d.week} in the last 7 days`} onClick={() => go('jobs', 'sent')} />
        <Figure name="Waiting to hear back" value={<Num n={d.stages.Applied} />} note="From the last 60 days" onClick={() => go('jobs', 'replies')} />
        <Figure name="Interviews" value={<Num n={d.interviews.length} />} note={coming ? `Next: ${day(noon(coming.day!))}` : 'None with a date yet'} onClick={() => coming ? show({ job: coming }) : document.getElementById('interviews')?.scrollIntoView({ block: 'center' })} />
        <Figure name="Your week's plan used" value={<><Num n={Math.round(e.now)} suffix="%" /></>} bar={e.now} bad={e.bad} note={e.verdict} onClick={() => go('crew')} />
      </section>
      <div className={column}>
        {asks.length > 0 && <Panel blood className="order-1" title={asks.length === 1 ? 'One thing needs you' : `${asks.length} things need you`}>
          <Rows items={asks} max={5} empty="" make={j => <JobRow key={j.url || j.title} job={j} need side={<Tag tone={j.told ? 'good' : 'warn'}>{todo(j)}</Tag>} />} /></Panel>}
        {signs.length > 0 && <Panel className="order-1" title={`${many(signs.length, 'sign-up')} waiting`} note="Otis makes these accounts by himself. Any left after a round need you." action={<Button asChild size="lg"><a href="/door"><DoorOpen />Open the sign-up room</a></Button>}>
          <Rows items={signs} max={3} empty="" make={j => <JobRow key={j.url} job={j} need facts={[short(j.pay)]} />} /></Panel>}
        <Panel title="Interviews" id="interviews" className="order-3 lg:grow"><Rows items={d.interviews} max={5} empty="None right now." make={i => { const when = i.day && noon(i.day), past = when && i.day! < today, days = when ? Math.round((+when - +noon(d.now)) / 864e5) : 0
            return <JobRow key={i.employer + i.title} job={i} facts={[when && !past && <span className="font-bold text-foreground"><CalendarDays className="mr-1 inline size-3.5 align-[-2px]" />{[day(when), i.time].filter(Boolean).join(', ')}</span>, i.prep && <><FileText className="mr-1 inline size-3.5 align-[-2px]" />Prep sheet ready</>]}
              side={!when ? <Tag tone="quiet">No date yet</Tag> : past ? <Tag tone="quiet">Was {day(when)}</Tag> : <Tag tone="info">{days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`}</Tag>} /> }} /></Panel>
        {!busy && next}
      </div>
      <div className={column}>
        <Race />
        {busy && next}
      </div>
    </div>
  )
}
