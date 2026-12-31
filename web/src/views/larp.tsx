// LARP Station: the whole hunt on one screen, dressed as a late-1990s financial terminal. Black glass, amber type,
// numbered panels, ticker codes for every agent and employer, a command line, function keys and a news tape.
// It sends up "watch my AI agents work" dashboards with a straight face. The look and the motion are the joke; the
// words are not: every label says plainly what it counts, and every number, bar, blip, lamp and headline is real,
// read from the same data as the other programs.
//
// How it is put together, top to bottom:
//   1. Small helpers: ticker codes, short times, colours.
//   2. The drawn panels that were here before the restyle (network map, the Japanese raw log, pulse, hologram city, hex dump).
//   3. Larp(): the header, the command line, the function keys, the index strip, 18 numbered panels and the tape.
// It only shows things and opens things. Nothing here changes the hunt. Its styles are all in larp.css.
import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Face } from '@/components/bits'
import { needs, nextRound, useHunt, useTick } from '@/lib/hunt'
import { estimate } from '@/lib/pace'
import { ago, label, noon, read, REPLY, RESULT, short, SIGHT, siteName, todo, WHY } from '@/lib/words'
import type { Hunt, Job } from '@/types'
import './larp.css'

// ---------- 1. Helpers ----------

// The palette, for the drawings (SVG can't read the CSS variables in attributes). The same colours are in larp.css.
/** How long ago, without the word "ago": "5 h". For the narrow When columns. */
const age = (at?: string | number) => ago(at).replace(' ago', '')
const A = '#ff9e1b', DIM = '#7a4c0c', LINE = '#33240c', B = '#5aa9ff', G = '#3fe06c', R = '#ff4a3d', W = '#f2f2f2', Y = '#ffe14a'
/** The 18 panels: grid area, four-letter code, title. The number on screen is the place in this list, and typing it jumps there. */
const PANES: [string, string, string][] = [
  ['agnt', 'AGNT', 'Agents: what each one is doing'], ['empl', 'APPS', 'Applications: fit score out of 10 (7 or more gets sent)'], ['news', 'NEWS', 'Latest activity, newest first'],
  ['net', 'NET', 'Network: agents, this PC, and the sites they reach'], ['hstl', 'LEAD', 'New leads found per hourly round'], ['mrgn', 'TODO', 'Waiting on you'],
  ['term', 'LOG', '生ログ · Raw log in Japanese (hover a line for English)'], ['burn', 'COST', 'AI plan use and spending'], ['race', 'RACE', "Scouts' race this week"],
  ['rdr', 'RDR', 'Leads waiting (red = scored 8+)'], ['flow', 'PIPE', 'Pipeline: how many at each stage'], ['rtg', 'PASS', 'Why scouts passed on jobs'],
  ['glb', 'CITY', 'The hunt as a city: towers are leads, low blocks are applications handled, aircraft are for show'], ['mem', 'HEX', 'Newest log lines as hex'], ['feed', 'FEED', 'Sites watched, and sites resting after errors'],
  ['qnt', 'LRND', 'What the crew has learned works'], ['cal', 'INTV', 'Interviews'], ['rep', 'WEB', 'Your name online'],
]
/** What a tone from lib/words.ts looks like here: green for good news, red for bad, yellow for "needs you", blue for interviews. */
const TONE: Record<string, string> = { good: 'up', quiet: 'down', warn: 'warn', info: 'info', plain: '', score: '' }
/** What happened to each application, in a word or two, and its colour. The full wording is in each row's tooltip. */
const RATE: Record<string, [string, string]> = { applied: ['Applied', 'up'], unconfirmed: ['Unconfirmed', 'warn'], blocked: ['Needs you', 'warn'], dud: ['Closed', 'down'], below: ['Under 7', 'down'], duplicate: ['Duplicate', 'dim'], skipped: ['Skipped', 'dim'] }

const usd = (n: number) => '$' + n.toFixed(2)
const hhmm = (at: string | number) => new Date(at).toTimeString().slice(0, 5)
/** "5 MIN", "3 H" or "DEC 24": how old something is, without the word "ago". */
/** An agent's ticker: the first four letters of the name, without "Ms." and the like. Dale is DALE, Ms. Ledger is LEDG. */
const code = (name: string) => name.replace(/^(ms|mr|mrs|dr)\.?\s+/i, '').replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase()
/** Column widths for one table. The second set is for phones, where cells marked "x" are hidden. */
const cols = (wide: string, phone = wide) => ({ '--c': wide, '--m': phone }) as CSSProperties

/** A ticker for every employer the hunt knows. One word gives its first four letters (APPL), two words give two letters each,
 *  three or more give initials. Names are sorted first, so when two employers want the same code the same one always gets the "2". */
function tickers(d: Hunt) {
  const names = [...new Set([...d.interviews, ...d.needs, ...d.replies, ...d.jobs, ...d.queue, ...d.waiting].map(j => short(j.employer)).filter(Boolean))].sort()
  const taken = new Set<string>(), of = new Map<string, string>()
  for (const name of names) {
    const w = name.replace(/^the\s+/i, '').replace(/[^a-z0-9 ]/gi, ' ').split(/\s+/).filter(Boolean)
    const base = (w.length === 1 ? w[0].slice(0, 4) : w.length === 2 ? w[0].slice(0, 2) + w[1].slice(0, 2) : w.slice(0, 4).map(x => x[0]).join('')).toUpperCase() || 'X'
    let c = base; for (let n = 2; taken.has(c); n++) c = base + n
    taken.add(c); of.set(name, c)
  }
  return of
}
/** Gives a function that turns a job into its employer's ticker. Things that are broken, not jobs, are filed under FAULT. */
function useCodes() { const { d } = useHunt(), of = useMemo(() => tickers(d), [d]); return (j: Job) => (j.broken ? 'FAULT' : of.get(short(j.employer)) ?? '----') }

/** One numbered panel: a blue title strip with its number, code and title, a note on the right, then the contents. */
const Pane = ({ n, note, children }: { n: number; note?: ReactNode; children: ReactNode }) => { const [area, tag, title] = PANES[n - 1]; return <section className="lt-pane" data-n={n} style={{ gridArea: area, '--n': n } as CSSProperties}><h3><b>{n}</b><i>{tag}</i><span>{title}</span>{note != null && <em>{note}</em>}</h3>{children}</section> }
/** A thin bar, filled to a share of its width. */
const Bar = ({ of, tone = '' }: { of: number; tone?: string }) => <i className="lt-bar"><u className={tone} style={{ width: `${Math.max(0, Math.min(100, 100 * of))}%` }} /></i>

/** The time, updated about 30 times a second while `on`, for motion too smooth for a once-a-second tick. Only the
 *  component that calls it is redrawn. The browser stops calling it while the tab is hidden, so it costs nothing then. */
function useFrame(on: boolean) {
  const [t, set] = useState(() => performance.now())
  useEffect(() => { if (!on) return; let id = 0, last = 0; const step = (x: number) => { if (x - last > 32) { last = x; set(x) } id = requestAnimationFrame(step) }; id = requestAnimationFrame(step); return () => cancelAnimationFrame(id) }, [on])
  return t
}

// ---------- 2. The drawn panels ----------

