// keygen.exe: a send-up of the late-90s / early-2000s "key generator" programs that doubled as release credits.
// Real keygens packed loud anime splash art, a chrome cracking-group logo, raster bars, a bevelled dialog with
// dark LCD readouts, an ASCII .nfo About screen, a sine-wave scroller, an equalizer and a killer track.
//
// Layout:
//   - Left:  sunken CRT art bay showing one of 8 varied 90s/Y2K anime splash pictures (64-colour dithered PNGs
//            built by art/keygen_pics.py), with DOS-style filename tag, prev/next arrows and a random button.
//   - Right: metallic keygen header (release tag, beat-reactive LEDs, chrome DOLA logo), tabbed Keygen / ABOUT.NFO
//            panel (serial generator or authentic .nfo-style About Me with links), and an XM-player status bar.
//   - Bottom: cracktro canvas with parallax starfield, rainbow sine-wave scroller, copper bar and 24-band EQ.
// The music (lib/jungle.ts) starts when the window opens and stops when it closes; minimising keeps it playing.
import { useEffect, useRef, useState } from 'react'
import cyber from '@/assets/keygen/cyber.png'
import goth from '@/assets/keygen/goth.png'
import mecha from '@/assets/keygen/mecha.png'
import neon from '@/assets/keygen/neon.png'
import racer from '@/assets/keygen/racer.png'
import shibuya from '@/assets/keygen/shibuya.png'
import surf from '@/assets/keygen/surf.png'
import witch from '@/assets/keygen/witch.png'
import { type Jungle, startJungle } from '@/lib/jungle'
import './keygen.css'

const GITHUB = 'https://github.com/Amandolia', SITE = 'https://dola.media'

// Each splash entry: [asset url, DOS-style filename badge, alt description].
// Ordered so consecutive flips always jump to a completely different genre, palette and mood.
const ART: [string, string, string][] = [
  [cyber, 'CYBER98.PCX', 'a dark-teal-haired cyberpunk hacker in a hoodie surrounded by glowing beige CRT monitors'],
  [shibuya, 'SHIBUYA.BMP', 'a spiky orange-haired Tokyo street DJ in a yellow bomber jacket holding a vinyl record in a rainy neon alley'],
  [goth, 'MOONBLD.PCX', 'a black-haired gothic swordswoman in a buckled leather coat resting a katana under a full moon'],
  [mecha, 'MECHA97.BMP', 'a silver-violet-haired mecha pilot in a white-and-crimson flight suit leaning on a hangar rail'],
  [racer, 'TOUGE98.PCX', 'a platinum-blonde midnight street racer in a red leather jacket leaning beside a 90s coupe'],
  [witch, 'CRYSTAL.BMP', 'an emerald-haired PC-98 techno-mage holding a glowing holographic crystal orb by moonlit ruins'],
  [neon, 'NEONGRD.PCX', 'a pink-haired dancer in a visor and headphones on a neon grid at night'],
  [surf, 'SUNSURF.BMP', 'a blonde surfer lifting her sunglasses in the shallows'],
]

const SCROLL = "*** DOLA PRESENTS: GOOD ECONOMY SIMULATOR '97  +10 AGENTS TRAINER ***  CRACKED BY NOBODY. THE ECONOMY SHIPPED BROKEN ***  GREETS TO: MARGE, BOONE, STERLING, KIKI, PIP, DALE, NED, OTIS, DOT AND MS. LEDGER ***  NO GREETS TO: GHOST JOBS, ENTRY LEVEL WITH 5 YEARS EXPERIENCE, AND FORMS THAT ASK FOR YOUR RESUME TWICE ***  MUSIC: ORIGINAL JUNGLE AT 168 BPM, MADE LIVE BY YOUR BROWSER, NO SAMPLES ***  HIRE THE GUY WHO BUILT THIS: GITHUB.COM/AMANDOLIA ***      "
// What the LCD status line says after a key is made. {n} is the name typed in.
const LINES = [
  'OK // Registered to {n}. Pension not included.',
  'OK // Key accepted. Starter home still $640,000.',
  'OK // Thank you, {n}. Your application is important to us.',
  'OK // Valid serial. Economy remains in beta.',
  'OK // Unlocked: one (1) firm handshake.',
]
const MUTED = 'ges keygen music'

