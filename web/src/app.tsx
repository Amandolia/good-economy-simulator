// The status page, dressed as a desktop computer from about 1997 and called Good Economy Simulator.
// On a wide screen it is a real desktop: every view is a program that opens in its own window, which you can drag,
// resize, minimise, maximise and close. Icons down the left and the Programs menu open them, and the panel along the
// bottom lists what is open. On a phone or a narrow window there is no room for that, so one program shows at a time
// and the bottom panel switches between them.
// The program in front is in the address (#jobs/sent), so the back button and bookmarks work.
import { useHotkeys, useMediaQuery } from '@mantine/hooks'
import { Activity as Pulse, Binoculars, BriefcaseBusiness, House, type LucideIcon, MonitorDot, Search, Users } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { toast, Toaster } from 'sonner'
import { Art, Crown, Dot, Face } from '@/components/bits'
import { Details } from '@/components/detail'
import { Palette } from '@/components/palette'
import { RunButton } from '@/components/run'
import { TooltipProvider } from '@/components/ui/tooltip'
import { boot, bootOn, bootToggle } from '@/lib/boot'
import { type Detail, needs, Provider, useData, useHunt, useTick } from '@/lib/hunt'
import { ago, clock } from '@/lib/words'
import { Activity } from '@/views/activity'
import { Crew } from '@/views/crew'
import { Home } from '@/views/home'
import { Jobs } from '@/views/jobs'
import { Keygen } from '@/views/keygen'
import { Larp } from '@/views/larp'
import { SetupWizard } from '@/views/setup'
import { Watch } from '@/views/watch'

// Each view: its address, its name, the icon search uses, and its icon on the desktop.
const TABS: [string, string, LucideIcon, string][] = [['home', 'Dashboard', House, 'today'], ['jobs', 'Applications', BriefcaseBusiness, 'jobs'], ['crew', 'Agents', Users, 'crew'], ['watch', 'Job Scanner', Binoculars, 'watch'], ['activity', 'History', Pulse, 'log'], ['larp', 'LARP Station', MonitorDot, 'larp']]
/** The short name each view goes by on a phone's bottom panel, where the program names don't fit. */
const SHORT: Record<string, string> = { home: 'Home', jobs: 'Apps', crew: 'Agents', watch: 'Scanner', activity: 'History', larp: 'LARP' }
/** Every program that opens in a window: the views, then the extras (pinball, keygen, and the Setup Wizard). */
const PROGRAMS: [string, string, string][] = [...TABS.map(([k, n, , i]) => [k, n, i] as [string, string, string]), ['pinball', 'Pinball', 'pinball'], ['keygen', 'keygen.exe', 'keygen'], ['setup', 'Setup Wizard', 'setup']]
/** Programs that are not views: they have no address of their own, and on a phone they open over the page. */
const EXTRA = ['pinball', 'keygen', 'setup']
// ---------- wallpaper ----------
/** The desktop backgrounds on offer in the right-click menu: the name the stylesheet knows each by, then its label. */
const WALLS: [string, string][] = [['weave', 'Slate weave'], ['teal', 'Plain teal'], ['bricks', 'Brick wall'], ['grid', 'Blueprint'], ['clouds', 'Clouds'], ['dusk', 'Dusk'], ['stars', 'Night sky'], ['cart', 'Hot dog cart'], ['neon', 'Neon grid'], ['phosphor', 'Green phosphor'], ['carbon', 'Carbon fibre'], ['aurora', 'Aurora'], ['ember', 'Ember'], ['abyss', 'Abyss'], ['circuit', 'Circuit board']]
const WALL = 'ges wallpaper'                                         // where this browser remembers the choice
/** The wallpaper picked last time, or the first one. */
const wallNow = () => { try { const w = localStorage.getItem(WALL); return w && WALLS.some(x => x[0] === w) ? w : 'weave' } catch { return 'weave' } }
document.documentElement.dataset.wall = wallNow()                    // set before anything is drawn, so the page never flashes the wrong one

