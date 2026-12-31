// The small pieces every view is built from: windows, tags, pixel portraits, clocks, lists and folds.
// Everything here is drawn like a desktop from about 1997; the colours and bevels themselves live in index.css.
import NumberFlow from '@number-flow/react'
import { ChevronRight, ExternalLink } from 'lucide-react'
import { type ComponentProps, type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { useHunt, useTick } from '@/lib/hunt'
import { ART } from '@/lib/icons'
import { ago, safe, type Tone } from '@/lib/words'
import type { Job } from '@/types'

const TONES: Record<Tone, string> = {
  plain: 'bg-[#c9c6bb] text-foreground', good: 'bg-good text-white', warn: 'bg-white text-bad', info: 'bg-blood text-white',
  quiet: 'bg-transparent text-muted-foreground', score: 'bg-[#ffffe1] text-foreground',
}
/** A small label. The words carry the meaning; the colour only helps. */
export const Tag = ({ tone = 'plain', children, className }: { tone?: Tone; children: ReactNode; className?: string }) => <Badge variant="outline" className={cn('h-6 px-2 text-[12.5px] font-medium', TONES[tone], className)}>{children}</Badge>

/** A section inside a program's window: a plain framed group with a heading. (Only the programs themselves look like
 *  windows; a window inside a window read as clutter.) `blood` makes the heading red, for things that need Drew. */
export function Panel({ title, note, action, children, className, blood, id }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; blood?: boolean; id?: string }) {
  return (
    <section id={id} className={cn('group-box', blood && 'group-alert', className)}>
      {title && <h2 className="group-title">{title}</h2>}
      <div className="group-body">
        {(note || action) && <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><p className="text-sm text-muted-foreground">{note}</p>{action}</div>}
        {children}
      </div>
    </section>
  )
}

/** "5 min ago", counting by itself. */
export function Ago({ at }: { at?: string }) { useTick(30000); return <time dateTime={at} title={at ? new Date(at).toLocaleString() : undefined}>{ago(at)}</time> }
/** A number that rolls to its new value. */
export const Num = ({ n, suffix }: { n: number; suffix?: string }) => <NumberFlow value={n} suffix={suffix} className="tabular-nums" />
/** The little lamp beside whoever is working: green and blinking, amber for resting, red for trouble, grey for idle. */
export const Dot = ({ state = 'idle' }: { state?: 'on' | 'rest' | 'off' | 'idle' }) => <span aria-hidden className={cn('mr-2 inline-block size-2.5 shrink-0 border border-black', { on: 'animate-pulse bg-[#35e04a]', rest: 'bg-[#e6c65a]', off: 'bg-bad', idle: 'bg-[#8a8a84]' }[state])} />

/** Each scout's colour in the race, the same everywhere. */
export const WASH: Record<string, string> = { Boone: '#b3201b', Sterling: '#3f6fa0', Marge: '#b5521c', Pip: '#1f5f59', Kiki: '#7a3f8f' }
/** Sets the colour of a `fill` bar inside this element. */
export const ink = (colour?: string) => (colour ? ({ '--fill': colour } as CSSProperties) : undefined)
/** A program's icon, by its key in lib/icons.ts. */
export const Art = ({ name, className }: { name: string; className?: string }) => <svg viewBox="0 0 32 32" aria-hidden className={cn('px flex-none', className)}>{(ART[name] ?? []).map(([fill, points], i) => <polygon key={i} fill={fill} points={points} />)}</svg>
// The crew's portraits: 48 x 48 pixel art, drawn by web/art/portraits.py into src/assets/faces, one file per person.
const SHOTS = import.meta.glob<string>('@/assets/faces/*.png', { eager: true, import: 'default' })
const shot = (name: string) => Object.entries(SHOTS).find(([path]) => path.endsWith(`/${name.toLowerCase().replace('. ', '-')}.png`))?.[1]
/** A crew member's portrait, by office name. Sizes that are a multiple of 48 px (48, 96, 144, 192) keep every pixel
 *  square; the border sits outside that. */
export function Face({ name, className }: { name: string; className?: string }) {
  const src = shot(name)
  return <span className={cn('box-content block size-12 shrink-0 overflow-hidden border-2 border-[#1b1b1b] bg-[#8b8e99]', className)}>{src && <img src={src} alt="" width={48} height={48} draggable={false} className="size-full [image-rendering:pixelated]" />}</span>
}


