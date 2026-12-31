// The keygen's music: an original atmospheric jungle track in the mid-90s "intelligent drum and bass" manner, about
// 168 beats a minute. Warm chords, a choir and a bell melody float on top; a chopped breakbeat and a deep sliding
// bass run underneath. Nothing is a recording: every drum hit and note is made on the spot with the browser's sound
// generator (Web Audio), because the page's security policy allows no sound files from elsewhere, and because the
// famous drum breaks of the time are other people's recordings.
//
// How it works:
//   1. build the mixing desk once: a drum channel with grit and a small room, a left-right echo, a big hall,
//      a chorus for the chords, a limiter and a soft clipper at the very end
//   2. cut time into steps of a sixteenth note; `step(n, t)` plays whatever belongs on step n at clock time t
//   3. a timer keeps about a second of steps queued ahead, so the beat never stumbles when the page is busy
//   4. the arrangement (intro, drop, lift, breakdown, second drop) is a plain function of the bar number,
//      and after the last bar the track loops back to the first drop
//
// Why it sounds wide: almost everything has its own place between the left and right speaker. Drums and bass sit in
// the middle (bass in one speaker only sounds weak), hats and shakers sit off to the sides, the chords are smeared
// across both by the chorus, and the echo bounces from one side to the other.

const BPM = 168, STEP = 60 / BPM / 4
const LOOP_FROM = 8, LOOP_END = 72            // bars: when the end is reached, carry on from the first drop
/** Note number (60 = middle C) to pitch in Hz. */
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)

// Four chords, two bars each: F minor 9, D flat major 9, B flat minor 9, C minor 11. Soft, wide and a little sad.
const CHORDS = [[53, 56, 60, 63, 67], [49, 56, 60, 63, 65], [46, 56, 60, 61, 65], [48, 55, 58, 62, 65]]
const ROOTS = [29, 37, 34, 36]                // the bass note under each chord (F1, D flat 2, B flat 1, C2)
const SEVENTH = [10, 11, 10, 10]              // how far above each root its seventh lies, so the bass never hits a wrong note
const TOPS = [72, 72, 73, 74]                 // the long high string note over each chord
// Two bass lines over two bars: [step, semitones above the root (10 = "the chord's seventh"), length in steps].
// A is the calm one for the first drop; B moves more and comes in with the lift.
const BASS_A = [[0, 0, 5], [6, 0, 3], [10, 7, 4], [16, 0, 6], [24, 10, 2], [27, 12, 2], [30, 0, 2]]
const BASS_B = [[0, 0, 3], [3, 12, 2], [6, 0, 4], [11, 7, 3], [16, 0, 6], [22, 2, 2], [24, 7, 3], [28, 10, 2], [30, 12, 2]]
// Two bell melodies over eight bars: [step, note]. The second answers the first, higher up, in the second drop.
const BELL = [[0, 84], [6, 87], [12, 84], [20, 82], [26, 80], [32, 79], [40, 77], [54, 80], [60, 84], [64, 85], [70, 84], [76, 80],
  [84, 77], [90, 80], [96, 79], [102, 82], [108, 87], [116, 86], [122, 84]]
const BELL2 = [[0, 89], [4, 87], [8, 84], [14, 82], [22, 84], [32, 87], [38, 84], [44, 82], [48, 80], [56, 79], [64, 80], [68, 82],
  [72, 84], [80, 87], [88, 85], [96, 84], [104, 82], [110, 80], [116, 79], [124, 77]]
// The electric-piano chord stabs over two bars: the steps they land on. B is busier, for the lift.
const STABS_A = [3, 14, 22, 27], STABS_B = [0, 6, 11, 19, 22, 27]
// Breakbeat bars, sixteen steps each: step -> how hard the drum is hit. A, B and C are the groove, E is a chopped-up
// edit, D is the fill at the end of a phrase.
type Bar = { k: Record<number, number>; s: Record<number, number> }
const BREAK: Record<string, Bar> = {
  A: { k: { 0: 1, 2: .8, 10: .9, 11: .7 }, s: { 4: 1, 7: .4, 9: .45, 12: 1, 15: .45 } },
  B: { k: { 0: 1, 2: .8, 10: .9 }, s: { 4: 1, 7: .45, 9: .4, 14: 1 } },
  C: { k: { 0: 1, 3: .7, 6: .8, 10: .9 }, s: { 4: 1, 9: .4, 12: 1, 14: .5, 15: .6 } },
  D: { k: { 0: 1, 2: .8, 8: .9 }, s: { 4: 1, 7: .5, 10: .7, 11: .55, 12: .8, 13: .65, 14: .9, 15: 1 } },
  E: { k: { 0: 1, 6: .85, 10: .9 }, s: { 4: 1, 7: .55, 9: .4, 12: 1, 13: .5, 15: .7 } },
}
// Which bar of the break plays in each bar of an eight-bar phrase: the first drop is steadier, the second chops more.
const PHRASE_1 = 'ABACABED', PHRASE_2 = 'AEACEBAD'