/** Turns a name into a deterministic serial (FNV-1a hash), just like real keygens did. */
export function serial(name: string) {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let h = 0x811c9dc5                                   // FNV-1a offset basis
  for (const ch of name.trim().toUpperCase() || 'ANONYMOUS') h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0
  const groups: string[] = []
  for (let g = 0; g < 3; g++) {
    let part = ''
    for (let i = 0; i < 5; i++) {
      h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0
      part += letters[h % 32]
    }
    groups.push(part)
  }
  return `GES97-${groups.join('-')}`
}

/** Formats an artwork index as a 2-digit counter (01..08). */
const pad2 = (n: number) => String(n).padStart(2, '0')

/** Bottom cracktro strip: copper raster bar, parallax starfield, sine-wave scroller, and 24-band peak-hold EQ. */
function Strip({ music, onPulse }: { music: { current: Jungle | null }; onPulse: (level: number) => void }) {
  const spot = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = spot.current!, c = cv.getContext('2d')!, W = cv.width, H = cv.height
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches     // honours reduced motion with a steady scroller
    const stars = Array.from({ length: 56 }, () => ({ x: Math.random() * W, y: Math.random() * H, z: .25 + Math.random() * 1.5 }))
    const bands = new Uint8Array(64), peaks = new Array(24).fill(0)
    let frame = 0, alive = true, lastPulse = 0
    void document.fonts.load('26px VT323')
    const draw = (now: number) => {
      if (!alive) return
      c.fillStyle = '#06030d'; c.fillRect(0, 0, W, H)
      // Subtle animated copper/raster scan bar drifting behind the scroller.
      const barY = calm ? 20 : 18 + Math.sin(now / 650) * 8
      const grad = c.createLinearGradient(0, barY - 9, 0, barY + 9)
      grad.addColorStop(0, 'rgba(90, 20, 120, 0)')
      grad.addColorStop(.5, 'rgba(194, 50, 127, 0.28)')
      grad.addColorStop(1, 'rgba(90, 20, 120, 0)')
      c.fillStyle = grad; c.fillRect(0, barY - 9, W, 18)

      // Parallax starfield drifting left.
      for (const s of stars) {
        if (!calm) { s.x -= s.z; if (s.x < 0) s.x = W }
        c.fillStyle = s.z > 1.1 ? '#fff' : s.z > .65 ? '#7ff' : '#5b1f7a'
        c.fillRect(s.x | 0, s.y | 0, s.z > 1.25 ? 2 : 1, 1)
      }

      // Sine-wave rainbow scroller.
      c.font = '26px VT323, monospace'; c.textBaseline = 'middle'
      const cw = c.measureText('M').width, total = SCROLL.length * cw, off = calm ? 0 : (now * .1) % total
      for (let i = Math.floor(off / cw), x = -(off % cw); x < W; i++, x += cw) {
        const y = 22 + (calm ? 0 : Math.sin(now / 250 + i * .38) * 6)
        c.fillStyle = '#12051f'; c.fillText(SCROLL[i % SCROLL.length], x + 2, y + 2)
        c.fillStyle = `hsl(${(i * 9 + now * .055) % 360} 100% 72%)`
        c.fillText(SCROLL[i % SCROLL.length], x, y)
      }

      // 24-band spectrum analyzer with falling cyan peak caps.
      music.current?.bands(bands)
      if (now - lastPulse > 70) {
        lastPulse = now
        onPulse((bands[1] + bands[2] + bands[3]) / (3 * 255))
      }
      const bw = W / 24
      for (let b = 0; b < 24; b++) {
        const live = bands[1 + Math.floor(b * 1.7)] / 255
        const h = Math.max(2, Math.round((live || (calm ? .1 : .08 + .05 * Math.sin(now / 400 + b))) * 32))
        peaks[b] = Math.max(h, peaks[b] - .5)
        for (let y = 0; y < h; y += 3) {
          c.fillStyle = y > 21 ? '#ffe08a' : y > 11 ? '#ff5fa2' : '#00d8b8'
          c.fillRect(b * bw + 1, H - 2 - y - 2, bw - 3, 2)
        }
        c.fillStyle = '#7ff'; c.fillRect(b * bw + 1, H - 4 - peaks[b] - 2, bw - 3, 1)
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => { alive = false; cancelAnimationFrame(frame) }
  }, [music, onPulse])
  return <canvas ref={spot} className="kg-fx" width={720} height={84} aria-hidden="true" />
}

