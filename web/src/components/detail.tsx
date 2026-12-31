// The panel that slides in with everything about one job or one crew member. From the right on a computer, from below on a phone.
import { useMediaQuery } from '@mantine/hooks'
import { FileText, Loader2, Send, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { draft, keep, needs, nextRound, send, useHunt } from '@/lib/hunt'
import { cap, clock, day, label, many, missing, noon, read, REPLY, RESULT, todo, walled, WHY } from '@/lib/words'
import type { Interview, Job } from '@/types'
import { Ago, Dot, Face, Fold, Money, Out, Tag } from './bits'

const Line = ({ name, children }: { name: string; children: ReactNode }) => children ? <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-3 py-2 text-sm"><dt className="text-muted-foreground">{name}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd></div> : null

/** The answer form for a stuck job. Yes/no questions are buttons; everything else is a text box. */
function Answer({ job }: { job: Job }) {
  const { d, refresh, show } = useHunt(), [busy, work] = useState(false)
  const maybe = job.result === 'unconfirmed', wall = walled(job), asks = maybe || wall ? [] : missing(job).length ? missing(job) : ['What should he know to finish this one?']
  const [words, write] = useState<Record<string, string>>(() => Object.fromEntries(asks.map(q => [q, draft(job.url + q)])))
  if (job.told) return <p className="well p-3 text-sm">{job.told === 'answer' ? `Got your answers. This job goes first${d.live ? ' as soon as Ms. Ledger is free' : d.asleep ? ' tomorrow morning' : ` at the next round, about ${clock(nextRound(d))}`}.` : job.told === 'applied' ? 'Got it: you applied. It moves to Sent at the next round.' : 'Got it: skipped. It leaves this list at the next round.'}</p>
  const put = (q: string, v: string) => { keep(job.url + q, v); write(w => ({ ...w, [q]: v })) }
  const tell = async (action: string, said: string) => {
    work(true)
    try { await send('/answer', { url: job.url, action, answers: action === 'answer' ? asks.map(q => [q, (words[q] ?? '').trim()]) : [] }); asks.forEach(q => keep(job.url + q, '')); toast.success(said, { description: `${job.employer}, ${job.title}` }); show(null); refresh() }
    catch (err) { console.error(err); toast.error("That didn't send", { description: 'Your text is still here. Try again.' }) }
    work(false)
  }
  return (
    <div className="space-y-5">
      {asks.map((q, i) => { const plain = q.replace(/\s*\(yes ?\/ ?no\)\s*$/i, ''); return /yes ?\/ ?no\)?[?.]?\s*$/i.test(q)
        ? <div key={q}><p id={`q${i}`} className="mb-2 text-sm font-bold">{plain}</p><ToggleGroup type="single" variant="outline" value={words[q]} onValueChange={v => v && put(q, v)} aria-labelledby={`q${i}`}>{['Yes', 'No'].map(v => <ToggleGroupItem key={v} value={v} className="h-11 min-w-20">{v}</ToggleGroupItem>)}</ToggleGroup></div>
        : <label key={q} className="block"><span className="mb-2 block text-sm font-bold">{plain.replace('What should he know', 'What should Ms. Ledger know')}</span><Textarea rows={2} value={words[q] ?? ''} onChange={e => put(q, e.target.value)} className="max-h-[40vh] text-base" /></label> })}
      {wall && <p className="text-sm">{job.needs === 'captcha' ? 'Ms. Ledger may not solve these. Open the job and apply yourself, or skip it.' : 'Make the account in the sign-up room and Ms. Ledger takes it from there. Or apply yourself from the link.'}</p>}
      {asks.length > 0 && <p className="text-[13px] text-muted-foreground">Ms. Ledger enters your words as you write them, and remembers facts for next time, but never legal or health answers. No passwords here.</p>}
      <div className="flex flex-wrap gap-2">
        {asks.length > 0 && <Button size="lg" disabled={busy || !asks.every(q => (words[q] ?? '').trim()) /* a question that arrived while this was open has no text yet */} onClick={() => tell('answer', 'Sent back to Ms. Ledger')}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Send it back</Button>}
        {wall && job.needs !== 'captcha' && <Button size="lg" asChild><a href="/door">Open the sign-up room</a></Button>}
        <Button size="lg" variant="outline" disabled={busy} onClick={() => tell('applied', 'Marked as applied')}>{maybe ? 'It went through' : 'I applied myself'}</Button>
        <AlertDialog>
          <AlertDialogTrigger asChild><Button size="lg" variant="ghost" disabled={busy}>Skip this job</Button></AlertDialogTrigger>
          <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Skip {job.employer}?</AlertDialogTitle><AlertDialogDescription>The crew won't apply to {job.title}, and it leaves your list.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Keep it</AlertDialogCancel><AlertDialogAction onClick={() => tell('skip', 'Skipped')}>Skip it</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  )
}

/** Everything known about one job. */
function JobDetail({ job, need }: { job: Job & Partial<Interview>; need?: boolean }) {
  const { show } = useHunt(), tag = need ? ([todo(job), job.told ? 'good' : 'warn'] as const) : job.verdict ? label(WHY, job.verdict) : job.day ? null : job.reply && job.reply !== 'received' ? label(REPLY, job.reply) : job.result ? RESULT[job.result] ?? label(REPLY, job.result) : null
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">{tag && <Tag tone={tag[1]}>{tag[0]}</Tag>}{!!job.score && <Tag tone="score">{job.score}/10 match</Tag>}{job.held && <Tag tone="warn">On hold: {job.held}</Tag>}<Money job={job} onOpen={() => show(null)} /></div>
      {(job.url || job.prep) && <div className="flex flex-wrap gap-2">{job.prep && <Button asChild><a href={job.prep} target="_blank" rel="noopener"><FileText />Open your prep sheet</a></Button>}{/^https:/.test(job.url) && <Button variant="outline" asChild><Out href={job.url} className="no-underline">Open the job</Out></Button>}</div>}
      <dl className="divide-y divide-border/60">
        <Line name="When">{job.day && [day(noon(job.day)), job.time].filter(Boolean).join(', ')}</Line><Line name="Where">{job.location || job.place}</Line><Line name="Pay">{job.pay}</Line>
        <Line name="Found by">{job.scout === 'Pile' ? 'Dale' : job.scout || job.who}</Line><Line name="Posted">{/^\d{4}-\d\d-\d\d$/.test(job.posted ?? '') ? day(noon(job.posted!)) : ''}</Line>
        <Line name={job.result === 'applied' ? 'Sent' : 'Last look'}>{job.at && <Ago at={job.at} />}</Line><Line name={job.scout ? `Why ${job.scout} picked it` : 'Why'}>{job.why}</Line><Line name="Note">{job.note}</Line><Line name="Not on your resume">{job.gaps?.join('; ')}</Line>
      </dl>
      {need && job.url && <Answer key={job.url} job={job} />}
      {!!job.answers?.length && <Fold title={`See all ${job.answers.length} answers`}><dl className="space-y-3">{job.answers.map(([q, a], i) => <div key={i}><dt>{q}</dt><dd className="text-foreground">{String(a)}</dd></div>)}</dl></Fold>}
    </div>
  )
}