const OFFICE = ['Boone', 'Sterling', 'Marge', 'Ms. Ledger', 'Dot', 'Pip', 'Kiki', 'Dale', 'Ned', 'Otis']
const JOBS = ['sent', 'replies', 'leads', 'verdicts', 'not']
const place = () => { const [tab, sub] = location.hash.slice(1).split('/'); return { tab: TABS.some(t => t[0] === tab) ? tab : 'home', sub: JOBS.includes(sub) ? sub : 'sent' } }

// ---------- windows ----------
/** Where one program's window is and what state it is in. z is its place in the stack: the highest is in front. */
type Box = { open: boolean; min: boolean; max: boolean; x: number; y: number; w: number; h: number; z: number }
const KEPT = 'ges windows'                                           // where this browser remembers the layout
/** The first layout: each window a little down and right of the last, sized to the screen. Pinball is tall and narrow. */
function firstBoxes(): Record<string, Box> {
  const W = innerWidth, H = innerHeight - 46, out: Record<string, Box> = {}
  PROGRAMS.forEach(([id], i) => { const x = 112 + i * 22, y = 8 + i * 18; out[id] = { open: false, min: false, max: false, x, y, w: Math.max(480, Math.min(1180, W - x - 12)), h: Math.max(320, H - y - 10), z: 0 } })
  const ph = Math.max(420, H - 24); out.pinball = { ...out.pinball, x: Math.max(112, Math.round((W - ph * 1.08) / 2)), y: 8, w: Math.round(ph * 1.08), h: ph }
  out.keygen = { ...out.keygen, x: Math.max(112, Math.round((W - 730) / 2) + 40), y: 24, w: Math.min(730, W - 120), h: Math.min(530, Math.max(420, H - 40)) }   // the keygen is a small fixed box: picture on the left, controls on the right
  out.setup = { ...out.setup, x: Math.max(112, Math.round((W - 760) / 2) + 20), y: 20, w: Math.min(760, W - 120), h: Math.min(540, Math.max(440, H - 36)) }
  out.larp = { ...out.larp, x: 112, y: 8, w: Math.max(480, W - 124), h: Math.max(320, H - 18), max: true }   // the big screen starts full-size
  return out
}
/** The remembered layout, if it still fits this screen; otherwise the first layout. */
function loadBoxes(): Record<string, Box> {
  const fresh = firstBoxes()
  let first = true   // a browser that has never seen the page gets the Dashboard open, so it does not start on an empty desk
  try { first = localStorage.getItem(KEPT) === null } catch { /* private window */ }
  if (first) fresh.home = { ...fresh.home, open: true, z: 1 }
  try { const kept = JSON.parse(localStorage.getItem(KEPT) ?? '{}'); for (const id in fresh) { const k = kept[id]; if (k && [k.x, k.y, k.w, k.h].every(Number.isFinite) && k.x <= innerWidth - 80 && k.y <= innerHeight - 90) fresh[id] = { ...fresh[id], ...k, min: false }; else if (k) fresh[id] = { ...fresh[id], open: !!k.open, z: Number.isFinite(k.z) ? k.z : 0 } /* it no longer fits this screen: first place and size, but still open */ } } catch { /* nothing kept */ }
  fresh.keygen = { ...fresh.keygen, w: firstBoxes().keygen.w, h: firstBoxes().keygen.h, max: false }   // its size is fixed, whatever was remembered
  fresh.keygen.open = false // the keygen plays music, and a browser only allows sound after a click, so it never reopens by itself
  fresh.larp.open = false   // LARP Station fills the screen, so it only ever opens when asked, never because it was open last time
  return fresh
}
// The same rule for the address: a page loaded (or reloaded after an update) while it says LARP Station starts on the Dashboard.
if (location.hash.slice(1).split('/')[0] === 'larp') history.replaceState(null, '', '#home')

/** One program's window on the desktop. Drag it by the title bar, resize it from the bottom right corner, and use the
 *  three buttons: minimise (it stays on the bottom panel), maximise, close. Double-click the title bar to maximise. */
