// The crew: how hard they work, who is doing what, where the plan went, and careers.
import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { Ago, Dot, Face, Fold, Panel } from '@/components/bits'
import { Slider } from '@/components/ui/slider'
import { send, useHunt } from '@/lib/hunt'
import { estimate, GEARS, round } from '@/lib/pace'
import { ago, cap, many } from '@/lib/words'

/** One slider with four settings, and the week as one bar: used so far, then what is still to come. */
function Effort() {
  const { d, refresh } = useHunt(), touched = useRef(0), [{ apps, share }, turn] = useState(d.dial)
  // A refresh can't pull the thumb back for six seconds after Drew moved it.
  useEffect(() => { if (Date.now() - touched.current > 6000) turn(d.dial) }, [d.dial.apps, d.dial.share, d.now]) // eslint-disable-line
  const e = estimate(d.pace, d.tight, apps, share), exact = GEARS.findIndex(g => g[1] === apps && g[2] === share), near = exact >= 0 ? exact : GEARS.reduce((best, g, i) => (Math.abs(g[1] - apps) < Math.abs(GEARS[best][1] - apps) ? i : best), 0), scale = Math.max(100, e.end)
  const move = (to: Partial<typeof d.dial>) => { touched.current = Date.now(); turn(x => ({ ...x, ...to })) }
  const save = async (to: Partial<typeof d.dial>) => { move(to); try { await send('/dial', to); toast.success('Saved'); refresh() } catch (err) { console.error(err); touched.current = 0; turn(d.dial); toast.error("That didn't save", { description: 'Try again.' }) } }
  const gear = (i: number) => ({ apps: GEARS[i][1], share: GEARS[i][2] }), bars: [string, number][] = [['fill', e.now], ['bg-[repeating-linear-gradient(118deg,#7d7d78_0_2px,#d9d6cb_2px_6px)]', e.more]]
  return (
    <Panel title="How hard they work" note={apps ? `Up to ${many(apps, 'application')} a day` : 'No applications. The scouts keep looking.'}>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <div><p className="led mb-4 text-[40px]">{exact >= 0 ? GEARS[exact][0] : 'Your own mix'}</p>
          <Slider min={0} max={3} step={1} value={[near]} aria-label="How hard they work" onValueChange={([i]) => move(gear(i))} onValueCommit={([i]) => save(gear(i))} className="py-3 [&_[data-slot=slider-thumb]]:size-6" />
          <div className="mt-1 flex justify-between">{GEARS.map(([name], i) => <button key={name} type="button" aria-pressed={i === exact} onClick={() => save(gear(i))} className={cn('min-h-10 w-16 text-sm first:text-left last:text-right', i === exact ? 'font-bold underline' : 'text-muted-foreground hover:text-foreground')}>{name}</button>)}</div></div>
        <div><p className={cn('text-lg font-semibold', e.bad && 'text-bad')} role="status">{e.verdict}</p>
          <div aria-hidden className="track my-3 flex h-5">{bars.map(([c, n]) => <motion.i key={c} className={cn('block h-full shrink-0', c)} animate={{ width: `${(100 * n) / scale}%` }} transition={{ type: 'spring', bounce: 0, duration: 0.6 }} />)}</div>
          <p className="text-sm">{round(e.now)}% of your week is used. About {round(Math.min(100, e.end))}% by {new Date(d.resets).toLocaleString([], { weekday: 'long' })}, when it starts over.</p>
          {d.tight && <p className="mt-1 text-[13px] text-bad">Claude said the plan was full this week, so the crew is on half its share.</p>}</div>
      </div>
      <Fold title="Fine tune"><p className="mb-4">A full week like this takes about {round(Math.min(100, e.full))}%. {d.pace.own_known ? `That counts your own use, ${round(d.pace.own)}% a day lately.` : 'That counts 5% a day for you, a guess until it has watched you for a day.'} {d.pace.read ? `Read from Claude ${ago(d.pace.read.at)}.` : 'Waiting for the first reading from Claude.'}</p><div className="grid gap-6 pt-1 text-foreground lg:grid-cols-2 lg:gap-10">
        <div><p className="mb-3 flex justify-between"><span>Applications a day, at most</span><b>{apps || 'None'}</b></p><Slider min={0} max={20} step={1} value={[apps]} aria-label="Applications a day, at most" onValueChange={([v]) => move({ apps: v })} onValueCommit={([v]) => save({ apps: v })} className="py-3" /></div>
        <div><p className="mb-3 flex justify-between"><span>Most of your weekly plan they may use</span><b>{share}%</b></p><Slider min={5} max={100} step={5} value={[share]} aria-label="Most of your weekly plan they may use" onValueChange={([v]) => move({ share: v })} onValueCommit={([v]) => save({ share: v })} className="py-3" /></div>
      </div></Fold>
    </Panel>
  )
}

