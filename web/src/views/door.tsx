// The sign-up room: the applying browser (Ms. Ledger's), shown live, so Drew can make accounts and sign in from any of his devices.
// Clicks and typing go straight to that browser and are kept nowhere. door.py runs the room.
import { useDisclosure } from '@mantine/hooks'
import { ArrowLeft, ArrowRight, CornerDownLeft, Delete, DoorOpen, Eraser, Eye, EyeOff, Loader2, ShieldAlert, ShieldCheck, Undo2 } from 'lucide-react'
import { motion } from 'motion/react'
import { type ClipboardEvent, type KeyboardEvent, type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { toast, Toaster } from 'sonner'
import { cn } from 'cn'
import { Face } from '@/components/bits'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { send as post } from '@/lib/hunt'
import { many } from '@/lib/words'
import type { Room } from '@/types'

const KIND: Record<string, string> = { new: 'Make a new account here.', signin: 'You already have an account here. Sign in.', code: 'No password here: ask for the emailed code and type it in.', closed: 'This posting looks closed. Skip it, or have a look.' }
const KEYS = ['Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']
const WIDE = 1440, TALL = 1000                                              // the size of the invisible screen in door.py
const Step = ({ n, children }: { n: number; children: ReactNode }) => <li className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center bg-primary text-xs font-bold text-primary-foreground">{n}</span><span className="text-sm leading-6">{children}</span></li>

export function Door() {
  const [r, set] = useState<Room | null>(null), [lost, lose] = useState(false), [opening, wait] = useState(0), [text, write] = useState(''), [plain, { toggle }] = useDisclosure(false), [moving, hold] = useState(false), [film, roll] = useState(0)
  const line = useRef(Promise.resolve(true)), screen = useRef<HTMLImageElement>(null), rolled = useRef(0)
  // Orders go one at a time, so letters can't arrive out of order.
  const send = useCallback((order: unknown) => (line.current = line.current.then(async () => { try { await post('/door', order, 20000); return true } catch { toast.error("That didn't go through", { id: 'door', description: 'Try again.' }); return false } })), [])
  const look = useCallback(async () => { try { const d: Room = await (await fetch('/door/state', { signal: AbortSignal.timeout(8000) })).json(); set(d); lose(false); if (d.open) wait(0) } catch { lose(true) } }, [])
  useEffect(() => { look(); const t = setInterval(look, 2000); return () => clearInterval(t) }, [look])
  useEffect(() => { if (r?.open) roll(Date.now()) }, [r?.open])
  const spot = (e: { clientX: number; clientY: number }) => { const b = screen.current!.getBoundingClientRect(), to = (v: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(v * size))); return { x: to((e.clientX - b.left) / b.width, WIDE), y: to((e.clientY - b.top) / b.height, TALL) } }
  // The wheel scrolls that browser, at most five times a second. Hold Shift to scroll this page instead.
  useEffect(() => { const s = screen.current; if (!s) return
    const wheel = (e: WheelEvent) => { if (e.shiftKey) return; e.preventDefault(); if (Date.now() - rolled.current > 200 && Math.abs(e.deltaY) > 2) { rolled.current = Date.now(); send({ ...spot(e), scroll: e.deltaY > 0 ? 'down' : 'up' }) } }
    s.addEventListener('wheel', wheel, { passive: false }); return () => s.removeEventListener('wheel', wheel) }, [film, send])
  const click = (e: MouseEvent) => { screen.current?.focus({ preventScroll: true }); send(spot(e)) }
  const key = (e: KeyboardEvent) => {                                       // typing straight into the picture
    if ((e.metaKey || e.ctrlKey) && e.key === 'a') { e.preventDefault(); return void send({ key: 'SelectAll' }) }
    if (e.metaKey || e.ctrlKey) return                                      // paste is handled below; the rest stays with this browser
    if (KEYS.includes(e.key)) { e.preventDefault(); send({ key: e.key === 'Tab' && e.shiftKey ? 'BackTab' : e.key }) } else if (e.key.length === 1) { e.preventDefault(); send({ text: e.key }) } }
  const paste = (e: ClipboardEvent) => { e.preventDefault(); const t = e.clipboardData.getData('text').trim(); if (t) send({ text: t }) }
  const move = async (what: string) => { hold(true); write(''); await send({ do: what }); setTimeout(() => { hold(false); look() }, 1500) }
  const waiting = opening > 0 && Date.now() - opening < 25000
  const shell = (body: ReactNode) => <div className="mx-auto max-w-[1500px] px-4 pt-4 pb-10 sm:px-6"><a href="/" className="btn mb-3 text-sm"><ArrowLeft className="size-4" />Back to the hunt</a>{body}<Toaster theme="light" position="top-center" /></div>
  if (!r?.open) return shell(
    <main className="panel mx-auto mt-[8vh] max-w-lg p-8 text-center"><Face name="Otis" className="mx-auto mb-4 size-36" />
      <h1 className="font-title text-3xl">Sign-up room</h1>
      <p className="mt-2 text-muted-foreground" role="status">{lost ? "Can't reach the Fedora PC. Is Tailscale on?" : !r ? 'Checking…' : waiting ? 'Opening. This takes a few seconds…' : !r.waiting ? 'No job is waiting for an account.' : r.busy ? "The crew is in the middle of a round and needs the browser. This opens up when they're done, usually within a few minutes." : `${many(r.waiting, 'site')} waiting. Otis makes the accounts by himself each round, passwords included. These are the ones that need you: a human check or an emailed code. Ms. Ledger applies when you close the room.`}</p>
      {!lost && r && !!r.unsaved && <p className="mt-3 text-sm" role="status">{many(r.unsaved, 'new account')} for Bitwarden. Your Mac asks for Touch ID within a minute.</p>}
      {!lost && r && (waiting ? <Loader2 className="mx-auto mt-6 size-6 animate-spin text-muted-foreground" /> : !r.busy && !!r.waiting && <Button size="lg" className="mt-6 h-12 px-8 text-base" onClick={() => { wait(Date.now()); send({ do: 'open' }) }}><DoorOpen />Open it</Button>)}</main>)
  return shell(
    <main className="grid items-start gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
      <section className="panel space-y-4 p-5">
        <div><div className="mb-3 flex items-center gap-3 text-[13px] text-muted-foreground"><span className="shrink-0">{r.at} of {r.of}</span><span className="track h-3.5 flex-1"><motion.span className="fill" initial={false} animate={{ width: `${(100 * (r.at ?? 0)) / Math.max(1, r.of ?? 1)}%` }} /></span></div>
          <h1 className="text-xl font-semibold tracking-tight">{r.employer}</h1><p className="text-muted-foreground">{r.title}</p></div>
        {!r.setup && <p className={cn('flex gap-2 rounded-lg border p-3 text-sm', r.known ? 'border-border bg-white' : 'border-black bg-[#ffffe1] text-foreground')}>{r.known ? <ShieldCheck className="size-5 shrink-0 text-good" /> : <ShieldAlert className="size-5 shrink-0" />}<span className="min-w-0 [overflow-wrap:anywhere]">{r.known ? <>On <b>{r.site}</b>. Check that the address bar says the same.</> : <>On <b>{r.site}</b>. I don't know this site, so make sure it's really theirs before you type a password.</>}</span></p>}
        <p className="text-sm">{[r.setup ? '' : r.found ? KIND[r.kind ?? ''] : "Otis hasn't found the sign-up page yet. This is the job's own page: press Apply there.", r.steps].filter(Boolean).join(' ')}</p>
        {/* While Otis works alone there is nothing to press: the buttons below would only confuse. */}
        {r.auto && <p className="flex items-center gap-2 text-sm font-semibold" role="status"><Loader2 className="size-4 animate-spin" />Otis is making this account by himself. Just watch.</p>}
        {!r.auto && !r.setup && r.kind === 'new' && <ol className="space-y-2"><Step n={1}>Otis fills in the form and types a password he made. He keeps it for you.</Step><Step n={2}>Do any "I am human" check or emailed code in the picture.</Step><Step n={3}>When you are signed in, press the button below.</Step></ol>}
        <div className={cn('flex flex-wrap gap-2', r.auto && 'hidden')}><Button size="lg" className="h-11 w-full" disabled={moving} onClick={() => move('next')}>{r.setup ? 'Bitwarden is ready, go on' : "I'm signed in, next site"}<ArrowRight /></Button><Button size="lg" variant="outline" className="flex-1" disabled={moving} onClick={() => move('skip')}>Skip for now</Button><Button size="lg" variant="outline" className="flex-1" disabled={moving} onClick={() => move('close')}>Close the room</Button></div>
        <div className="space-y-2 border-t border-border pt-4"><p className="text-[13px] text-muted-foreground">Something missing? Click its box in the picture, then press one of these.</p>
          <div className="flex flex-wrap gap-2">{Object.entries(r.me ?? {}).map(([name, words]) => <Button key={name} variant="secondary" className="h-10" onClick={() => send({ text: words })}>{name}</Button>)}</div>
          <form className="flex gap-2" onSubmit={async e => { e.preventDefault(); if (text && await send({ text })) write('') }}><div className="relative flex-1"><Input type={plain ? 'text' : 'password'} value={text} onChange={e => write(e.target.value)} autoComplete="off" maxLength={300} aria-label="Text to put in the page" placeholder="Type or paste here" className="h-11 pr-11 text-base" /><Button type="button" variant="ghost" size="icon" aria-label={plain ? 'Hide the text' : 'Show the text'} onClick={toggle} className="absolute top-1 right-1">{plain ? <EyeOff /> : <Eye />}</Button></div><Button className="h-11">Put it in</Button></form>
          <div className="flex flex-wrap gap-2">{([['Tab', ArrowRight, ['Tab']], ['Enter', CornerDownLeft, ['Enter']], ['Delete', Delete, ['Backspace']], ['Clear the box', Eraser, ['SelectAll', 'Delete']], ['Go back', Undo2, ['Back']]] as const).map(([name, Icon, keys]) => <Button key={name} variant="outline" className="h-10" onClick={() => keys.forEach(k => send({ key: k }))}><Icon />{name}</Button>)}
            {/* Scrolling that browser by buttons: a phone has no mouse wheel, and a long form was out of reach without them. */}
            {(['up', 'down'] as const).map(way => <Button key={way} variant="outline" className="h-10" onClick={() => send({ x: WIDE / 2, y: TALL / 2, scroll: way })}>Scroll {way}</Button>)}</div></div>
      </section>
      {film > 0 && <img key={film} ref={screen} src={`/door/screen?${film}`} alt="The browser, live" tabIndex={0} draggable={false} onClick={click} onKeyDown={key} onPaste={paste} onError={() => setTimeout(() => roll(Date.now()), 2000)} className="order-first block aspect-[1440/1000] w-full cursor-pointer border-2 border-[#1b1b1b] bg-white outline-offset-2 focus:outline-2 focus:outline-dotted focus:outline-black xl:order-none" />}
    </main>)
}