function Win({ id, name, art, box, front, set, focus, children, flush, bar, foot }: { id: string; name: string; art: string; box: Box; front: boolean; set: (id: string, change: Partial<Box>) => void; focus: (id: string) => void; children: ReactNode; flush?: boolean; bar?: ReactNode; foot?: ReactNode }) {
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null), frame = useRef<HTMLElement>(null)
  // A window resized by its corner keeps that size: the new size is read back when the pointer lets go.
  const sized = () => { const el = frame.current; if (el && !box.max && (Math.abs(el.offsetWidth - box.w) > 2 || Math.abs(el.offsetHeight - box.h) > 2)) set(id, { w: el.offsetWidth, h: el.offsetHeight }) }
  return <section ref={frame} role="dialog" aria-label={name} hidden={box.min} data-front={front} data-skin={id} className={`app-win win ${front ? 'win-main' : ''}`} onPointerDown={() => focus(id)} onPointerUp={sized}
    style={box.max ? { inset: 0, zIndex: box.z } : { left: box.x, top: box.y, width: box.w, height: box.h, zIndex: box.z }}>
    <div className="win-bar app-bar" onDoubleClick={e => !(e.target as HTMLElement).closest('button') && set(id, { max: !box.max })}
      onPointerDown={e => { if ((e.target as HTMLElement).closest('button') || box.max) return; drag.current = { px: e.clientX, py: e.clientY, x: box.x, y: box.y }; e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={e => { const g = drag.current; if (g) set(id, { x: Math.max(80 - box.w, Math.min(innerWidth - 80, g.x + e.clientX - g.px)), y: Math.max(0, Math.min(innerHeight - 90, g.y + e.clientY - g.py)) }) }}
      onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
      <Art name={art} className="ml-1 size-5 bg-[var(--frame)]" /><h2 className="win-title">{name}</h2>
      <button type="button" className="win-knob" aria-label={`Minimise ${name}`} title="Minimise" onClick={() => set(id, { min: true })}>_</button>
      <button type="button" className="win-knob" aria-pressed={box.max} aria-label={box.max ? `Shrink ${name} back` : `Maximise ${name}`} title={box.max ? 'Restore' : 'Maximise'} onClick={() => set(id, { max: !box.max })}>{box.max ? '❐' : '□'}</button>
      <button type="button" className="win-knob" aria-label={`Close ${name}`} title="Close" onClick={() => set(id, { open: false, max: id === 'larp' /* the big screen always opens full-size */ })}>×</button>
    </div>
    {bar && <div className="app-tools">{bar}</div>}
    <div className={`app-body win-body ${flush ? '' : 'p-2 sm:p-3'}`}>{children}</div>
    {foot && <div className="app-foot">{foot}</div>}
  </section>
}

/** The crew as a row of pixel portraits. Whoever is working has a blinking lamp; the reigning champion wears the crown. */
function Strip() {
  const { d, show } = useHunt(), champs = d.crowns[0]?.scouts ?? []
  return <div className="crew-strip">{OFFICE.map(n => { const a = d.crew.find(x => x.name === n); return a && <button key={n} type="button" className="panel" data-working={a.status === 'working'} aria-label={`${n}: ${a.status === 'working' ? a.doing : a.role}`} onClick={() => show({ mate: n })}><Face name={n} />{n}{champs.includes(n) && <Crown className="absolute top-1 left-1 h-4 w-5" />}</button> })}</div>
}
/** The status bar: how things stand on the left, whether the page is live on the right. */
function State({ seen, failed }: { seen: number; failed: boolean }) {
  useTick(1000)
  const { d } = useHunt(), busy = d.crew.filter(a => a.status === 'working').map(a => a.name), late = Date.now() - +new Date(d.watch.at) > 2.5 * 36e5, stale = Date.now() - seen > 35000 || (failed && Date.now() - seen > 12000)
  return <div className="flex flex-wrap gap-1 text-sm"><span className={`well flex-1 basis-64 px-2 py-1 ${late ? 'text-bad' : ''}`}><Dot state={late ? 'off' : busy.length ? 'on' : 'idle'} />{late ? `Dale has been quiet since ${ago(d.watch.at)}. Something is wrong on the Fedora PC.` : busy.length ? `${busy.join(', ')} working now` : d.live ? 'A round is running' : d.asleep ? 'The crew sleeps until 7 AM. Dale is still on watch.' : 'Between rounds'}</span>
    <span role="status" className={`well px-2 py-1 ${stale ? 'text-bad' : ''}`}><Dot state={stale ? 'off' : 'on'} />{stale ? `Can't reach the Fedora PC. Showing ${ago(seen)}.` : 'Live'}</span></div>
}
/** The same two facts as the status bar, squeezed into the bottom panel's tray: what the crew is doing, and whether the page is live. */
function Tray({ seen, failed }: { seen: number; failed: boolean }) {
  useTick(1000)
  const { d } = useHunt(), busy = d.crew.filter(a => a.status === 'working').map(a => a.name), late = Date.now() - +new Date(d.watch.at) > 2.5 * 36e5, stale = Date.now() - seen > 35000 || (failed && Date.now() - seen > 12000)
  return <span role="status" className={`dock-clock gap-1.5 ${late || stale ? 'text-bad' : ''}`} style={{ display: 'flex' }} title={late ? `Dale has been quiet since ${ago(d.watch.at)}. Something is wrong on the Fedora PC.` : undefined}>
    <Dot state={late ? 'off' : busy.length ? 'on' : 'idle'} />{late ? 'Dale is quiet' : busy.length ? `${busy.join(', ')} working` : d.live ? 'Round running' : d.asleep ? 'Crew asleep' : 'Between rounds'}<span className="mx-1 opacity-40">|</span><Dot state={stale ? 'off' : 'on'} />{stale ? `Offline, showing ${ago(seen)}` : 'Live'}</span>
}
/** The icons on the desktop: one for each program and each extra. One click opens. On a narrow screen only the
 *  extras show, in a row, because the views are already on the bottom panel. */
function Desk({ open }: { open: (id: string) => void }) {
  return <nav aria-label="Desktop" className="desk-icons">
    {PROGRAMS.map(([id, name, art]) => <button key={id} type="button" className={EXTRA.includes(id) ? undefined : 'view'} onClick={() => open(id)}><Art name={art} className="size-8" />{name}</button>)}
    <button type="button" onClick={() => { try { Purse.open() } catch (err) { console.error(err) } }}><Art name="money" className="size-8" />Pay Calculator</button>
    <a href="/door"><Art name="door" className="size-8" />Sign-ups</a>
    <button type="button" onClick={() => toast('Rejections is full', { description: 'It holds every "we went with another candidate" email. Nothing can be removed.' })}><Art name="bin" className="size-8" />Rejections</button>
  </nav>
}
/** The clock at the end of the bottom panel. */
function Clock() { useTick(15000); return <time className="dock-clock">{clock(new Date())}</time> }

/** The pinball table. The game's code is only fetched the first time this opens. */
function Pin() {
  const spot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let table: { stop(): void } | undefined, gone = false
    import('@/lib/pinball.js').then(m => { if (!gone && spot.current) table = m.mountPinball(spot.current) }).catch(console.error)
    return () => { gone = true; table?.stop() }
  }, [])
  return <div ref={spot} className="h-full"><p role="status">Setting up the table…</p></div>
}

