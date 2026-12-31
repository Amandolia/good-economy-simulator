// Search everything from one box (Cmd K, Ctrl K or the button): pages, crew, jobs, the companies Dale watches, and the pinball table.
import { DoorOpen, Eye, Gamepad2, type LucideIcon, Play } from 'lucide-react'
import { useState } from 'react'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { needs, useHunt } from '@/lib/hunt'
import { cap } from '@/lib/words'
import type { Job } from '@/types'
import { Face } from './bits'
import { runNow } from './run'

export function Palette({ open, set, tabs, play }: { open: boolean; set: (o: boolean) => void; tabs: [string, string, LucideIcon, string?][]; play: () => void }) {
  const { d, show, go, refresh } = useHunt(), [q, ask] = useState(''), words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = (...t: (string | undefined)[]) => { const all = t.join(' ').toLowerCase(); return words.every(w => all.includes(w)) }
  const pick = (what: () => void) => () => { set(false); ask(''); what() }, { asks, signs } = needs(d), seen = new Set<string>()
  // Best known first, so a job that needs Drew never shows up as a plain lead.
  const jobs = ([...[...asks, ...signs].map(j => ['Needs you', j, true]), ...d.interviews.map(j => ['Interview', j]), ...d.queue.map(j => ['In line', j]), ...d.jobs.map(j => [j.result === 'applied' ? 'Sent' : 'Checked', j]), ...d.waiting.map(j => ['Lead', j])] as [string, Job, boolean?][])
    .filter(([, j]) => { const k = j.employer + j.title; return !seen.has(k) && !!seen.add(k) && hit(j.employer, j.title, j.location) }).slice(0, words.length ? 20 : 6)
  const mates = d.crew.filter(a => hit(a.name, a.role)), pages = tabs.filter(([, n]) => hit(n)), watched = q.trim().length > 1 ? d.watching.names.filter(n => hit(n)).slice(0, 8) : [], unread = q.trim().length > 1 ? d.watching.looking.filter(n => hit(n)).slice(0, 4) : []
  const links: [string, string, LucideIcon][] = [['Open the sign-up room', '/door', DoorOpen]]
  return (
    <CommandDialog open={open} onOpenChange={o => { set(o); if (!o) ask('') }} title="Search" description="Find a job, a company or a page">
      <CommandInput value={q} onValueChange={ask} placeholder="Search jobs, companies, crew…" className="text-base" />
      <CommandList className="max-h-[60dvh]"><CommandEmpty>Nothing matches.</CommandEmpty>
        {jobs.length > 0 && <CommandGroup heading="Jobs">{jobs.map(([kind, j, need], i) => <CommandItem key={i} value={`job ${i}`} onSelect={pick(() => show({ job: j, need }))}><span className="min-w-0 flex-1 truncate"><b className="font-semibold">{j.employer}</b> <span className="text-muted-foreground">{j.title}</span></span><span className="text-xs text-muted-foreground">{kind}</span></CommandItem>)}</CommandGroup>}
        {(pages.length > 0 || hit('Play pinball: Firm Handshake') || (!d.live && hit('Run now'))) && <CommandGroup heading="Go to">{!d.live && hit('Run now') && <CommandItem value="run now" onSelect={pick(() => runNow(refresh))}><Play />Run now</CommandItem>}{pages.map(([k, n, Icon]) => <CommandItem key={k} value={`page ${k}`} onSelect={pick(() => go(k))}><Icon />{n}</CommandItem>)}{hit('Play pinball: Firm Handshake') && <CommandItem value="pinball" onSelect={pick(play)}><Gamepad2 />Play pinball</CommandItem>}{links.filter(([n]) => hit(n)).map(([n, to, Icon]) => <CommandItem key={n} value={n} onSelect={pick(() => to[0] === '/' ? location.assign(to) : window.open(to, '_blank', 'noopener'))}><Icon />{n}</CommandItem>)}</CommandGroup>}
        {mates.length > 0 && <CommandGroup heading="Crew">{mates.map(a => <CommandItem key={a.name} value={`crew ${a.name}`} onSelect={pick(() => show({ mate: a.name }))}><Face name={a.name} className="size-6 border" />{a.name}<span className="truncate text-xs text-muted-foreground">{cap(a.role)}</span></CommandItem>)}</CommandGroup>}
        {watched.length + unread.length > 0 && <CommandGroup heading="Companies">{[...watched.map(n => [n, 'Dale watches it']), ...unread.map(n => [n, "Can't be read yet"])].map(([n, say]) => <CommandItem key={n + say} value={`company ${n}`} onSelect={pick(() => go('watch'))}><Eye />{n}<span className="ml-auto text-xs text-muted-foreground">{say}</span></CommandItem>)}</CommandGroup>}
      </CommandList>
    </CommandDialog>
  )
}