/** The whole keygen.exe window (serial generator + .nfo-style About Me + live jungle soundtrack). */
export function Keygen({ exit }: { exit: () => void }) {
  const music = useRef<Jungle | null>(null)
  const [name, setName] = useState('')
  const [key, setKey] = useState('GES97-?????-?????-?????')
  const [said, say] = useState('PROTECTION: NONE // VIBES // GOOD ECONOMY')
  const [made, count] = useState(0)
  const [pic, flip] = useState(() => Math.floor(Math.random() * ART.length))
  const [about, tell] = useState(false)
  const [pulse, setPulse] = useState(0)
  const [quiet, hush] = useState(() => { try { return localStorage.getItem(MUTED) === 'off' } catch { return false } })

  // Starts the live Web Audio jungle track on open; stops and cleans up on close.
  useEffect(() => {
    try { music.current = startJungle(); music.current.mute(quiet) } catch (err) { console.error(err) }
    return () => { music.current?.stop(); music.current = null }
  }, []) // eslint-disable-line

  const generate = () => {
    const who = name.trim() || 'Anonymous'
    setKey(serial(who))
    say(LINES[made % LINES.length].replace('{n}', who))
    count(made + 1)
  }
  const copy = () => {
    navigator.clipboard?.writeText(key).then(
      () => say('COPIED // Serial copied. It unlocks nothing.'),
      () => say("ERR // Couldn't copy. Select it by hand."),
    )
  }
  const toggle = () => {
    const q = !quiet
    hush(q)
    music.current?.mute(q)
    try { localStorage.setItem(MUTED, q ? 'off' : 'on') } catch { /* private window */ }
  }
  /** Picks a different random splash image so clicking RND always changes the picture. */
  const shuffle = () => {
    let next = Math.floor(Math.random() * (ART.length - 1))
    if (next >= pic) next += 1
    flip(next)
  }

  const [src, tag, desc] = ART[pic]
  const beatLit = !quiet && pulse > 0.35

  return <div className="kg">
    <div className="kg-raster" aria-hidden="true" />
    <div className="kg-main">
      <div className="kg-stage">
        <span className="kg-tag" aria-hidden="true">{tag}</span>
        <img className="kg-art" src={src} width={240} height={230} alt={`90s anime keygen art: ${desc}`} />
        <div className="kg-scan" aria-hidden="true" />
        <span className="kg-pick">
          <button type="button" aria-label="Previous picture" onClick={() => flip((pic + ART.length - 1) % ART.length)}>&#9668;</button>
          <span className="kg-count">{pad2(pic + 1)}/{pad2(ART.length)}</span>
          <button type="button" aria-label="Next picture" onClick={() => flip((pic + 1) % ART.length)}>&#9658;</button>
          <button type="button" className="kg-rnd" aria-label="Random picture" title="Random art" onClick={shuffle}>RND</button>
        </span>
      </div>
      <div className="kg-side">
        <header className="kg-head">
          <div className="kg-meta">
            <span className="kg-leds" aria-hidden="true">
              <i className={`kg-led ${!quiet ? 'on' : ''}`} />
              <i className={`kg-led ${beatLit ? 'hot' : ''}`} />
            </span>
            <span>DOLA // REL #097</span>
            <span className="kg-ver">v1.97</span>
          </div>
          <b className="kg-logo" aria-label="DOLA">DOLA</b>
          <p className="kg-sub">Good Economy Simulator &rsquo;97<i>&#9733; keygen + nfo + 10-agent trainer &#9733;</i></p>
        </header>

        <div className="kg-panel">
          <div className="kg-tabs" role="tablist" aria-label="Keygen sections">
            <button type="button" role="tab" aria-selected={!about} className={!about ? 'active' : ''} onClick={() => tell(false)}>KEYGEN.EXE</button>
            <button type="button" role="tab" aria-selected={about} className={about ? 'active' : ''} onClick={() => tell(true)}>ABOUT.NFO</button>
          </div>

          {about ? <section className="kg-dlg kg-nfo" aria-label="About">
            <pre className="kg-ascii" aria-hidden="true">{'╔══════════════════════════════╗\n║ ░▒▓ DOLA RELEASE NFO v97 ▓▒░ ║\n╚══════════════════════════════╝'}</pre>
            <dl className="kg-specs">
              <div><dt>AUTHOR</dt><dd>by Drew Amandolia</dd></div>
              <div><dt>CLASS</dt><dd>Video editor, photog &amp; coder</dd></div>
              <div><dt>SYSTEM</dt><dd>10 AI agents on a real job hunt</dd></div>
              <div><dt>CREDITS</dt><dd>code: Drew + Claude &middot; WebAudio</dd></div>
            </dl>
            <p className="kg-nfo-note">This desktop is a real job hunt dressed as 1997. Ten agents scout, score and apply while you watch.</p>
            <div className="kg-links">
              <a href={GITHUB} target="_blank" rel="noreferrer">[ github.com/Amandolia ]</a>
              <a href={SITE} target="_blank" rel="noreferrer">[ dola.media ]</a>
            </div>
            <div className="kg-row kg-row-nfo">
              <button type="button" onClick={() => tell(false)}>Back</button>
              <button type="button" aria-pressed={!quiet} onClick={toggle}>{quiet ? 'Music: OFF' : 'Music: ON'}</button>
              <button type="button" onClick={exit}>Exit</button>
            </div>
          </section> : <form className="kg-dlg" onSubmit={e => { e.preventDefault(); generate() }}>
            <label><span>NAME</span><input value={name} onChange={e => setName(e.target.value)} placeholder="HANDLE / NAME..." maxLength={24} autoComplete="off" spellCheck={false} /></label>
            <label><span>SERIAL</span><output>{key}</output></label>
            <p role="status" className="kg-log">{said}</p>
            <div className="kg-row">
              <button type="submit" className="kg-primary">Generate</button>
              <button type="button" onClick={copy}>Copy</button>
              <button type="button" onClick={() => tell(true)}>About</button>
              <button type="button" aria-pressed={!quiet} onClick={toggle}>{quiet ? 'Music: OFF' : 'Music: ON'}</button>
              <button type="button" onClick={exit}>Exit</button>
            </div>
          </form>}
        </div>

        {/* Compact XM-player style deck at the bottom of the right column. */}
        <p className="kg-now">
          <span className="kg-deck-tag">{quiet ? 'MUTE' : 'XM'}</span>
          <span className="kg-deck-track">{quiet ? 'audio stopped' : 'DOLA - GOOD_ECONOMY.XM'}</span>
          <span className="kg-deck-bpm">{quiet ? '--' : '168 BPM'}</span>
        </p>
      </div>
    </div>
    <Strip music={music} onPulse={setPulse} />
  </div>
}