/** What the keygen window gets back: a way to stop the music, mute it, and read how loud each pitch band is right now. */
export type Jungle = { stop(): void; mute(on: boolean): void; bands(into: Uint8Array<ArrayBuffer>): void; bar(): number }

/** Builds the mixing desk and every instrument on the given sound engine, and returns the function that plays one step. */
export function buildJungle(ctx: BaseAudioContext, out: AudioNode) {
  /** A volume knob set to `v`, plugged into `to`. */
  const knob = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g }
  /** A left-right position (-1 = left speaker, 1 = right), plugged into `to`. */
  const side = (p: number, to: AudioNode) => { const n = ctx.createStereoPanner(); n.pan.value = p; n.connect(to); return n }
  /** A filter of the given kind, plugged into `to`. */
  const filter = (type: BiquadFilterType, freq: number, q: number, to: AudioNode) => {
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(to); return f }
  /** A slow, endless wobble of `depth` at `rate` times a second, fed into any setting (a pitch, a filter, a position). */
  const wobble = (rate: number, depth: number, into: AudioParam) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = rate; g.gain.value = depth; o.connect(g).connect(into); o.start() }
  /** A curve that squashes loud peaks smoothly; `drive` is how hard. Used for grit on the drums and overtones on the bass. */
  const bend = (drive: number, norm = true) => {
    const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) c[i] = Math.tanh((i / 512 - 1) * drive) / (norm ? Math.tanh(drive) : 1)
    const w = ctx.createWaveShaper(); w.curve = c; return w }

  // The end of the chain: a limiter holds the loud moments down, then a soft clipper catches the peaks it is too slow for.
  const clip = bend(1.15); clip.connect(knob(.8, out))   // the .8 leaves a little headroom, so nothing downstream ever distorts
  const limit = ctx.createDynamicsCompressor()
  limit.threshold.value = -10; limit.ratio.value = 12; limit.attack.value = .003; limit.release.value = .16
  limit.connect(knob(.72, clip))
  // The hall: the "big room" that makes it atmospheric. Its echo is faked with under three seconds of fading hiss that
  // gets duller as it fades, the way a real room swallows the high end first. Bass is kept out so the low end stays clean.
  const conv = ctx.createConvolver(), len = Math.floor(ctx.sampleRate * 2.8), imp = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) { const d = imp.getChannelData(c); let lp = 0
    for (let i = 0; i < len; i++) { const k = i / len; lp += (.9 - .72 * k) * (Math.random() * 2 - 1 - lp); d[i] = lp * (1 - k) ** 2.6 } }
  conv.buffer = imp; conv.connect(knob(.62, limit))
  const late = ctx.createDelay(.1); late.delayTime.value = .024; late.connect(conv)   // a short gap before the hall answers keeps the notes themselves clear
  const hall = filter('highpass', 220, .5, late)
  // The echo bounces: first repeat on the left, the next on the right, each one duller and quieter, washing into the hall.
  const echo = ctx.createGain(), hopL = ctx.createDelay(1), hopR = ctx.createDelay(1)
  hopL.delayTime.value = STEP * 3; hopR.delayTime.value = STEP * 3
  const dull = filter('lowpass', 2800, .5, hopR)
  echo.connect(hopL).connect(dull); hopR.connect(knob(.44, hopL))
  dull.connect(side(-.75, knob(.5, limit))); hopR.connect(side(.75, knob(.42, limit))); dull.connect(knob(.3, hall))
  // The drum channel: squashed and slightly overdriven, with a small room around it, so separate hits glue into one
  // "sampled break". The filter at the front can thin the whole kit out, for the way the break fades in before a drop.
  const squash = ctx.createDynamicsCompressor(), grit = bend(2.4)
  squash.threshold.value = -22; squash.ratio.value = 6; squash.attack.value = .002; squash.release.value = .08
  const thin = filter('highpass', 20, .7, squash), drums = knob(.85, thin)
  const top = filter('lowpass', 12500, .5, knob(.7, limit)); squash.connect(grit).connect(top)   // old samplers lost the very top end
  const room = ctx.createConvolver(), rl = Math.floor(ctx.sampleRate * .28), ri = ctx.createBuffer(2, rl, ctx.sampleRate)
  for (let c = 0; c < 2; c++) { const d = ri.getChannelData(c); for (let i = 0; i < rl; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / rl) ** 2.2 }
  room.buffer = ri; grit.connect(filter('highpass', 400, .5, room)); room.connect(knob(.2, limit)); grit.connect(knob(.05, hall))
  const hatSide = side(.3, drums), shakeSide = side(-.4, drums), rideSide = side(-.22, drums)
  const music = knob(1, limit)
  // Raw material. Two seconds of hiss for snares, shakers and wind; and a second of "metal" for hats and cymbals: six
  // square waves at clashing pitches, which is how the drum machines of the time faked a cymbal.
  const hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), hd = hiss.getChannelData(0)
  for (let i = 0; i < hd.length; i++) hd[i] = Math.random() * 2 - 1
  const metal = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), md = metal.getChannelData(0)
  for (const f of [205, 304, 370, 523, 540, 800]) for (let i = 0; i < md.length; i++) md[i] += (Math.sin(2 * Math.PI * f * i / ctx.sampleRate) > 0 ? 1 : -1) / 6

  /** A burst of filtered hiss or metal: the building block of snares, hats and risers. */
  const burst = (t: number, buf: AudioBuffer, type: BiquadFilterType, freq: number, q: number, vol: number, dur: number, to: AudioNode, attack = .001) => {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
    src.buffer = buf; src.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(.0008, t + attack + dur)
    src.connect(f).connect(g).connect(to); src.start(t, Math.random() * .9); src.stop(t + attack + dur + .02)
    return f
  }
  /** A tone that fades out, optionally sliding in pitch: kicks, snare bodies, the boom at the breakdown. */
  const thud = (t: number, type: OscillatorType, from: number, to: number, slide: number, vol: number, dur: number, dest: AudioNode) => {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + slide)
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur)
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + .02)
  }
  /** Short and punchy, so it leaves the low end to the bass. */
  const kick = (t: number, v: number) => { thud(t, 'sine', 175, 50, .07, v, .24, drums); burst(t, hiss, 'lowpass', 3200, .5, v * .4, .014, drums) }
  /** Jungle snares are tuned high and tight; `pitch` lets a fill climb. Soft hits are duller, like a real drum, and no two are quite the same. */
  const snare = (t: number, v: number, pitch = 1) => {
    const p = pitch * (.985 + Math.random() * .03), soft = v < .6 ? .75 : 1
    thud(t, 'triangle', 255 * p, 178 * p, .05, v * .55, .11, drums); thud(t, 'sine', 340 * p, 215 * p, .03, v * .25, .06, drums)
    burst(t, hiss, 'bandpass', 2000 * p * soft, .8, v * .85, .1 + v * .06, drums); burst(t, hiss, 'highpass', 4800, .5, v * .42 * soft, .08, drums)
  }
  const hat = (t: number, v: number, open = false) => burst(t, metal, 'highpass', open ? 6500 : 8200, .8, v * 2.6, open ? .24 : .04, hatSide)
  const shaker = (t: number, v: number) => burst(t, hiss, 'highpass', 6200, .6, v * 1.9, .03, shakeSide, .009)
  const ride = (t: number, v: number) => { burst(t, metal, 'bandpass', 5400, 2.2, v * 2.6, .34, rideSide); burst(t, metal, 'highpass', 9500, 1, v * 1.3, .1, rideSide) }
  const crash = (t: number) => { burst(t, metal, 'highpass', 4200, .5, .5, 1.4, drums); burst(t, hiss, 'highpass', 5000, .5, .26, 1.9, hall) }
  /** A sweep of hiss that swells up to the next section. */
  const riser = (t: number, dur: number) => { const f = burst(t, hiss, 'bandpass', 600, 1.2, .2, .05, hall, dur); f.frequency.exponentialRampToValueAtTime(7000, t + dur) }

  // The bass is one deep oscillator that never stops; notes only move its pitch and open its volume, which gives the
  // slide. The second drop adds a "reese" on top: two buzzy waves slightly out of tune that grind against each other.
  const sub = ctx.createOscillator(), subVol = ctx.createGain(), warm = bend(3, false)   // the bend adds overtones, so small speakers still show the bass
  sub.type = 'sine'; sub.frequency.value = hz(ROOTS[0]); subVol.gain.value = 0
  sub.connect(subVol).connect(warm).connect(filter('lowpass', 420, .5, knob(.22, music))); sub.start()
  const reeseVol = ctx.createGain(), reeseTone = filter('lowpass', 430, 1.4, knob(.11, music)); reeseVol.gain.value = 0; reeseVol.connect(reeseTone)
  wobble(.13, 170, reeseTone.frequency)
  const reese = [-13, 12].map(cents => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(ROOTS[0] + 12); o.detune.value = cents; o.connect(reeseVol); o.start(); return o })
  const bass = (t: number, note: number, steps: number, grind: boolean) => {
    const end = t + steps * STEP - .02
    sub.frequency.setTargetAtTime(hz(note), t, .018); subVol.gain.setTargetAtTime(.8, t, .006); subVol.gain.setTargetAtTime(0, end, .04)
    for (const o of reese) o.frequency.setTargetAtTime(hz(note + 12), t, .018)
    if (grind) { reeseVol.gain.setTargetAtTime(.8, t, .012); reeseVol.gain.setTargetAtTime(0, end, .05) }
  }
  // The chords go through a chorus: two copies delayed by a few thousandths of a second that drift slowly, one in each
  // speaker. That is what turns a plain synth chord into the wide, swimming pad of the period.
  const padBus = knob(1, music); padBus.connect(knob(.65, hall))
  for (const [ms, rate, p] of [[.017, .31, -.85], [.024, .43, .85]]) {
    const d = ctx.createDelay(.1); d.delayTime.value = ms; wobble(rate, .0035, d.delayTime); padBus.connect(d).connect(side(p, knob(.8, music))) }
  /** One chord held for two bars: two slightly detuned saw waves per note through a slowly opening filter. */
  const pad = (t: number, notes: number[], dur: number, vol: number) => {
    const f = ctx.createBiquadFilter(), g = ctx.createGain()
    f.type = 'lowpass'; f.Q.value = .7; f.frequency.setValueAtTime(650, t); f.frequency.linearRampToValueAtTime(2000, t + dur * .6); f.frequency.linearRampToValueAtTime(850, t + dur + 1)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .7); g.gain.setValueAtTime(vol, t + dur - .2); g.gain.linearRampToValueAtTime(0, t + dur + 1.4)
    f.connect(g).connect(padBus)
    for (const [i, n] of notes.entries()) for (const cents of i < 2 ? [0] : [-8, 7]) {   // the low notes stay single, which keeps the chord clear and the work light
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = cents; o.connect(f); o.start(t); o.stop(t + dur + 1.5) }
  }
  /** A wordless choir on the top three notes of the chord: buzzy waves pushed through the three resonances of an "ah". */
  const choir = (t: number, notes: number[], dur: number, vol: number) => {
    const g = ctx.createGain(), mouth = ctx.createGain()
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 1.4); g.gain.setValueAtTime(vol, t + dur - .4); g.gain.linearRampToValueAtTime(0, t + dur + 1.2)
    for (const [freq, q, v] of [[680, 5, 1], [1100, 6, .6], [2650, 8, .22]]) mouth.connect(filter('bandpass', freq, q, knob(v, g)))
    g.connect(padBus); g.connect(knob(.9, hall))
    for (const n of notes.slice(2)) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n + 12); o.detune.value = Math.random() * 10 - 5
      const vib = ctx.createOscillator(), amt = ctx.createGain(); vib.frequency.value = 4.6 + Math.random(); amt.gain.value = 3; vib.connect(amt).connect(o.frequency)
      o.connect(mouth); o.start(t); vib.start(t); o.stop(t + dur + 1.3); vib.stop(t + dur + 1.3) }
  }
  /** A bell or electric-piano note by frequency modulation: one sine wobbling another. `ratio` and `depth` set the colour. */
  const fm = (t: number, note: number, vol: number, dur: number, ratio: number, depth: number, to: AudioNode[]) => {
    const car = ctx.createOscillator(), mod = ctx.createOscillator(), amt = ctx.createGain(), g = ctx.createGain(), f = hz(note)
    car.frequency.value = f; mod.frequency.value = f * ratio
    amt.gain.setValueAtTime(f * depth, t); amt.gain.exponentialRampToValueAtTime(f * depth * .05, t + dur * .7)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .004); g.gain.exponentialRampToValueAtTime(.0008, t + dur)
    mod.connect(amt).connect(car.frequency); car.connect(g); for (const d of to) g.connect(d)
    car.start(t); mod.start(t); car.stop(t + dur + .02); mod.stop(t + dur + .02)
  }
  // The electric piano drifts from speaker to speaker a few times a second, like the tremolo dial on the real thing.
  const keysPan = side(0, music), keys = knob(1, keysPan); wobble(4.4, .6, keysPan.pan); keys.connect(knob(.55, echo)); keys.connect(knob(.2, hall))
  const bellSide = side(-.18, music)
  /** A long, thin high note with a slow wobble, like a string section far away. */
  const string = (t: number, note: number, dur: number) => {
    const o = ctx.createOscillator(), wob = ctx.createOscillator(), amt = ctx.createGain(), f = ctx.createBiquadFilter(), g = ctx.createGain()
    o.type = 'sawtooth'; o.frequency.value = hz(note); wob.frequency.value = 5.2; amt.gain.value = 4; wob.connect(amt).connect(o.frequency)
    f.type = 'lowpass'; f.frequency.value = 2400
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.04, t + 1.2); g.gain.setValueAtTime(.04, t + dur - .3); g.gain.linearRampToValueAtTime(0, t + dur + 1)
    o.connect(f).connect(g); g.connect(side(.3, music)); g.connect(knob(.9, hall)); o.start(t); wob.start(t); o.stop(t + dur + 1.1); wob.stop(t + dur + 1.1)
  }
  // Wind: hiss through a filter that wanders, louder in the quiet sections. It fills the silence between the notes.
  const windVol = ctx.createGain(), windPan = side(0, music), windTone = filter('bandpass', 520, 1.6, windVol), air = ctx.createBufferSource()
  windVol.gain.value = 0; windVol.connect(windPan); windVol.connect(knob(.5, hall)); wobble(.09, 260, windTone.frequency); wobble(.05, .7, windPan.pan)
  air.buffer = hiss; air.loop = true; air.connect(windTone); air.start()

  /** Plays everything that belongs on sixteenth-note number `n` (counted from the start of the track) at clock time `t`. */
  return function step(n: number, t: number) {
    const bar = Math.floor(n / 16), s = n % 16, two = n % 32, eight = n % 128, chord = Math.floor(bar / 2) % 4
    if (s % 2) t += .01                                                    // a little swing: off-steps land late
    // Which section this bar is in decides who plays.
    const intro = bar < 8, brk = bar >= 40 && bar < 48, drop2 = bar >= 48, lift = (bar >= 24 && bar < 40) || bar >= 56
    const full = !intro && !brk                                            // the whole band is in
    const fadeIn = (bar >= 4 && bar < 8) || (bar >= 44 && bar < 48)        // the break creeps in, thinned out, before a drop
    const lastOfSection = bar === 7 || bar === 23 || bar === 39 || bar === 47 || bar === LOOP_END - 1

    if (s === 0) {
      windVol.gain.setTargetAtTime(intro || brk ? .07 : .014, t, 1.2)
      // Four bars before each drop the drum filter starts high (only the fizz gets through) and slides all the way open.
      if (bar === 4 || bar === 44) { thin.frequency.cancelScheduledValues(t); thin.frequency.setValueAtTime(2600, t); thin.frequency.exponentialRampToValueAtTime(20, t + STEP * 64) }
      if (lastOfSection) riser(t, STEP * 16)
      if (bar === 8 || bar === 24 || bar === 48 || bar === 56) crash(t)
      if (bar === 40) thud(t, 'sine', 95, 31, 1.1, .55, 2, music)          // the floor drops out at the breakdown
    }
    if (two === 0) {
      pad(t, CHORDS[chord], STEP * 32, full ? .058 : .075)
      if (lift || brk) string(t, TOPS[chord], STEP * 32)
      if (brk || (drop2 && lift)) choir(t, CHORDS[chord], STEP * 32, brk ? .16 : .09)
    }

    if (full || fadeIn) {
      const kind = lastOfSection ? 'D' : (drop2 ? PHRASE_2 : PHRASE_1)[bar % 8], b = BREAK[kind], tune = drop2 ? 1.05 : 1
      if (b.k[s]) kick(t, b.k[s])
      if (b.s[s]) snare(t, b.s[s] * .9, tune * (kind === 'D' && s >= 10 ? 1 + (s - 10) * .045 : 1))
      else if (s % 2 && Math.random() < (drop2 ? .2 : .13)) snare(t, .14, tune)   // quiet ghost notes keep the break alive
      if (kind === 'D' && s >= 14) snare(t + STEP / 2, .5, tune * 1.25)     // the fill ends in a double-time stutter
      if (kind === 'E' && s === 13) snare(t + STEP / 2, .3, tune)
    }
    if (bar === 47 && s >= 8) snare(t, .3 + (s - 8) * .08, 1 + (s - 8) * .03)   // the roll into the second drop
    // The bass rests for the last two beats before a new section, which makes the drop land harder.
    if (full && !(lastOfSection && s >= 8)) for (const [at, semi, steps] of lift ? BASS_B : BASS_A)
      if (at === two) bass(t, ROOTS[chord] + (semi === 10 ? SEVENTH[chord] : semi), steps, drop2)
    if (bar >= 4) {
      const quiet = full ? 1 : .6
      if (s % 2 === 0) hat(t, (s % 4 === 2 ? .4 : .22) * quiet); else if (Math.random() < .3) hat(t, .1)
      if (full && s === 14 && bar % 2) hat(t, .2, true)
    }
    if (lift) { shaker(t, [.2, .07, .13, .07][s % 4]); if (s % 2 === 0) ride(t, s % 4 ? .07 : .12) }
    if (!intro) for (const at of lift ? STABS_B : STABS_A) if (at === two)
      for (const [i, note] of CHORDS[chord].slice(1).entries()) fm(t + i * .012, note + 12, .075, .9, 1, 1.4, [keys])
    if ((bar >= 4 && bar < 8) || (bar >= 24 && bar < 48)) for (const [at, note] of BELL) if (at === eight) fm(t, note, .125, 1.6, 3.5, .9, [bellSide, echo, hall])
    if (bar >= 56) for (const [at, note] of BELL2) if (at === eight) fm(t, note, .115, 1.6, 3.5, .9, [bellSide, echo, hall])
  }
}