/** An outside link. An address that isn't https is shown as plain text. Extra props pass through, so it can also be a button. */
export function Out({ href, children, className, ...rest }: { href?: string; children: ReactNode; className?: string } & Omit<ComponentProps<'a'>, 'href'>) {
  const to = safe(href)
  return to ? <a {...rest} href={to} target="_blank" rel="noopener noreferrer" className={cn('inline-flex items-center gap-1 text-[#1f3f9a] underline underline-offset-2', className)}>{children}<ExternalLink className="size-3.5 shrink-0 opacity-70" /></a> : <>{children}</>
}

/** The money helper's verdict on a job (purse.js draws it). Opening it closes whatever panel it sits in, so the two never overlap. */
export function Money({ job, onOpen }: { job: Job; onOpen?: () => void }) {
  const spot = useRef<HTMLSpanElement>(null), known = [job.pay, job.location, job.employer, job.title].join('|')
  useEffect(() => { let chip: HTMLElement | null = null; try { chip = Purse.chip(job) } catch { /* the page works without it */ } spot.current?.replaceChildren(...(chip ? [chip] : [])) }, [known]) // eslint-disable-line
  return <span ref={spot} className="contents" onClickCapture={onOpen} />
}

/** One job in a list. The whole row opens its details. */
export function JobRow({ job, side, facts = [], need, title }: { job: Job; side?: ReactNode; facts?: ReactNode[]; need?: boolean; title?: string }) {
  const { show } = useHunt(), known = facts.filter(Boolean)
  return (
    <li className="pick group relative flex items-center gap-3 px-2 py-2.5">
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => show({ job, need })} className="block w-full text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-dotted focus-visible:after:outline-black">
          <span className="font-bold">{job.employer}</span> <span className="block sm:inline">{title ?? job.title}</span>
        </button>
        {/* Each fact is its own item, kept apart by space (not dots), and wraps whole. */}
        {known.length > 0 && <p className="mt-0.5 flex flex-wrap gap-x-4 text-[13px] text-muted-foreground">{known.map((f, i) => <span key={i}>{f}</span>)}</p>}
        {/* On a phone the tag sits under the text: beside it, a long one ("Thanks for applying. We will be in touch.")
            squeezed the job's name into one word per line. */}
        {side && <div className="mt-1.5 sm:hidden">{side}</div>}
      </div>
      {side && <span className="shrink-0 max-sm:hidden">{side}</span>}<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </li>
  )
}

/** A list in a white sunken box that starts short. "Show more" adds a page at a time. */
export function Rows<T>({ items, make, empty, max = 6, id }: { items: T[]; make: (x: T, i: number) => ReactNode; empty: string; max?: number; id?: string }) {
  const [far, set] = useState(max), left = items.length - far
  if (!items.length) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
  return <><ul id={id} className="well divide-y divide-[#c9c6bb]">{items.slice(0, far).map(make)}</ul>
    {(left > 0 || far > max) && <button type="button" className="btn mt-2 w-full text-sm" onClick={() => set(left > 0 ? far + 20 : max)}>{left > 0 ? `Show ${Math.min(20, left)} more of ${items.length}` : 'Show fewer'}</button>}</>
}

/** Something that stays folded until asked for. */
export const Fold = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <Accordion type="single" collapsible><AccordionItem value="x" className="border-b-0"><AccordionTrigger className="py-3 text-sm font-bold text-foreground hover:underline">{title}</AccordionTrigger><AccordionContent className="text-sm text-muted-foreground">{children}</AccordionContent></AccordionItem></Accordion>
)
/** One choice out of a few, as a row of push buttons; the chosen one stays pressed in (and keeps its weight: turning
 *  bold made it wider and pushed its neighbours sideways). It scrolls sideways when a phone is too narrow.
 *  `hints` gives a button a tooltip saying what its list holds. */
export function Pick({ options, value, onPick, label, hints }: { options: [string, string, number?][]; value: string; onPick: (v: string) => void; label: string; hints?: Record<string, string> }) {
  return <div role="group" aria-label={label} className="mb-3 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none]">
    {options.map(([key, name, n]) => <button key={key} type="button" aria-pressed={key === value} title={hints?.[key]} onClick={() => onPick(key)} className="btn shrink-0 text-sm">{name}{n !== undefined && <span className="tabular-nums opacity-70">{n}</span>}</button>)}
  </div>
}
/** The crown of the week's race. */
export const Crown = ({ className }: { className?: string }) => <svg viewBox="-1 -1 26 20" aria-hidden className={cn('h-4 w-5 shrink-0 fill-[#e6c65a] stroke-black', className)}><path d="M0 3l6 6 6-9 6 9 6-6-3 15H3z" /></svg>
