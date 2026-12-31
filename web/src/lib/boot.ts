// The start-up: a power button, a picture tube warming up, a few lines of 1997 self-test, and about three seconds
// of an old PC waking up (power-switch clunk, fan and hard drive spinning up, drive heads chattering, one beep).
// The sound is made on the spot with the browser's sound generator (Web Audio), so there is no sound file.
//
// Why a power button: browsers keep a page silent until you click, tap or press a key. Without the button the
// sound could only start at your first click on the desktop, long after the page had appeared. Pressing the button
// IS that first click, so sound and picture start together.
//
// Steps: 1. decide whether to show it at all (sound switched off, or already done in this tab)  2. show the dark
// screen with the power button  3. on the press: play the sound, run the tube animation and the self-test lines on
// the same clock  4. fade to the desktop and hand the keyboard back to the page.

const MUTE = 'ges boot sound', DONE = 'ges booted'

/** True unless the start-up sound was switched off in the Programs menu. */
export const bootOn = () => { try { return localStorage.getItem(MUTE) !== 'off' } catch { return true } }

/** Switches the start-up sound on or off for good, and returns the new setting. */
export const bootToggle = () => { const on = !bootOn(); try { localStorage.setItem(MUTE, on ? 'on' : 'off') } catch { /* private window */ } return on }

/** Plays the whole start-up sound once on the given sound engine. */
function play(ctx: AudioContext) {
  const t = ctx.currentTime + 0.05, out = ctx.createGain()
  out.gain.value = 0.5 // Quiet on purpose: it is a touch of atmosphere, not an alarm.
  out.connect(ctx.destination)

  // Four seconds of hiss, the raw material for the clunk, the fan and the head chatter.
  const hiss = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), data = hiss.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  /** One slice of the hiss through a filter, with its own volume knob to shape. */
  const noise = (type: BiquadFilterType, freq: number, q: number) => {
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), vol = ctx.createGain()
    src.buffer = hiss; filter.type = type; filter.frequency.value = freq; filter.Q.value = q; vol.gain.value = 0
    src.connect(filter).connect(vol).connect(out)
    return { src, filter, vol }
  }
  /** One steady tone with its own volume knob to shape. */
  const tone = (type: OscillatorType, freq: number) => {
    const osc = ctx.createOscillator(), vol = ctx.createGain()
    osc.type = type; osc.frequency.value = freq; vol.gain.value = 0
    osc.connect(vol).connect(out)
    return { osc, vol }
  }

  // 1. The power switch: a low thump with a click on top.
  const thump = tone('sine', 110)
  thump.osc.frequency.exponentialRampToValueAtTime(38, t + 0.12)
  thump.vol.gain.setValueAtTime(0.9, t); thump.vol.gain.exponentialRampToValueAtTime(0.001, t + 0.16)
  thump.osc.start(t); thump.osc.stop(t + 0.2)
  const click = noise('highpass', 2500, 0.7)
  click.vol.gain.setValueAtTime(0.5, t); click.vol.gain.exponentialRampToValueAtTime(0.001, t + 0.03)
  click.src.start(t); click.src.stop(t + 0.05)

  // 2. The fan: hiss whose pitch climbs as it gets up to speed, then it settles and fades away.
  const fan = noise('bandpass', 180, 0.9)
  fan.filter.frequency.setValueAtTime(180, t + 0.1); fan.filter.frequency.exponentialRampToValueAtTime(950, t + 1.5)
  fan.vol.gain.setValueAtTime(0, t + 0.1); fan.vol.gain.linearRampToValueAtTime(0.55, t + 1.3)
  fan.vol.gain.linearRampToValueAtTime(0.3, t + 2.2); fan.vol.gain.linearRampToValueAtTime(0, t + 3.2)
  fan.src.start(t + 0.1); fan.src.stop(t + 3.3)
  // The fan's blades: a low hum that rises with it.
  const hum = tone('sawtooth', 40)
  hum.osc.frequency.setValueAtTime(40, t + 0.1); hum.osc.frequency.exponentialRampToValueAtTime(118, t + 1.5)
  hum.vol.gain.setValueAtTime(0, t + 0.1); hum.vol.gain.linearRampToValueAtTime(0.06, t + 1.2); hum.vol.gain.linearRampToValueAtTime(0, t + 3.1)
  hum.osc.start(t + 0.1); hum.osc.stop(t + 3.2)

  // 3. The hard drive: a thin whine that climbs to full speed and holds.
  const disk = tone('sine', 300)
  disk.osc.frequency.setValueAtTime(300, t + 0.35); disk.osc.frequency.exponentialRampToValueAtTime(2400, t + 1.9)
  disk.vol.gain.setValueAtTime(0, t + 0.35); disk.vol.gain.linearRampToValueAtTime(0.035, t + 1.2); disk.vol.gain.linearRampToValueAtTime(0, t + 3)
  disk.osc.start(t + 0.35); disk.osc.stop(t + 3.1)

  // 4. The drive heads looking for the system: a burst of uneven ticks. The gaps are fixed, not random, so it sounds the same every time.
  const seek = noise('bandpass', 1700, 4)
  for (const at of [1.55, 1.63, 1.68, 1.8, 1.84, 1.95, 2.03, 2.07, 2.2, 2.31, 2.35]) {
    seek.vol.gain.setValueAtTime(0.5, t + at); seek.vol.gain.exponentialRampToValueAtTime(0.001, t + at + 0.022)
  }
  seek.src.start(t + 1.5); seek.src.stop(t + 2.5)

  // 5. The all-clear beep from the little speaker inside the case.
  const beep = tone('square', 990)
  beep.vol.gain.setValueAtTime(0.09, t + 2.55); beep.vol.gain.setValueAtTime(0, t + 2.7)
  beep.osc.start(t + 2.55); beep.osc.stop(t + 2.75)

  setTimeout(() => void ctx.close(), 3600)
}