/** Starts the track on its own sound engine and keeps it running until stop() is called. */
export function startJungle(): Jungle {
  const ctx = new AudioContext(), master = ctx.createGain(), meter = ctx.createAnalyser()
  meter.fftSize = 128; meter.smoothingTimeConstant = .72
  master.connect(meter).connect(ctx.destination)
  const step = buildJungle(ctx, master)
  let n = 0, next = ctx.currentTime + .12, quiet = false   // quiet: Music is switched off
  /** One step on in the track, going round the loop at its end. */
  const on = () => { next += STEP; if (++n >= LOOP_END * 16) n = LOOP_FROM * 16 }
  /** Queues every step that falls inside the next 1.1 seconds. Long on purpose: a tab in the background only gets its timers once a second. */
  // If the page stalled for more than a moment, the steps it missed are skipped, not played: notes scheduled in the
  // past all sound at once, as one loud burst.
  const pump = () => { while (next < ctx.currentTime - .05) on(); while (next < ctx.currentTime + 1.1) { step(n, next); next += STEP; if (++n >= LOOP_END * 16) n = LOOP_FROM * 16 } }
  // A browser only lets a page make sound after a click or a key press. Opening the keygen is one, but in case this
  // was started some other way, the first touch wakes it.
  // (pointerup and click are in the list because on a touch screen pointerdown does not count as that first touch.)
  const WAKE = ['pointerdown', 'pointerup', 'click', 'keydown'], wake = () => { if (!quiet) void ctx.resume() }
  WAKE.forEach(e => addEventListener(e, wake)); wake()
  pump(); const timer = setInterval(pump, 200)
  return {
    stop() { clearInterval(timer); WAKE.forEach(e => removeEventListener(e, wake)); master.gain.setTargetAtTime(0, ctx.currentTime, .03); setTimeout(() => void ctx.close(), 200) },
    // Music off fades out and then stops the sound engine's clock, so a silent keygen costs nothing; on starts it again.
    mute(on) { quiet = on; master.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, .03); if (on) setTimeout(() => { if (quiet && ctx.state === 'running') void ctx.suspend() }, 200); else void ctx.resume() },
    bands(into) { meter.getByteFrequencyData(into) },
    bar() { return Math.floor(n / 16) },
  }
}