/** One crew member: the job, what is happening now, and what was used and done lately. */
function MateDetail({ name }: { name: string }) {
  const { d } = useHunt(), a = d.crew.find(x => x.name === name)!, r = d.board.find(x => x.scout === name), used = d.spend.week.find(x => x.who === name), log = d.events.filter(e => e.who === name).slice(0, 8)
  return (
    <div className="space-y-5">
      <Face name={name} className="mx-auto size-48" />
      <p className="text-sm"><Dot state={a.status === 'working' ? 'on' : a.status === 'resting' ? 'rest' : 'idle'} />{a.status === 'working' ? <>{cap(a.doing)}, started <Ago at={a.since} /></> : a.status === 'resting' ? `Allowance used up. Back ${a.next}` : a.next}</p>
      {a.hold && <p className="text-sm text-bad">{a.hold}</p>}
      <dl className="divide-y divide-border/60">
        <Line name="Last time">{a.result && <>{a.result}, <Ago at={a.last} /></>}</Line>{r && <><Line name="Hunts">{cap(r.turf)}</Line><Line name="This week">{`${many(r.race.points, 'point')}, ${many(r.race.found, 'good find')}`}</Line><Line name="Career">{`${many(r.points, 'point')}, ${many(r.applied, 'application')}, ${many(r.interview, 'interview')}`}</Line></>}
        <Line name="Plan used">{used && `$${used.usd.toFixed(2)} in ${many(used.trips, 'trip')} this week. A ruler, not a bill.`}</Line>
      </dl>
      {log.length > 0 && <div><h3 className="mb-1 text-sm font-medium">Lately</h3><ul className="divide-y divide-border/60">{log.map((e, i) => { const x = read(e); return <li key={i} className="flex justify-between gap-4 py-2 text-sm"><span className="min-w-0 [overflow-wrap:anywhere]">{x.title}</span><span className="shrink-0 text-muted-foreground"><Ago at={e.at} /></span></li> })}</ul></div>}
    </div>
  )
}

/** The sliding panel itself. It keeps showing the last thing while it slides out. */
export function Details() {
  const { d, detail, show } = useHunt(), wide = useMediaQuery('(min-width: 768px)', true, { getInitialValueInEffect: false }), [last, hold] = useState(detail)
  if (detail && detail !== last) hold(detail)
  const x = detail ?? last
  // A job that needs Drew is looked up again, so the panel notices when it has been answered.
  const job = x && 'job' in x ? (x.need && !!x.job.url /* a broken-thing row has no address, and matching on '' always found the first one */ && needs(d).asks.concat(needs(d).signs).find(j => j.url === x.job.url)) || x.job : null, mate = x && 'mate' in x ? x.mate : ''
  return (
    <Drawer open={!!detail} onOpenChange={o => !o && show(null)} direction={wide ? 'right' : 'bottom'} handleOnly={!wide ? false : true}>
      <DrawerContent className="border-border bg-popover data-[vaul-drawer-direction=bottom]:max-h-[90dvh] data-[vaul-drawer-direction=bottom]:rounded-t-2xl data-[vaul-drawer-direction=right]:w-full data-[vaul-drawer-direction=right]:sm:max-w-[520px]">
        <DrawerHeader className="flex-row items-start justify-between gap-4 p-5 pb-3 text-left group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
          <div className="min-w-0"><DrawerTitle className="text-xl leading-snug">{job?.employer ?? mate}</DrawerTitle><DrawerDescription className="text-[15px]">{job?.title ?? cap(d.crew.find(a => a.name === mate)?.role)}</DrawerDescription></div>
          <DrawerClose asChild><Button variant="ghost" size="icon-lg" aria-label="Close"><X /></Button></DrawerClose>
        </DrawerHeader>
        <div className="overflow-y-auto overscroll-contain px-5 pb-[max(2rem,env(safe-area-inset-bottom))] select-text" data-vaul-no-drag>{job ? <JobDetail job={job} need={x && 'need' in x ? x.need : false} /> : mate ? <MateDetail name={mate} /> : null}</div>
      </DrawerContent>
    </Drawer>
  )
}