/** Starts a sound engine and plays the start-up sound. Call it from inside a click or key press, or the browser stays silent. */
function sound() {
  if (typeof AudioContext === 'undefined') return
  try { const ctx = new AudioContext(); void ctx.resume(); play(ctx) } catch { /* no sound on this device: the picture still runs */ }
}

/** Makes one page element with a class name and, if given, some text. */
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text })

// The self-test lines and when each appears, in milliseconds after the power button. They are timed to the sound:
// the drive lines land on the head chatter (1.55 s to 2.35 s) and the last line on the beep (2.55 s).
const POST: [number, string][] = [
  [500, 'GES-BIOS v4.51  (C) 1997 Good Economy Systems\n166 MHz CPU, 512K cache\n\n'],
  [1500, 'Primary master ... 1.2 GB hard disk\n'],
  [1850, 'Primary slave .... 8x CD-ROM\n'],
  [2150, 'Keyboard ......... detected\nMouse ............ detected\n\n'],
  [2550, 'Starting Good Economy Simulator ...'],
]
const MEMORY = 32768, COUNT_FROM = 620, COUNT_TO = 1400, END = 3050   // the memory count's size and times, and when the desktop appears

/** The power-on screen. Covers the page until the button is pressed, then plays the sound with the tube and
 *  self-test animation and uncovers the desktop. While it is up the page underneath takes no keys or clicks. */
function powerScreen() {
  const root = document.getElementById('root'), screen = el('div', 'boot')
  screen.setAttribute('role', 'dialog'); screen.setAttribute('aria-modal', 'true'); screen.setAttribute('aria-label', 'Switch the computer on')
  const off = el('div', 'boot-off'), power = el('button', 'boot-power'), skip = el('button', 'boot-skip', 'Start without sound')
  power.type = skip.type = 'button'; power.setAttribute('aria-label', 'Power on, with sound')
  off.append(power, el('p', '', 'Press the power button'), skip)
  screen.append(off)
  let phase: 'off' | 'post' | 'gone' = 'off'
  const timers: number[] = []
  let raf = 0

  /** Uncovers the desktop. `fade` is false when skipping, so a skip is instant. */
  const finish = (fade: boolean) => {
    if (phase === 'gone') return
    phase = 'gone'
    timers.forEach(clearTimeout); cancelAnimationFrame(raf)
    removeEventListener('keydown', key, true)
    try { sessionStorage.setItem(DONE, '1') } catch { /* private window */ }
    if (root) root.inert = false
    if (!fade) return screen.remove()
    screen.classList.add('boot-out')
    setTimeout(() => screen.remove(), 300)
  }

  /** The press: sound, tube, self-test, desktop. */
  const on = () => {
    if (phase !== 'off') return
    phase = 'post'
    sound()
    const tube = el('div', 'boot-tube'), text = el('pre', 'boot-post'), memory = document.createTextNode('')
    tube.append(text); off.remove(); screen.append(tube)
    // A click during the self-test skips the rest. It listens on the tube, not the whole screen: the press that
    // started all this is still travelling up through the screen, and would be taken for a skip.
    tube.addEventListener('click', () => finish(false))
    POST.forEach(([at, line], i) => timers.push(window.setTimeout(() => {
      text.append(line)
      if (i === 0) text.append(memory, '\n\n')                           // the memory count sits under the heading and counts up in place
    }, at)))
    const start = performance.now()
    const count = () => {
      const t = performance.now() - start
      if (t >= COUNT_FROM) { const part = Math.min(1, (t - COUNT_FROM) / (COUNT_TO - COUNT_FROM)); memory.data = `Memory test: ${Math.round(MEMORY * part / 64) * 64}K${part === 1 ? ' OK' : ''}` }
      if (t < COUNT_TO + 50) raf = requestAnimationFrame(count)
    }
    raf = requestAnimationFrame(count)
    timers.push(window.setTimeout(() => finish(true), END))
  }

  // Keys: while the screen is up none reach the desktop underneath (its number keys open programs). Any plain key
  // presses the power button; Escape skips. Keys held with Cmd, Ctrl or Alt are left to the browser (reload, and so on).
  const key = (e: KeyboardEvent) => {
    e.stopPropagation()
    if (e.metaKey || e.ctrlKey || e.altKey || ['Tab', 'Shift', 'Meta', 'Control', 'Alt', 'CapsLock'].includes(e.key)) return
    if (e.key === 'Escape') return finish(false)
    if (phase === 'off' && e.target !== skip) { e.preventDefault(); on() }
  }
  addEventListener('keydown', key, true)
  power.addEventListener('click', on)
  skip.addEventListener('click', e => { e.stopPropagation(); finish(false) })
  if (root) root.inert = true
  document.body.append(screen)
  power.focus()
}

/** Starts the page's power-on screen, once per tab, unless the start-up sound is switched off in the Programs menu.
 *  `force` only replays the sound, with no screen (the menu's test; it is called from a click, so sound is allowed). */
export function boot(force = false) {
  if (force) return sound()
  try { if (!bootOn() || sessionStorage.getItem(DONE)) return } catch { /* private window: show it */ }
  powerScreen()
}
