// What is being watched: Dale's round of the job sites, what he has learned, the hunt step by step, and Drew's name online.
import { ChevronRight, Search } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { cn } from 'cn'
import { Ago, Dot, Face, Fold, Num, Out, Panel, Rows, Tag } from '@/components/bits'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useHunt } from '@/lib/hunt'
import { cap, clock, day, label, many, noon, SIGHT, siteName } from '@/lib/words'
import type { Learned } from '@/types'

const hour = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric' })
/** New jobs in each of the last 24 hours. Hours without a round stay flat. */
function Bars() {
  const { d } = useHunt(), start = new Date(d.now); start.setMinutes(0, 0, 0)
  const hours = Array.from({ length: 24 }, (_, i) => { const t = +start - (23 - i) * 36e5, mine = d.rounds.filter(r => +new Date(r.at) >= t && +new Date(r.at) < t + 36e5); return { t, n: mine.length ? mine.reduce((a, r) => a + r.new, 0) : null } })
  const top = Math.max(1, ...hours.map(h => h.n ?? 0))
  return <div><div className="mb-2 flex items-baseline justify-between"><h3 className="font-medium">New jobs he found</h3><span className="text-sm text-muted-foreground">{hours.reduce((a, h) => a + (h.n ?? 0), 0).toLocaleString()} in 24 hours</span></div>
    <div className="well flex h-28 items-end gap-0.5 px-1 pt-1">{hours.map((h, i) => { const say = `${hour(h.t)}: ${h.n === null ? 'no record' : many(h.n, 'new job')}`; return <Tooltip key={h.t}><TooltipTrigger aria-label={say} className="group flex h-full flex-1 items-end outline-none"><motion.span className={cn('block w-full group-hover:bg-blood group-focus-visible:bg-blood', h.n ? 'bg-primary' : 'bg-[#c9c6bb]')} initial={{ height: 0 }} animate={{ height: h.n ? `${Math.max(3, (100 * h.n) / top)}%` : 2 }} transition={{ delay: i * 0.015, type: 'spring', bounce: 0, duration: 0.6 }} /></TooltipTrigger><TooltipContent>{say}</TooltipContent></Tooltip> })}</div>
    <div className="mt-1 flex justify-between text-[13px] text-muted-foreground"><span>{hour(hours[0].t)}</span><span>{hour(hours[12].t)}</span><span>Now</span></div></div>
}
/** Type a company's name to see if Dale watches it. */
function Lookup() {
  const { watching: w } = useHunt().d, [q, ask] = useState(''), text = q.trim().toLowerCase(), hit = (a: string[]) => a.filter(n => n.toLowerCase().includes(text)), yes = text ? hit(w.names) : [], no = text ? hit(w.looking) : []
  return <div><label className="relative block"><Search aria-hidden className="absolute top-3.5 left-3.5 size-4 text-muted-foreground" /><Input type="search" value={q} onChange={e => ask(e.target.value)} placeholder="Is he watching a company? Type its name" aria-label="Look up a company" className="h-11 pl-10 text-base" /></label>
    {text && <div className="mt-3 flex flex-wrap gap-1.5" role="status">{yes.slice(0, 24).map(n => <Tag key={n} tone="good">{n}</Tag>)}{no.slice(0, 12).map(n => <Tag key={n} tone="warn">{n}: still working it out</Tag>)}{yes.length > 24 && <span className="text-sm text-muted-foreground">and {yes.length - 24} more</span>}{!yes.length && !no.length && <span className="text-sm text-muted-foreground">Not on his list yet. The scouts can still find its jobs on the web.</span>}</div>}</div>
}
/** "at acme" is an employer, "in denver" a place, the rest are title words. */
const plain = (x: Learned) => (/^(at|in) /.test(x.what) ? x.what.slice(0, 3) + x.what.slice(3).split(' ').map(cap).join(' ') : cap(x.what))
const Names = ({ all }: { all: string[] }) => <div className="columns-2 gap-4 text-[13px] sm:columns-3 lg:columns-4">{all.map(n => <div key={n} className="break-inside-avoid [overflow-wrap:anywhere]">{n}</div>)}</div>