// The network map. Agents sit down the left, the Fedora PC in the middle, and the outside world down the right.
// A packet flies for each thing an agent actually did in the recent log (more log lines, more packets), and
// whoever is working right now sends a steady stream. Where it flies to depends on whose job it is. Each packet
// drags a fainter copy just behind it as a tail, the PC pulses, and a site's box flashes if anything is waiting there.
const FAR: [string, number][] = [['JOB BOARDS', 12], ['EMPLOYER SITES', 37], ['MAIL', 63], ['YOU', 88]]
const GOES: Record<string, number> = { 'Ms. Ledger': 1, Otis: 1, Ned: 1, Dot: 2, Dale: 3 }                 // everyone else (the scouts) goes to the job boards
function Net() {
  const { d, show } = useHunt(), recent = d.events.slice(0, 40), { asks, signs } = needs(d), half = Math.ceil(d.crew.length / 2)
  return <svg viewBox="0 0 334 100" className="lt-net">
    {FAR.map(([name, y], i) => <g key={name}><line x1="170" y1="50" x2="252" y2={y} stroke={LINE} strokeWidth=".6" /><rect x="240" y={y - 7} width="24" height="14" fill="#000" stroke={i === 3 && asks.length + signs.length ? R : B} strokeWidth=".8" /><text x="268" y={y + 2.4}>{name}</text><text x="252" y={y + 3.4} textAnchor="middle" className="big">{[d.watching.boards.length, d.watching.employers, d.watching.mail.length, asks.length + signs.length][i]}</text></g>)}
    {d.crew.map((a, i) => { const near = i >= half, k0 = near ? i - half : i, x = near ? 112 : 52, y = (near ? 16 : 8) + 84 * k0 / Math.max(1, half - 1) * (near ? .85 : 1), on = a.status === 'working', sent = recent.filter(e => e.who === a.name).length, to = FAR[GOES[a.name] ?? 0][1], path = `M${x} ${y} L170 50 L252 ${to}`
      return <g key={a.name} className="node" onClick={() => show({ mate: a.name })}><title>{`${a.name}: ${sent} log lines lately${on ? ', working now' : ''}`}</title><line x1={x} y1={y} x2="170" y2="50" stroke={on ? G : LINE} strokeWidth={on ? 1.1 : .6} /><rect x={x - 8} y={y - 4} width="8" height="8" fill={on ? G : '#1a1206'} stroke={A} strokeWidth=".7" /><text x={x - 11} y={y + 2.4} textAnchor="end">{code(a.name)}</text>
        {Array.from({ length: Math.min(5, sent + (on ? 3 : 0)) }, (_, k) => [0, .09, .18].map(lag => <rect key={k + '/' + lag} className="pkt" x={-1.8 + lag * 3} y={-1.8 + lag * 3} width={3.6 - lag * 6} height={3.6 - lag * 6} fill={on ? W : Y} opacity={1 - lag * 4.5}><animateMotion dur={`${on ? 1.6 : 3.4 + (i % 4) * .5}s`} begin={`${(k * .7 + i * .37) % 4 + lag}s`} repeatCount="indefinite" path={path} keyPoints={k % 2 ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" /></rect>))}</g> })}
    <rect className="ping" x="154" y="39" width="32" height="22" fill="none" stroke={B} strokeWidth="1" />
    <rect x="154" y="39" width="32" height="22" fill="#0b1f45" stroke={W} strokeWidth="1" /><text x="170" y="49" textAnchor="middle" className="hub">FEDORA</text><text x="170" y="57" textAnchor="middle" className="hub">PC</text>
  </svg>
}

// The raw log is written in Japanese and drawn like a cyberpunk-anime computer screen: green phosphor type, a status
// bar, corner brackets, a scan bar, and columns of characters running down the side. It is the same log as before.
// Everything the page itself words is translated here (the heartbeat, rounds, billing, replies, alerts, and the log
// lines whose shape is known); employer names, job titles and free notes stay as they were written. Hovering over a
// line shows it in English, so nothing is lost by the costume.
/** The crew's names in katakana. Anyone not listed keeps their name as it is. */
const KANA: Record<string, string> = { Dale: 'デール', Pip: 'ピップ', Sterling: 'スターリング', Marge: 'マージ', Boone: 'ブーン', Kiki: 'キキ', 'Ms. Ledger': 'レジャー女史', Ned: 'ネッド', Otis: 'オーティス', Dot: 'ドット' }
const kana = (name: string) => KANA[name] ?? name
/** An employer's answer, and what became of an application, in Japanese. */
const REPLY_JP: Record<string, string> = { received: '受領', rejected: '不採用', interview: '面接', offer: '内定', question: '質問' }
const RESULT_JP: Record<string, string> = { applied: '応募完了', unconfirmed: '確認未着', blocked: '要対応', dud: '募集終了', below: '基準未満', duplicate: '重複' }
/** One log line in Japanese. Lines with a known shape are translated whole; in the rest only the verdict words are. */
function japanese(text: string) {
  let m: RegExpMatchArray | null
  if ((m = text.match(/^(\d+) new jobs?, (\d+) new alert emails?, (\d+) employer emails?(?:\. Not answering: (.*))?/s))) return `新規求人 ${m[1]}件 / 通知メール ${m[2]}件 / 企業メール ${m[3]}件${m[4] ? ` / 応答なし: ${m[4]}` : ''}`
  if ((m = text.match(/^checked (\d+) jobs?, brought back (\d+)$/))) return `求人 ${m[1]}件 確認 → ${m[2]}件 持ち帰り`
  if ((m = text.match(/^(.*?): (applied|unconfirmed|blocked|dud|below|duplicate)\. ?(.*)$/s))) return `${m[1]}: ${RESULT_JP[m[2]]}`
  return text.split(' · ').map(b => REPLY_JP[b] ?? b).join(' · ')
}

/** The terminal: every line the hunt has on record, newest at the top, with a heartbeat that ticks every second.
 *  Nothing is invented: log lines, rounds, replies, trouble, spending and who is out. Each line is kept twice, in
 *  Japanese for the screen and in English for the tooltip. */
function Term() {
  const { d, seen } = useHunt(), stamp = (at: string | number | Date) => new Date(at).toTimeString().slice(0, 8), id = (n: string) => n.toLowerCase().replace(/[^a-z]+/g, '_').replace(/_$/, '')
  type Line = [at: number, japanese: string, tone: string, english: string]
  const lines: Line[] = [
    ...d.events.slice(0, 80).map(e => [+new Date(e.at), `${kana(e.who)}[${1000 + e.who.length * 97 % 9000}]: ${japanese(e.text)}`, '', `${id(e.who)}: ${e.text}`] as Line),
    ...d.rounds.slice(-30).map(r => [+new Date(r.at), `中枢: 巡回完了 新規案件=${r.new}`, 'dim', `kernel: round complete new_leads=${r.new}`] as Line),
    ...d.trouble.map(t => [+new Date(t.at), `警告 ${t.kind}: ${t.text}`, 'down', `ALERT ${t.kind}: ${t.text}`] as Line),
    ...d.replies.filter(j => j.at).slice(0, 30).map(j => { const v = j.reply ?? j.result ?? ''; return [+new Date(j.at!), `受信: 企業="${j.employer}" 判定=${REPLY_JP[v] ?? (v || '不明')}`, 'warn', `mail: inbound employer="${j.employer}" verdict=${v || 'unknown'}`] as Line }),
    ...d.crew.filter(a => a.since && a.status === 'working').map(a => [+new Date(a.since!), `起動 ${kana(a.name)} 任務="${a.doing ?? '作業中'}"`, 'w', `spawn ${id(a.name)} task="${a.doing ?? 'working'}"`] as Line),
    ...(d.watch.down ?? []).map(s => [+new Date(d.watch.at), `回線: ${s} 応答なし 再試行予定`, 'down', `net: ${s} timeout, will retry`] as Line),
    ...d.spend.today.map(s => [+new Date(d.watch.at), `課金: ${kana(s.who)} 出動=${s.trips} 推定費用=$${s.usd.toFixed(2)}`, 'dim', `billing: ${id(s.who)} trips=${s.trips} est_usd=${s.usd.toFixed(2)}`] as Line),
  ].filter(l => !Number.isNaN(l[0])).sort((a, b) => b[0] - a[0]).slice(0, 140)
  const mins = Math.max(0, Math.round((+nextRound(d) - Date.now()) / 60000)), out = d.crew.filter(a => a.status === 'working').length, sync = Math.round((Date.now() - seen) / 1000)
  // The characters running down the side are real too: who wrote the latest lines and when, set vertically. Twice over, so the loop has no seam.
  const rain = [0, 1, 2].map(k => d.events.slice(k * 9, k * 9 + 9).map(e => `${kana(e.who)}${hhmm(e.at).replace(':', '')}`).join('・'))
  return <div className="lt-gits">
    <div className="hud"><b>電脳ログ</b><span>接続中<i /></span><span title="Lines shown">{lines.length + 1} 行</span><span title="Seconds since the page last heard from the PC">同期 {sync}秒</span></div>
    <ol className="lt-term"><li className="info" title={`heartbeat ok agents_out=${out} queue=${d.queue.length} next_round=${d.asleep ? 'asleep' : `${mins}m`} last_sync=${sync}s`}><u>0000</u>[{stamp(Date.now())}] 心拍 正常 稼働中={out} 待機列={d.queue.length} 次回巡回={d.asleep ? '休眠中' : `${mins}分`} 最終同期={sync}秒<i>█</i></li>
      {lines.map(([at, text, tone, english], i) => <li key={i} className={tone} title={`[${stamp(at)}] ${english}`}><u>{(i + 1).toString(16).toUpperCase().padStart(4, '0')}</u>[{stamp(at)}] {text}</li>)}</ol>
    <div className="rain" aria-hidden>{rain.map((col, k) => <p key={k} style={{ animationDuration: `${26 + k * 9}s` }}>{col}・{col}・</p>)}</div>
    <i className="bar" aria-hidden />
  </div>
}

/** The pulse under the hustle chart: one heartbeat for each of the last rounds, as tall as the number of new jobs that round found. */
function Vitals() {
  const { d } = useHunt(), r = d.rounds.slice(-14), most = Math.max(1, ...r.map(x => x.new)), step = 200 / Math.max(1, r.length)
  const line = r.map((x, i) => { const x0 = i * step, h = 4 + 34 * x.new / most; return `L${x0 + step * .35} 30 L${x0 + step * .45} ${30 + h * .25} L${x0 + step * .55} ${30 - h} L${x0 + step * .65} ${30 + h * .4} L${x0 + step * .75} 30` }).join(' ')
  return <svg viewBox="0 0 200 50" preserveAspectRatio="none" className="lt-ecg"><path d={`M0 30 ${line} L200 30`} fill="none" stroke={Y} strokeWidth="1.1" pathLength="100" vectorEffect="non-scaling-stroke" className="beat" /></svg>
}

/** The hologram: a green wireframe city on a round plate, turning slowly, like the briefing-room model in an old game.
 *  What is real: every tall tower is one lead waiting to be read, and every low block around them is one application
 *  already handled (its height is its fit score); both open their job. Leads scored 8 or more glow white.
 *  What is decoration: where a building stands and how tall a tower is come from the job's name (the hunt keeps no
 *  map), and the plate, streets, rim posts and orbit ring are scenery.
 *  It turns frame by frame (useFrame), so it is smooth; buildings at the back are dimmer, and each grows out of the
 *  plate when the program opens. Nothing is filled in, so buildings can be drawn in any order.
 *  Steps: 1 the plate (drawn flat, then squashed into perspective), 2 its rim and posts, 3 the low blocks, 4 the towers,
 *  5 the air traffic, 6 the projector beam, orbit ring and scan line.
 *  The air traffic is fake and only there for fun: one little aircraft per agent circles above the skyline with a
 *  blinking light, a fading trail and the agent's code as its callsign. The one true thing about a flight is its pace:
 *  an agent that is working right now flies white and twice as fast. Clicking a flight opens that agent. */
const HOLO = '#35e04a', CX = 75, CY = 77, RX = 68, RY = 22   // the drawing is 150 wide; its top 17 units (empty sky) are cropped off by the viewBox so the city fills the panel
/** A number worked out from a job's name, so its building stays in the same place between refreshes. */
const seed = (j: Job) => { let h = 7; for (const c of j.employer + j.title) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h }
/** The outline of one wire box standing on the ground at 0,0: front face, back face shifted up and right, joining edges, and floor lines. */
const box = (w: number, top: number, from = 0, floors = 0) => { const d = w * .45, l = -w / 2, r = w / 2
  let p = `M${l} ${-from} V${-top} H${r} V${-from} Z M${l + d} ${-from - d} V${-top - d} H${r + d} V${-from - d} M${l} ${-top} l${d} ${-d} M${r} ${-top} l${d} ${-d} M${r} ${-from} l${d} ${-d}`
  for (let k = 1; k <= floors; k++) { const y = -from - (top - from) * k / (floors + 1); p += ` M${l} ${y} H${r} l${d} ${-d}` }
  return p }
function City({ leads, sent, frozen }: { leads: Job[]; sent: Job[]; frozen: boolean }) {
  const { d, show } = useHunt(), t = useFrame(!frozen) / 1000, turn = t / 36 * Math.PI * 2, deg = turn * 180 / Math.PI
  /** Where a spot on the plate (distance from the middle 0..1, angle) lands on screen, and how near the front it is (0 back, 1 front). */
  const at = (r: number, a: number) => ({ x: CX + RX * r * Math.cos(a + turn), y: CY + RY * r * Math.sin(a + turn), near: (1 + Math.sin(a + turn)) / 2 })
  return <svg viewBox="0 17 150 83" className="lt-city">
    {/* 1. the plate: rings, spokes and a street grid cut to the circle */}
    <g transform={`translate(${CX} ${CY}) scale(1 ${RY / RX})`}><g transform={`rotate(${deg})`} stroke={HOLO} fill="none">
      {[68, 54, 40, 26, 12].map(r => <circle key={r} r={r} strokeWidth={r === 68 ? 1 : .5} opacity={r === 68 ? 1 : .5} vectorEffect="non-scaling-stroke" />)}
      {Array.from({ length: 12 }, (_, k) => <line key={k} x1={12 * Math.cos(k * Math.PI / 6)} y1={12 * Math.sin(k * Math.PI / 6)} x2={68 * Math.cos(k * Math.PI / 6)} y2={68 * Math.sin(k * Math.PI / 6)} strokeWidth=".5" opacity={k % 2 ? .25 : .5} vectorEffect="non-scaling-stroke" />)}
      {[-48, -36, -24, 24, 36, 48].map(x => { const y = Math.sqrt(54 * 54 - x * x); return <path key={x} d={`M${x} ${-y} V${y} M${-y} ${x} H${y}`} strokeWidth=".4" opacity=".22" vectorEffect="non-scaling-stroke" /> })}</g></g>
    {/* 2. the rim: a second edge below the first, ticks between them, and eight posts with a light on top */}
    <ellipse cx={CX} cy={CY + 3.5} rx={RX} ry={RY} fill="none" stroke={HOLO} strokeWidth=".5" opacity=".45" />
    {Array.from({ length: 36 }, (_, k) => { const p = at(1, k * Math.PI / 18); return p.near > .35 && <line key={k} x1={p.x} x2={p.x} y1={p.y} y2={p.y + 3.5} stroke={HOLO} strokeWidth=".35" opacity={.2 + .5 * p.near} /> })}
    {Array.from({ length: 8 }, (_, k) => { const p = at(1, k * Math.PI / 4 + .2); return <g key={k} opacity={.35 + .65 * p.near}><line x1={p.x} x2={p.x} y1={p.y} y2={p.y - 7} stroke={HOLO} strokeWidth=".5" /><circle className="lamp" cx={p.x} cy={p.y - 7.6} r=".9" fill={HOLO} style={{ animationDelay: `${k * 180}ms` }} /></g> })}
    {/* 3. applications already handled: low blocks around the edge, as tall as their fit score */}
    {sent.slice(0, 40).map((j, i) => { const h = seed(j), p = at(.62 + ((h >> 4) % 34) / 100, (h >> 11) % 628 / 100), w = 3 + (h % 3)
      return <g key={'s' + j.url + i} className="tower low" transform={`translate(${p.x} ${p.y})`} opacity={.25 + .45 * p.near} onClick={() => show({ job: j })}><title>{`Handled: ${j.employer}, ${j.title}${j.score ? ` (${j.score}/10)` : ''}`}</title>
        <g className="rise" style={{ animationDelay: `${600 + i * 20}ms` }}><path d={box(w, 1.5 + (j.score ?? 3) * .55)} fill="none" strokeWidth=".35" /><rect x={-w / 2 - 1} y="-8" width={w + 3} height="8" fill="transparent" stroke="none" /></g></g> })}
    {/* 4. leads: towers, taller toward the middle. Tall ones step in near the top and carry a mast with a blinking light. */}
    {leads.slice(0, 80).map((j, i) => { const h = seed(j), r = .05 + ((h >> 4) % 56) / 100, p = at(r, (h >> 12) % 628 / 100), w = 3 + (h % 4), tall = 9 + (1 - r / .61) * (26 + (h >> 7) % 24), hot = (j.score ?? 0) >= 8, step = tall > 26, mid = tall * .68
      return <g key={j.url + i} className={hot ? 'tower hot' : 'tower'} transform={`translate(${p.x} ${p.y})`} opacity={.45 + .55 * p.near} onClick={() => show({ job: j })}><title>{`Lead: ${j.employer}, ${j.title}${j.score ? ` (${j.score}/10)` : ''}`}</title>
        <g className="rise" style={{ animationDelay: `${i * 30}ms` }}>
          <path d={step ? box(w, mid, 0, Math.round(mid / 5)) + ' ' + box(w * .6, tall, mid, Math.round((tall - mid) / 5)) : box(w, tall, 0, Math.round(tall / 5))} fill="none" strokeWidth=".4" />
          {step && <><line y1={-tall} y2={-tall - 6} x1={w * .13} x2={w * .13} strokeWidth=".35" /><circle className="lamp" cx={w * .13} cy={-tall - 6.6} r=".8" stroke="none" style={{ animationDelay: `${(h % 9) * 130}ms` }} /></>}
          <rect x={-w / 2 - 1} y={-tall - 3} width={w + 4} height={tall + 3} fill="transparent" stroke="none" /></g></g> })}
    {/* 5. air traffic: each agent on its own ring, height and direction. The nose points along the way it is moving on screen. */}
    {d.crew.map((m, i) => { const on = m.status === 'working', r = .5 + (i * 37 % 36) / 100, alt = 20 + (i * 7 % 21), dir = i % 2 ? -1 : 1, a = dir * t * (on ? .5 : .25) * (1 + (i % 3) * .2) + i * 1.9
      const spot = (b: number) => [CX + RX * r * Math.cos(b), CY + RY * r * Math.sin(b) - alt], [x, y] = spot(a), near = (1 + Math.sin(a)) / 2, nose = Math.atan2(RY * r * Math.cos(a) * dir, -RX * r * Math.sin(a) * dir) * 180 / Math.PI
      return <g key={m.name} className={on ? 'plane on' : 'plane'} opacity={.45 + .55 * near} onClick={() => show({ mate: m.name })}><title>{`Flight ${code(m.name)} (decoration). ${m.name} is ${on ? 'working now' : 'not working right now'}.`}</title>
        {[1, 2, 3, 4, 5, 6].map(k => { const [x1, y1] = spot(a - dir * (k - 1) * .05), [x2, y2] = spot(a - dir * k * .05); return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth=".5" opacity={.6 - k * .09} /> })}
        <g transform={`translate(${x} ${y})`}><path transform={`rotate(${nose})`} d="M2.6 0 L-1.8 -1.7 L-.9 0 L-1.8 1.7 Z" stroke="none" /><circle className="lamp" r=".7" cy="-1.6" stroke="none" style={{ animationDelay: `${i * 170}ms` }} /><text x="3" y="-1.5">{code(m.name)}</text><rect x="-4" y="-4" width="8" height="8" fill="transparent" stroke="none" /></g></g> })}
    {/* 6. what makes it a hologram: the projector beam from below, a tilted orbit ring, and a scan line sweeping down */}
    <path d={`M${CX} 99.5 L${CX - RX} ${CY + 3.5} M${CX} 99.5 L${CX + RX} ${CY + 3.5} M${CX} 99.5 L${CX} ${CY + RY + 3.5}`} stroke={HOLO} strokeWidth=".3" opacity=".3" />
    <ellipse className="orbit" cx={CX} cy="42" rx="72" ry="9" fill="none" stroke={HOLO} strokeWidth=".4" strokeDasharray="1.5 4" opacity=".5" transform={`rotate(-9 ${CX} 42)`} />
    <rect className="scan" x="2" width="146" height="1.2" fill={HOLO} opacity=".3" />
  </svg>
}

/** A steady spot on the radar for a job, worked out from its name so it stays put between refreshes. */
const spot = (j: Job, i: number) => { let h = 0; for (const c of j.employer + j.title) h = (h * 31 + c.charCodeAt(0)) >>> 0; const a = (h % 628) / 100, r = 10 + ((h >> 5) % 34) * (1 - Math.min(.5, i / 80)); return [50 + r * Math.cos(a), 50 + r * Math.sin(a)] }

/** The newest log lines as a raw memory dump: address, the bytes in hex, then the same bytes as text. It scrolls for ever. */
function Dump() {
  const { d } = useHunt(), text = d.events.slice(0, 10).map(e => `${e.who}: ${e.text}`).join(' | '), rows: string[] = []
  for (let i = 0; i < Math.min(text.length, 480); i += 8) { const part = text.slice(i, i + 8); rows.push(`${(0x4000 + i).toString(16).toUpperCase().padStart(6, '0')}  ${[...part].map(c => (c.charCodeAt(0) & 255).toString(16).padStart(2, '0')).join(' ').padEnd(23)}  ${part.replace(/[^ -~]/g, '.')}`) }
  return <div className="lt-dump"><pre>{[...rows, ...rows].join('\n')}</pre></div>
}

const ZONES: [string, string][] = [['ATL', 'America/New_York'], ['CHI', 'America/Chicago'], ['LAX', 'America/Los_Angeles'], ['LON', 'Europe/London'], ['TYO', 'Asia/Tokyo']]

// ---------- 3. The terminal itself ----------

/** One thing the command line can open: its code, what kind of thing it is, a description, and what running it does. */
type Hit = { code: string; kind: string; text: string; run: () => void }

export function Larp() {
  // The clocks tick once a second, and the city turns, only while the program can be seen. A minimised window stays
  // loaded (so it keeps its place), and used to go on redrawing everything behind the scenes.
  const [seenOnScreen, setOnScreen] = useState(true)
  useEffect(() => { const el = root.current; if (!el || typeof IntersectionObserver === 'undefined') return; const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting)); io.observe(el); return () => io.disconnect() }, [])
  useTick(seenOnScreen ? 1000 : 3_600_000)
  const { d, seen, show, go } = useHunt(), { asks, signs } = needs(d), tk = useCodes()
  const root = useRef<HTMLDivElement>(null), box = useRef<HTMLInputElement>(null)
  const [q, type] = useState(''), [sel, pick] = useState(0), [said, say] = useState<[string, string]>(['', '']), [help, setHelp] = useState(false)
  // "Freeze" stops everything that moves. It starts frozen for people whose computer asks for less motion; F10 is theirs to press.
  const [frozen, setFrozen] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches), freeze = () => setFrozen(f => !f)
  // The packets are SVG animations, which CSS can't pause, so the drawings are paused by hand.
  useEffect(() => { root.current?.querySelectorAll('svg').forEach(s => (frozen ? s.pauseAnimations() : s.unpauseAnimations())) }, [frozen])
  // On a desktop the command line is ready to type into as soon as the program opens. On a phone that would pop the keyboard up.
  useEffect(() => { if (matchMedia('(min-width: 900px) and (pointer: fine)').matches) box.current?.focus({ preventScroll: true }) }, [])

  // ----- the figures every panel shares -----
  const stuckJobs = [...asks, ...signs], stuck = stuckJobs.length, leads = [...d.queue, ...d.waiting], busy = d.crew.filter(a => a.status === 'working'), crew = new Set(d.crew.map(a => a.name))
  const left = Math.max(0, Math.round((+nextRound(d) - Date.now()) / 1000)), countdown = d.asleep ? 'ASLEEP' : `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`
  // How urgent the header button looks, in five steps: the more that is waiting on Drew, the lower the number (1 is red and blinking).
  const defcon = stuck === 0 ? 5 : stuck < 3 ? 4 : stuck < 6 ? 3 : stuck < 11 ? 2 : 1
  const rounds = d.rounds.slice(-32), news0 = rounds.map(r => r.new), lastNew = news0[news0.length - 1] ?? 0, chg = lastNew - (news0[news0.length - 2] ?? lastNew), roundMax = Math.max(1, ...news0)
  const est = estimate(d.pace, d.tight, d.dial.apps, d.dial.share), spentToday = d.spend.today.reduce((n, s) => n + s.usd, 0)
  const spenders = [...new Set([...d.spend.week, ...d.spend.today].map(s => s.who))].map(who => ({ who, week: d.spend.week.find(s => s.who === who)?.usd ?? 0, today: d.spend.today.find(s => s.who === who)?.usd ?? 0, trips: d.spend.week.find(s => s.who === who)?.trips ?? 0 })).sort((a, b) => b.week - a.week), spendMax = Math.max(.01, ...spenders.map(s => s.week))
  const board = [...d.board].sort((a, b) => a.race.place - b.race.place), lead = Math.max(0, ...board.map(r => r.race.points))
  const tracked = d.stages.Applied + d.stages.Interviewing + d.stages.Closed
  const flow: [string, number, string][] = [['Ready to deal', d.deal.pile, 'leads'], ['Ready to apply', d.queue.length, 'leads'], ['Sent, 7 days', d.week, 'sent'], ['Awaiting reply', d.stages.Applied, 'replies'], ['Interviewing', d.stages.Interviewing, 'replies'], ['Closed', d.stages.Closed, 'not']], flowMax = Math.max(1, ...flow.map(f => f[1]))
  const tally = Object.entries(d.passes.reduce<Record<string, number>>((t, p) => { const k = p.verdict ?? 'other'; t[k] = (t[k] ?? 0) + 1; return t }, {})).sort((a, b) => b[1] - a[1])
  // A lamp is red when its site is among the ones that did not answer. The two lists name a site differently ("Remotive: video editor" against "feed failed: remotive/x: timed out"), so both are cut down to the bare site name first.
  const downNames = new Set((d.watch.down ?? []).map(x => siteName(x).toLowerCase())), down = { has: (s: string) => downNames.has(s.split(':')[0].trim().toLowerCase()) }, lamps: [string, string][] = [...d.watching.boards.map(s => [s, 'on'] as [string, string]), ...d.watching.mail.map(s => ['Email: ' + s, 'on'] as [string, string]), ...d.watching.looking.map(s => [s, 'look'] as [string, string])]
  const calls = d.interviews /* already in order from the server, next one first */, finds = d.online?.finds ?? [], l = d.learned

  // The news: every log line, employer reply and fault as a headline, newest first. Clicking one opens who or what it is about.
  const news = [
    ...d.events.slice(0, 60).map(e => { const r = read(e); return { at: +new Date(e.at), src: code(e.who), text: r.title + (r.tag ? ` · ${r.tag[0]}` : ''), tone: TONE[r.tag?.[1] ?? 'plain'], run: crew.has(e.who) ? () => show({ mate: e.who }) : undefined } }),
    ...d.replies.filter(j => j.at).map(j => { const [t, tone] = label(REPLY, j.reply ?? j.result); return { at: +new Date(j.at!), src: tk(j), text: `${short(j.employer)}: ${t} · ${j.title}`, tone: TONE[tone] || 'w', run: () => show({ job: j }) } }),
    ...d.trouble.map(t => ({ at: +new Date(t.at), src: 'FAULT', text: `${t.kind}: ${t.text}`, tone: 'down', run: undefined })),
  ].filter(x => !Number.isNaN(x.at)).sort((a, b) => b.at - a.at)

  // ----- the command line -----
  /** Scroll a numbered panel into view and flash its frame. The class is put on by hand because it is gone again in a moment. */
  const jump = (n: number) => { const el = root.current?.querySelector(`[data-n="${n}"]`); if (!el) return; el.scrollIntoView({ block: 'nearest' }); el.classList.add('lit'); setTimeout(() => el.classList.remove('lit'), 1600) }
  /** Open the first thing that is waiting on Drew, or the dashboard when nothing is. */
  const human = () => { const j = stuckJobs.find(x => !x.broken); if (j) show({ job: j, need: true }); else go('home') }
  const cmds: [string, string, () => void][] = [
    ['HELP', 'What this terminal can do', () => setHelp(true)], ['TODO', 'Open the first thing waiting on you', human], ['CREW', 'Open the Agents program', () => go('crew')],
    ['APPS', 'Applications sent', () => go('jobs', 'sent')], ['LEADS', 'Leads waiting to be read', () => go('jobs', 'leads')], ['REPLIES', 'Employer replies', () => go('jobs', 'replies')],
    ['VERDICTS', 'Every scout verdict', () => go('jobs', 'verdicts')], ['UNSENT', 'Applications that were not sent', () => go('jobs', 'not')], ['SCAN', 'Open the Job Scanner', () => go('watch')],
    ['LOG', 'Open History', () => go('activity')], ['HOME', 'Open the Dashboard', () => go('home')], ['FREEZE', 'Stop or start everything that moves', freeze],
  ]
  // Every job the command line can open, most urgent first, each one once.
  const seenJob = new Set<string>(), openable = [...stuckJobs.filter(j => !j.broken).map(j => ({ j, need: true })), ...[...d.interviews, ...d.replies, ...d.jobs, ...d.queue, ...d.waiting].map(j => ({ j, need: false }))].filter(({ j }) => { const k = j.employer + '|' + j.title; return !seenJob.has(k) && !!seenJob.add(k) })
  const all: Hit[] = [
    ...cmds.map(([c, text, run]) => ({ code: c, kind: 'CMD', text, run })),
    ...d.crew.map(a => ({ code: code(a.name), kind: 'AGNT', text: `${a.name} · ${a.role}`, run: () => show({ mate: a.name }) })),
    ...PANES.map(([, c, t], i) => ({ code: String(i + 1), kind: 'PANE', text: `${c} · ${t}`, run: () => jump(i + 1) })),
    ...openable.map(({ j, need }) => ({ code: tk(j), kind: need ? 'TODO' : 'JOB', text: `${short(j.employer)} · ${j.title}`, run: () => show(need ? { job: j, need: true } : { job: j }) })),
  ]
  // What matches what has been typed: the exact code first, then anything that starts with it, then anything that mentions it.
  const Q = q.trim().toUpperCase(), rank = (h: Hit) => { const t = h.text.toUpperCase(); return h.code === Q ? 0 : h.code.startsWith(Q) || t.startsWith(Q) ? 1 : t.includes(Q) ? 2 : 9 }
  const hits = Q ? all.map(h => [rank(h), h] as [number, Hit]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).slice(0, 8).map(x => x[1]) : []
  const run = (h?: Hit) => { if (!h) { if (Q) say([`Nothing matches "${Q}". Press F1 for the list of codes and commands.`, 'down']); return } h.run(); say([`${h.kind} ${h.code} · ${h.text}`, 'up']); type(''); pick(0) }
  /** Keys inside the command line: arrows choose a suggestion, Enter runs it, Escape closes help, then clears, then lets go of the line. */
  const typing = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pick(s => (s + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % Math.max(1, hits.length)) }
    else if (e.key === 'Enter') run(hits[sel] ?? hits[0])
    else if (e.key === 'Escape') { if (help) setHelp(false); else if (q) type(''); else box.current?.blur(); say(['', '']) }
  }
  // The function keys. F5 is left out on purpose: it reloads the page in every browser, and so are F11 and F12.
  const fkeys: [string, string, string, () => void][] = [
    ['F1', 'Help', 'g', () => setHelp(h => !h)], ['F2', 'Crew', '', () => go('crew')], ['F3', 'Apps', '', () => go('jobs', 'sent')], ['F4', 'Leads', '', () => go('jobs', 'leads')], ['F6', 'Replies', '', () => go('jobs', 'replies')],
    ['F7', 'Scanner', '', () => go('watch')], ['F8', 'History', '', () => go('activity')], ['F9', stuck ? `Needs you (${stuck})` : 'Needs you', stuck ? 'r' : '', human], ['F10', frozen ? 'Resume' : 'Freeze', 'y', freeze],
  ]
  /** Keys anywhere in the program (it only hears them while it has the focus, so the other windows are left alone):
   *  a function key does its job, and starting to type sends the letters to the command line. */
  const keys = (e: KeyboardEvent) => {
    const f = fkeys.find(k => k[0] === e.key); if (f) { e.preventDefault(); e.stopPropagation(); f[3](); return }
    if (e.target === box.current || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'Escape') setHelp(false)
    else if (/^[a-z0-9/]$/i.test(e.key)) { e.stopPropagation() /* or the desktop's own number keys would switch program while a panel number is typed here */; if (e.key === '/') e.preventDefault(); box.current?.focus() }
  }

  // The index strip: the hunt's headline figures, side by side. Each one opens the list it counts, and flashes when it changes.
  const idx: [string, string, ReactNode, string, (() => void)?][] = [
    ['Sent today', 'Applications sent today, out of the most allowed in a day', `${d.pace.sent_today}/${d.most}`, '', () => go('jobs', 'sent')], ['Awaiting reply', 'Applications sent that no employer has answered yet', d.stages.Applied, '', () => go('jobs', 'replies')],
    ['Interviews', 'Interviews booked or done', d.interviews.length, d.interviews.length ? 'up' : '', () => jump(17)], ['Needs you', 'Things only you can move on', stuck, stuck ? 'down' : 'up', human],
    ['Plan used', 'Share of the weekly AI plan used so far', `${Math.round(est.now)}%`, est.bad ? 'down' : '', () => jump(8)], ['Employers', 'Employers whose job pages are watched', d.watching.employers.toLocaleString(), '', () => go('watch')],
    ['Leads', 'Leads found and not yet applied to: the same list the Leads tab shows', leads.length, '', () => go('jobs', 'leads')], ['Last round', 'New leads found last round, and the change from the round before', `${lastNew} (${chg > 0 ? '+' : ''}${chg})`, chg > 0 ? 'up' : chg < 0 ? 'down' : '', () => jump(5)],
    ['Sent 7 days', 'Applications sent in the last 7 days', d.week, '', () => go('jobs', 'sent')], ['Jobs checked', 'Jobs the scouts have checked so far', d.checked.toLocaleString(), '', () => go('jobs', 'verdicts')], ['Next round', 'Time until the next hourly round', countdown, 'warn'],
  ]

  return <div className={`lt${frozen ? ' frozen' : ''}`} ref={root} tabIndex={-1} onKeyDown={keys}>
    <header><b>LARP STATION</b><span>{d.crew.length} agents · {busy.length ? `${busy.length} working now: ${busy.map(a => a.name).join(', ')}` : d.asleep ? 'all asleep for the night' : 'none working, waiting for the next round'} · sites last scanned {ago(d.watch.at)}</span>
      <button type="button" className={`lt-alert d${defcon}`} onClick={human}>{stuck ? `${stuck} waiting on you` : 'Nothing waiting on you'}{d.trouble.length ? ` · ${d.trouble.length} broken` : ''}</button>
      {ZONES.map(([name, zone]) => <time key={name}><small>{name}</small> {new Date().toLocaleTimeString('en-GB', { timeZone: zone })}</time>)}{/* Steady while frozen, and it says so when the page has heard nothing from the PC for 20 seconds. */}{Date.now() - seen > 20000 ? <em>○ STALE</em> : <em className={frozen || Math.floor(Date.now() / 1000) % 2 ? 'on' : ''}>● LIVE</em>}</header>

    <div className="lt-cmd"><label htmlFor="lt-q">&gt;</label><input id="lt-q" ref={box} value={q} onChange={e => { type(e.target.value); pick(0) }} onKeyDown={typing} placeholder="CODE, NAME, PANEL NUMBER OR COMMAND" autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Command line" />
      <button type="button" className="go" onClick={() => run(hits[sel] ?? hits[0])}>ENTER ⏎</button><output className={said[1]}>{said[0] || 'Type a code, a name or a command, then Enter. F1 lists them all.'}</output>
      {hits.length > 0 && <ul className="lt-sug">{hits.map((h, i) => <li key={h.kind + h.code + h.text}><button type="button" className={i === sel ? 'sel' : ''} onMouseEnter={() => pick(i)} onClick={() => run(h)}><b>{h.code}</b><small>{h.kind}</small><span>{h.text}</span></button></li>)}</ul>}</div>

    <nav className="lt-keys">{fkeys.map(([k, name, tone, f]) => <button type="button" key={k} className={tone} onClick={f}><b>{k}</b> {name}</button>)}</nav>
    <div className="lt-idx">{idx.map(([k, tip, v, tone, f]) => <button type="button" key={k} title={tip} onClick={f} disabled={!f}><small>{k}</small><b key={k === 'Next round' ? k : String(v)} className={`${tone} tick`}>{v}</b></button>)}</div>

    <div className="lt-grid">
      <Pane n={1} note={`${busy.length} of ${d.crew.length} working`}><div className="lt-t" style={cols('5ch 16px minmax(0,.9fr) minmax(0,1.6fr) 4ch 8ch', '5ch 16px minmax(0,1fr) minmax(0,1.4fr)')}>
        <div className="lt-hd"><span>Code</span><span /><span>Agent and job</span><span>Doing now, or last result</span><span className="r x" title="Lines this agent wrote in the recent log">Log</span><span className="r x" title="Estimated spend today">$ today</span></div>
        {d.crew.map(a => { const on = a.status === 'working', vol = d.events.filter(e => e.who === a.name).length, spent = d.spend.today.find(s => s.who === a.name)?.usd
          return <button type="button" key={a.name} onClick={() => show({ mate: a.name })} title={`${a.name}, ${a.role}. ${on ? `Working since ${ago(a.since)}` : a.last ? `Last out ${ago(a.last)}` : 'Not out yet'}`}><b>{code(a.name)}</b><Face name={a.name} className="lt-face" /><span className="w">{a.name} <small>{a.role}</small></span>
            <span className={on ? 'up' : a.hold ? 'down' : ''}>{on ? `▶ ${a.doing || 'working'}` : a.hold ? `■ on hold: ${a.hold}` : a.result ? `✓ ${a.result}` : `next: ${a.next}`}</span><span className="r x">{vol}</span><span className="r x">{spent == null ? '-' : usd(spent)}</span></button> })}</div></Pane>

      <Pane n={2} note={`${d.jobs.length} latest`}><div className="lt-t" style={cols('6ch minmax(0,1fr) minmax(0,1.3fr) 5ch 5ch 11ch 7ch', '6ch minmax(0,1fr) 5ch 5ch 11ch')}>
        <div className="lt-hd"><span>Code</span><span>Employer</span><span className="x">Job</span><span className="r" title="Fit score out of 10">Score</span><span className="r" title="Score minus 7, the least that gets sent">vs 7</span><span>Result</span><span className="r x">When</span></div>
        {d.jobs.length ? d.jobs.slice(0, 40).map((j, i) => { const s = j.score, gap = s == null ? null : s - 7, [rate, tone] = RATE[j.result ?? ''] ?? [j.result ?? '-', 'dim']
          return <button type="button" key={j.url + i} onClick={() => show({ job: j })} title={`${j.employer}: ${j.title}. ${label(RESULT, j.result)[0]}`}><b>{tk(j)}</b><span className="w">{short(j.employer)}</span><span className="x">{j.title}</span><span className="r w">{s == null ? '-' : s.toFixed(1)}</span>
            <span className={`r ${gap == null ? 'dim' : gap >= 0 ? 'up' : 'down'}`}>{gap == null ? '-' : `${gap >= 0 ? '+' : ''}${gap.toFixed(1)}`}</span><span className={tone}>{rate}</span><span className="r dim x">{age(j.at)}</span></button> }) : <p>No applications yet.</p>}</div></Pane>

      <Pane n={3} note={`${news.length} items`}><div className="lt-t" style={cols('5ch 5ch minmax(0,1fr)')}>
        {news.length ? news.slice(0, 60).map((x, i) => <button type="button" key={i} onClick={x.run} disabled={!x.run} title={`${new Date(x.at).toLocaleString()}: ${x.text}`}><span className="dim">{hhmm(x.at)}</span><b>{x.src}</b><span className={x.tone || 'w'}>{x.text}</span></button>) : <p>Nothing has happened yet.</p>}</div></Pane>

      <Pane n={4} note="1 packet = 1 log line"><Net /></Pane>

      <Pane n={5} note={<span className={chg > 0 ? 'up' : chg < 0 ? 'down' : ''}>last {lastNew} ({chg > 0 ? '+' : ''}{chg})</span>}><div className="lt-chart">
        <p>Most <b>{Math.max(0, ...news0)}</b> Fewest <b>{news0.length ? Math.min(...news0) : 0}</b> Average <b>{news0.length ? (news0.reduce((a, b) => a + b, 0) / news0.length).toFixed(1) : '0'}</b> Rounds shown <b>{news0.length}</b></p>
        {rounds.length ? <svg viewBox={`0 0 ${rounds.length * 4} 40`} preserveAspectRatio="none">{[10, 20, 30].map(y => <line key={y} x1="0" x2={rounds.length * 4} y1={y} y2={y} stroke={LINE} strokeWidth=".4" />)}
          {rounds.map((r, i) => { const h = 1 + 39 * r.new / roundMax; return <rect key={r.at} className="grow" style={{ animationDelay: `${i * 25}ms` }} x={i * 4 + .5} y={40 - h} width="3" height={h} fill={i && r.new < rounds[i - 1].new ? R : G}><title>{`${hhmm(r.at)}: ${r.new} new`}</title></rect> })}</svg> : <p>No rounds logged yet.</p>}
        <Vitals /></div></Pane>

      <Pane n={6} note={<span className={stuck ? 'down' : 'up'}>{stuck} open</span>}><div className="lt-t" style={cols('6ch minmax(0,1fr) auto')}>
        {stuck ? stuckJobs.map((j, i) => <button type="button" key={i} onClick={() => !j.broken && show({ job: j, need: true })} disabled={j.broken} title={`${j.employer}: ${j.title}`}><b className={j.broken ? 'down' : ''}>{tk(j)}</b><span><span className="w">{j.broken ? j.title : short(j.employer)}</span>{!j.broken && <small> {j.title}</small>}</span><span className={j.broken ? 'down' : 'warn'}>{todo(j)}</span></button>)
          : <p>Nothing is waiting on you.</p>}</div></Pane>

      <Pane n={7} note="新着順 · newest first"><Term /></Pane>

      <Pane n={8} note={<span className={est.bad ? 'down' : 'up'}>{est.verdict}</span>}><div className="lt-split">
        <dl className="lt-kv"><dt>Plan used</dt><dd>{est.now.toFixed(0)}% <Bar of={est.now / 100} tone={est.bad ? 'down' : ''} /></dd><dt title="Where plan use is forecast to be when the plan resets">Forecast</dt><dd className={est.bad ? 'down' : 'up'}>{est.end.toFixed(0)}% <small>(+{est.more.toFixed(0)} more)</small></dd>
          <dt>Crew spent</dt><dd>{usd(d.pace.used)} this week · {usd(spentToday)} today</dd><dt>Per application</dt><dd>{usd(d.pace.per_app)}</dd><dt title="The pace you set in the Agents program">Setting</dt><dd>{d.dial.apps} a day · up to {d.dial.share}% of plan{d.tight ? ' · halved' : ''}</dd><dt>Resets</dt><dd>{new Date(d.resets).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</dd></dl>
        <div className="lt-t" style={cols('minmax(0,6ch) 4ch minmax(0,1fr) 7ch')}><div className="lt-hd"><span>Who</span><span className="r" title="Times sent out this week">Runs</span><span>Share of week</span><span className="r">$ week</span></div>
          {spenders.length ? spenders.map(s => <button type="button" key={s.who} onClick={() => show({ mate: s.who })} disabled={!crew.has(s.who)} title={`${s.who}: ${usd(s.week)} this week, ${usd(s.today)} today, ${s.trips} trips`}><b>{crew.has(s.who) ? code(s.who) : s.who}</b><span className="r">{s.trips}</span><Bar of={s.week / spendMax} /><span className="r w">{usd(s.week)}</span></button>) : <p>Nothing spent yet.</p>}</div></div></Pane>

      <Pane n={9} note={`ends ${noon(d.race_ends).toLocaleDateString([], { weekday: 'long' })}`}><div className="lt-t" style={cols('2ch 5ch minmax(0,1fr) 4ch 6ch 5ch 5ch 5ch 5ch', '2ch 5ch minmax(0,1fr) 4ch 6ch')}>
        <div className="lt-hd"><span>#</span><span>Scout</span><span>Covers</span><span className="r" title="Points this week">Pts</span><span className="r" title="Points behind the leader">Behind</span><span className="r x" title="Leads read this week">Leads</span><span className="r x" title="Good finds">Finds</span><span className="r x" title="Finds that were applied to">Appl.</span><span className="r x" title="Finds that turned out wrong">Miss</span></div>
        {board.map(r => { const gap = r.race.points - lead; return <button type="button" key={r.scout} onClick={() => show({ mate: r.scout })} title={`${r.scout} covers ${r.turf}: ${r.race.points} points this week, ${r.crowns} weeks won so far`}><span className="dim">{r.race.place || '–'}</span><b>{code(r.scout)}</b><span>{r.turf}{r.crowns ? ` ♛${r.crowns}` : ''}</span><span className="r w">{r.race.points}</span>
          <span className={`r ${gap ? 'down' : 'up'}`}>{gap ? gap : r.race.points > 0 ? 'leads' : '–' /* nobody leads a week with no points yet */}</span><span className="r x">{r.race.leads}</span><span className="r x">{r.race.found}</span><span className="r x">{r.race.applied}</span><span className={`r x ${r.race.misses ? 'down' : ''}`}>{r.race.misses}</span></button> })}</div></Pane>

      <Pane n={10} note={`${leads.length} leads`}><svg viewBox="0 0 100 100" className="lt-radar"><circle cx="50" cy="50" r="47" fill="#000" stroke={A} />{[16, 32, 47].map(r => <circle key={r} cx="50" cy="50" r={r} fill="none" stroke={DIM} strokeWidth=".6" />)}<line x1="3" x2="97" y1="50" y2="50" stroke={DIM} strokeWidth=".6" /><line y1="3" y2="97" x1="50" x2="50" stroke={DIM} strokeWidth=".6" />
        <g className="sweep"><path d="M50 50 L50 3 A47 47 0 0 1 83 16.5 Z" fill={A} opacity=".25" /><line x1="50" y1="50" x2="50" y2="3" stroke={A} strokeWidth="1" /></g>
        {leads.slice(0, 70).map((j, i) => { const [x, y] = spot(j, i); return <rect key={j.url + i} x={x - 1.8} y={y - 1.8} width="3.6" height="3.6" fill={(j.score ?? 0) >= 8 ? R : G} className="blip" onClick={() => show({ job: j })}><title>{`${j.employer}: ${j.title}${j.score ? ` (${j.score}/10)` : ''}`}</title></rect> })}</svg></Pane>

      <Pane n={11} note={tracked ? `${(100 * d.stages.Interviewing / tracked).toFixed(1)}% interviewing` : undefined}><div className="lt-t" style={cols('minmax(0,14ch) 5ch minmax(0,1fr)')}>
        {flow.map(([name, n, sub]) => <button type="button" key={name} onClick={() => go('jobs', sub)}><span>{name}</span><span className="r w">{n}</span><Bar of={n / flowMax} tone={name === 'Interviewing' ? 'info' : name === 'Closed' ? 'down' : ''} /></button>)}</div></Pane>

      <Pane n={12} note={`last ${d.passes.length} verdicts`}><div className="lt-t" style={cols('minmax(0,1fr) 4ch 5ch minmax(0,.8fr)', 'minmax(0,1fr) 4ch 5ch')}>
        {tally.length ? tally.map(([k, n]) => <button type="button" key={k} onClick={() => go('jobs', 'verdicts')}><span className={k === 'found' ? 'up' : ''}>{label(WHY, k)[0]}</span><span className="r w">{n}</span><span className="r dim">{Math.round(100 * n / d.passes.length)}%</span><span className="x"><Bar of={n / tally[0][1]} tone={k === 'found' ? 'up' : 'down'} /></span></button>) : <p>No verdicts yet.</p>}</div></Pane>

      <Pane n={13} note={`${Math.min(80, leads.length)} leads · ${Math.min(40, d.jobs.length)} handled`}><City leads={leads} sent={d.jobs} frozen={frozen || !seenOnScreen} /></Pane>
      <Pane n={14}><Dump /></Pane>

      <Pane n={15} note={<span className={d.resting.length || downNames.size ? 'down' : 'up'}>{lamps.length} watched · {d.resting.length + downNames.size} resting</span>}><div className="lt-feeds">
        <div className="lt-lamps" title={`${(d.watch.postings ?? 0).toLocaleString()} postings read last round`}>{lamps.map(([s, kind]) => <i key={s} title={s + (down.has(s) ? ': not answering' : kind === 'look' ? ': the scouts look this one up by name' : ': fine')} className={down.has(s) ? 'bad' : kind} />)}</div>
        <div className="lt-t" style={cols('minmax(0,1fr) 5ch 7ch')}>{d.resting.length > 0 && <div className="lt-hd"><span>Resting site</span><span className="r" title="The error it gave">Error</span><span className="r" title="When it is tried again">Back at</span></div>}{d.resting.map(r => <button type="button" key={r.name} onClick={() => go('watch')} title={`${r.name}: ${r.why}`}><span className="down">{siteName(r.name)}</span><span className="r dim">{r.why.match(/\b\d{3}\b/)?.[0] ?? 'ERR'}</span><span className="r">{hhmm(r.until)}</span></button>)}</div></div></Pane>

      <Pane n={16} note={l.tuned_at ? `updated ${ago(l.tuned_at)}` : undefined}><div className="lt-t" style={cols('minmax(0,1fr) 7ch 5ch')}>
        <div className="lt-hd"><span>Jobs like this (▲ good, ▼ poor, ◆ testing)</span><span className="r" title="Good matches out of jobs seen">Good/all</span><span className="r">%</span></div>
        {[...l.up.map(x => [x, 'up', '▲'] as const), ...l.down.map(x => [x, 'down', '▼'] as const), ...l.trying.map(x => [x, 'info', '◆'] as const)].map(([x, tone, mark], i) => <button type="button" key={i} onClick={() => go('watch')} title={l.tuned_say}><span className={tone}>{mark} {x.what}</span><span className="r w">{x.good}{x.of != null ? `/${x.of}` : ''}</span><span className="r dim">{x.of ? `${Math.round(100 * x.good / x.of)}%` : ''}</span></button>)}
        {!l.up.length && !l.down.length && !l.trying.length && <p>Nothing learned yet.</p>}</div></Pane>

      <Pane n={17} note={`${calls.length} on record`}><div className="lt-t" style={cols('6ch 10ch minmax(0,1fr) minmax(0,.7fr)', '6ch 10ch minmax(0,1fr)')}>
        {calls.length ? calls.map((j, i) => { const days = j.day ? Math.round((+noon(j.day) - +noon(d.now)) / 864e5) /* whole days between the two dates, as the Dashboard counts them; counting from the clock made tomorrow "in 2 days" */ : null
          return <button type="button" key={i} onClick={() => show({ job: j })} title={`${j.employer}: ${j.title}`}><b>{tk(j)}</b><span className={days != null && days < 0 ? 'dim' : 'info'}>{days == null ? 'no date' : days < 0 ? 'done' : days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}</span><span><span className="w">{j.day ? noon(j.day).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'No date'} {j.time ?? ''}</span><small> {short(j.employer)}</small></span><span className="x dim">{j.title}</span></button> }) : <p>No interviews yet.</p>}</div></Pane>

      <Pane n={18} note={d.online ? `checked ${ago(d.online.at)}` : undefined}><div className="lt-t" style={cols('minmax(0,1fr) auto')}>
        {finds.length ? finds.map((f, i) => { const [t, tone] = label(SIGHT, f.status); return <button type="button" key={i} onClick={() => go('watch')}><span className="w">{f.site}</span><span className={TONE[tone]}>{t}</span></button> }) : <p>{d.online ? 'Nothing found about you.' : 'Ned has not looked you up yet.'}</p>}</div></Pane>
    </div>

    <footer><div className="lt-tape"><span>{news.length ? [...news.slice(0, 30), ...news.slice(0, 30)].map((x, i) => <b key={i} className={x.tone}>{x.src} {x.tone === 'down' ? '▼' : x.tone === 'up' || x.tone === 'info' ? '▲' : '■'} {x.text}</b>) : <b>Nothing has happened yet.</b>}</span></div></footer>

    {help && <aside className="lt-help" role="dialog" aria-label="Help"><h4>LARP STATION · HELP<button type="button" onClick={() => setHelp(false)}>ESC ✕</button></h4>
      <p>Type in the command line and press Enter. Anything works: an agent's code or name, an employer's code or name, a word from a job title, a panel number, or a command. Arrow keys choose between matches. Just start typing; you do not have to click the line first.</p>
      <div><section><h5>Commands</h5>{cmds.map(([c, text]) => <p key={c}><b>{c}</b> {text}</p>)}</section>
        <section><h5>Keys</h5>{fkeys.map(([k, name]) => <p key={k}><b>{k}</b> {name}</p>)}<p><b>/</b> Jump to the command line</p><p><b>ESC</b> Clear, close</p><h5>Agents</h5>{d.crew.map(a => <p key={a.name}><b>{code(a.name)}</b> {a.name}</p>)}</section>
        <section><h5>Panels</h5>{PANES.map(([, c, t], i) => <p key={c}><b>{i + 1}</b> {c} · {t}</p>)}</section></div>
      <p>Every figure on this screen is real and comes from the same data as the other programs. Hover over anything for the detail; click it to open it.</p></aside>}
  </div>
}