const CELL = 'border-t border-[#c9c6bb] px-2 py-1.5 text-right tabular-nums first:text-left'
const Grid = ({ head, rows }: { head: string[]; rows: (string | number)[][] }) => <div className="well overflow-x-auto"><table className="w-full text-sm text-foreground"><thead><tr className="bg-[#b9b6ab]">{head.map(h => <th key={h} className="border border-t-white border-r-[#7d7d78] border-b-[#7d7d78] border-l-white px-2 py-1 text-right text-[13px] font-bold first:text-left">{h}</th>)}</tr></thead><tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => <td key={i} className={CELL}>{c}</td>)}</tr>)}</tbody></table></div>

export function Crew() {
  const { d, show } = useHunt(), usd = (n: number) => `$${n.toFixed(2)}`
  return (
    <div className="space-y-4">
      <Effort />
      <div className="grid gap-4 sm:grid-cols-2">{d.crew.map(a => (
        <button key={a.name} type="button" onClick={() => show({ mate: a.name })} className="panel flex items-center gap-3 p-2 text-left sm:gap-4 sm:p-3">
          <Face name={a.name} className="size-12 sm:size-24" /><span className="min-w-0"><strong className="block font-bold">{a.name}</strong><span className="block text-[13px] text-muted-foreground">{cap(a.role)}</span><span className="mt-1 block text-[13px]"><Dot state={a.status === 'working' ? 'on' : a.status === 'resting' ? 'rest' : 'idle'} />{a.status === 'working' ? cap(a.doing) : a.status === 'resting' ? `Back ${a.next}` : a.last ? <>Last out <Ago at={a.last} /></> : a.next}</span></span>
        </button>))}</div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Careers" note="Everything a scout has earned, race or not"><Grid head={['Scout', 'Points', 'Finds', 'Sent', 'Interviews', 'Crowns']} rows={[...d.board].sort((a, b) => b.points - a.points).map(r => [r.scout, r.points, r.found, r.applied, r.interview, r.crowns])} />
          {d.crowns.length > 0 && <><h3 className="mt-5 mb-2 text-sm font-medium">Past champions</h3><ul className="space-y-2">{d.crowns.map(c => <li key={c.week} className="flex items-center gap-3 text-sm">{c.scouts.map(n => <Face key={n} name={n} />)}<span><strong className="block">{c.scouts.join(' and ')}</strong><span className="text-muted-foreground">Week of {new Date(c.week + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric' })}, {many(c.points, 'point')}</span></span></li>)}</ul></>}</Panel>
        <Panel title="Where your plan went this week" note="Claude Code's own estimate, used as a ruler. Nothing is billed.">{d.spend.week.length ? <Grid head={['Who', 'Trips', 'Used', 'Per trip']} rows={d.spend.week.map(r => [r.who, r.trips, usd(r.usd), usd(r.usd / r.trips)])} /> : <p className="text-sm text-muted-foreground">Nothing yet this week.</p>}</Panel>
      </div>
    </div>
  )
}