export function App() {
  const { d, seen, failed, refresh } = useData(), [at, move] = useState(place), [detail, show] = useState<Detail>(null), [search, look] = useState(false), [menu, pop] = useState(false), first = useRef('')
  const wide = useMediaQuery('(min-width: 1024px)', innerWidth >= 1024, { getInitialValueInEffect: false }), [boxes, setBoxes] = useState(loadBoxes), [phoneGame, playPhone] = useState(false), [phoneKey, keyPhone] = useState(false), [phoneSetup, setupPhone] = useState(false), top = useRef(1), autoPrompted = useRef(false)
  /** Changes one window, and remembers the layout. */
  const set = useCallback((id: string, change: Partial<Box>) => setBoxes(all => ({ ...all, [id]: { ...all[id], ...change } })), [])
  // The layout is saved here, a quarter of a second after the last change, and nowhere else. Saving inside every
  // change meant a write to the browser's storage on each pointer move while a window was dragged.
  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(KEPT, JSON.stringify(boxes)) } catch { /* private window */ } }, 250); return () => clearTimeout(t) }, [boxes])
  /** Brings a window to the front, opening or un-minimising it if need be. */
  const focus = useCallback((id: string) => setBoxes(all => { top.current = Math.max(top.current, ...Object.values(all).map(b => b.z)) /* windows restored from last time may already sit higher */; if (all[id].open && !all[id].min && all[id].z === top.current) return all; return { ...all, [id]: { ...all[id], open: true, min: false, z: ++top.current } } }), [])
  // Applications remembers which of its lists was showing, so coming back to it (icon, taskbar, key 2) does not reset it to Sent.
  const lastSub = useRef(at.sub), addr = (tab: string) => tab === 'jobs' && lastSub.current !== 'sent' ? `jobs/${lastSub.current}` : tab
  useEffect(() => { if (at.tab === 'jobs') lastSub.current = at.sub }, [at])
  const open = useCallback((id: string) => { pop(false); if (EXTRA.includes(id)) { if (innerWidth >= 1024) focus(id); else if (id === 'pinball') playPhone(true); else if (id === 'setup') setupPhone(true); else keyPhone(true) } else { location.hash = addr(id); focus(id) } }, [focus])
  // Nothing opens by itself: at load the windows come back as they were left (see loadBoxes), and only a later change of
  // address, which is what clicking an icon or a link does, brings a window forward.
  useEffect(() => { const f = () => { const p = place(); move(p); focus(p.tab) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [focus])
  const go = useCallback((tab: string, sub?: string) => { show(null); playPhone(false); const to = sub ? `${tab}/${sub}` : addr(tab); if (location.hash.slice(1) === to) focus(tab); else location.hash = to; if (innerWidth < 1024) scrollTo({ top: 0, behavior: 'smooth' }) }, [focus])
  useHotkeys([['mod+K', () => look(o => !o)], ['/', () => look(true)], ...TABS.map(([key], i) => [String(i + 1), () => go(key)] as [string, () => void]), ['7', () => open('pinball')], ['8', () => open('keygen')], ['9', () => open('setup')], ['Escape', () => { pop(false); point(null); playPhone(false); keyPhone(false); setupPhone(false) }]])
  const game = wide ? boxes.pinball.open || boxes.keygen.open || boxes.setup.open : phoneGame || phoneKey || phoneSetup   // a reload would cut off a game, music, or setup
  const [sound, setSound] = useState(bootOn)
  // The right-click menu on the desktop: where it was opened (or null when shut), and the wallpaper it offers to change.
  const [spot, point] = useState<{ x: number; y: number } | null>(null), [wall, setWall] = useState(wallNow)
  const paper = (w: string) => { setWall(w); document.documentElement.dataset.wall = w; try { localStorage.setItem(WALL, w) } catch { /* private window */ } }
  /** Puts every window back in its first place and size, keeping open what is open. */
  const tidy = () => { setBoxes(all => { const f = firstBoxes(); for (const id in f) f[id] = { ...f[id], open: all[id].open, z: all[id].z }; return f }) }
  /** Closes every window at once. */
  const clear = () => setBoxes(all => { const next = Object.fromEntries(Object.entries(all).map(([id, b]) => [id, { ...b, open: false, max: id === 'larp' }])); return next })
  // The stylesheet needs to know which view a phone is on (the pay helper only stands on the Dashboard there).
  useEffect(() => { document.documentElement.dataset.tab = at.tab }, [at.tab])
  useEffect(() => {
    if (!d) return
    // First run with no profile.json yet: pop open the 1997 Setup Wizard automatically.
    if (d.setup_needed && !autoPrompted.current) {
      autoPrompted.current = true
      open('setup')
    }
    try { Purse.feed(d) } catch (err) { console.error(err) }                      // the money helper compares the same jobs
    // The page itself was updated: load the new one, but never while Drew is writing, reading or mid-game.
    first.current ||= d.version
    if (d.version !== first.current && !detail && !search && !game && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) location.reload()
  }, [d]) // eslint-disable-line
  const { asks, signs } = d ? needs(d) : { asks: [], signs: [] }, todo = asks.filter(j => !j.told).length + signs.length
  if (!d) return <main className="mx-auto max-w-xl px-3 py-10"><section className="win win-main"><div className="win-bar"><Art name="today" className="ml-1 size-6 bg-[var(--frame)]" /><h1 className="win-title font-title text-[26px] leading-none font-normal tracking-wide">Good Economy Simulator</h1></div><div className="win-body p-6 text-center"><p role="status">{failed ? "Can't reach the Fedora PC. Is Tailscale on?" : 'Starting up…'}</p><span className="track mt-4 h-5 w-full"><span className="fill w-2/3 animate-pulse" /></span></div></section></main>
  /** What goes inside each program's window. */
  const inside = (id: string) => id === 'jobs' ? <Jobs sub={at.sub} pick={s => { history.replaceState(null, '', `#jobs/${s}`); move(place()) }} /> : id === 'crew' ? <Crew /> : id === 'watch' ? <Watch /> : id === 'activity' ? <Activity /> : id === 'larp' ? <Larp /> : id === 'pinball' ? <Pin /> : id === 'keygen' ? <Keygen exit={() => { set('keygen', { open: false }); keyPhone(false) }} /> : id === 'setup' ? <SetupWizard close={() => { set('setup', { open: false }); setupPhone(false) }} /> : <div className="space-y-3"><Strip /><Home /></div>
  // Each program's own toolbar and status line, in the manner of the kind of program it is. Every word in them is a real reading.
  const busy = d.crew.filter(a => a.status === 'working').map(a => a.name), cell = (...parts: ReactNode[]) => parts.map((p, i) => <span key={i}>{p}</span>)
  const bar: Record<string, ReactNode> = {
    watch: <><button type="button" className="tool" onClick={() => refresh()}>Reload</button><button type="button" className="tool" onClick={() => go('home')}>Home</button><span className="loc-label">Location:</span><span className="loc well">hunt://employer-watch/{d.watching.employers}-employers/{d.watching.boards.length}-boards</span></>,
  }
  const foot: Record<string, ReactNode> = {
    home: cell(todo ? `${todo} waiting on you` : 'Nothing waiting on you', `${d.pace.sent_today} of ${d.most} sent today`, busy.length ? `${busy.join(', ')} working` : 'Between rounds'),
    jobs: cell(`${d.queue.length} queued`, `${d.stages.Applied} waiting on a reply`, `${d.stages.Interviewing} interviewing`, `${d.stages.Closed} closed`),
    crew: cell(`${d.crew.length} on staff`, busy.length ? `${busy.length} working now` : 'Nobody out right now', d.crowns[0] ? `Champion: ${d.crowns[0].scouts.join(' and ')}` : 'No champion yet'),
    watch: cell('Done', `${d.watching.employers} employers watched`, (d.watch.down?.length ?? 0) ? `${d.watch.down!.length} not answering` : 'Every feed answering', `Dale checked in ${ago(d.watch.at)}`),
  }
  const shown = PROGRAMS.filter(([id]) => boxes[id].open), frontId = shown.filter(([id]) => !boxes[id].min).sort((a, b) => boxes[b[0]].z - boxes[a[0]].z)[0]?.[0]
  const badge = todo > 0 && <span className="grid h-[18px] min-w-[18px] place-items-center border border-black bg-blood px-1 text-[11px] font-bold text-white max-lg:absolute max-lg:top-0.5 max-lg:right-0.5" aria-label={`${todo} waiting for you`}>{todo}</span>
  return (
    <MotionConfig reducedMotion="user"><TooltipProvider delayDuration={80}><Provider value={{ d, seen, refresh, detail, show, go }}>
      {wide ? <>
        {/* The desktop: icons, then every open window, stacked in the order they were last touched. */}
        {/* Right-click on the bare desktop or an icon (not inside a window, where the browser's own menu is more use) opens the desktop menu. */}
        <div className="desktop" onPointerDown={e => { pop(false); if (spot && !(e.target as HTMLElement).closest('.ctx-menu')) point(null) }}
          onContextMenu={e => { if ((e.target as HTMLElement).closest('.app-win, .ctx-menu')) return; e.preventDefault(); pop(false); point({ x: Math.max(0, Math.min(e.clientX, innerWidth - 376)), y: Math.max(0, Math.min(e.clientY, innerHeight - 44 - 476)) }) }}><Desk open={open} />
          {shown.map(([id, name, art]) => <Win key={id} id={id} name={name} art={art} box={boxes[id]} front={id === frontId} set={set} focus={focus} flush={id === 'larp' || EXTRA.includes(id)} bar={bar[id]} foot={foot[id]}>{inside(id)}</Win>)}
          {spot && <div className="ctx-menu start-menu panel" role="menu" aria-label="Desktop" style={{ left: spot.x, top: spot.y }}>
            <button type="button" role="menuitem" onClick={() => { point(null); tidy() }}>Tidy the windows</button>
            <button type="button" role="menuitem" onClick={() => { point(null); clear() }}>Close all windows</button>
            <button type="button" role="menuitem" onClick={() => { point(null); refresh() }}>Refresh</button>
            <button type="button" role="menuitem" onClick={() => { point(null); look(true) }}>Search…</button><hr />
            <small>Wallpaper</small>
            <div className="wall-list">{WALLS.map(([w, label]) => <button key={w} type="button" role="menuitemradio" aria-checked={wall === w} onClick={() => paper(w)}><i className="wall-chip" data-wall={w} />{label}{wall === w && <span className="ml-auto">✓</span>}</button>)}</div><hr />
            <button type="button" role="menuitem" onClick={() => { if (bootToggle()) boot(true); setSound(bootOn()) }}>Startup sound: {sound ? 'on' : 'off'}</button>
            <button type="button" role="menuitem" onClick={() => { point(null); open('keygen') }}>About (keygen.exe)</button></div>}
        </div>
        {/* The bottom panel: the Programs menu, a button for every open window, then the tray. */}
        <nav aria-label="Panel" className="dock">
          <button type="button" className="btn font-bold" aria-expanded={menu} onClick={() => pop(m => !m)}><Art name="today" className="size-5" />Programs</button>
          {menu && <div className="start-menu panel" role="menu"><b>Good Economy Simulator</b>
            {PROGRAMS.map(([id, name, art], i) => <button key={id} type="button" role="menuitem" onClick={() => open(id)}><Art name={art} className="size-6" />{name}<kbd className="key ml-auto">{i + 1}</kbd></button>)}<hr />
            <button type="button" role="menuitem" onClick={() => { pop(false); try { Purse.open() } catch (err) { console.error(err) } }}><Art name="money" className="size-6" />Pay Calculator</button>
            <a role="menuitem" href="/door"><Art name="door" className="size-6" />Sign-ups</a>
            <button type="button" role="menuitem" onClick={() => { pop(false); look(true) }}><Search className="size-5" />Search…</button><hr />
            <button type="button" role="menuitem" onClick={() => { pop(false); tidy() }}>Tidy the windows</button>
            {/* Stays open on purpose, so the new setting can be read; switching it on plays the sound as a test. */}
            <button type="button" role="menuitem" onClick={() => { if (bootToggle()) boot(true); setSound(bootOn()) }}>Startup sound: {sound ? 'on' : 'off'}</button></div>}
          <span className="dock-split" />
          {/* With many windows open the buttons get narrow, so they switch to the short names instead of cutting long ones off. */}
          {shown.map(([id, name, art]) => <button key={id} type="button" className="btn task" title={name} aria-pressed={id === frontId} onClick={() => id === frontId ? set(id, { min: true }) : EXTRA.includes(id) ? focus(id) : go(id)}><Art name={art} className="size-5" /><span>{shown.length > 4 ? SHORT[id] ?? name : name}</span>{id === 'home' && badge}</button>)}
          <span className="flex-1" />
          <RunButton />
          <Tray seen={seen} failed={failed} />
          <button type="button" className="btn" onClick={() => look(true)}><Search className="size-4" />Search<kbd className="key">{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd></button>
          <Clock />
        </nav>
      </> : <>
        {/* Narrow screens: one program at a time, as a single page. */}
        <div className="px-2 pt-2 pb-28 sm:px-4 sm:pt-4">
          <div className="mt-2 min-w-0 space-y-3 sm:space-y-4">
            <header className="win win-main">
              <div className="win-bar"><Art name="today" className="ml-1 size-6 bg-[var(--frame)]" /><h1 className="win-title font-title text-[24px] leading-none font-normal tracking-wide">Good Economy Simulator</h1>
                <button type="button" className="win-knob" aria-label="Search" onClick={() => look(true)}><Search className="size-4" /></button></div>
                            <div className="win-body flex flex-wrap items-center gap-2 p-2"><div className="min-w-0 flex-1 basis-64"><State seen={seen} failed={failed} /></div><RunButton /></div>
            </header>
            <main data-skin={at.tab} className={`app-body ${at.tab === 'activity' || at.tab === 'watch' ? 'p-2' : ''}`}>{at.tab === 'home' ? <Home /> : inside(at.tab)}</main>
            {/* The extras (pinball, the pay calculator, sign-ups) sit under the Dashboard, out of the way of what needs doing. */}
            {at.tab === 'home' && <Desk open={open} />}
          </div>
        </div>
        <nav aria-label="Views" className="dock">
          {TABS.map(([key, , , art]) => <a key={key} href={`#${key}`} aria-current={at.tab === key ? 'page' : undefined} onClick={e => { e.preventDefault(); go(key) }} className="btn relative">
            <Art name={art} className="size-5" /><span className={at.tab === key ? 'font-bold' : ''}>{SHORT[key]}</span>{key === 'home' && badge}</a>)}
        </nav>
        {phoneGame && <div className="fixed inset-0 z-40 overflow-y-auto bg-[#0009] p-2"><section role="dialog" aria-label="Firm Handshake, a pinball game" className="win win-main mx-auto w-full max-w-[880px]">
          <div className="win-bar"><Art name="pinball" className="ml-1 size-5 bg-[var(--frame)]" /><h2 className="win-title">Firm Handshake</h2><button type="button" className="win-knob" aria-label="Close pinball" onClick={() => playPhone(false)}>×</button></div>
          <div className="win-body p-2"><Pin /></div></section></div>}
        {phoneKey && <div className="fixed inset-0 z-40 overflow-y-auto bg-[#0009] p-2"><section role="dialog" aria-label="keygen.exe" className="win win-main mx-auto w-full max-w-[620px]">
          <div className="win-bar"><Art name="keygen" className="ml-1 size-5 bg-[var(--frame)]" /><h2 className="win-title">keygen.exe</h2><button type="button" className="win-knob" aria-label="Close keygen" onClick={() => keyPhone(false)}>×</button></div>
          <div className="win-body">{inside('keygen')}</div></section></div>}
        {phoneSetup && <div className="fixed inset-0 z-40 overflow-y-auto bg-[#0009] p-2"><section role="dialog" aria-label="Setup Wizard" className="win win-main mx-auto w-full max-w-[760px]">
          <div className="win-bar"><Art name="setup" className="ml-1 size-5 bg-[var(--frame)]" /><h2 className="win-title">Setup Wizard</h2><button type="button" className="win-knob" aria-label="Close setup wizard" onClick={() => setupPhone(false)}>×</button></div>
          <div className="win-body">{inside('setup')}</div></section></div>}
      </>}
      <Details /><Palette open={search} set={look} tabs={TABS} play={() => open('pinball')} />
    </Provider></TooltipProvider><Toaster theme="light" position="top-center" /></MotionConfig>
  )
}