export function Watch() {
  const { d } = useHunt(), w = d.watching, down = d.watch.down ?? [], l = d.learned, rick = d.crew.find(a => a.name === 'Dale')!, next = new Date(+new Date(d.watch.at) + 36e5), o = d.online
  const sent = d.pace.sent_today /* the server's own count, the same one the Dashboard shows */, kept = d.rounds.filter(r => +new Date(d.now) - +new Date(r.at) < 864e5).reduce((a, r) => a + r.new, 0), leads = Object.values(d.leads).reduce((a, b) => a + b, 0)
  const steps: [number, string, boolean?][] = [[d.watch.postings ?? 0, 'postings read last round'], [kept, 'passed his filter, 24 h'], [leads, 'waiting for a scout', leads > 120], [d.checked, 'checked by scouts'], [d.queue.filter(j => !j.held).length, 'ready to apply to'], [sent, `sent today, of ${d.most}`], [d.stages.Applied, 'waiting to hear back'], [d.stages.Interviewing, 'interviewing']]
  const taught = (title: string, items: Learned[], note: (x: Learned) => string, none: string) => <div><h3 className="mb-2 text-sm font-medium">{title}</h3>{items.length ? <div className="flex flex-wrap gap-1.5">{items.map(x => <Tag key={x.what}>{plain(x)} <span className="opacity-65">{note(x)}</span></Tag>)}</div> : <p className="text-sm text-muted-foreground">{none}</p>}</div>
  return (
    <div className="space-y-4">
      {/* On a wide screen a figure of five digits or more is set smaller: eight boxes share the row there, and "14,343" at full size spilled out of its box. */}
      <Panel title="The hunt, step by step"><ol className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4 lg:grid-cols-8">{steps.map(([n, t, hot], i) => <li key={t} className="relative pr-4"><b className={cn('led mb-1 overflow-hidden font-normal whitespace-nowrap', n >= 10000 ? 'text-3xl lg:py-2.5 lg:text-xl' : 'text-3xl', hot && 'bg-bad text-white')}><Num n={n} /></b><span className="text-[13px] leading-snug text-muted-foreground">{t}</span>{i < 7 && <ChevronRight aria-hidden className="absolute top-2 right-0 size-4 text-input" />}</li>)}</ol>
        <p className="mt-4 text-[13px] text-muted-foreground">Waiting and interviewing come from your job tracker, last 60 days, read <Ago at={d.tracker_at} />. {d.stages.Closed} more are closed.</p></Panel>
      <Panel>
        <div className="grid gap-8 lg:grid-cols-2">
          <div><div className="flex items-center gap-4"><Face name="Dale" className="size-24" /><div><h2 className="text-lg font-bold">Dale keeps watch</h2><p className="text-sm text-muted-foreground">{rick.status === 'working' ? <><Dot state="on" />Checking job sites and email now</> : `Checked at ${clock(new Date(d.watch.at))}. Goes again around ${clock(next)}.`}</p></div></div>
            <dl className="mt-5 grid max-w-sm grid-cols-2 gap-3">{([[w.employers, 'employers watched'], [w.looking.length, 'still working out']] as [number, string][]).map(([n, t]) => <div key={t} className="flex flex-col-reverse justify-end"><dt className="text-[13px] text-muted-foreground">{t}</dt><dd className="led text-3xl"><Num n={n} /></dd></div>)}</dl>
            <p className="mt-4 text-sm">{down.length ? <><Dot state="rest" />{many(down.length, 'site')} didn't answer: {[...new Set(down.map(siteName))].join(', ')}. He tries again next time.</> : 'Every site answered.'}</p></div>
          <Bars />
        </div>
        <div className="mt-6"><Lookup /></div>
        <div className="mt-3 divide-y divide-[#7d7d78]">
          {d.resting.length > 0 && <Fold title={`${many(d.resting.length, 'site')} resting after failing`}>{d.resting.map(r => <p key={r.name}>{siteName(r.name)}: back {day(new Date(r.until))}, {clock(new Date(r.until))}. {r.why}</p>)}</Fold>}
          <Fold title={`All ${many(w.employers, 'employer')}`}><Names all={w.names} /></Fold><Fold title={`${many(w.boards.length, 'job board search', 'job board searches')} and alert emails`}><Names all={[...w.boards, ...w.mail.map(m => 'Email: ' + m)]} /></Fold>
          {w.looking.length > 0 && <Fold title={`${many(w.looking.length, 'company', 'companies')} he can't read yet (the scouts look these up by name)`}><Names all={w.looking} /></Fold>}
        </div>
      </Panel>
      <Panel title="What he's learned" note={l.passed ? `From ${many(l.jobs, 'job')} so far, ${l.passed} of them passed over. The scouts get the likeliest jobs first.` : 'He starts once the scouts report which jobs they passed over and why.'}>
        {l.tuned_at && <p className="mb-4 text-sm">Last tune-up {day(new Date(l.tuned_at))}, {clock(new Date(l.tuned_at))}: {l.tuned_did}. {l.tuned_say}</p>}
        <div className="grid gap-6 lg:grid-cols-2">{!!l.answered?.length && <div><h3 className="mb-2 text-sm font-medium">Who wrote back</h3><div className="flex flex-wrap gap-1.5">{l.answered.map(x => <Tag key={x.employer + x.how}>{x.employer}: {x.how}</Tag>)}</div></div>}
          {l.passed > 0 && <>{taught('Looks first for', l.up, x => `${x.good}/${x.of}`, 'No favorites yet.')}{taught('Leaves for last', l.down, x => `${x.good}/${x.of}`, 'Nothing yet.')}{taught('Trying out new titles', l.trying, x => `${x.good} good, ${x.passed} passed`, 'None right now. He tries a title once scouts find good jobs under it at two employers.')}</>}</div>
      </Panel>
      {o && <Panel title="You online" note={<>Ned looks you up once a day, like a recruiter would. Last look: <Ago at={o.at} /></>} action={<Face name="Ned" />}>
        {o.first_page && <p className="mb-3 text-sm">First thing they see: {o.first_page}</p>}
        <Rows items={o.finds} max={5} empty="Nothing on his list." make={f => { const [t, tone] = label(SIGHT, f.status); return <li key={f.url + f.what} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-2 py-3"><div className="min-w-0 flex-1 basis-60"><strong className="font-semibold"><Out href={f.url}>{f.site}</Out></strong><p className="text-sm text-muted-foreground">{f.what}</p>{['open', 'refused'].includes(f.status) && f.fix ? <p className="mt-1 text-sm"><Out href={f.fix}>{f.status === 'refused' ? 'Ask Google to hide it' : 'Ask them to remove it'}</Out></p> : f.asked && f.status === 'asked' && <p className="text-[13px] text-muted-foreground">Asked {day(noon(f.asked))}</p>}</div><Tag tone={tone}>{t}</Tag></li> }} />
        {!!o.unchecked?.length && <p className="mt-3 text-[13px] text-muted-foreground">Couldn't check: {o.unchecked.join(', ')}.</p>}
      </Panel>}
    </div>
  )
}
