// Firm Handshake: a full pinball table about how easy life was in 1996.
// Shake a hand to launch, collect a job, a house and a pension off the bumpers, climb the career ladder,
// float an IPO, blame the intern, and retire early. Lose the ball and the divorce takes half your severance.
//
// This one file is the whole game and is plain JavaScript on purpose: no libraries, no picture or sound files.
// Every bit of artwork is drawn with canvas calls and every sound is made with WebAudio, because the page it
// lives on refuses anything loaded from elsewhere.
//
// How it is laid out:
//   1. THE TABLE    where every wall, bumper, target, lane, ramp and hole sits (a 400 x 800 playfield)
//   2. THE RULES    what each shot pays and says: missions, multiballs, promotions, the boardroom, combos, bonus, divorce
//   3. THE PHYSICS  circles bouncing off line segments, stepped 480 times a second
//   4. THE SOUND    beeps, thumps and a little tune, all synthesised
//   5. THE DISPLAY  the orange dot-matrix screen and its small animations
//   6. THE PICTURE  the playfield artwork, the lamps and everything that stands up, seen from the player's end
//   7. THE PAGE     buttons, keys, touch, sizing and the high-score table
// Parts 1 to 3 never touch the page, so a script can play thousands of balls to check nothing gets stuck.

// ---------- 1. THE TABLE ----------
const PW = 400, PH = 800, R = 8, MID = 185;                        // playfield size, ball radius, and the centre line of the part you play on
const usd = n => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
const flip = x => 2 * MID - x;                                     // the same spot on the other side of the table

// Pop bumpers: name, x, y, radius, colour, and what they say. They hand you the three big pieces of a good life.
const BUMPS = [
  ['Job', 140, 196, 22, '#e0483e', ['Walked in. Shook a hand. Hired.', 'Promoted for owning a tie.', 'No experience? "You\'ll pick it up."', 'They kept your resume. On paper. In a drawer.', 'Interview question one: "Can you start Monday?"']],
  ['House', 230, 196, 22, '#f09a2e', ['Four bedrooms, paid for with couch change.', 'The bank thanked YOU.', 'A second house, for the boat.', 'Mortgage approved on a handshake.', 'The realtor threw in a pool.']],
  ['Pension', 185, 258, 22, '#27b0a0', ['Full pension. You are 24.', 'They gave you a gold watch, too.', 'Retire whenever. Tuesday?', 'The company will look after you forever.', 'Defined benefit. Nobody defined it. It is huge.']],
];
// Standing targets set into the side walls: name, the line they stand on, colour, sayings. The smaller pieces of a good life.
const STANDS = [
  ['Car', 16, 468, 16, 494, '#b77be0', ['New car, paid off by Friday.', 'Gas is about a dollar.', 'A convertible, for the dog.']],
  ['College', 16, 506, 16, 532, '#5da0e8', ['Paid for with a summer job.', 'C average. Six job offers.', 'Majored in Undecided. Hired as a manager.']],
  ['Spouse', 354, 468, 354, 494, '#f0609c', ['Met at the mall. Married by Friday.', 'Honeymoon in Hawaii, on one paycheck.', 'Two kids, a dog and a fence.']],
  ['Boat', 354, 506, 354, 532, '#ffd24a', ['A boat. You live in Ohio.', 'Named it "Overtime". You have never worked any.', 'The boat has a smaller boat.']],
];
const HUB = [185, 217];                                            // the middle of the three bumpers: in a multiball they circle it (the reorg)
const LIFE = [...BUMPS, ...STANDS].map(t => t[0]);                 // the seven things on the "good life" list
const LANE_Y = 96, LANES = [[150, 'D'], [185, 'A'], [220, 'D']];   // three lanes across the top; light all three for "Dad knows a guy"
// The five RAISE targets: a slanted bank across the middle that drops when hit and guards the bumpers.
const DROPS = [0, 1, 2, 3, 4].map(i => [141 + i * 18, 352 - i * 2.8, 157 + i * 18, 349.5 - i * 2.8]);
const HOLE = [62, 396];                                            // the corner office: it holds the ball, then pays out
const INTERN = [292, 392, 324, 392];                               // the target in front of the captive ball (the intern)
const SPIN = [29, 412];                                            // the rolodex: a spinner at the mouth of the left orbit
const PIV = [[125, 716], [245, 716]], ARM = 52;                    // where each flipper turns, and how long it is
const INS = [[57, 664, 0], [313, 664, 1]], OUTS = [[29, 700, 0], [341, 700, 1]];   // rollovers in the inlanes and outlanes
const SHOOT = [371, 774];                                          // where a ball rests on the plunger
const DOOR = [143, 340, 227, 327];                                 // the boardroom doors, just behind the RAISE targets: they only show once the targets are down
const ROOM = [185, 310];                                           // the boardroom itself: a trapdoor that opens when the doors give way
const NET = [185, 762];                                            // the safety net: a post that pops up between the flippers
const MAG = [185, 404];                                            // the headhunter: a magnet under the playfield that grabs a passing ball and throws it
const KNOCKS = ['Knock knock. "We are in a meeting."', 'Knock knock. Someone inside says "synergy".', 'Knock knock. You can smell the catering.', 'Knock knock. They are voting on lunch.'];
const TITLES = ['Assistant', 'Manager', 'Vice President', 'CEO', 'Chairman', 'Golf Partner of the Chairman'];
const PERKS = [[50000, 'Stock options vested. You did not ask what they were.'], [35000, 'Christmas bonus! It is March.'], [40000, 'Company car, company phone, company boat.'], [45000, 'Expense account. Nobody checks it.']];
const GOLF = ['Golf with the boss, on a Tuesday. On the clock.', 'Climbed the ladder. There were only four rungs.', 'Three-martini lunch. Expensed.', 'The boss calls you "sport" now. That is a raise.'];
const IPOS = ['Shares up 400%. The product is a logo.', 'The analyst said "eyeballs". You bought more.', 'Your broker called YOU to say thanks.', 'It is a website about websites. Strong buy.'];
const ORBS = ['Long lunch. Came back Thursday.', 'Took the scenic route. Got a parking spot anyway.', 'Networked all the way around the room.', 'Lapped the office. Everyone waved.'];
const SPLITS = ['Your ex gets the house, the car and half the severance. You get the lava lamp.', 'Again?! Half of the half is gone. The lawyer bought a boat with your boat.', 'Third divorce. The judge waves and asks how the kids are.'];
// Missions, started at the corner office: title, what to shoot, how many, which shot counts, the joke going in, the joke coming out.
const JOBS = [
  ['HOUSE HUNTING', 'HIT THE BUMPERS', 10, 'bump', 'House hunting: bring couch change.', 'Closed on four bedrooms. The bank sent YOU flowers.'],
  ['CLIMB THE LADDER', 'SHOOT THE LEFT RAMP', 3, 'ramp0', 'Climb the ladder: it is more of a step stool.', 'Top of the ladder. The view is mostly golf.'],
  ['IPO DAY', 'SHOOT THE RIGHT RAMP', 3, 'ramp1', 'IPO day: nobody knows what the company does.', 'It sells pet food by mail. You are rich now.'],
  ['3 MARTINI LUNCH', 'SHOOT THE ORBITS', 3, 'orbit', 'Three-martini lunch: one lap per martini.', 'Lunch ran until Thursday. Productivity is up.'],
  ['BLAME THE INTERN', 'HIT THE CAPTIVE BALL', 3, 'intern', 'Blame the intern: he is unpaid, he can take it.', 'The intern did all of it. You got the plaque.'],
  ['WORK THE ROLODEX', 'SPIN THE SPINNER', 18, 'spin', 'Work the rolodex: everyone in it owes Dad a favour.', 'You called a guy who called a guy. Done.'],
];

/** Points along a smooth curve through the given spots, so a ramp bends like bent wire and not like a coat hanger. */
function curve(pts, per = 8) {
  const out = [], at = i => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < per; k++) {
    const t = k / per, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    out.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)));
  }
  out.push(pts[pts.length - 1]); return out;
}
/** A path a ball can be carried along, off the table: its points, the length of each piece and the whole. */
function path(pts) { const len = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])); return { pts, len, total: len.reduce((a, b) => a + b, 0) }; }
// The two ramps. A ball that gets to the top of a ramp's entry lane is carried up, over the table and set down in
// the inlane on the same side, so a ramp shot comes back to the flipper that can shoot the other ramp.
const LADDER = [[96, 380], [95, 322], [88, 256], [70, 212], [47, 200], [30, 226], [25, 290], [25, 470], [27, 548], [38, 600], [57, 634]];
const RIDES = [path(curve(LADDER)), path(curve(LADDER.map(p => [flip(p[0]), p[1]]))),
  path(curve([[29, 742], [29, 660], [37, 620], [60, 566], [92, 492]]))];       // the third is the kickback's shove out of the left outlane
/** Where a ball is after `d` along a path, or null once it is off the end. */
function along(p, d) { for (let i = 0; i < p.len.length; i++) { if (d <= p.len[i]) { const t = d / p.len[i]; return [p.pts[i][0] + (p.pts[i + 1][0] - p.pts[i][0]) * t, p.pts[i][1] + (p.pts[i + 1][1] - p.pts[i][1]) * t]; } d -= p.len[i]; } return null; }
/** How high above the table a ball `d` along a ramp is: up the plastic entry, level on the wire, back down at the end. */
const rise = (p, d) => 36 * Math.max(0, Math.min(1, d / 120, (p.total - d) / 80));

/** Builds the fixed walls as [x1, y1, x2, y2, bounce, kick]. The right half is the left half mirrored about the centre line. */
const WALLS = (() => {
  const w = [], one = (x1, y1, x2, y2, e = .4, k = 0) => w.push([x1, y1, x2, y2, e, k]), both = (x1, y1, x2, y2, e = .4, k = 0) => { one(x1, y1, x2, y2, e, k); one(flip(x1), y1, flip(x2), y2, e, k); };
  one(14, 200, 14, 830, .45); one(386, 200, 386, 800, .3); one(356, 250, 356, 830, .45); one(358, SHOOT[1] + R, 384, SHOOT[1] + R, .1);   // sides, the launch lane's inner wall, the plunger
  // The guide that makes the orbit lanes: a curve inside the top arch, then straight down, then flared toward the flippers.
  for (let i = 0; i < 8; i++) { const a = Math.PI * (1 + i * .289 / 8), b = Math.PI * (1 + (i + 1) * .289 / 8); both(MID + 141 * Math.cos(a), 200 + 141 * Math.sin(a), MID + 141 * Math.cos(b), 200 + 141 * Math.sin(b), .35); }
  both(44, 200, 44, 380, .35); both(44, 380, 50, 440, .35);
  both(98.2, 88.9, 132, 78, .3); both(132, 78, 132, 112); both(168, 78, 168, 112);                  // roofs beside the top lanes, and the guides between them
  both(44, 346, 112, 370, .3);                                                                      // the back of the ramp and corner office, sloped so nothing rests on it
  both(80, 359, 86, 440, .35); both(112, 370, 114, 440, .35);                                       // the walls of the ramp's entry lane
  both(14, 566, 34, 608, .3);                                                                       // a ledge that tips most balls into the inlane, not the outlane
  both(44, 628, 44, 680, .3); both(44, 680, 124, 705, .3); both(44, 682, 44, 830, .3);              // the rail between inlane and outlane, down to the flipper
  both(70, 584, 70, 660); both(70, 660, 114, 676); both(70, 584, 78, 580); both(78, 580, 116, 670, .6, 300);   // slingshots: back, bottom, cap, and the face that kicks
  return w;
})();
const GATE = [356, 250, 386, 206];                                 // a one-way gate: a ball in play can't fall back down the launch lane
const STOP = [96, 52, 140, 70];                                    // a gate that turns a freshly launched ball down into the top lanes; it lifts once the ball is in play

// ---------- 2. THE RULES ----------
/** A fresh game: three balls, twenty dollars, unlimited confidence. */
function fresh() {
  return { money: 20, ballNo: 1, ballsLeft: 3, extra: 0, tier: 0, mult: 1, got: {}, n: 0, lanes: [0, 0, 0], drops: [1, 1, 1, 1, 1], dropsBack: 0,
    ramps: [0, 0], orbits: 0, perks: 0, interns: 0, kick: true, save: 0, prenup: false, split: false,
    done: [0, 0, 0, 0, 0, 0], pick: 0, job: null, retired: 0,           // missions finished, the one on offer, the one running, times retired
    locks: 0, lockLit: false, boom: null, wizard: false, wizardLit: false, extraLit: false, extraGiven: 0, hot: [0, 0],
    door: 0, room: 0, roomPay: 0, rooms: 0, post: 0, net: 0, netNeed: 15, pf: 1, pfT: 0, mag: 0, magT: 0,   // the boardroom, the safety net, overtime (all scores multiplied) and the magnet
    rot: 0, rotW: 0, bp: BUMPS.map(t => [t[1], t[2]]), prog: [0, 0, 0, 0, 0, 0],   // how far round the bumpers have turned, where each is now, and progress kept on missions that timed out
    spins: 0, mystery: false, crisis: null, crisisLit: false, replay: false, bothT: 0,
    combo: 0, comboT: 0, skill: 1, tilt: 0, tilted: false, bumped: 0, shots: 0,
    queue: 0, wait: 0, serve: false, over: false, started: false, match: null, charge: 0, hold: false, court: 0,
    lit: {}, spinA: 0, spinW: 0, fx: [], fl: [{ a: .48, w: 0, on: false }, { a: .48, w: 0, on: false }], balls: [ball()],
    msg: 'It is 1996. Hold Handshake, then let go. Anything will work.' };
}
/** A ball waiting on the plunger. `auto` is a countdown for balls the table launches itself. */
const ball = (auto = 0) => ({ x: SHOOT[0], y: SHOOT[1], vx: 0, vy: 0, in: false, fresh: false, held: 0, slow: 0, lane: 0, out: 0, ride: -1, d: 0, rv: 0, from: null, orb: -1, orbT: 0, py: SHOOT[1], auto, grab: 0, mo: 0, room: false, sup: false });
/** True when a ball is resting on the plunger, waiting for you. */
const ready = g => g.balls.some(b => b.x > 356 && b.y > 750 && Math.abs(b.vy) < 60 && !b.auto);
/** How many balls are in play or on their way. */
const live = g => g.balls.length + g.queue;
/** Adds money (more for a higher rank, double in retirement), sets the message and queues a pop-up and a sound. */
function pay(g, amount, text, x, y, sound = 'bump') {
  const got = Math.round(amount * (1 + g.tier * .25) * (g.wizard ? 2 : 1) * g.pf / 10) * 10;
  g.money += got; if (text) g.msg = text;
  g.fx.push({ t: sound, x, y, text: '+' + usd(got) });
  // The replay score: real tables give a free game at a set score, this one gives a second pension (an extra ball).
  if (!g.replay && g.money >= 3000000) { g.replay = true; g.extra++; g.fx.push({ t: 'knocker' }); g.msg = 'Three million dollars: a second pension kicks in. Extra ball.'; show(g, 'SECOND PENSION', 'EXTRA BALL', 'watch', 'sweep'); }
  return got;
}
/** Puts an announcement on the dot-matrix display: a big line, a small line, a little picture and a light show. */
const show = (g, a, b = '', pic = '', lights = 'flash') => g.fx.push({ t: 'show', a, b, pic, lights });
/** Counts a shot toward the running mission, and finishes it when there are enough. */
function tally(g, kind, x, y) {
  const j = g.job; if (!j || JOBS[j.i][3] !== kind) return;
  if (++j.n < JOBS[j.i][2]) return;
  g.job = null; g.done[j.i] = 1; g.prog[j.i] = 0; const count = g.done.filter(Boolean).length;
  pay(g, 250000 * count, JOBS[j.i][5], x, y, 'jackpot'); show(g, 'MISSION DONE', JOBS[j.i][0], 'star', 'sweep');
  if (count === 2 || count === 5) lightExtra(g);
  if (count === 3 && !g.wizard) { g.crisisLit = true; show(g, 'MIDLIFE CRISIS', 'IS LIT AT THE OFFICE', 'star', 'chase'); }
  if (count === 6) { g.wizardLit = true; g.msg = 'Every mission done. The corner office has your retirement papers.'; show(g, 'RETIRE EARLY', 'SEE THE CORNER OFFICE', 'watch', 'sweep'); }
  else g.pick = g.done.findIndex(d => !d);
}
/** Lights the extra ball (a sabbatical) at the corner office, at most three times a game. */
function lightExtra(g) { if (g.extraLit || g.extraGiven >= 3) return; g.extraLit = true; show(g, 'SABBATICAL', 'IS LIT AT THE OFFICE', '', 'flash'); }
/** One more piece of a good life. All seven is a complete life, at about age 26. */
function life(g, i) {
  if (i === 1) g.split = false;
  if (g.got[i]) return; g.got[i] = 1;
  if (!LIFE.every((_, k) => g.got[k])) return;
  g.got = {}; pay(g, 300000, 'Life complete at age 26! Bonus and a lake house. Starting a second life for fun.', MID, 300, 'jackpot'); show(g, 'LIFE COMPLETE', 'AGE 26. NOW WHAT?', 'house', 'sweep'); lightExtra(g);
}
/** A pop bumper was hit: it hands you the thing, no questions asked. */
function hitBump(g, i) {
  const t = BUMPS[i]; g.lit['b' + i] = .18; g.bumped++; if (g.boom) g.boom.pot = Math.min(250000, (g.boom.pot || 0) + 5000);
  pay(g, 10000, `${t[0]}: ${t[5][g.n++ % t[5].length]}`, g.bp[i][0], g.bp[i][1], 'bump'); life(g, i); tally(g, 'bump', g.bp[i][0], g.bp[i][1]);
  // Enough bumper hits raise the safety net for a while; each one takes a few more hits than the last.
  if (++g.net >= g.netNeed && g.post <= 0) { g.net = 0; g.netNeed = Math.min(40, g.netNeed + 5); g.post = 12; g.msg = 'The safety net is up. In 1996 there was one.'; g.fx.push({ t: 'post' }); show(g, 'SAFETY NET', 'IT EXISTED IN 1996', '', 'flash'); }
}
/** A standing target in the side wall was hit. */
function hitStand(g, i) {
  const t = STANDS[i]; g.lit['s' + i] = .3;
  pay(g, 8000, `${t[0]}: ${t[6][g.n++ % t[6].length]}`, t[1] < MID ? 40 : 330, (t[2] + t[4]) / 2, 'target'); life(g, 3 + i);
}
/** A top lane was rolled over. The flashing one, straight off the plunger, is the skill shot. All three means Dad knows a guy. */
function hitLane(g, i, b) {
  if (b.fresh && g.skill === i) { pay(g, 50000 * g.ballNo, 'Skill shot! Firm grip, good eye contact.', LANES[i][0], LANE_Y, 'jackpot'); show(g, 'SKILL SHOT', 'FIRM GRIP. EYE CONTACT.', 'hands', 'sweep'); }
  b.fresh = false; g.skill = -1;
  if (g.lanes[i]) return void pay(g, 500, '', LANES[i][0], LANE_Y, 'lane');
  g.lanes[i] = 1; pay(g, 2000, `Networking: you spelled "${LANES.map((l, k) => g.lanes[k] ? l[1] : '_').join('')}".`, LANES[i][0], LANE_Y, 'lane');
  if (!g.lanes.every(Boolean)) return;
  g.lanes = [0, 0, 0]; g.mult = Math.min(6, g.mult + 1); g.kick = true;
  pay(g, 30000, `Your DAD knows a guy! Severance is now ${g.mult}x, and the left outlane will send the ball back.`, MID, 130, 'jackpot'); show(g, `BONUS ${g.mult}X`, 'DAD KNOWS A GUY', '', 'flash');
}
/** A raise target was knocked down. All five is a promotion, and promotions come with a prenup. */
function hitDrop(g, i) {
  g.drops[i] = 0; pay(g, 4000, 'A raise! You asked once, politely.', (DROPS[i][0] + DROPS[i][2]) / 2, DROPS[i][1] + 14, 'target');
  if (g.drops.some(Boolean)) return;
  g.door = Math.min(4, 2 + g.rooms); g.prenup = true;                 // the targets stay down: the boardroom doors are right behind them
  if (g.tier < TITLES.length - 1) { g.tier++; pay(g, 100000 * g.tier, `Promoted to ${TITLES[g.tier]}! Your lawyer also slipped you a prenup.`, MID, 330, 'jackpot'); show(g, 'PROMOTED', TITLES[g.tier].toUpperCase(), 'ladder', 'sweep'); }
  else { pay(g, 400000, 'Nothing left to be promoted to, so they gave you a golden parachute.', MID, 330, 'jackpot'); show(g, 'GOLDEN', 'PARACHUTE', 'star', 'sweep'); }
}
/** What the year-end bonus is worth right now: it starts at $600,000 and shrinks while the doors stand open. */
const hurry = g => 100000 + Math.round(500 * Math.max(0, Math.min(20, g.room)) / 20) * 1000;
/** Shuts the boardroom and lets the RAISE targets come back up a moment later (once the ball is clear). */
function closeRoom(g, why) { g.room = 0; g.door = 0; g.dropsBack = .8; if (why) { g.msg = why; show(g, 'ADJOURNED', 'BONUS WITHDRAWN', 'memo', ''); } }
/** A ball hit the boardroom doors from the front. Enough knocks and they open, with a bonus that shrinks by the second. */
function knock(g) {
  g.lit.door = .35; g.fx.push({ t: 'knock' });
  if (--g.door > 0) return void pay(g, 20000, KNOCKS[g.n++ % KNOCKS.length], MID, 345, 'target');
  g.room = 20; pay(g, 50000, 'The boardroom doors swing open. Get in before the year-end bonus shrinks.', MID, 340, 'target'); g.fx.push({ t: 'open' }); show(g, 'BOARDROOM OPEN', 'YEAR-END BONUS FALLING', 'door', 'sweep');
}
/** Overtime: every score on the table is multiplied for 25 seconds. A second helping stacks, up to 4x. */
function overtime(g) { g.pf = Math.min(4, g.pf + 1); g.pfT = 25; }
/** The boardroom lets the ball go: it pays the year-end bonus, starts overtime and sets the headhunters loose. */
function leaveRoom(g, b) {
  b.room = false; b.x = ROOM[0]; b.y = ROOM[1] + 18; b.vx = Math.random() < .5 ? -90 : 90; b.vy = 420; b.out = 1; g.rooms++;       // aimed at a flipper, never straight down the middle
  g.fx.push({ t: 'eject' }); pay(g, g.roomPay, 'YEAR-END BONUS! The board voted itself one too.', ROOM[0], ROOM[1], 'jackpot');
  overtime(g); g.mag = 20; g.save = Math.max(g.save, 4); if (g.boom) g.boom.lit = [1, 1, 1, 1];
  closeRoom(g); show(g, 'YEAR-END BONUS', `OVERTIME: ALL PAYS ${g.pf}X`, 'star', 'sweep');
}
/** True while the headhunter's magnet is pulling: it pulses during multiball and for a while after a boardroom visit. */
const magOn = g => !g.tilted && (g.boom || g.wizard || g.crisis || g.mag > 0) && g.magT % 6 < 1.8;
/** The expense account: a mystery award at the corner office, earned by spinning the rolodex. */
function expense(g) {
  const k = Math.floor(Math.random() * 8), [x, y] = HOLE; let t;
  if (k === 0) { t = '$150,000 DINNER'; pay(g, 150000, 'Expensed: a client dinner. The client was you.', x, y, 'jackpot'); }
  else if (k === 1) { t = 'LEGAL RETAINER'; g.save = Math.max(g.save, 20); g.msg = 'Expensed: a lawyer on retainer. Ball save for 20 seconds.'; }
  else if (k === 2) { t = 'BONUS X RAISED'; g.mult = Math.min(6, g.mult + 1); g.msg = `Expensed: severance is now ${g.mult}x. Filed under "misc".`; }
  else if (k === 3) { t = 'OVERTIME'; overtime(g); g.msg = `Expensed: overtime. Everything pays ${g.pf}x for 25 seconds.`; }
  else if (k === 4 && !g.boom && !g.wizard && !g.lockLit) { t = 'STOCK OPTIONS'; g.lockLit = true; g.msg = 'Expensed: stock options, filed under lunch. Lock them at the office.'; }
  else if (k === 5 && !g.prenup) { t = 'A PRENUP'; g.prenup = true; g.msg = 'Expensed: a prenup, filed under office supplies.'; }
  else if (k === 6) { t = 'A FAX'; g.money += 20; g.msg = 'Expensed: a fax. You received a fax. Plus $20.'; }
  else if (!g.extraLit && g.extraGiven < 3) { t = 'SABBATICAL LIT'; g.extraLit = true; g.msg = 'Expensed: sabbatical paperwork, pre-signed. Shoot the office again.'; }
  else { t = '$100,000 GOLF TRIP'; pay(g, 100000, 'Expensed: a golf trip to study golf.', x, y, 'jackpot'); }
  show(g, 'EXPENSE ACCOUNT', t, 'memo', 'chase');
}
/** In a midlife crisis every ramp and orbit is a red convertible, each worth more than the last. */
const convertible = (g, x, y) => { if (g.crisis) pay(g, 75000 + 25000 * g.crisis.n++, 'A red convertible. And another one.', x, y - 14, 'jackpot'); };
/** The rolodex went round once. Twenty-five spins open the expense account. */
function hitSpin(g) {
  g.money += 2000 * g.pf; g.fx.push({ t: 'spin' }); tally(g, 'spin', SPIN[0], SPIN[1]);
  if (!g.mystery && ++g.spins >= 25) { g.spins = 0; g.mystery = true; g.msg = 'You know enough people now: the expense account is open at the corner office.'; show(g, 'EXPENSE ACCOUNT', 'IS LIT AT THE OFFICE', 'memo', 'chase'); }
}
/** A ramp or an orbit made soon after another one is a combo: synergy. */
function combo(g, x, y) {
  g.shots++;
  if (g.comboT > 0) { g.combo++; pay(g, 25000 * g.combo, '', x, y - 20, 'lane'); show(g, `SYNERGY ${g.combo + 1}X`, 'NOBODY KNOWS WHAT IT MEANS', '', 'chase'); } else g.combo = 0;
  g.comboT = 5;
}
/** During the dot-com boom, pays a jackpot if this shot (0 to 3, left to right) is lit. Four of them light the buyout. */
function jackpot(g, k, x, y) {
  const m = g.boom; if (!m || !m.lit[k]) return;
  const worth = 150000 + 50000 * m.n++ + (m.pot || 0);                // bumper hits during the boom pump the jackpot up
  m.lit[k] = 0; pay(g, worth, 'Jackpot! The stock split again.', x, y, 'jackpot'); show(g, 'JACKPOT', usd(worth), 'chart', 'flash');
  if (!m.lit.some(Boolean)) { m.sup = true; g.msg = 'A bigger company wants to buy you. See the corner office.'; }
}
/** In early retirement every big shot is a pension cheque. */
const cheque = (g, x, y) => { if (g.wizard) { pay(g, 125000, 'Pension cheque. And another one.', x, y, 'jackpot'); } };
/** The ball came off the end of a ramp: 0 is the career ladder, 1 is the IPO. */
function hitRamp(g, side) {
  const n = ++g.ramps[side], hot = g.hot[side] > 0, x = side ? 310 : 60;
  pay(g, hot ? 50000 : 25000, side ? 'IPO: ' + IPOS[n % IPOS.length] : 'Career ladder: ' + GOLF[n % GOLF.length], x, 560, 'ramp'); g.hot[side] = 0;
  combo(g, x, 560); tally(g, 'ramp' + side, x, 560); jackpot(g, side ? 2 : 1, x, 560); cheque(g, x, 540); convertible(g, x, 540);
  if (!side && n % 3 === 0) { g.save = Math.max(g.save, 15); g.msg = 'Tenure! You can no longer be fired, or drained, for a while.'; show(g, 'TENURE', 'BALL SAVE IS ON', 'ladder', 'flash'); }
  if (side && !g.boom && !g.wizard && !g.lockLit && g.locks < 3) { g.lockLit = true; g.msg = 'Stock options are on the table. Lock them in at the corner office.'; show(g, 'OPTIONS LIT', 'LOCK AT THE OFFICE', 'chart', 'chase'); }
}
/** The ball went all the way around the top: side is where it went in (0 left, 1 right). */
function hitOrbit(g, side) {
  const x = side ? 60 : 310; g.orbits++;
  pay(g, 20000, 'Orbit: ' + ORBS[g.orbits % ORBS.length], x, 330, 'ramp'); combo(g, x, 330); tally(g, 'orbit', x, 330); jackpot(g, side ? 3 : 0, x, 330); cheque(g, x, 310); convertible(g, x, 310);
}
/** The intern (a captive ball) took the hit. */
function hitIntern(g) {
  g.interns++; g.lit.intern = .5;
  pay(g, 15000, ['The intern did it. You took the credit.', 'The intern stayed late. You left at three.', 'The intern fixed it. You got the bonus.'][g.interns % 3], 308, 420, 'target'); tally(g, 'intern', 308, 420);
  // During a multiball, three hits on the intern add a ball, once.
  const mb = g.boom || g.crisis; if (mb && !mb.added && (mb.hits = (mb.hits || 0) + 1) >= 3) { mb.added = true; addBalls(g, 1, 8); g.msg = 'The intern found another ball in the supply closet.'; show(g, 'ADD A BALL', 'THE INTERN FOUND ONE', '', 'flash'); }
}
/** A slingshot fired: small change, and it moves which mission is on offer. */
function hitSling(g) { g.money += 500; g.fx.push({ t: 'sling' }); if (!g.job && g.done.some(d => !d)) do g.pick = (g.pick + 1) % 6; while (g.done[g.pick]); }
/** Rolled through an inlane (which makes the far ramp pay double for a few seconds) or an outlane. */
function hitLow(g, i, out, b) {
  g.lit[(out ? 'out' : 'in') + i] = .6;
  if (!out) { g.hot[1 - i] = 6; return void pay(g, 1000, 'A dividend check arrived. You own stock?', INS[i][0], INS[i][1], 'lane'); }
  if (!i && g.kick && !g.tilted) { g.kick = false; b.ride = 2; b.d = 0; b.rv = 900; b.from = [b.x, b.y]; g.msg = 'Nepotism! Your dad knows a guy. Ball returned.'; g.fx.push({ t: 'kick' }); show(g, 'NEPOTISM', 'DAD KNOWS A GUY', 'hands', 'flash'); }
  else { g.msg = i ? 'Alimony lane. This one is going to cost you.' : 'The divorce lawyer sees you coming.'; g.fx.push({ t: 'out' }); }
}
/** Adds balls for a multiball: they queue up and the table launches them itself. */
function addBalls(g, n, save) { g.queue += n; g.save = Math.max(g.save, save); }
/** The corner office lets go of the ball and hands over whatever is lit: retirement, a buyout, options, a sabbatical, a mission or a perk. */
function leaveHole(g, b) {
  b.x = HOLE[0] + 2; b.y = HOLE[1] + 28; b.vx = 150; b.vy = 300; b.out = 1; g.perks++;          // `out` stops the office catching the same ball on its way out
  g.fx.push({ t: 'eject' }); cheque(g, HOLE[0], HOLE[1]);
  if (g.wizardLit) {
    g.wizardLit = false; g.wizard = true; g.job = null; addBalls(g, 3, 30);
    pay(g, 500000, 'EARLY RETIREMENT at 31! Four balls, everything pays double, and the cheques never stop.', HOLE[0], HOLE[1], 'jackpot'); return show(g, 'RETIRED AT 31', 'EVERYTHING PAYS DOUBLE', 'watch', 'sweep');
  }
  if (g.boom?.sup) { g.boom.sup = false; g.boom.lit = [1, 1, 1, 1]; pay(g, 1000000, 'BOUGHT OUT! A bigger company paid a million for the name.', HOLE[0], HOLE[1], 'jackpot'); return show(g, 'BUYOUT', '$1,000,000 FOR THE LOGO', 'chart', 'sweep'); }
  if (g.crisisLit && !g.boom && !g.wizard && live(g) === 1) {
    g.crisisLit = false; g.crisis = { n: 0 }; addBalls(g, 1, 12);
    pay(g, 100000, 'MIDLIFE CRISIS at 27! Two balls. Every ramp and orbit is a red convertible.', HOLE[0], HOLE[1], 'jackpot'); return show(g, 'MIDLIFE CRISIS', 'YOU ARE 27', 'star', 'sweep');
  }
  let did = false;
  if (g.mystery) { g.mystery = false; did = true; expense(g); }
  if (g.lockLit) {
    g.lockLit = false; did = true;
    if (++g.locks < 3) { pay(g, 30000, `Stock options locked: ${g.locks} of 3. They vest when you stop looking.`, HOLE[0], HOLE[1], 'jackpot'); show(g, `OPTIONS ${g.locks}/3`, 'LOCKED IN', 'chart', 'chase'); }
    else { g.locks = 0; g.boom = { lit: [1, 1, 1, 1], n: 0, sup: false }; addBalls(g, 2, 15); pay(g, 60000, 'DOT-COM BOOM! Three balls. Ramps and orbits are jackpots. Nobody knows what the company does.', HOLE[0], HOLE[1], 'jackpot'); show(g, 'DOT-COM BOOM', 'RAMPS + ORBITS = JACKPOT', 'chart', 'sweep'); }
  }
  if (g.extraLit) { g.extraLit = false; g.extraGiven++; g.extra++; did = true; g.msg = 'Sabbatical approved: one extra ball. Paid, obviously.'; show(g, 'SABBATICAL', 'EXTRA BALL. PAID.', 'star', 'sweep'); g.fx.push({ t: 'jackpot' }, { t: 'knocker' }); }
  if (!g.job && !g.wizard && g.done.some(d => !d)) {                  // missions stack with a multiball: start one while the boom is on and both run
    while (g.done[g.pick]) g.pick = (g.pick + 1) % 6;
    g.job = { i: g.pick, n: g.prog[g.pick], t: 50 };                    // a mission that timed out picks up where it left off g.msg = JOBS[g.pick][4]; return show(g, JOBS[g.pick][0], JOBS[g.pick][1], 'memo', 'chase');
  }
  if (!did) { const p = PERKS[g.perks % PERKS.length]; pay(g, p[0], 'Corner office: ' + p[1], HOLE[0], HOLE[1], 'jackpot'); }
}
/** A ball fell off the bottom. While the ball save is on it comes straight back; the last one ends the turn. */
function drained(g, b) {
  g.balls.splice(g.balls.indexOf(b), 1);
  if (g.save > 0 && !g.tilted) { g.queue++; if (live(g) === 1) g.save = 0; g.msg = g.wizard ? 'Retirees do not drain. Ball returned.' : 'Your dad knows a guy. Ball returned.'; g.fx.push({ t: 'saved' }); show(g, 'BALL SAVED', 'DAD MADE A CALL', 'hands', 'flash'); return; }
  if (live(g) === 1 && g.crisis) { g.crisis = null; g.msg = 'The crisis passed. You kept the convertibles.'; show(g, 'CRISIS OVER', 'KEPT THE CONVERTIBLES', '', 'flash'); }
  if (live(g) === 1 && (g.boom || g.wizard)) {
    if (g.wizard) { g.wizard = false; g.done = [0, 0, 0, 0, 0, 0]; g.pick = 0; g.retired++; g.msg = 'Retirement got boring. You went back to work, by choice.'; show(g, 'BACK TO WORK', 'BY CHOICE', '', 'flash'); }
    else { g.boom = null; g.msg = 'The bubble burst. You had already sold.'; show(g, 'BUBBLE BURST', 'YOU HAD ALREADY SOLD', 'chart', 'flash'); }
  }
  if (!live(g)) endBall(g);
}
/** The turn is over: count the severance, then the divorce takes half of it unless there is a prenup. */
function endBall(g) {
  const lines = g.tilted ? [] : [['BUMPERS', g.bumped * 1000], ['GOOD LIFE', LIFE.filter((_, i) => g.got[i]).length * 5000], ['RAMPS + ORBITS', g.shots * 20000], ['MISSIONS', g.done.filter(Boolean).length * 50000], ['BOARDROOM', g.rooms * 75000], ['RANK', g.tier * 25000]];
  const bonus = lines.reduce((a, l) => a + l[1], 0) * g.mult; let cut = 0;
  g.boom = null; g.wizard = false; g.crisis = null; g.fx.push({ t: 'drain' });
  g.door = g.room = g.post = g.mag = g.pfT = g.dropsBack = 0; g.pf = 1; g.drops = [1, 1, 1, 1, 1];      // everything that moves goes back to where it started
  if (g.tilted) g.msg = 'Tilt! The auditors found everything. No severance.';
  else if (g.prenup) { g.prenup = false; g.msg = `Divorce! But the prenup holds: you keep all ${usd(bonus)} of the severance.`; }
  else {
    cut = Math.floor(bonus / 2) + 5000; g.split = true; g.court = 3.2; for (const i of [1, 3, 5, 6]) delete g.got[i];
    g.msg = `Divorce! ${SPLITS[Math.min(2, g.ballNo - 1)]} Cost: ${usd(cut)}.`; g.fx.push({ t: 'shake' });
  }
  g.money += bonus - cut; g.fx.push({ t: 'bonus', lines, mult: g.mult, bonus, cut, tilted: g.tilted });
  g.mult = 1; g.lanes = [0, 0, 0]; g.bumped = g.shots = g.combo = g.comboT = g.tilt = 0; g.tilted = false; g.hot = [0, 0]; g.lockLit = g.lockLit && true;
  for (const f of g.fl) f.on = false;
  if (g.extra > 0) { g.extra--; g.msg += ' Sabbatical: same ball again.'; } else { g.ballsLeft--; g.ballNo++; }
  g.wait = 3.6; g.serve = true;
}
/** After the bonus count: the next ball, or the end of the game with a match number for a free one. */
function next(g) {
  g.serve = false;
  if (g.ballsLeft > 0) { g.balls = [ball()]; g.skill = Math.floor(Math.random() * 3); g.court = 0; g.msg = `Ball ${Math.min(3, g.ballNo)}. Shake on it.`; g.fx.push({ t: 'serve' }); return; }
  const num = Math.floor(Math.random() * 10) * 10, hit = Math.abs(g.money) % 100 - Math.abs(g.money) % 10 === num;
  g.over = true; g.court = 0; g.match = { num, hit }; g.job = null;
  g.msg = `You retire as ${TITLES[g.tier]} with ${usd(g.money)}, and somehow still have a pension.`; g.fx.push({ t: 'over', num, hit });
}
/** Lets go of the plunger: a longer hold is a firmer handshake. The first seconds of a ball are safe. */
function launch(g) {
  if (g.hold && ready(g)) {
    for (const b of g.balls) if (b.x > 356 && !b.auto) { b.vy = -(1120 + g.charge * 400); b.fresh = true; b.sup = g.fl[0].on; b.grip = g.charge; }   // holding the left flipper lifts the gate: the super skill shot
    g.started = true; g.save = Math.max(g.save, 10); g.court = 0; g.msg = g.charge > .6 ? 'What a grip! "When can you start?"' : 'Limp. They hired you anyway.'; g.fx.push({ t: 'launch' });
  }
  g.hold = false; g.charge = 0;
}
/** Shoves the table. It moves the ball, but do it too often and the auditors notice: tilt, no flippers, no severance. */
function nudge(g) {
  const up = g.balls.filter(b => b.in && b.ride < 0 && !b.held); if (!up.length || g.tilted || g.over) return;
  for (const b of up) { b.vx += (Math.random() - .5) * 200; b.vy -= 170; }
  g.tilt += 1; g.fx.push({ t: 'nudge' });
  if (g.tilt > 2.7) { g.tilted = true; g.job = null; for (const f of g.fl) f.on = false; g.msg = 'TILT. The IRS noticed. Flippers repossessed.'; g.fx.push({ t: 'tilt' }); show(g, 'TILT', 'THE IRS NOTICED', '', 'off'); }
  else if (g.tilt > 1.4) { g.msg = 'Careful: the auditors are looking this way.'; show(g, 'DANGER', 'AUDITORS NEARBY', '', 'flash'); }
}
/** Presses or releases a control: 0 and 1 are the flippers, 'go' is the handshake, 'nudge' shoves the table. Flipping also shifts the lit lanes. */
function press(g, k, on) {
  if (g.over) return;
  if (k === 'nudge') { if (on) nudge(g); return; }
  if (k === 'go') { if (on) { if (ready(g)) g.hold = true; } else launch(g); return; }
  if (g.tilted) return;
  if (on && !g.fl[k].on) {
    g.lanes = k ? [g.lanes[2], g.lanes[0], g.lanes[1]] : [g.lanes[1], g.lanes[2], g.lanes[0]];
    if (g.skill >= 0) g.skill = (g.skill + (k ? 1 : 2)) % 3;
    g.fx.push({ t: 'flip' });
  }
  g.fl[k].on = on;
}

// ---------- 3. THE PHYSICS ----------
/** Bounces the ball off a point it is touching. sx, sy is how fast that point is moving; kick is extra push on a hard hit.
 *  Returns how hard the ball came in (0 when it was only resting or leaving). */
function bounce(b, qx, qy, rad, e, kick, sx = 0, sy = 0) {
  let dx = b.x - qx, dy = b.y - qy, d = Math.hypot(dx, dy);
  if (d >= rad) return 0;
  if (!d) { dy = -1; d = 1; }
  const nx = dx / d, ny = dy / d, v = (b.vx - sx) * nx + (b.vy - sy) * ny;
  b.x = qx + nx * rad; b.y = qy + ny * rad;
  if (v < 0) { b.vx -= (1 + e) * v * nx; b.vy -= (1 + e) * v * ny; if (kick && v < -70) { b.vx += nx * kick; b.vy += ny * kick; } }
  return v < -40 ? -v : 0;
}
/** The closest point to the ball on the line from (x1, y1) to (x2, y2). */
function near(b, x1, y1, x2, y2) { const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((b.x - x1) * dx + (b.y - y1) * dy) / (dx * dx + dy * dy))); return [x1 + dx * t, y1 + dy * t]; }
/** Bounces the ball off a wall given as [x1, y1, x2, y2]. */
const off = (b, s, e, kick = 0, rad = R) => { const q = near(b, s[0], s[1], s[2], s[3]); return bounce(b, q[0], q[1], rad, e, kick); };
/** Moves the game on by h seconds: timers, flippers, then every ball against everything on the table. */
function step(g, h) {
  const inPlay = g.balls.some(b => b.in);
  g.save -= inPlay ? h : 0; g.court -= h; g.comboT -= h; g.tilt = Math.max(0, g.tilt - h * .4); g.hot[0] -= h; g.hot[1] -= h; for (const k in g.lit) g.lit[k] -= h;
  g.magT += h; g.bothT = g.fl[0].on && g.fl[1].on ? g.bothT + h : 0;
  if (inPlay) {                                                      // the moving parts only run their clocks while a ball is in play
    g.post -= h; g.mag -= h;
    if (g.pf > 1 && (g.pfT -= h) <= 0) { g.pf = 1; g.msg = 'Overtime is over. You were not actually working.'; }
    if (g.room > 0 && g.room <= 20 && (g.room -= h) <= 0) closeRoom(g, 'The meeting adjourned without you. They kept the bonus.');
  }
  if (g.hold) g.charge = Math.min(1, g.charge + h * 1.1);
  if (g.dropsBack > 0 && (g.dropsBack -= h) <= 0) g.drops = [1, 1, 1, 1, 1];
  if (g.job && inPlay && (g.job.t -= h) <= 0) { g.prog[g.job.i] = g.job.n; g.job = null; g.msg = 'Missed the deadline. Nobody noticed. It is 1996, and your progress stays on file.'; show(g, 'DEADLINE MISSED', 'NOBODY NOTICED', 'memo', 'off'); }
  if (g.serve && (g.wait -= h) <= 0) next(g);
  // The reorg: with more than one ball in play the three bumpers circle their middle, like an org chart being redrawn.
  // When the multiball ends they carry on to the next tidy position (a third of a turn) and stop there.
  { const third = 2 * Math.PI / 3, many = inPlay && g.balls.length > 1, stop = Math.ceil(g.rot / third - 1e-6) * third;
    g.rotW = many || g.rot < stop - 1e-6 ? .55 : 0; if (g.rotW) { g.rot = many ? g.rot + g.rotW * h : Math.min(stop, g.rot + g.rotW * h); const co = Math.cos(g.rot), si = Math.sin(g.rot); BUMPS.forEach((t, i) => { const dx = t[1] - HUB[0], dy = t[2] - HUB[1]; g.bp[i] = [HUB[0] + co * dx - si * dy, HUB[1] + si * dx + co * dy]; }); } }
  // The spinner coasts to a stop, and every half turn counts.
  if (g.spinW) { const was = Math.floor(g.spinA / Math.PI); g.spinA += g.spinW * h; g.spinW *= Math.exp(-1.7 * h); if (Math.abs(g.spinW) < 2.5) g.spinW = 0; if (Math.floor(g.spinA / Math.PI) !== was) hitSpin(g); }
  // Balls owed by a ball save or a multiball come up the launch lane one at a time, as soon as it is clear.
  if (g.queue > 0 && !g.balls.some(b => b.x > 350 && b.y > 215 && !b.in)) { g.queue--; g.balls.push(ball(.55)); }
  g.fl.forEach((f, i) => { const want = f.on ? -.5 : .48, was = f.a; f.a += Math.max(-17 * h, Math.min(17 * h, want - f.a)); f.w = (f.a - was) / h * (i ? -1 : 1); });
  for (const b of [...g.balls]) {
    if (b.held > 0) { if ((b.held -= h) <= 0) (b.room ? leaveRoom : leaveHole)(g, b); continue; }
    // A ball the magnet has caught hangs there for half a second, then is thrown up the table at a random angle.
    if (b.grab > 0) { if ((b.grab -= h) <= 0) { const a = (Math.random() < .5 ? -1 : 1) * (.35 + Math.random() * .7); b.vx = Math.sin(a) * 980; b.vy = -Math.cos(a) * 980; b.mo = 1.2; g.fx.push({ t: 'kick' }); } continue; }
    if (b.auto > 0) { if ((b.auto -= h) <= 0) { b.auto = 0; b.vy = -1430; b.fresh = true; g.fx.push({ t: 'launch' }); } continue; }
    // A ball on a ramp is off the table: it follows the rails until they set it down.
    if (b.ride >= 0) {
      const p = RIDES[b.ride]; b.rv += (b.ride === 2 ? 0 : 500 - b.rv) * Math.min(1, h * 2); b.d += b.rv * h; const q = along(p, b.d);
      if (q) { const k = Math.min(1, b.d / 40); b.x = b.from[0] + (q[0] - b.from[0]) * k + (q[0] - p.pts[0][0]) * (1 - k); b.y = b.from[1] + (q[1] - b.from[1]) * k + (q[1] - p.pts[0][1]) * (1 - k); }
      else { const end = p.pts[p.pts.length - 1], side = b.ride; b.ride = -1; b.x = end[0]; b.y = end[1]; b.lane = 0; if (side === 2) { b.vx = 240; b.vy = -640; } else { b.vx = 0; b.vy = 170; hitRamp(g, side); } }
      continue;
    }
    b.py = b.y;
    // Gravity down the table, and more of it on the slope of a ramp's entry lane, so a weak shot rolls back out.
    const lane = b.y > 372 && b.y < 440 ? (b.x > 80 && b.x < 116 ? 0 : b.x > flip(116) && b.x < flip(80) ? 1 : -1) : -1;
    b.vy += (lane < 0 ? 850 : 1900) * h; b.x += b.vx * h; b.y += b.vy * h; b.lane -= h; b.out -= h; b.orbT -= h;
    // The top arch, as a true circle so a fast ball sweeps around it smoothly.
    if (b.y < 200) { const dx = b.x - 200, dy = b.y - 200, d = Math.hypot(dx, dy); if (d > 186 - R) { const nx = -dx / d, ny = -dy / d, v = b.vx * nx + b.vy * ny; b.x = 200 - nx * (186 - R); b.y = 200 - ny * (186 - R); if (v < 0) { b.vx -= 1.3 * v * nx; b.vy -= 1.3 * v * ny; } } }
    for (const w of WALLS) { const hit = off(b, w, w[4], g.tilted ? 0 : w[5]); if (hit > 70 && w[5] && !g.tilted) { g.lit['sl' + (w[0] < MID ? 0 : 1)] = .12; hitSling(g); } }
    if (b.x < 350) b.in = true;
    if (b.in) off(b, GATE, .4);
    if (b.fresh) { if (!b.sup) off(b, STOP, .1); if (b.in && b.y > (b.sup ? 330 : 135)) b.fresh = b.sup = false; }
    BUMPS.forEach((t, i) => { const [x, y] = g.bp[i]; if (bounce(b, x, y, t[3] + R, .5, g.tilted ? 0 : 340, -g.rotW * (y - HUB[1]), g.rotW * (x - HUB[0]))) hitBump(g, i); });   // the last two say how fast a circling bumper is moving
    DROPS.forEach((d, i) => { if (g.drops[i] && off(b, d, .45, 0, R + 2)) hitDrop(g, i); });
    // The boardroom doors only count a knock from the front (a ball on its way up the table).
    if (g.door > 0) { const up = b.vy < 0; if (off(b, DOOR, .5, 0, R + 2) > 120 && up) knock(g); }
    // The safety net is a live post: it throws anything that touches it back up the table.
    if (g.post > 0 && Math.hypot(b.x - NET[0], b.y - NET[1]) < R + 5) { bounce(b, NET[0], NET[1], R + 5, .5, 0); if (b.vy > -300) { b.vy = -430 - Math.random() * 120; b.vx += (b.x < NET[0] ? -80 : 80) + (Math.random() - .5) * 60; } g.lit.net = .15; g.fx.push({ t: 'sling' }); }
    // The magnet pulls anything within reach toward it, and catches what gets to the middle.
    b.mo -= h;
    if (b.mo <= 0 && magOn(g)) { const dx = MAG[0] - b.x, dy = MAG[1] - b.y, d = Math.hypot(dx, dy);
      if (d < 8) { b.x = MAG[0]; b.y = MAG[1]; b.vx = b.vy = 0; b.grab = .5; pay(g, 5000, 'A headhunter grabbed you mid-flight. Flattering.', MAG[0], MAG[1], 'mag'); continue; }
      if (d < 58) { b.vx += dx / d * 3400 * h; b.vy += dy / d * 3400 * h - 850 * h; b.vx *= 1 - 2.5 * h; b.vy *= 1 - 2.5 * h; } }
    STANDS.forEach((s, i) => { if (off(b, [s[1], s[2], s[3], s[4]], .5, 0, R + 1) > 90) hitStand(g, i); });
    if (off(b, INTERN, .35) > 120) hitIntern(g);
    g.fl.forEach((f, i) => { const [px, py] = PIV[i], a = i ? Math.PI - f.a : f.a, q = near(b, px, py, px + ARM * Math.cos(a), py + ARM * Math.sin(a)); bounce(b, q[0], q[1], R + 6, .25, 0, -f.w * (q[1] - py), f.w * (q[0] - px)); });
    // Switches the ball rolls over.
    LANES.forEach((l, i) => { if (b.lane <= 0 && Math.abs(b.x - l[0]) < 15 && Math.abs(b.y - LANE_Y) < 9) { b.lane = .5; hitLane(g, i, b); } });
    for (const [x, y, i] of INS) if (b.lane <= 0 && Math.abs(b.x - x) < 13 && Math.abs(b.y - y) < 8) { b.lane = .6; hitLow(g, i, false, b); }
    for (const [x, y, i] of OUTS) if (b.lane <= 0 && Math.abs(b.x - x) < 15 && Math.abs(b.y - y) < 8 && b.vy > 0) { b.lane = .6; hitLow(g, i, true, b); }
    if (b.x < 50 && (b.py - SPIN[1]) * (b.y - SPIN[1]) < 0) g.spinW = b.vy * .05;
    // The super skill shot: launched with the gate lifted, the ball sails right round the top and down the far lane.
    if (b.sup && b.fresh && b.x < 44 && b.py < 300 && b.y >= 300) { b.sup = b.fresh = false; g.skill = -1;                             // it only pays for a grip that is firm but not crushing: the top of the green on the meter
      if (b.grip >= .6 && b.grip <= .78) { pay(g, 150000 * g.ballNo, 'Super skill shot! Firm, dry, two pumps. Textbook.', 30, 300, 'jackpot'); show(g, 'SUPER SKILL SHOT', 'FIRM. DRY. TWO PUMPS.', 'hands', 'sweep'); }
      else g.msg = b.grip > .78 ? 'Too hard: you crushed their hand. No super skill shot.' : 'Too limp for the super skill shot. Aim for the top of the green.'; }
    // An orbit is in one side lane going up and out the other coming down.
    for (const side of [0, 1]) if ((side ? b.x > 326 && b.x < 356 : b.x < 44) && (b.py - 300) * (b.y - 300) < 0) { if (b.vy < 0) { b.orb = side; b.orbT = 4; } else if (b.orb === 1 - side && b.orbT > 0) { b.orb = -1; hitOrbit(g, 1 - side); } }
    if (lane >= 0 && b.y < 386 && b.vy < 0) { b.ride = lane; b.d = 0; b.rv = Math.max(420, Math.min(820, Math.hypot(b.vx, b.vy))); b.from = [b.x, b.y]; g.msg = lane ? 'Ringing the bell on the trading floor...' : 'Up the career ladder...'; g.fx.push({ t: 'climb' }); continue; }
    if (b.out <= 0 && Math.hypot(b.x - HOLE[0], b.y - HOLE[1]) < 12 && Math.hypot(b.vx, b.vy) < 750) { b.x = HOLE[0]; b.y = HOLE[1]; b.vx = b.vy = 0; b.held = 1.2; g.msg = 'You have been called up to the corner office...'; g.fx.push({ t: 'hole' }); continue; }
    if (g.room > 0 && b.out <= 0 && Math.hypot(b.x - ROOM[0], b.y - ROOM[1]) < 13 && Math.hypot(b.vx, b.vy) < 900) { g.roomPay = hurry(g); g.room = 99; b.x = ROOM[0]; b.y = ROOM[1]; b.vx = b.vy = 0; b.held = 1.3; b.room = true; g.msg = 'The board will see you now...'; g.fx.push({ t: 'hole' }); continue; }   // 99 stops the clock while the ball is inside
    const v = Math.hypot(b.vx, b.vy); if (v > 1500) { b.vx *= 1500 / v; b.vy *= 1500 / v; }
    // A ball that has come to rest somewhere it shouldn't gets a shove, so a game can never freeze.
    b.slow = v < 14 && !(b.x > 356 && b.y > 750) && !(b.y > 670 && (g.fl[0].on || g.fl[1].on)) ? b.slow + h : 0;   // not on the plunger, and not cradled on a raised flipper
    if (b.slow > 1.5) { b.slow = 0; b.vx += (Math.random() - .5) * 260; b.vy -= 240; g.msg = 'Nudged by the invisible hand of the market.'; }
    if (b.y > PH + 24) drained(g, b);
  }
  // Balls knock each other about during a multiball.
  for (let i = 0; i < g.balls.length; i++) for (let j = i + 1; j < g.balls.length; j++) {
    const a = g.balls[i], b = g.balls[j]; if (a.ride >= 0 || b.ride >= 0 || a.held > 0 || b.held > 0 || a.grab > 0 || b.grab > 0) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d >= 2 * R || !d) continue;
    const nx = dx / d, ny = dy / d, push = (2 * R - d) / 2, v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
    if (v < 0) { a.vx += v * nx * .95; a.vy += v * ny * .95; b.vx -= v * nx * .95; b.vy -= v * ny * .95; }
  }
}
/** The rules and physics, for scripts that test the table without a screen. */
export const pinballCore = { fresh, step, press, ready, launch, live, BUMPS, PIV, PW, PH };

// ---------- 4. THE SOUND ----------
/** Reads a yes/no setting this browser keeps (on unless it was switched off). */
const kept = name => { try { return localStorage.getItem('firm handshake ' + name) !== 'off'; } catch { return true; } };
/** Saves a yes/no setting. */
const keep = (name, on) => { try { localStorage.setItem('firm handshake ' + name, on ? 'on' : 'off'); } catch { /* private window */ } };

/** Makes every sound from oscillators and hiss, and plays a short looping tune while a ball is in play.
 *  Nothing is created until the first key or tap, as browsers require. */
function sounds() {
  let ctx = null, out = null, hiss = null, on = kept('sound'), music = kept('music'), mood = 0, beat = 0, due = 0, clock = 0;
  /** Starts the audio the first time it is needed; returns false where there is none. */
  const wake = () => {
    if (ctx) return true;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createDynamicsCompressor(); out.connect(ctx.destination);
      hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return true;
    } catch { ctx = null; return false; }
  };
  /** One note: it slides from `freq` to `to` and fades out over `len` seconds, starting `wait` seconds from now. */
  const tone = (freq, len, type = 'square', vol = .05, to = freq, wait = 0) => {
    if (!wake()) return;
    const o = ctx.createOscillator(), a = ctx.createGain(), t = ctx.currentTime + wait;
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
    a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(.0001, t + len);
    o.connect(a).connect(out); o.start(t); o.stop(t + len + .02);
  };
  /** A burst of hiss through a filter that sweeps from `from` to `to`: clacks, thumps and whooshes. */
  const noise = (len, vol, from, to = from, kind = 'lowpass', wait = 0) => {
    if (!wake()) return;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), a = ctx.createGain(), t = ctx.currentTime + wait;
    s.buffer = hiss; s.loop = true; f.type = kind; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
    a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(.0001, t + len);
    s.connect(f).connect(a).connect(out); s.start(t, Math.random()); s.stop(t + len + .02);
  };
  const notes = (list, gap = .07, type = 'square', vol = .045, len = .13) => list.forEach((f, i) => tone(f, len, type, vol, f, i * gap));
  // The tune: four chords, a walking bass, a plucked arpeggio and a hi-hat. Sixteen steps to the bar.
  const CHORDS = [[110, 220, 262, 330], [87.3, 175, 220, 262], [131, 262, 330, 392], [98, 196, 247, 294]];
  /** Schedules the next few steps of the tune a little ahead of time, so it keeps time even when the page is busy. */
  const tune = () => {
    if (!ctx || !on || !music || !mood) { due = 0; return; }
    const stepLen = 60 / [116, 116, 138, 160][mood] / 4; if (due < ctx.currentTime) due = ctx.currentTime + .05;
    while (due < ctx.currentTime + .25) {
      const s = beat % 16, ch = CHORDS[(beat >> 4) % 4], w = due - ctx.currentTime;
      if ([0, 3, 6, 8, 11, 14].includes(s)) tone(ch[0] * (s === 6 || s === 14 ? 2 : 1), stepLen * 1.8, 'triangle', .07, ch[0] * (s === 6 || s === 14 ? 2 : 1), w);
      if (s % 2 === 0) tone(ch[1 + (s / 2 + (beat >> 4)) % 3] * 2, stepLen * .9, 'square', .012, undefined, w);
      if (s % 4 === 2) noise(.03, .02, 7000, 7000, 'highpass', w);
      if (mood > 1 && s % 4 === 0) noise(.08, .05, 160, 60, 'lowpass', w);
      beat++; due += stepLen;
    }
  };
  const play = {
    flip() { noise(.03, .09, 900, 300); tone(95, .06, 'sine', .09, 50); },
    bump() { tone(190, .1, 'sine', .12, 60); tone(660, .06, 'square', .035, 990); noise(.04, .05, 2500, 800); },
    sling() { noise(.05, .08, 1800, 500); tone(240, .07, 'sawtooth', .04, 110); },
    target() { noise(.025, .08, 3000, 1500); tone(880, .08, 'triangle', .07, 620); },
    lane() { tone(1175, .1, 'sine', .07, 1568); },
    spin() { tone(1500, .02, 'square', .025, 1200); },
    ramp() { notes([659, 784, 988, 1319], .05, 'square', .04); },
    climb() { noise(.5, .06, 400, 2600, 'bandpass'); },
    hole() { tone(420, .4, 'sine', .08, 90); },
    eject() { noise(.06, .1, 500, 200); tone(110, .12, 'sine', .1, 320); },
    kick() { noise(.08, .12, 700, 200); tone(90, .2, 'sawtooth', .07, 500); },
    launch() { tone(120, .3, 'sawtooth', .05, 760); noise(.2, .05, 600, 3000, 'bandpass'); },
    jackpot() { notes([523, 659, 784, 1047, 1319, 1568], .07); notes([262, 330, 392, 523], .105, 'triangle', .06, .2); },
    saved() { notes([392, 523, 659], .08, 'triangle', .07); },
    out() { notes([330, 247], .14, 'sawtooth', .04, .2); },
    drain() { tone(420, .9, 'sawtooth', .06, 55); notes([392, 330, 262, 196], .2, 'triangle', .05, .25); },
    over() { notes([392, 370, 349, 330, 262], .26, 'triangle', .06, .35); },
    tick() { tone(990, .04, 'square', .03); },
    ding() { tone(1568, .5, 'sine', .08); tone(2093, .5, 'sine', .04); },
    tilt() { tone(58, .9, 'square', .1, 50); },
    nudge() { tone(70, .1, 'sine', .12, 40); noise(.05, .06, 300, 100); },
    serve() { noise(.03, .06, 1200, 400); },
    knocker() { noise(.03, .3, 1500, 300); tone(180, .05, 'square', .2, 90); },
    knock() { noise(.05, .12, 400, 150); tone(140, .09, 'sine', .12, 70); },
    open() { noise(.5, .06, 300, 1800, 'bandpass'); notes([392, 523, 659, 784], .08, 'triangle', .06); },
    mag() { tone(80, .5, 'sawtooth', .06, 400); },
    post() { noise(.05, .1, 900, 300); tone(200, .12, 'square', .05, 500); },
  };
  return {
    get on() { return on; }, get music() { return music; },
    toggle() { on = !on; keep('sound', on); return on; },
    toggleMusic() { music = !music; keep('music', music); return music; },
    /** Sets what the tune should be doing: 0 silent, 1 a ball in play, 2 multiball, 3 a clock is running (faster still). */
    mood(m) { mood = m; }, tune,
    play(name) { if (on) try { play[name]?.(); } catch { /* no sound on this device */ } },
    stop() { clearInterval(clock); try { ctx?.close(); } catch { /* already closed */ } },
  };
}

// ---------- 5. THE DISPLAY ----------
// The dot-matrix display is 128 by 32 orange dots, like the ones tables had from about 1991. Letters come from the
// classic 5 by 7 font, stored one column per byte (lowest bit at the top), for the characters from space to Z.
const FONT = '000000000000005F00000007000700147F147F14242A7F2A12231308646236495522500005030000001C2241000041221C00' +
  '14083E081408083E080800503000000808080808006060000020100804023E5149453E00427F400042615149462141454B31' +
  '1814127F1027454545393C4A49493001710905033649494936064949291E0036360000005636000008142241001414141414' +
  '00412214080201510906324979413E7E1111117E7F494949363E414141227F4141221C7F494949417F090909013E4149497A' +
  '7F0808087F00417F41002040413F017F081422417F404040407F020C027F7F0408107F3E4141413E7F090909063E4151215E' +
  '7F09192946464949493101017F01013F4040403F1F2040201F3F4038403F631408146307087008076151494543';
const DW = 128, DH = 32;
/** The display: a grid of dots you draw on with text, boxes and lines, and a way to show it on a canvas. */
function display() {
  const px = new Uint8Array(DW * DH), seen = new Uint8Array(DW * DH).fill(9);
  let pitch = 0, dots = [];
  const d = {
    clear() { px.fill(0); },
    dot(x, y, v = 3) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < DW && y < DH) px[y * DW + x] = v; },
    box(x, y, w, h, v = 3) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d.dot(x + i, y + j, v); },
    line(x0, y0, x1, y1, v = 3) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) d.dot(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, v); },
    ring(x, y, r, v = 3) { for (let a = 0; a < 6.3; a += .5 / r) d.dot(x + r * Math.cos(a), y + r * Math.sin(a), v); },
    /** Which columns of a character to draw: thin punctuation takes less room, so money reads well. */
    span(ch) { return ",.:!'I1 ".includes(ch) ? [1, 3] : [0, 5]; },
    /** How wide a line of text is at size k. */
    width(s, k = 1) { let w = 0; for (const ch of s) { const [a, n] = d.span(ch); w += (n + 1 - (a ? 0 : 0)) * k; } return w - k; },
    /** Writes text with its top-left corner at (x, y), k dots per font dot. Returns where it ended. */
    text(s, x, y, k = 1, v = 3) {
      for (const ch of String(s).toUpperCase()) {
        const code = ch.charCodeAt(0) - 32, [a, n] = d.span(ch);
        if (code >= 0 && code < 59) for (let col = 0; col < n; col++) { const bits = parseInt(FONT.substr((code * 5 + a + col) * 2, 2), 16); for (let row = 0; row < 7; row++) if (bits >> row & 1) d.box(x + col * k, y + row * k, k, k, v); }
        x += (n + 1) * k;
      }
      return x;
    },
    /** Writes text centred between x0 and x1. */
    mid(s, y, k = 1, v = 3, x0 = 0, x1 = DW) { d.text(s, Math.round((x0 + x1 - d.width(String(s).toUpperCase(), k)) / 2), y, k, v); },
    /** Flips every dot: lit to dark and dark to lit, for a flash. */
    invert() { for (let i = 0; i < px.length; i++) px[i] = px[i] ? 0 : 2; },
    /** Copies the dots to the canvas, redrawing only the ones that changed since last time. */
    paint(canvas) {
      const k = Math.max(2, Math.floor(canvas.clientWidth * Math.min(3, window.devicePixelRatio || 1) / DW)), c = canvas.getContext('2d');
      if (k !== pitch || canvas.width !== DW * k) {
        pitch = k; canvas.width = DW * k; canvas.height = DH * k; seen.fill(9);
        // One little picture of a dot for each brightness, so drawing a dot is a single copy.
        dots = [['#2a1200', 0], ['#7a3500', 0], ['#d96a00', .5], ['#ffb02e', 1]].map(([col, glow]) => { const s = document.createElement('canvas'); s.width = s.height = k; const q = s.getContext('2d'); q.fillStyle = '#0d0500'; q.fillRect(0, 0, k, k); if (glow) { q.fillStyle = `rgba(255,140,20,${glow * .28})`; q.fillRect(0, 0, k, k); } q.fillStyle = col; q.beginPath(); q.arc(k / 2, k / 2, k * .4, 0, 7); q.fill(); if (glow === 1 && k > 3) { q.fillStyle = '#ffe9a8'; q.beginPath(); q.arc(k * .42, k * .42, k * .16, 0, 7); q.fill(); } return s; });
      }
      for (let i = 0; i < px.length; i++) if (px[i] !== seen[i]) { seen[i] = px[i]; c.drawImage(dots[px[i]], (i % DW) * k, Math.floor(i / DW) * k); }
    },
  };
  return d;
}
// Little animated pictures for the display. Each draws itself in a 30-dot-wide box starting at x, t seconds in.
const PICS = {
  /** Two arms meet and shake. */
  hands(d, x, t) { const reach = Math.min(1, t * 3), bob = t > .35 ? Math.round(Math.sin(t * 16) * 2) : 0, l = Math.round(13 * reach); d.box(x, 13 + bob, l, 6, 2); d.box(x + l - 3, 12 + bob, 3, 8, 3); d.box(x + 30 - l, 13 + bob, l, 6, 1); d.box(x + 30 - l, 12 + bob, 3, 8, 3); if (reach === 1) { d.box(x + 13, 11 + bob, 4, 10, 3); d.dot(x + 15, 8 + bob - (t * 8 % 3)); d.dot(x + 10, 9); d.dot(x + 20, 9); } },
  /** The dream house. */
  house(d, x, t, gap = 0) { for (const s of [-1, 1]) { const o = x + 15 + s * gap, e = o + s * 9; d.line(o, 14, e, 14); d.line(e, 14, e, 27); d.line(o, 27, e, 27); d.line(o, 5, o + s * 12, 14); d.box(Math.min(o + s * 3, o + s * 6), 18, 4, 4, 2); if (gap) for (let y = 5; y < 28; y++) d.dot(o + (y % 4 < 2 ? 0 : s), y, 2); } if (!gap) { d.box(x + 13, 20, 4, 7, 2); if (t % .6 < .3) d.dot(x + 22, 4); } },
  /** The same house, coming apart down the middle. */
  split(d, x, t) { PICS.house(d, x, t, Math.min(4, Math.round(t * 5))); if (t % .3 < .15) { d.line(x + 15, 2, x + 13, 8); d.line(x + 13, 8, x + 17, 8); d.line(x + 17, 8, x + 14, 15); } },
  /** Someone climbing a ladder. */
  ladder(d, x, t) { d.line(x + 9, 30, x + 9, 1, 2); d.line(x + 21, 30, x + 21, 1, 2); for (let y = 3; y < 30; y += 5) d.line(x + 9, y, x + 21, y, 1); const y = 24 - Math.round((t * 14) % 22); d.box(x + 14, y, 3, 3); d.box(x + 14, y + 3, 3, 5, 2); d.dot(x + 12, y + 3 + (Math.round(t * 8) % 2)); d.dot(x + 18, y + 4 - (Math.round(t * 8) % 2)); },
  /** A stock chart that only goes up. */
  chart(d, x, t) { d.line(x + 2, 2, x + 2, 28, 1); d.line(x + 2, 28, x + 29, 28, 1); const n = Math.min(26, Math.round(t * 30)); let py = 26; for (let i = 0; i < n; i++) { const y = 26 - i * .85 + (i * 7 % 5 - 2); d.line(x + 3 + i, py, x + 4 + i, y); py = y; } if (n === 26) { d.line(x + 29, py, x + 25, py - 1); d.line(x + 29, py, x + 28, py + 4); if (t % .4 < .2) d.text('$', x + 8, 4); } },
  /** A starburst. */
  star(d, x, t) { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + t * 2, r = 6 + 6 * (.5 + .5 * Math.sin(t * 9 + i)); d.line(x + 15 + 4 * Math.cos(a), 16 + 4 * Math.sin(a), x + 15 + r * Math.cos(a), 16 + r * Math.sin(a), i % 2 ? 2 : 3); } d.box(x + 14, 15, 3, 3); },
  /** The gold watch they give you. */
  watch(d, x, t) { d.box(x + 12, 1, 7, 5, 1); d.box(x + 12, 26, 7, 5, 1); d.ring(x + 15, 16, 10); d.ring(x + 15, 16, 9, 2); d.line(x + 15, 16, x + 15 + 7 * Math.sin(t * 5), 16 - 7 * Math.cos(t * 5)); d.line(x + 15, 16, x + 15 + 4 * Math.sin(t * .8), 16 - 4 * Math.cos(t * .8), 2); },
  /** The boardroom doors, opening. */
  door(d, x, t) { const o = Math.min(9, Math.round(t * 12)); d.box(x + 3, 3, 26, 27, 1); d.box(x + 4, 4, 12 - o, 25, 2); d.box(x + 16 + o, 4, 12 - o, 25, 2); d.box(x + 13 - o, 15, 2, 3, 3); d.box(x + 17 + o, 15, 2, 3, 3); },
  /** A memo from upstairs. */
  memo(d, x, t) { d.line(x + 6, 3, x + 20, 3); d.line(x + 20, 3, x + 25, 8); d.line(x + 25, 8, x + 25, 29); d.line(x + 6, 29, x + 25, 29); d.line(x + 6, 3, x + 6, 29); d.line(x + 20, 3, x + 20, 8, 2); d.line(x + 20, 8, x + 25, 8, 2); const n = Math.min(5, Math.floor(t * 8)); for (let i = 0; i < n; i++) d.line(x + 9, 11 + i * 4, x + (i % 2 ? 19 : 22), 11 + i * 4, 2); },
};

// ---------- 6. THE PICTURE ----------
// The table is drawn the way late-90s computer pinball was: seen from the player's end, so it narrows toward the
// top, with everything that stands up (rails, posts, bumpers, targets, ramps, the ball) given real height.
// It works in four parts:
//   see()    turns a spot on the flat table (and a height above it) into a spot on the screen
//   art()    paints the flat printed playfield; bake() squeezes that into the tilted view once and keeps it
//   LAMPS    every light set into the playfield, each with a rule for when it is lit
//   paint()  every frame: the kept artwork, the lamps, then every raised thing from the back of the table forward
const VW = 400, VH = 588, TILT = .42, DEPTH = 720, NEAR = 556, HK = .8;
// Lettering. Nothing can be downloaded, so the table uses the heavy condensed face nearly every machine has had since the 1990s
// (Impact), with other narrow heavy faces behind it for phones. F2 is the plain face, for small print on the apron cards.
const F = 'Impact,Haettenschweiler,"DIN Condensed","Avenir Next Condensed","Arial Narrow","Roboto Condensed",sans-serif-condensed,sans-serif', F2 = 'Helvetica,Arial,"Liberation Sans",sans-serif';
let WT = null;
/** The weight to ask for: Impact has one weight and smears if the browser fakes a bold; the fallback faces need their real bold. */
const wt = () => WT ?? (WT = (() => { const c = document.createElement('canvas').getContext('2d'); c.font = '40px monospace'; const a = c.measureText('HANDSHAKE').width; c.font = '40px Impact,monospace'; return c.measureText('HANDSHAKE').width === a ? '700' : '400'; })());
/** Sets the lettering face on `c` as big as `max`, shrunk if needed so `t` is no wider than `w`: fits whatever face the machine has. */
const fit = (c, t, max, w, style = '') => { c.font = `${style}${wt()} ${max}px ${F}`; const m = c.measureText(t).width; if (m > w) c.font = `${style}${wt()} ${max * w / m}px ${F}`; };
/** Where table point (x, y), `up` above the surface, lands on the screen: [x, y, size there, how squashed top-to-bottom]. */
function see(x, y, up = 0) { const u = 1 - y / PH, z = 1 + TILT * u; return [200 + (x - 200) / z, NEAR - DEPTH * u / z - up * HK / z, 1 / z, DEPTH / PH / (z * z)]; }
let c = null;                                                       // the canvas being drawn on, shared by the helpers below
/** Fills a shape given as a list of screen points. */
const quad = (f, pts) => { c.fillStyle = f; c.beginPath(); for (const p of pts) c.lineTo(p[0], p[1]); c.fill(); };
/** Runs `draw` with the canvas laid flat on the table at (x, y), so circles and letters come out in perspective. */
const flat = (x, y, draw, up = 0) => { const [X, Y, s, q] = see(x, y, up); c.save(); c.transform(s, 0, (x - 200) * TILT / PH * s * s, q, X, Y); draw(); c.restore(); };
const GLOWS = {};
/** A soft blob of coloured light, made once per colour and stamped wherever a lamp is lit. */
function glow(x, y, r, col, a = 1, up = 0) {
  let s = GLOWS[col]; if (!s) { s = GLOWS[col] = document.createElement('canvas'); s.width = s.height = 64; const q = s.getContext('2d'), d = q.createRadialGradient(32, 32, 0, 32, 32, 32); d.addColorStop(0, col); d.addColorStop(.35, col); d.addColorStop(1, 'rgba(0,0,0,0)'); q.globalAlpha = .9; q.fillStyle = d; q.fillRect(0, 0, 64, 64); }
  const [X, Y, k, q] = see(x, y, up); c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.max(0, Math.min(1, a)); c.drawImage(s, X - r * k, Y - r * Math.max(q, k * .7), 2 * r * k, 2 * r * Math.max(q, k * .7)); c.restore();
}
/** Text with a dark edge, the way playfield lettering is printed. */
const ink = (q, t, x, y, size, fill = '#fff', edge = '#05060c', rot = 0, style = '700') => { q.save(); q.translate(x, y); q.rotate(rot); q.font = `${style.replace(/\d00/, wt())} ${size}px ${F}`; if ('letterSpacing' in q) q.letterSpacing = size * .04 + 'px'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.lineWidth = size * (size < 10.5 ? .22 : .3); q.lineJoin = 'round';   // small print gets a thinner edge and no shadow, or it turns to mud
  if (size >= 10.5 && edge !== 'rgba(0,0,0,0)') { q.strokeStyle = 'rgba(0,0,0,.55)'; q.strokeText(t, size * .07, size * .12); }   // a hard drop shadow, as on every box of the decade
  q.strokeStyle = edge; q.strokeText(t, 0, 0); q.fillStyle = fill; q.fillText(t, 0, 0); q.restore(); };

// Where the seven things worth shooting for are, left to right, as seen from the flippers: used for arrows and printed beams.
const SHOTS = [[30, 452, '#7ad0ff'], [66, 462, '#ffd24a'], [100, 462, '#6fa8ff'], [MID, 392, '#8df08d'], [270, 462, '#ffb347'], [304, 462, '#f0609c'], [340, 452, '#7ad0ff']];
const aim = (x, y) => Math.atan2(x - MID, 716 - y);                // the angle from between the flippers to a spot

/** Paints the flat, printed playfield in table units. `split` is the divorced house; `tier` is your rank, and the house grows with it. */
function art(q, split, tier = 0, hour = 0) {
  const box = (f, x, y, w, h) => { q.fillStyle = f; q.fillRect(x, y, w, h); }, disc = (f, x, y, r) => { q.fillStyle = f; q.beginPath(); q.arc(x, y, r, 0, 7); q.fill(); };
  const poly = (f, ...p) => { q.fillStyle = f; q.beginPath(); for (let i = 0; i < p.length; i += 2) q.lineTo(p[i], p[i + 1]); q.fill(); };
  // Night over the city at the top, running down through a sunset to a suburban lawn at the flippers.
  // Each ball is a different time of day: sunset for the first, deep night for the second, dawn for the third.
  const SKIES = [[[0, '#050818'], [.22, '#0f1a52'], [.4, '#3a2a7e'], [.54, '#8e3a86'], [.64, '#e2563e'], [.72, '#ffa23f'], [.749, '#ffd778'], [.75, '#1f7a3a'], [1, '#0b3318']],
    [[0, '#02030c'], [.3, '#070b30'], [.5, '#151a5a'], [.64, '#2a2278'], [.72, '#4a2f86'], [.749, '#7a4a9a'], [.75, '#0f4a26'], [1, '#051a0c']],
    [[0, '#16245e'], [.25, '#4a5cc0'], [.45, '#c58ad0'], [.6, '#ffae8a'], [.7, '#ffd9a0'], [.749, '#fff3c8'], [.75, '#2a8a44'], [1, '#0e3a1c']]];
  const sky = q.createLinearGradient(0, 0, 0, PH); for (const [at, col] of SKIES[hour % 3]) sky.addColorStop(at, col); box(sky, 0, 0, PW, PH);
  // Posterize the sky: flat bands with a dithered seam between them, the way a 256-colour screen showed a sunset.
  { const s = document.createElement('canvas'); s.width = 1; s.height = 300; const sq = s.getContext('2d'), g2 = sq.createLinearGradient(0, 0, 0, 400); for (const [at, col] of SKIES[hour % 3]) g2.addColorStop(at, col); sq.fillStyle = g2; sq.fillRect(0, 0, 1, 300);
    const px = sq.getImageData(0, 0, 1, 300).data, N = 26, H = 598 / N, tone = b => { const i = Math.min(299, Math.round((b + .5) * 299 / N)) * 4; return `rgb(${px[i]},${px[i + 1]},${px[i + 2]})`; };
    for (let b = 0; b < N; b++) box(tone(b), 0, b * H, PW, H + .5);
    for (let b = 1; b < N; b++) for (let x = 0; x < PW; x += 6) { box(tone(b), x, b * H - 3, 3, 3); box(tone(b - 1), x + 3, b * H, 3, 3); } }
  for (let i = 0; i < 170; i++) box(i % 7 ? 'rgba(255,255,255,.5)' : '#fff', (i * 97) % 372 + 14, (i * 53) % 360 + 14, i % 5 ? 1.1 : 2, i % 5 ? 1.1 : 2);
  // Colour in the dark: soft clouds of light, a halo on some stars, and one shooting star.
  for (const [x, y, r, col] of [[300, 96, 95, '122,92,255'], [66, 262, 84, '42,212,200'], [262, 310, 110, '240,96,156'], [150, 56, 70, '90,140,255']]) { const neb = q.createRadialGradient(x, y, 4, x, y, r); neb.addColorStop(0, `rgba(${col},${hour % 3 === 2 ? .12 : .26})`); neb.addColorStop(1, `rgba(${col},0)`); disc(neb, x, y, r); }
  for (let i = 0; i < 16; i++) { const x = (i * 211) % 340 + 30, y = (i * 89) % 330 + 18; disc('rgba(190,210,255,.16)', x, y, 4.2); disc('#fff', x, y, 1.1); }
  { const tail = q.createLinearGradient(262, 70, 318, 44); tail.addColorStop(0, 'rgba(255,255,255,0)'); tail.addColorStop(1, 'rgba(255,255,255,.9)'); q.strokeStyle = tail; q.lineWidth = 1.3; q.lineCap = 'round'; q.beginPath(); q.moveTo(262, 70); q.lineTo(318, 44); q.stroke(); disc('rgba(255,255,255,.3)', 318, 44, 4); disc('#fff', 318, 44, 1.5); }
  // A few four-pointed sparkles among the stars.
  for (let i = 0; i < 13; i++) { const x = (i * 131) % 330 + 34, y = (i * 71) % 290 + 22, r = 3 + i % 3; poly(i % 4 ? '#fff' : '#ffe27a', x, y - r, x + .7, y - .7, x + r, y, x + .7, y + .7, x, y + r, x - .7, y + .7, x - r, y, x - .7, y - .7); }
  // A big pale moon behind the bumpers, in its own glow.
  { const halo = q.createRadialGradient(100, 158, 26, 100, 158, 78); halo.addColorStop(0, 'rgba(255,250,210,.34)'); halo.addColorStop(1, 'rgba(255,250,210,0)'); disc(halo, 100, 158, 78); }
  const moon = q.createRadialGradient(92, 150, 2, 100, 158, 40); moon.addColorStop(0, '#fffbe0'); moon.addColorStop(1, '#c9c28e'); disc(moon, 100, 158, 30); for (const [x, y, r] of [[110, 150, 6], [92, 170, 4], [86, 146, 3], [112, 172, 2.6], [100, 136, 2]]) { disc('rgba(255,255,240,.5)', x + .6, y + .7, r); disc('rgba(120,110,70,.42)', x, y, r); }
  // Its dark side is shaded in halftone dots, like a comic.
  q.save(); q.beginPath(); q.arc(100, 158, 30, 0, 7); q.clip(); for (let gx = 70; gx < 132; gx += 3.5) for (let gy = 128; gy < 190; gy += 3.5) { const d = (gx - 100 + gy - 158) / 40; if (d > .1) disc('rgba(70,60,40,.38)', gx + (Math.round(gy / 3.5) % 2 ? 1.75 : 0), gy, Math.min(1.6, d * 2)); } q.restore();
  q.textAlign = 'center'; q.textBaseline = 'middle';
  // The turntable the three bumpers stand on (their starbursts are drawn live, because they move).
  { const [hx, hy] = HUB, dial = q.createRadialGradient(hx, hy, 8, hx, hy, 96); dial.addColorStop(0, 'rgba(58,42,140,.78)'); dial.addColorStop(.7, 'rgba(18,16,60,.74)'); dial.addColorStop(1, 'rgba(5,6,18,.82)'); disc('rgba(0,0,10,.3)', hx + 2, hy + 4, 99); disc(dial, hx, hy, 96);
    // It is printed like the dial of a big brass instrument: wedges, a ring of ticks, and a double gold rim.
    for (let k = 0; k < 24; k += 2) { q.fillStyle = 'rgba(255,255,255,.055)'; q.beginPath(); q.moveTo(hx, hy); q.arc(hx, hy, 88, k * Math.PI / 12, (k + 1) * Math.PI / 12); q.fill(); }
    q.strokeStyle = 'rgba(255,226,122,.75)'; for (let k = 0; k < 60; k++) { const a = k * Math.PI / 30, r0 = k % 5 ? 90 : 86; q.lineWidth = k % 5 ? .7 : 1.4; q.beginPath(); q.moveTo(hx + r0 * Math.cos(a), hy + r0 * Math.sin(a)); q.lineTo(hx + 93.5 * Math.cos(a), hy + 93.5 * Math.sin(a)); q.stroke(); }
    q.lineWidth = 2.2; q.strokeStyle = '#05060c'; q.beginPath(); q.arc(hx, hy, 96, 0, 7); q.stroke(); q.lineWidth = 1.5; q.strokeStyle = '#ffe27a'; q.beginPath(); q.arc(hx, hy, 96, 0, 7); q.stroke(); q.lineWidth = .8; q.strokeStyle = 'rgba(255,226,122,.6)'; q.beginPath(); q.arc(hx, hy, 84, 0, 7); q.stroke(); q.beginPath(); q.arc(hx, hy, 30, 0, 7); q.stroke(); }
  // A cheap repeatable dice roll, so the texture is the same every time the table is painted.
  let seed = 7 + hour; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  // The sun on the horizon behind the house (a cold moonrise on the night ball), banded like the logo on every office tower of the decade.
  const SUN = [['#fff6b0', '#ff4f3c', '#e2563e', '255,200,110'], ['#e6e0ff', '#6a4ab0', '#3a2a7e', '150,140,255'], ['#fffbe0', '#ffb060', '#ff8a5a', '255,230,170']][hour % 3];
  q.save(); q.beginPath(); q.rect(0, 380, PW, 220); q.clip(); { const halo = q.createRadialGradient(MID, 600, 60, MID, 600, 210); halo.addColorStop(0, `rgba(${SUN[3]},.5)`); halo.addColorStop(1, `rgba(${SUN[3]},0)`); disc(halo, MID, 600, 210); }
  const sun = q.createLinearGradient(0, 500, 0, 600); sun.addColorStop(0, SUN[0]); sun.addColorStop(1, SUN[1]); disc(sun, MID, 600, 98); for (let k = 0; k < 7; k++) box(SUN[2], 80, 538 + k * 10, 210, 1.5 + k * .9); q.restore();
  // Long clouds across the horizon, dark on top and lit from underneath by the sun.
  for (let i = 0; i < 9; i++) { const x = 40 + rnd() * 320, y = 452 + i * 11 + rnd() * 5, w = 26 + rnd() * 44; q.fillStyle = hour % 3 === 2 ? 'rgba(255,255,255,.4)' : 'rgba(30,16,70,.5)'; q.beginPath(); q.ellipse(x, y, w, 3.2, 0, 0, 7); q.fill(); q.fillStyle = `rgba(${SUN[3]},.55)`; q.beginPath(); q.ellipse(x + 3, y + 2, w * .82, 1.1, 0, 0, 7); q.fill(); }
  // Office towers of the boom years either side of the sun. A far row, faded by the haze, then a near row drawn as solid blocks:
  // a shaded front, a darker side wall, lit windows, and a warm edge on the side that faces the sun.
  for (let i = 0; i < 22; i++) { const x = 16 + i * 17 + rnd() * 5, h = 30 + rnd() * 70, w = 11 + rnd() * 6; if (Math.abs(x + w / 2 - MID) < 66) continue; box(hour % 3 === 2 ? 'rgba(110,100,170,.55)' : 'rgba(46,30,96,.62)', x, 600 - h, w, h); for (let r = 0; r < h / 6 - 1; r++) if (rnd() < .5) box(`rgba(${SUN[3]},.35)`, x + 2 + (r % 2) * 4, 603 - h + r * 6, 2, 2.4); }
  for (let i = 0; i < 12; i++) { const left = i < 6, x = left ? 44 + i * 13.5 : 250 + (i - 6) * 13.5, h = 46 + (i * 53) % 84, y = 600 - h, w = 9;
    poly('#04061a', x + w, y, x + w + 3.5, y + 3, x + w + 3.5, 600, x + w, 600);
    const face = q.createLinearGradient(0, y, 0, 600); face.addColorStop(0, '#26308a'); face.addColorStop(.5, '#121a52'); face.addColorStop(1, '#070a24'); box(face, x, y, w, h); box('#5a6ad0', x, y, w, 1); poly('#1a2264', x, y, x + w, y, x + w + 3.5, y + 3, x + 3.5, y + 3);
    box(`rgba(${SUN[3]},.6)`, left ? x + w - 1 : x, y + 1, 1, h - 1);
    for (let r = 0; r < h / 7 - 1; r++) for (let k = 0; k < 2; k++) if ((i + r * 3 + k) % 4) { const wx = x + 1.6 + k * 3.9, wy = y + 5 + r * 7, warm = (i + r) % 5; if (rnd() < .22) disc(warm ? 'rgba(255,226,122,.16)' : 'rgba(159,224,255,.16)', wx + 1.2, wy + 1.6, 4.5); box(warm ? '#ffe27a' : '#9fe0ff', wx, wy, 2.4, 3.2); box('rgba(255,255,255,.7)', wx, wy, 2.4, .8); }
    if (i % 3 === 0) { box('#0b1030', x + 4, y - 12, 1.3, 12); disc('rgba(255,74,61,.3)', x + 4.6, y - 12, 4.5); disc('#ff4a3d', x + 4.6, y - 12, 1.6); } }
  { const haze = q.createLinearGradient(0, 540, 0, 600); haze.addColorStop(0, `rgba(${SUN[3]},0)`); haze.addColorStop(1, `rgba(${SUN[3]},.3)`); box(haze, 0, 540, PW, 60); }
  // Printed beams fanning out from the flippers to each shot, so you can see what there is to aim at.
  for (const [x, y, col] of SHOTS) { const g2 = q.createLinearGradient(MID, 712, x, y); g2.addColorStop(0, 'rgba(255,255,255,0)'); g2.addColorStop(.45, col + '30'); g2.addColorStop(1, col + '77'); poly(g2, MID - 3, 712, MID + 3, 712, x + 15, y + 6, x - 15, y + 6); }
  // A dark printed panel behind the lamps in the middle of the table, edged in gold, so they read against the city and the sun.
  { const panel = () => { q.beginPath(); q.roundRect(110, 474, 150, 90, 9); q.roundRect(MID - 16, 416, 32, 70, 9); };
    q.save(); q.lineJoin = 'round'; panel(); q.strokeStyle = 'rgba(255,226,122,.75)'; q.lineWidth = 3.4; q.stroke(); q.strokeStyle = '#05060c'; q.lineWidth = 1.6; q.stroke(); const pane = q.createLinearGradient(0, 416, 0, 564); pane.addColorStop(0, 'rgba(26,22,74,.93)'); pane.addColorStop(1, 'rgba(8,10,34,.93)'); q.fillStyle = pane; panel(); q.fill(); q.restore(); }
  // The lawn: lit in the middle and dark at the edges, mown in stripes, flecked with blades of grass, with a paved drive up to the house.
  { const pool = q.createRadialGradient(MID, 640, 20, MID, 690, 230); pool.addColorStop(0, 'rgba(190,255,150,.3)'); pool.addColorStop(.5, 'rgba(120,220,110,.08)'); pool.addColorStop(1, 'rgba(0,10,0,.45)'); box(pool, 0, 600, PW, 200); }
  for (let i = 0; i < 28; i++) poly(i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.09)', i * 30 - 200, 800, i * 30 - 170, 800, i * 30 + 30, 600, i * 30, 600);
  for (let i = 0; i < 2600; i++) { const x = 14 + rnd() * 372, y = 602 + rnd() * 196; box(rnd() < .5 ? 'rgba(200,255,160,.16)' : 'rgba(0,30,10,.2)', x, y, .9, 2 + rnd() * 1.6); }
  { const horizon = q.createLinearGradient(0, 600, 0, 612); horizon.addColorStop(0, 'rgba(0,0,0,.45)'); horizon.addColorStop(1, 'rgba(0,0,0,0)'); box(horizon, 0, 600, PW, 12); }
  poly('rgba(0,0,0,.3)', MID - 8, 652, MID + 12, 652, MID + 40, 760, MID - 32, 760);
  { const drive = q.createLinearGradient(MID - 30, 0, MID + 30, 0); drive.addColorStop(0, '#7d8190'); drive.addColorStop(.45, '#c2c6d2'); drive.addColorStop(1, '#8a8e9c'); poly('#5d6170', MID - 9, 652, MID + 9, 652, MID + 34, 760, MID - 34, 760); poly(drive, MID - 7, 652, MID + 7, 652, MID + 31, 760, MID - 31, 760);
    for (let y = 664; y < 760; y += 12) { const h = (y - 652) / 108, w = 7 + 24 * h; box('rgba(40,44,60,.45)', MID - w, y, 2 * w, .9); box('rgba(40,44,60,.4)', MID + ((y / 12 | 0) % 2 ? w * .35 : -w * .35), y, .9, 12); } }
  // The dream house (in two halves after a divorce) behind its white picket fence.
  const home = () => { poly('rgba(0,0,0,.32)', 150, 652, 248, 652, 262, 664, 164, 664); box('#f3ead2', 150, 612, 70, 40); { const lit = q.createLinearGradient(0, 612, 0, 652); lit.addColorStop(0, 'rgba(255,255,255,.35)'); lit.addColorStop(1, 'rgba(120,90,60,.3)'); box(lit, 150, 612, 70, 40); for (let y = 617; y < 652; y += 5) box('rgba(90,70,40,.14)', 150, y, 70, .7); } const wall = q.createLinearGradient(150, 0, 220, 0); wall.addColorStop(0, 'rgba(0,0,0,0)'); wall.addColorStop(1, 'rgba(0,0,40,.32)'); box(wall, 150, 612, 70, 40);
    { const roof = q.createLinearGradient(141, 584, 229, 614); roof.addColorStop(0, '#e0564a'); roof.addColorStop(.55, '#b5372c'); roof.addColorStop(1, '#6a1812'); poly(roof, 141, 614, MID, 584, 229, 614); q.save(); q.beginPath(); q.moveTo(141, 614); q.lineTo(MID, 584); q.lineTo(229, 614); q.clip(); for (let y = 588; y < 614; y += 4) { box('rgba(40,0,0,.3)', 141, y, 88, .8); for (let x = 141 + (y % 8 ? 3 : 0); x < 229; x += 6) box('rgba(40,0,0,.22)', x, y, .7, 4); } q.restore(); box('rgba(255,255,255,.5)', 141, 613.4, 88, .9); box('rgba(0,0,0,.3)', 150, 614.3, 70, 3.5); } box('#8a2a22', 203, 588, 8, 18); { const door = q.createLinearGradient(179, 0, 192, 0); door.addColorStop(0, '#7a4520'); door.addColorStop(1, '#3e200c'); box('#2a1608', 178, 629, 15, 23); box(door, 179, 630, 13, 22); box('rgba(0,0,0,.25)', 181, 633, 9, 7); box('rgba(0,0,0,.25)', 181, 642, 9, 8); } disc('#e6c65a', 189, 642, 1.2);
    for (const x of [157, 200]) { disc('rgba(255,225,130,.22)', x + 6.5, 627.5, 15); box('#4a3a1c', x - 1, 620, 15, 15); { const pane = q.createLinearGradient(0, 621, 0, 634); pane.addColorStop(0, '#fff6c8'); pane.addColorStop(1, '#ffc95a'); box(pane, x, 621, 13, 13); } box('#7d6a3c', x + 5.5, 621, 1.5, 13); box('#7d6a3c', x, 626.5, 13, 1.5); }
    if (tier >= 1) { box('#e9dfc4', 221, 626, 24, 26); poly('#7d211b', 219, 627, 233, 617, 247, 627); box('#8d97ad', 224, 634, 18, 18); for (let y = 637; y < 652; y += 4) box('#6a7288', 224, y, 18, 1); }   // manager: a garage
    if (tier >= 2) { box('#f3ead2', 163, 590, 44, 16); poly('#b5372c', 157, 592, MID, 571, 213, 592); for (const x of [169, 192]) box('#ffe9a0', x, 594, 9, 8); }   // vice president: a second storey
    if (tier >= 3) for (const x of [152, 164, 204, 216]) { box('#fff', x, 612, 3, 40); box('#c9ced9', x + 2, 612, 1, 40); }   // CEO: columns, it is a mansion now
    if (tier >= 4) { box('#3b4152', 174, 568, 22, 2.5); box('#8d97ad', 184, 561, 2, 7); box('#e0483e', 171, 559, 28, 2); box('#1a1a1a', 180, 563, 10, 5); }   // chairman: a helicopter on the roof
    if (tier >= 5) { box('#fff', 130, 596, 1.5, 52); poly('#e0483e', 131.5, 596, 144, 600, 131.5, 604); }   // golf partner: a pin on the front lawn
    for (let x = 124; x < 248; x += 9) { poly('#fff', x, 660, x, 648, x + 2.5, 645, x + 5, 648, x + 5, 660); box('#b9c0d0', x + 3.5, 648, 1.5, 12); } box('#fff', 124, 652, 122, 2); box('#b9c0d0', 124, 653.6, 122, .7); box('rgba(0,0,0,.28)', 126, 660, 124, 2.5); };
  if (!split) home(); else for (const d of [-1, 1]) { q.save(); q.translate(MID + d * 9, 660); q.rotate(d * .09); q.translate(-MID, -660); q.beginPath(); for (let k = 0; k <= 8; k++) q.lineTo(MID + (k % 2 ? 5 : -5), 578 + k * 11); q.lineTo(MID + d * 80, 666); q.lineTo(MID + d * 80, 578); q.clip(); home(); q.restore(); }
  // The floors of the lanes at the back of the table: a red carpet to the corner office, the ramps, the intern's cubicle.
  const laneFloor = (x1, x2, col, col2) => { const g2 = q.createLinearGradient(0, 352, 0, 446); g2.addColorStop(0, col2); g2.addColorStop(1, col); poly(g2, x1, 350, x2, 350, x2 + (x2 < MID ? 3 : -3), 446, x1 + (x1 < MID ? 5 : -5), 446);
    const a = Math.min(x1, x2), b = Math.max(x1, x2), under = q.createLinearGradient(0, 350, 0, 392); under.addColorStop(0, 'rgba(0,0,0,.6)'); under.addColorStop(1, 'rgba(0,0,0,0)'); box(under, a, 350, b - a, 42);
    for (const [x, d] of [[a, 1], [b, -1]]) { const side = q.createLinearGradient(x, 0, x + d * 8, 0); side.addColorStop(0, 'rgba(0,0,0,.42)'); side.addColorStop(1, 'rgba(0,0,0,0)'); box(side, Math.min(x, x + d * 8), 350, 8, 96); }
    box('rgba(255,255,255,.1)', a + (b - a) * .3, 372, (b - a) * .12, 74); };
  laneFloor(45, 80, '#b3201b', '#5e0d0a'); laneFloor(81, 113, '#2f5fb8', '#9fd0ff'); laneFloor(flip(81), flip(113), '#c99a3c', '#fff3b0'); laneFloor(flip(45), flip(80), '#5b6070', '#2a2f3f');
  for (const x of [98, flip(98)]) for (let y = 392; y < 440; y += 14) poly('rgba(255,255,255,.75)', x, y, x + 9, y + 9, x + 5, y + 9, x, y + 4, x - 5, y + 9, x - 9, y + 9);
  for (let y = 380; y < 440; y += 12) { box('rgba(0,0,0,.25)', 292, y, 30, 1); } box('rgba(0,0,0,.25)', 307, 372, 1, 68);
  box('#e6c65a', 47, 372, 2, 70); box('#e6c65a', 77, 372, 2, 70);
  // The orbit lanes up each side and over the top: a dashed road.
  for (const x of [29, 341]) for (let y = 216; y < 436; y += 22) { box('rgba(5,6,12,.45)', x - 13, y, 26, 22); box('rgba(255,255,255,.5)', x - 1, y + 4, 2, 12); }
  q.lineWidth = 26; q.strokeStyle = 'rgba(5,6,12,.4)'; q.beginPath(); q.arc(200, 200, 171, Math.PI, 2 * Math.PI); q.stroke(); q.setLineDash([12, 10]); q.lineWidth = 2; q.strokeStyle = 'rgba(255,255,255,.5)'; q.beginPath(); q.arc(200, 200, 171, Math.PI, 2 * Math.PI); q.stroke(); q.setLineDash([]);
  // The top lanes, the outlanes (hazard stripes) and the inlanes.
  for (const [x] of LANES) { box('rgba(255,226,122,.2)', x - 16, 76, 32, 38); }
  for (const x of [29, 341]) { q.save(); q.beginPath(); q.rect(x - 14, 628, 28, 130); q.clip(); for (let y = 600; y < 780; y += 16) poly(y % 32 ? '#b3201b' : '#1a0806', x - 16, y, x + 16, y - 16, x + 16, y - 8, x - 16, y + 8); q.restore(); }
  for (const x of [57, 313]) box('rgba(255,226,122,.22)', x - 12, 630, 24, 50);
  // The launch lane: brushed steel with chevrons.
  const lane = q.createLinearGradient(356, 0, 386, 0); lane.addColorStop(0, '#0b0f1f'); lane.addColorStop(.5, '#39446e'); lane.addColorStop(1, '#0b0f1f'); box(lane, 357, 200, 29, 600);
  for (let y = 250; y < 760; y += 30) poly('rgba(255,226,122,.3)', 371, y, 379, y + 11, 363, y + 11);
  // Lettering: only what is big enough to read from the flippers. The lanes are named by the signs standing over them.
  ink(q, 'ROLODEX', 29, 346, 12, '#fff', '#05060c', -Math.PI / 2); ink(q, 'LONG LUNCH', 341, 330, 12, '#fff', '#05060c', Math.PI / 2);
  ink(q, 'DIVORCE', 29, 690, 14, '#fff', '#3a0a06', -Math.PI / 2); ink(q, 'ALIMONY', 341, 692, 14, '#fff', '#3a0a06', Math.PI / 2);
  { const gold = q.createLinearGradient(0, -8, 0, 8); for (const [at, col] of [[0, '#fff'], [.42, '#ffe27a'], [.5, '#ff9d3c'], [.56, '#a8541a'], [1, '#ffe27a']]) gold.addColorStop(at, col);   // the chrome every logo had
    q.save(); q.translate(MID, 674); q.transform(1, 0, -.14, 1, 0, 0); ink(q, 'FIRM HANDSHAKE', 0, 0, 15, gold, '#3a1a5e'); q.restore(); }
  ink(q, 'HANDSHAKE', 371, 560, 13, 'rgba(255,255,255,.7)', '#05060c', -Math.PI / 2);
  // Dollar signs in the grass, because of course: the same on both sides of the table.
  for (const [dx, y] of [[62, 712], [112, 728], [84, 756], [136, 772], [40, 782]]) for (const x of [MID - dx, MID + dx]) ink(q, '$', x, y, 10, 'rgba(255,255,255,.13)', 'rgba(0,0,0,0)');
  // Contact shadows: every wall and post darkens the floor beside it a little, soft and wide, then tighter. This is most of what
  // makes the table look lit and solid; the hard shadow each rail casts is drawn live.
  q.save(); q.lineCap = 'round'; for (const [w, a] of [[20, .05], [12, .07], [6, .1]]) { q.strokeStyle = `rgba(0,0,10,${a})`; q.lineWidth = w; q.beginPath(); for (const v of WALLS) { q.moveTo(v[0] + 1.5, v[1] + 2.5); q.lineTo(v[2] + 1.5, v[3] + 2.5); } q.moveTo(14, 202); q.arc(200, 202, 186, Math.PI, 2 * Math.PI); q.stroke(); } q.restore();
  for (const [x, y] of POSTS) { const sh = q.createRadialGradient(x + 1.5, y + 2.5, 2, x + 1.5, y + 2.5, 11); sh.addColorStop(0, 'rgba(0,0,10,.32)'); sh.addColorStop(1, 'rgba(0,0,10,0)'); disc(sh, x + 1.5, y + 2.5, 11); }
  // A fine grain over everything, so no area is perfectly flat colour.
  for (let i = 0; i < 7000; i++) box(i % 2 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)', rnd() * PW, rnd() * PH, 1.1, 1.1);
}
/** Paints the flat playfield, then redraws it row by row into the tilted view at `k` screen dots per unit. */
function bake(split, tier, hour, k) {
  const FS = 2.5, sheet = document.createElement('canvas'); sheet.width = PW * FS; sheet.height = PH * FS;
  const q = sheet.getContext('2d'); q.scale(FS, FS); art(q, split, tier, hour);
  const out = document.createElement('canvas'); out.width = Math.round(VW * k); out.height = Math.round(VH * k); const o = out.getContext('2d');
  for (let Y = 0; Y < NEAR * k; Y++) {
    const v = (NEAR - Y / k) / DEPTH, u = v / (1 - TILT * v), z = 1 + TILT * u, row = (1 - u) * PH; if (row < 0) continue;
    o.drawImage(sheet, 0, row * FS, PW * FS, Math.max(1, FS * PH * z * z / DEPTH / k), (200 - 200 / z) * k, Y, PW / z * k, 1);
  }
  return out;
}

// Every lamp set into the playfield: where, what shape, what colour, its label, and a rule for when it is lit.
// A rule gets the game and the time in milliseconds and answers how bright (0 to 1), or [how bright, colour].
const LAMPS = (() => {
  const L = [], add = (x, y, shape, size, col, on, txt = '', rot = 0) => L.push({ x, y, shape, size, col, on, txt, rot }), bl = (T, p) => T % p < p / 2 ? 1 : 0;
  LANES.forEach((l, i) => add(l[0], LANE_Y, 'o', 10, '#ffe27a', (g, T) => g.lanes[i] ? 1 : g.skill === i && g.balls.some(b => !b.in || b.fresh) ? bl(T, 200) : 0, l[1]));
  TITLES.forEach((_, i) => add(MID, 562 - i * 26, 'o', 10.5, '#7dffb0', (g, T) => i < g.tier ? 1 : i === g.tier ? .55 + .45 * Math.sin(T / 180) : 0, ['AST', 'MGR', 'VP', 'CEO', 'CHR', 'GLF'][i]));
  JOBS.forEach((_, i) => add(i < 3 ? 136 : 234, 548 - (i % 3) * 30, 'r', 12, '#ffd24a', (g, T) => g.done[i] ? 1 : g.job?.i === i ? bl(T, 160) : !g.job && !g.wizard && g.pick === i ? bl(T, 700) * .8 : 0, ['HOUSE', 'CLIMB', 'IPO', 'LUNCH', 'BLAME', 'ROLO'][i]));   // short names: anything longer is too small to read on the table
  for (let i = 2; i <= 6; i++) add(MID + (i - 4) * 19, 698, 'o', 6.5, '#ff7a5a', g => g.mult >= i ? 1 : 0, i + 'X');
  add(MID, 724, 'o', 10.5, '#ff4a3d', (g, T) => g.save > 0 ? bl(T, 240) : g.extra > 0 ? 1 : 0, 'SAVE');
  add(150, 640, 'r', 10.5, '#8df08d', g => g.prenup ? 1 : 0, 'PRENUP'); add(29, 650, 'o', 9, '#ffe27a', (g, T) => g.kick ? .7 + .3 * bl(T, 900) : 0, 'DAD');
  add(57, 664, 'o', 7, '#ffe27a', g => g.lit.in0 > 0 ? 1 : 0); add(313, 664, 'o', 7, '#ffe27a', g => g.lit.in1 > 0 ? 1 : 0); add(341, 650, 'o', 9, '#ff4a3d', g => g.lit.out1 > 0 ? 1 : 0, '!');
  for (let i = 0; i < 3; i++) add(54 + i * 12, 482, 'o', 5, '#8df08d', (g, T) => i < g.locks ? 1 : i === g.locks && g.lockLit ? bl(T, 220) : 0, '$');
  add(66, 498, 'r', 9.5, '#ff9d4d', (g, T) => g.extraLit ? bl(T, 260) : 0, 'EXTRA');
  add(66, 512, 'r', 9.5, '#7ad0ff', (g, T) => g.mystery ? bl(T, 300) : 0, 'PERK'); add(66, 526, 'r', 9.5, '#ff5a7a', (g, T) => g.crisisLit ? bl(T, 200) : g.crisis ? 1 : 0, 'CRISIS');
  for (const s of [0, 1]) add(s ? 270 : 100, 484, 'o', 6.5, '#fff', (g, T) => g.hot[s] > 0 ? bl(T, 200) : 0, '2X');
  DROPS.forEach((d, i) => add((d[0] + d[2]) / 2, d[1] + 17, 'o', 6.5, '#8df08d', g => g.drops[i] ? 1 : 0, 'RAISE'[i]));
  STANDS.forEach((s, i) => add(i < 2 ? 36 : 334, (s[2] + s[4]) / 2, 'o', 9.5, s[5], g => g.got[3 + i] ? 1 : g.lit['s' + i] > 0 ? 1 : 0, ['CAR', 'UNI', 'RING', 'BOAT'][i]));
  // The big arrows: one per shot, and its colour says why you want it right now.
  const J = (g, T, kind) => g.job && JOBS[g.job.i][3] === kind ? [bl(T, 300), '#ffffff'] : null, jp = (g, T, k) => g.boom?.lit[k] ? [bl(T, 150), '#ff4a3d'] : g.wizard ? [bl(T, 260), '#ffe27a'] : null, co = (g, T) => g.comboT > 0 ? [bl(T, 120), '#7ad0ff'] : 0;
  const rules = [
    (g, T) => jp(g, T, 0) || J(g, T, 'orbit') || J(g, T, 'spin') || co(g, T),
    (g, T) => g.wizardLit || g.boom?.sup ? [bl(T, 120), '#ffe27a'] : g.wizard ? [bl(T, 260), '#ffe27a'] : g.lockLit ? [bl(T, 220), '#8df08d'] : g.crisisLit ? [bl(T, 200), '#ff5a7a'] : g.mystery ? [bl(T, 300), '#7ad0ff'] : g.extraLit ? [bl(T, 260), '#ff9d4d'] : !g.job && g.done.some(d => !d) ? [.5 + .5 * Math.sin(T / 250), '#ffd24a'] : .25,
    (g, T) => jp(g, T, 1) || J(g, T, 'ramp0') || (g.hot[0] > 0 ? [1, '#fff'] : co(g, T)),
    (g, T) => g.room > 0 ? [bl(T, 110), '#ffe27a'] : g.door > 0 ? [bl(T, 260), '#ffffff'] : J(g, T, 'bump') || (g.drops.some(Boolean) ? .7 : 0),
    (g, T) => jp(g, T, 2) || J(g, T, 'ramp1') || (g.hot[1] > 0 ? [1, '#fff'] : co(g, T)),
    (g, T) => J(g, T, 'intern') || (g.lit.intern > 0 ? 1 : .25),
    (g, T) => jp(g, T, 3) || J(g, T, 'orbit') || co(g, T),
  ];
  SHOTS.forEach(([x, y, col], i) => add(x, y, 'a', i === 3 ? 1.15 : 1, col, rules[i], '', aim(x, y)));
  // Strings of small lights: up each orbit lane, around the sun, and a grip meter up the launch lane.
  for (const x of [29, 341]) for (let i = 0; i < 6; i++) add(x, 392 - i * 30, 'o', 3.2, '#7ad0ff', (g, T) => g.comboT > 0 || g.boom || g.wizard ? (Math.floor(T / 80) + i) % 6 === 0 : (Math.floor(T / 260) + i) % 6 === 0 ? .6 : 0);
  for (let i = 0; i < 9; i++) { const a = Math.PI * (1.08 + i * .105); add(MID + 112 * Math.cos(a), 600 + 112 * Math.sin(a), 'o', 3.4, '#ffe27a', (g, T) => g.wizardLit || g.wizard ? bl(T + i * 60, 240) : (Math.floor(T / 200) + i) % 9 < 2 ? .8 : 0); }
  for (let i = 0; i < 8; i++) add(371, 742 - i * 34, 'o', 4, i > 5 ? '#ff4a3d' : '#8df08d', g => g.hold && g.charge * 8 > i ? 1 : 0);
  [[MID, 214], [158, 238], [212, 238]].forEach(([x, y], i) => add(x, y, 'o', 5, '#fff', g => g.lit['b' + i] > 0 || g.lit['b' + (i + 1) % 3] > 0 ? 1 : 0));
  return L;
})();
// Posts with rubber rings, where walls end: [x, y, colour of the rubber].
const POSTS = [[132, 78], [168, 78], [132, 112], [168, 112], [50, 440], [86, 440], [114, 440], [34, 608], [44, 628], [70, 584, '#e0483e'], [116, 670, '#e0483e'], [70, 660, '#e0483e'], [112, 370], [98.2, 88.9]].flatMap(([x, y, col = '#f4f4f4']) => [[x, y, col], [flip(x), y, col]]);

let CAB = null;
/** Paints the cabinet's woodwork once and keeps it: walnut with grain, a sunburst behind each flasher dome, and a scatter of the
 *  triangles, squiggles and dots that were printed on everything in the 1990s. Only the parts outside the table are ever shown. */
function cabinet() {
  if (CAB) return CAB;
  const K = 3; CAB = document.createElement('canvas'); CAB.width = VW * K; CAB.height = VH * K; const q = CAB.getContext('2d'); q.scale(K, K);
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const wood = q.createLinearGradient(0, 0, VW, 0); for (const [at, col] of [[0, '#1c0d0c'], [.12, '#3a1d16'], [.5, '#2a1516'], [.88, '#3a1d16'], [1, '#1c0d0c']]) wood.addColorStop(at, col); q.fillStyle = wood; q.fillRect(0, 0, VW, VH);
  for (let i = 0; i < 520; i++) { const x = rnd() * VW, y = rnd() * VH, l = 30 + rnd() * 120; q.fillStyle = rnd() < .5 ? 'rgba(255,190,130,.05)' : 'rgba(0,0,0,.14)'; q.fillRect(x, y, .5 + rnd() * .9, l); }
  for (const x of [30, 370]) { q.save(); q.translate(x, 70); for (let k = 0; k < 16; k += 2) { q.fillStyle = 'rgba(255,226,122,.1)'; q.beginPath(); q.moveTo(0, 0); q.arc(0, 0, 120, k * Math.PI / 8, (k + 1) * Math.PI / 8); q.fill(); } q.restore(); }
  const COLS = ['#2ad4c8', '#f0609c', '#ffe27a', '#8a6cff']; q.lineJoin = q.lineCap = 'round';
  for (let i = 0; i < 46; i++) { const side = i % 2, x = side ? VW - 4 - rnd() * 62 : 4 + rnd() * 62, y = 96 + rnd() * 380, r = 3 + rnd() * 4, col = COLS[i % 4], kind = i % 5; q.save(); q.translate(x, y); q.rotate(rnd() * 6.3); q.globalAlpha = .62; q.fillStyle = q.strokeStyle = col; q.lineWidth = 1.4; q.beginPath();
    if (kind === 0) { q.moveTo(0, -r); q.lineTo(r, r); q.lineTo(-r, r); q.closePath(); q.stroke(); } else if (kind === 1) { q.arc(0, 0, r * .6, 0, 7); q.fill(); } else if (kind === 2) { for (let k = 0; k < 5; k++) q.lineTo(k * r * .7 - r * 1.4, k % 2 ? r * .6 : -r * .6); q.stroke(); } else if (kind === 3) { q.moveTo(-r, 0); q.lineTo(r, 0); q.moveTo(0, -r); q.lineTo(0, r); q.stroke(); } else { q.arc(0, 0, r, 0, 4); q.stroke(); }
    q.restore(); }
  for (const [x, r] of [[25, -1], [375, 1]]) { q.save(); q.translate(x, 160); q.rotate(r * Math.PI / 2 - r * .17); const gold = q.createLinearGradient(0, -8, 0, 8); gold.addColorStop(0, '#fff6c8'); gold.addColorStop(.5, '#ffb347'); gold.addColorStop(1, '#a8541a'); ink(q, '1996', 0, 0, 17, gold, '#05060c', 0, 'italic 900'); q.restore(); }
  return CAB;
}

const TRAILS = new WeakMap();                                       // where each ball was over the last few frames, for the streak behind a fast one
/** Paints one frame. `floor` is the baked playfield for the house as it stands; `fx` carries the light show, flash and shake. */
function paint(ctx, g, pops, time, floor, fx) {
  c = ctx; const T = time, blink = T % 280 < 140, dark = g.tilted || fx.show === 'off';
  /** A wall with height: a shadow on the floor, its face, and a lit top edge. */
  const rail = (x1, y1, x2, y2, tall, top = '#b4bdd2', face = '#4c546c', lit = '#ffffff', wide = 5.4) => {
    const a = see(x1, y1), b = see(x2, y2), A = see(x1, y1, tall), B = see(x2, y2, tall);
    c.lineCap = 'round'; c.strokeStyle = 'rgba(0,0,0,.38)'; c.lineWidth = (wide + 2) * a[2]; c.beginPath(); c.moveTo(a[0] + 3, a[1] + 2); c.lineTo(b[0] + 3, b[1] + 2); c.stroke();
    quad(face, [a, b, B, A]); { const y0 = Math.min(A[1], B[1]), y1 = Math.max(a[1], b[1]), sh = c.createLinearGradient(0, y0, 0, y1 + .01); sh.addColorStop(0, 'rgba(255,255,255,.1)'); sh.addColorStop(.3, 'rgba(255,255,255,.38)'); sh.addColorStop(.55, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.5)'); quad(sh, [a, b, B, A]); }
    c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 1; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
    // A dark outline under the top edge. Its ends are cut square so that, on a curve made of short rails, one piece's outline does not nick the next.
    c.lineCap = 'butt'; c.strokeStyle = '#05060c'; c.lineWidth = wide * a[2] + 1.8; c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke(); c.lineCap = 'round';
    c.strokeStyle = top; c.lineWidth = wide * a[2]; c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke(); c.strokeStyle = lit; c.lineWidth = Math.max(1, wide * a[2] * .28); c.beginPath(); c.moveTo(A[0], A[1] - wide * a[2] * .2); c.lineTo(B[0], B[1] - wide * a[2] * .2); c.stroke();
  };
  /** A post: a steel pin with a rubber ring round it and a screw on top. */
  const post = (x, y, col) => { const a = see(x, y), m = see(x, y, 7), t = see(x, y, 14), r = 4.2 * a[2];
    c.fillStyle = 'rgba(0,0,0,.4)'; c.beginPath(); c.ellipse(a[0] + 2, a[1] + 2, r * 1.3, r * .8, 0, 0, 7); c.fill(); c.fillStyle = '#6a7288'; c.fillRect(a[0] - r * .5, t[1], r, a[1] - t[1]);
    c.fillStyle = '#1a1a1a'; c.beginPath(); c.ellipse(m[0], m[1] + 1.5, r * 1.25, r * .8, 0, 0, 7); c.fill(); c.fillStyle = col; c.beginPath(); c.ellipse(m[0], m[1], r * 1.25, r * .8, 0, 0, 7); c.fill(); c.strokeStyle = '#05060c'; c.lineWidth = .8; c.stroke(); c.strokeStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.ellipse(m[0], m[1], r * .95, r * .55, 0, 3.4, 4.6); c.stroke();
    c.fillStyle = '#eef2fa'; c.beginPath(); c.ellipse(t[0], t[1], r * .8, r * .55, 0, 0, 7); c.fill(); c.fillStyle = '#59617a'; c.fillRect(t[0] - r * .5, t[1] - .4, r, .8); };
  /** A flat sheet of printed plastic held above the table on posts. */
  const plastic = (pts, up, fill, edge = 'rgba(255,255,255,.85)') => { const P = pts.map(([x, y]) => see(x, y, up)), S = pts.map(([x, y]) => see(x + 4, y + 5)); quad('rgba(0,0,0,.3)', S); if (fill[0] === '#') quad('#05060c', pts.map(([x, y]) => see(x, y, up - 3.5))); quad(fill, P);
    const xs = P.map(p => p[0]), ys = P.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), gloss = c.createLinearGradient(x0, y0, x1, y1); gloss.addColorStop(.3, 'rgba(255,255,255,0)'); gloss.addColorStop(.42, 'rgba(255,255,255,.3)'); gloss.addColorStop(.5, 'rgba(255,255,255,0)'); quad(gloss, P);
    c.strokeStyle = '#05060c'; c.lineWidth = 2.4; c.lineJoin = 'round'; c.beginPath(); for (const p of P) c.lineTo(p[0], p[1]); c.closePath(); c.stroke(); c.strokeStyle = edge; c.lineWidth = 1.1; c.stroke(); return P; };
  /** A little backlit sign standing up at the back of a lane. */
  const sign = (x1, x2, y, lo, hi, bg, fg, t, on) => { const a = see(x1, y, lo), b = see(x2, y, lo), A = see(x1, y, hi), B = see(x2, y, hi); for (const x of [x1 + 3, x2 - 3]) { const p = see(x, y), q = see(x, y, lo); c.strokeStyle = '#3b4152'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); }
    quad('#05060c', [[a[0] - 1.5, a[1] + 1.5], [b[0] + 1.5, b[1] + 1.5], [B[0] + 1.5, B[1] - 1.5], [A[0] - 1.5, A[1] - 1.5]]); quad(bg, [a, b, B, A]); if (on) glow((x1 + x2) / 2, y, 26, fg, .5, (lo + hi) / 2);
    ink(c, t, (a[0] + b[0]) / 2, (a[1] + A[1]) / 2 + .5, Math.min((a[1] - A[1]) * .7, (b[0] - a[0]) / t.length * 1.8), on ? '#fff' : fg, '#05060c'); };
  /** A steel ball: a shadow on the floor and a mirror-bright sphere above it. */
  const marble = (x, y, up) => { const [sx, sy, ss, sq] = see(x + 2.5 + up * .25, y + 3.5 + up * .3); c.fillStyle = `rgba(0,0,0,${up > 8 ? .3 : .5})`; c.beginPath(); c.ellipse(sx, sy, R * ss, R * sq * .85, 0, 0, 7); c.fill();
    const [X, Y, s] = see(x, y, up + R * .8), r = R * s * 1.06, d = c.createRadialGradient(X - r * .35, Y - r * .42, r * .05, X, Y, r); d.addColorStop(0, '#fff'); d.addColorStop(.3, '#dfe6f2'); d.addColorStop(.62, '#8791a8'); d.addColorStop(.86, '#2d3446'); d.addColorStop(1, '#6b7390'); c.fillStyle = d; c.beginPath(); c.arc(X, Y, r, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,170,90,.35)'; c.beginPath(); c.ellipse(X + r * .15, Y + r * .55, r * .55, r * .2, 0, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(X - r * .36, Y - r * .4, r * .16, 0, 7); c.fill(); };

  c.setTransform(fx.k, 0, 0, fx.k, fx.shake ? (Math.random() - .5) * 9 * fx.k : 0, fx.shake ? (Math.random() - .5) * 9 * fx.k : 0);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  // The room, then the printed playfield, then the cabinet around it (everything outside the arch and side walls).
  c.fillStyle = '#04040a'; c.fillRect(-10, -10, VW + 20, VH + 20);
  c.drawImage(floor, 0, 0, VW, VH);
  const wood = c.createLinearGradient(0, 0, VW, 0); wood.addColorStop(0, '#1c0d0c'); wood.addColorStop(.5, '#2a1516'); wood.addColorStop(1, '#1c0d0c');
  c.fillStyle = wood; c.beginPath(); c.rect(-10, -10, VW + 20, VH + 20); { const p = see(14, PH + 60); c.moveTo(p[0], p[1]); const l = see(14, 200); c.lineTo(l[0], l[1]); for (let i = 0; i <= 40; i++) { const a = Math.PI * (1 + i / 40), q = see(200 + 186 * Math.cos(a), 200 + 186 * Math.sin(a)); c.lineTo(q[0], q[1]); } const r = see(386, PH + 60); c.lineTo(r[0], r[1]); } c.closePath(); c.save(); c.clip('evenodd'); c.drawImage(cabinet(), 0, 0, VW, VH); c.restore();
  // The back board: a row of marquee bulbs over a painted skyline.
  { const a = see(14, 14, 0), b = see(386, 14, 0), top = 0, back = c.createLinearGradient(0, 0, 0, a[1]); back.addColorStop(0, '#1b0f3a'); back.addColorStop(1, '#5a2a6e'); c.fillStyle = back; c.fillRect(a[0] - 6, top, b[0] - a[0] + 12, a[1] + 8);
    for (let i = 0; i < 16; i++) { const x = a[0] + 2 + i * (b[0] - a[0] - 4) / 15, h = 8 + (i * 37) % 14; c.fillStyle = '#0a0d26'; c.fillRect(x - 6, a[1] + 6 - h, 12, h); c.fillStyle = (i + Math.floor(T / 400)) % 3 ? '#ffe27a' : '#3a3210'; c.fillRect(x - 3, a[1] + 9 - h, 2, 2); c.fillRect(x + 1, a[1] + 13 - h, 2, 2); }
    for (let i = 0; i < 22; i++) { const x = a[0] + i * (b[0] - a[0]) / 21, on = !dark && (i + Math.floor(T / 120)) % 3 === 0; c.fillStyle = on ? '#fff3b0' : '#6e4a2c'; c.beginPath(); c.arc(x, 4, 2.2, 0, 7); c.fill(); }
    { const cy = a[1] * .42, gold = c.createLinearGradient(0, -9, 0, 9); for (const [at, col] of [[0, '#fff'], [.42, '#ffe27a'], [.5, '#ff9d3c'], [.56, '#a8541a'], [1, '#ffe27a']]) gold.addColorStop(at, col); c.save(); c.translate(200, cy); c.transform(1, 0, -.16, 1, 0, 0); ink(c, 'FIRM HANDSHAKE', 0, 0, Math.min(19, a[1] * .5), gold, '#3a1a5e'); c.restore(); }
    // The mask redraws the arch's edge over the board.
    c.fillStyle = wood; c.beginPath(); for (let i = 0; i <= 40; i++) { const an = Math.PI * (1 + i / 40), q = see(200 + 190 * Math.cos(an), 200 + 190 * Math.sin(an)); c.lineTo(q[0], q[1]); } for (let i = 40; i >= 0; i--) { const an = Math.PI * (1 + i / 40), q = see(200 + 186 * Math.cos(an), 200 + 186 * Math.sin(an)); c.lineTo(q[0], q[1]); } c.fill(); }
  // Two flasher domes on the cabinet's top corners: they pop on every big moment.
  for (const x of [30, 370]) { const on = !dark && (fx.flash > 0 || (fx.show && T % 200 < 100)), d = c.createRadialGradient(x - 4, 66, 1, x, 70, 14); d.addColorStop(0, '#fff'); d.addColorStop(.4, on ? '#fff3b0' : '#b3201b'); d.addColorStop(1, on ? '#ff9d3c' : '#3a0a06'); c.fillStyle = '#05060c'; c.beginPath(); c.arc(x, 71, 15.5, 0, 7); c.fill(); c.fillStyle = '#8d97ad'; c.beginPath(); c.arc(x, 71, 14.5, 0, 7); c.fill(); c.fillStyle = d; c.beginPath(); c.arc(x, 70, 12, 0, 7); c.fill(); if (on) { c.save(); c.globalCompositeOperation = 'lighter'; const h = c.createRadialGradient(x, 70, 2, x, 70, 60); h.addColorStop(0, 'rgba(255,220,140,.7)'); h.addColorStop(1, 'rgba(255,220,140,0)'); c.fillStyle = h; c.fillRect(x - 60, 10, 120, 120); c.restore(); } }
  for (const [x, dir] of [[14, -1], [386, 1]]) { const a = see(x, 200, 16), b = see(x, PH + 60, 16); quad('#3a2416', [[a[0], a[1]], [b[0], b[1]], [b[0] + dir * 12, b[1]], [a[0] + dir * 8, a[1]]]); }

  // Warm light under the plastics (it goes out on a tilt), then every lamp in the playfield.
  if (!dark) for (const [x, y, r, col] of [[92, 630, 60, '#ffb347'], [278, 630, 60, '#ffb347'], [MID, 215, 110, '#7a5cff'], [62, 400, 46, '#ff5a3c'], [308, 400, 46, '#5aa0ff'], [MID, 100, 70, '#ffe27a']]) glow(x, y, r, col, .22);
  const attract = !g.started || g.over;
  for (const l of LAMPS) {
    let v = l.on(g, T), col = l.col; if (Array.isArray(v)) { col = v[1]; v = v[0]; } v = +v || 0;
    if (attract) v = Math.max(0, Math.sin(T / 320 - l.y / 55 + Math.abs(l.x - MID) / 70)) > .55 ? 1 : 0;
    if (fx.show === 'flash') v = T % 160 < 80 ? 1 : 0; else if (fx.show === 'sweep') v = Math.max(v, Math.abs((l.y / PH) - (1 - fx.showT / 1.4)) < .12 ? 1 : 0); else if (fx.show === 'chase') v = Math.max(v, (Math.floor(T / 70) + Math.round(l.x / 20)) % 4 === 0 ? 1 : 0); if (dark) v = 0;
    flat(l.x, l.y, () => {
      c.rotate(l.rot); c.beginPath();
      if (l.shape === 'o') c.arc(0, 0, l.size, 0, 7); else if (l.shape === 'r') c.roundRect(-l.size * 1.5, -l.size * .62, l.size * 3, l.size * 1.24, 2); else for (const [px, py] of [[0, -15], [11, 2], [4.5, 2], [4.5, 13], [-4.5, 13], [-4.5, 2], [-11, 2]]) c.lineTo(px * l.size, py * l.size);
      c.closePath(); const dot = l.size < 4.5;                              // the little string lights have no dark socket: unlit, they all but vanish
      if (!dot) { c.fillStyle = '#14172a'; c.fill(); } c.globalAlpha = dot ? .12 + .88 * v : .32 + .68 * v; c.fillStyle = col; c.fill(); c.globalAlpha = 1; if (!dot) { c.lineWidth = 1.3; c.strokeStyle = '#05060c'; c.stroke(); }
      if (!dot && l.shape !== 'a') { c.strokeStyle = `rgba(255,255,255,${.22 + .3 * v})`; c.lineWidth = .8; c.beginPath();              // a glint on the top edge of the plastic insert
        if (l.shape === 'o') c.arc(0, 0, l.size * .78, 3.5, 5); else { c.moveTo(-l.size * 1.3, -l.size * .42); c.lineTo(l.size * 1.3, -l.size * .42); } c.stroke(); }
      if (v > .5 && l.shape !== 'a') { c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.arc(0, 0, l.size * .45, 0, 7); c.fill(); }
      if (l.txt) { c.rotate(-l.rot); fit(c, l.txt, l.size * (l.shape === 'r' ? 1.12 : 1.2), l.size * (l.shape === 'r' ? 2.6 : 1.62)); c.fillStyle = v > .5 ? '#1a1200' : 'rgba(255,255,255,.75)'; c.fillText(l.txt, 0, .5); }
    });
    if (v > .3) glow(l.x, l.y, (l.shape === 'a' ? 22 : l.size * 2.6) * (l.size < 4 ? 1.6 : 1), col, .55 * v);
  }
  // The corner office: a brass-ringed hole in the floor.
  flat(HOLE[0], HOLE[1], () => { for (const [r, f] of [[15, '#5e4315'], [14, '#e6c65a'], [12.5, '#c99a3c'], [10.5, '#000']]) { c.fillStyle = f; c.beginPath(); c.arc(0, r === 10.5 ? 1 : 0, r, 0, 7); c.fill(); } c.fillStyle = '#2a1c08'; c.beginPath(); c.arc(0, 5, 6, 0, 7); c.fill(); });
  // The starbursts under the three bumpers, which turn with them during a reorg.
  BUMPS.forEach((t, i) => flat(g.bp[i][0], g.bp[i][1], () => { c.rotate(g.rot); for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, b = a + Math.PI / 16; c.fillStyle = k % 2 ? 'rgba(255,255,255,.2)' : t[4] + '88'; c.beginPath(); c.moveTo(0, 0); c.lineTo(46 * Math.cos(a), 46 * Math.sin(a)); c.lineTo(46 * Math.cos(b), 46 * Math.sin(b)); c.fill(); } c.lineWidth = 2.5; c.strokeStyle = '#05060c'; c.beginPath(); c.arc(0, 0, 47, 0, 7); c.stroke(); c.strokeStyle = '#ffe27a'; c.lineWidth = 1.2; c.beginPath(); c.arc(0, 0, 44.5, 0, 7); c.stroke(); }));
  // The boardroom trapdoor: a steel plate until the doors give way, then a lit hole.
  flat(ROOM[0], ROOM[1], () => { const disc = (r, f, dy = 0) => { c.fillStyle = f; c.beginPath(); c.arc(0, dy, r, 0, 7); c.fill(); };
    if (g.room > 0) { disc(16, '#5e4315'); disc(15, '#ffe27a'); disc(13, '#c99a3c'); disc(11, '#000', 1); disc(6, '#3a2a08', 5); }
    else { disc(15, '#05060c'); disc(13.5, '#6a7288'); disc(12, '#8d97ad'); c.fillStyle = '#3b4152'; c.fillRect(-12, -.5, 24, 1); c.font = `900 16px ${F}`; c.fillStyle = '#3b4152'; c.fillText('$', 0, 1); } });
  if (g.room > 0 && !dark) glow(ROOM[0], ROOM[1], 50, '#ffe27a', .55 + .35 * Math.sin(T / 90));
  // The headhunter's magnet: rings closing in while it pulls, a faint ring while it is only waiting.
  if (!dark && (g.boom || g.wizard || g.crisis || g.mag > 0)) { const pull = magOn(g); flat(MAG[0], MAG[1], () => { c.save(); c.globalCompositeOperation = 'lighter'; c.lineWidth = 2;
    if (pull) for (let i = 0; i < 3; i++) { const r = 52 - (T / 9 + i * 17) % 52; c.strokeStyle = `rgba(122,208,255,${.75 * (1 - r / 52) + .1})`; c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); }
    else { c.setLineDash([4, 5]); c.strokeStyle = 'rgba(122,208,255,.35)'; c.beginPath(); c.arc(0, 0, 22, 0, 7); c.stroke(); c.setLineDash([]); } c.restore(); }); if (pull) glow(MAG[0], MAG[1], 40, '#7ad0ff', .6); }
  // The safety net's socket in the floor between the flippers.
  flat(NET[0], NET[1], () => { c.fillStyle = '#05060c'; c.beginPath(); c.arc(0, 0, 7, 0, 7); c.fill(); c.fillStyle = g.post > 0 ? '#ff4a3d' : '#3b4152'; c.beginPath(); c.arc(0, 0, 5, 0, 7); c.fill(); });
  // A streak behind any ball that is really moving, and behind all of them in a multiball.
  for (const b of g.balls) { let t = TRAILS.get(b); if (!t) TRAILS.set(b, t = []); t.push([b.x, b.y]); if (t.length > 6) t.shift(); if (b.ride < 0 && !dark && (g.balls.length > 1 || Math.hypot(b.vx, b.vy) > 800)) t.forEach(([x, y], i) => glow(x, y, 9, '#cfe0ff', .07 * i, 6)); }
  // The plunger: a spring and a rod that pulls back as the grip tightens.
  { const pull = g.hold ? g.charge * 16 : 0, [X, Y, s] = see(371, SHOOT[1] + 10 + pull, 6); c.strokeStyle = '#8d97ad'; c.lineWidth = 1.4; c.beginPath(); for (let i = 0; i < 9; i++) c.lineTo(X + (i % 2 ? 5 : -5) * s, Y + 4 + i * (60 - pull) / 9); c.stroke(); c.fillStyle = '#c9ced9'; c.fillRect(X - 2.5 * s, Y, 5 * s, 80); const d = c.createRadialGradient(X - 2, Y - 2, 1, X, Y, 7 * s); d.addColorStop(0, '#fff'); d.addColorStop(.5, '#b9c0d0'); d.addColorStop(1, '#3b4152'); c.fillStyle = d; c.beginPath(); c.ellipse(X, Y, 8 * s, 5 * s, 0, 0, 7); c.fill(); }

  // Everything that stands up, drawn from the back of the table to the front so nearer things cover farther ones.
  const things = [], put = (depth, draw) => things.push([depth, draw]);
  for (let i = 0; i < 40; i++) { const a = Math.PI * (1 + i / 40), b = Math.PI * (1 + (i + 1) / 40); put(200 + 186 * Math.sin(a), () => rail(200 + 186 * Math.cos(a), 200 + 186 * Math.sin(a), 200 + 186 * Math.cos(b), 200 + 186 * Math.sin(b), 16, '#aab3c8', '#3b4258', '#e8ecf4', 5)); }
  for (const w of WALLS) { const depth = Math.max(w[1], w[3]) - 2;
    if (w[5]) put(depth, () => { const hot = g.lit['sl' + (w[0] < MID ? 0 : 1)] > 0, k = hot ? 5 : 0, d = w[0] < MID ? 1 : -1; rail(w[0] + d * k, w[1], w[2] + d * k, w[3], 9, hot ? '#fff' : '#f4f4f4', '#9a9a9a', '#fff', 3.5); });
    else if (w[0] === w[2] && (w[0] === 14 || w[0] === 386 || w[0] === 356) && w[3] > 700) put(depth - 600, () => rail(w[0], w[1], w[2], w[3], 16, '#aab3c8', '#3b4258', '#e8ecf4', 5));
    else put(depth, () => rail(w[0], w[1], w[2], w[3], 12)); }
  if (g.balls.some(b => b.in)) put(250, () => rail(...GATE, 8, '#e6c65a', '#8a6a1c', '#fff3b0', 2.5));
  if (g.balls.some(b => b.fresh && !b.sup)) put(70, () => rail(...STOP, 8, '#e6c65a', '#8a6a1c', '#fff3b0', 2.5));
  for (const [x, y, col] of POSTS) put(y + 1, () => post(x, y, col));
  // Slingshots: printed plastic over the kicking rubber, with a flasher on top.
  // The dollar signs on the slingshots stand upright: slanted, both lean the same way and the pair looks lopsided.
  for (const m of [0, 1]) { const X = x => m ? flip(x) : x; put(678, () => { const hot = g.lit['sl' + m] > 0, P = plastic([[68, 582], [68, 662], [116, 679], [119, 670], [79, 577]].map(([x, y]) => [X(x), y]), 13, m ? '#1f4f9a' : '#a31c18'); quad(m ? '#5a94e0' : '#ff6a5a', [see(X(73), 592, 13), see(X(73), 655, 13), see(X(86), 640, 13)]); ink(c, '$', (P[0][0] + P[1][0] + P[2][0]) / 3 + (m ? -3 : 3), (P[0][1] + P[1][1] + P[2][1]) / 3, 15, '#ffe27a', '#05060c');
    { const cx = (P[0][0] + P[1][0] + P[2][0]) / 3, cy = (P[0][1] + P[1][1] + P[2][1]) / 3; for (const p of [P[0], P[1], P[2]]) { const x = p[0] + (cx - p[0]) * .22, y = p[1] + (cy - p[1]) * .22; c.fillStyle = '#05060c'; c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fill(); c.fillStyle = '#e8ecf4'; c.beginPath(); c.arc(x, y, 1.8, 0, 7); c.fill(); c.fillStyle = '#59617a'; c.fillRect(x - 1.6, y - .35, 3.2, .7); } }
    if (hot || (fx.flash > 0 && !dark)) glow(X(88), 640, 55, '#ffffff', .8, 13); }); }
  // Plastics over the lane guides and over the roofs at the back, and the signs that stand on them.
  for (const m of [0, 1]) { const X = x => m ? flip(x) : x; put(708, () => plastic([[41, 624], [47, 624], [47, 678], [124, 702], [124, 709], [41, 686]].map(([x, y]) => [X(x), y]), 13, m ? 'rgba(31,79,154,.85)' : 'rgba(163,28,24,.85)'));
    put(372, () => { plastic([[44, 322], [44, 346], [112, 370], [112, 350]].map(([x, y]) => [X(x), y]), 13, m ? 'rgba(201,154,60,.9)' : 'rgba(47,95,184,.9)'); });
    put(100, () => plastic([[98, 86], [132, 75], [132, 60], [106, 66]].map(([x, y]) => [X(x), y]), 13, 'rgba(255,210,74,.85)')); }
  put(360, () => { sign(46, 80, 352, 16, 34, '#5e0d0a', '#ffd24a', 'OFFICE', g.wizardLit || g.lockLit || g.extraLit || blink && !g.job && g.started); sign(81, 113, 362, 16, 34, '#12306e', '#9fd0ff', 'LADDER', g.hot[0] > 0); sign(flip(113), flip(81), 362, 16, 34, '#6e4a0c', '#fff3b0', 'IPO', g.hot[1] > 0 || g.lockLit); sign(flip(80), flip(46), 352, 16, 34, '#2a2f3f', '#f0a0c0', 'INTERN', g.lit.intern > 0); });
  // The boardroom doors, revealed when the RAISE targets drop: they rattle when knocked and swing back when they give way.
  if (g.door > 0 || g.room > 0) put(336, () => { const mx = (DOOR[0] + DOOR[2]) / 2, my = (DOOR[1] + DOOR[3]) / 2, j = g.lit.door > 0 ? Math.sin(T / 18) * 2.5 : 0, wood = ['#b0703c', '#6b2f1a', '#e6c65a', 3];
    if (g.room > 0) { rail(DOOR[0], DOOR[1], DOOR[0] + 5, DOOR[1] - 34, 24, ...wood); rail(DOOR[2], DOOR[3], DOOR[2] - 5, DOOR[3] - 34, 24, ...wood); return; }
    rail(DOOR[0] + j, DOOR[1], mx - .6 + j, my, 24, ...wood); rail(mx + .6 + j, my, DOOR[2] + j, DOOR[3], 24, ...wood);
    for (const dx of [-4, 4]) { const k = see(mx + dx + j, my, 11); c.fillStyle = '#e6c65a'; c.beginPath(); c.arc(k[0], k[1], 1.8, 0, 7); c.fill(); }
    const s = see(mx + j, my, 32); ink(c, g.door > 1 ? `KNOCK \u00d7${g.door}` : 'ONE MORE', s[0], s[1], 8, '#ffe27a'); });
  // The safety net itself: a red post that stands between the flippers, and blinks before it sinks again.
  if (g.post > 3 || g.post > 0 && T % 240 < 150) put(NET[1], () => { post(NET[0], NET[1], '#ff4a3d'); if (g.lit.net > 0 && !dark) glow(NET[0], NET[1], 40, '#ff4a3d', .9, 10); });
  // Locked stock options are real balls, sitting on the roof of the corner office until the boom lets them go.
  if (g.locks) put(373, () => { for (let i = 0; i < g.locks; i++) marble(58 + i * 15, 337 + i * 3, 13); });
  // The rolodex spinner in the mouth of the left orbit.
  put(SPIN[1], () => { const h = 9, co = Math.cos(g.spinA), a = see(17, SPIN[1], h + 8 * co), b = see(43, SPIN[1], h + 8 * co), A = see(17, SPIN[1], h - 8 * co), B = see(43, SPIN[1], h - 8 * co); for (const x of [16, 44]) { const p = see(x, SPIN[1]), q = see(x, SPIN[1], h + 2); c.strokeStyle = '#8d97ad'; c.lineWidth = 2; c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); } quad(co > 0 ? '#f3ead2' : '#b3201b', [a, b, B, A]); c.strokeStyle = '#05060c'; c.lineWidth = .8; c.beginPath(); for (const p of [a, b, B, A, a]) c.lineTo(p[0], p[1]); c.stroke(); if (Math.abs(co) > .5) { c.fillStyle = '#05060c'; c.fillRect(a[0] + 4, (a[1] + A[1]) / 2 - .5, b[0] - a[0] - 8, 1); } });
  // The intern: a captive ball in its own lane, with the target it gets knocked into.
  put(366, () => rail(294, 364, 322, 364, 12, '#f0609c', '#7a1c44', '#ffd0e0'));
  put(388, () => marble(308, 384 - 14 * Math.max(0, Math.sin(Math.max(0, g.lit.intern || 0) / .5 * Math.PI)), 0));
  // The side targets: coloured blocks set into the walls.
  STANDS.forEach((s, i) => put(s[4], () => { const d = i < 2 ? 3 : -3, on = g.lit['s' + i] > 0; rail(s[1] + d, s[2], s[3] + d, s[4], 13, on ? '#fff' : s[5], '#2a2f3f', '#fff', 4); }));
  // The RAISE targets: lettered tabs that drop into the table.
  DROPS.forEach((d, i) => put(d[1], () => { const up = g.drops[i] ? 15 : 1.5, a = see(d[0], d[1]), b = see(d[2], d[3]), A = see(d[0], d[1], up), B = see(d[2], d[3], up); quad('rgba(0,0,0,.4)', [[a[0] + 2, a[1] + 2], [b[0] + 2, b[1] + 2], [b[0], b[1]], [a[0], a[1]]]); const f = c.createLinearGradient(0, A[1], 0, a[1]); f.addColorStop(0, g.drops[i] ? '#fff7c8' : '#5e4d1c'); f.addColorStop(1, g.drops[i] ? '#d9a93c' : '#2a2208'); quad(f, [a, b, B, A]); c.strokeStyle = '#05060c'; c.lineWidth = .8; c.beginPath(); for (const p of [a, b, B, A, a]) c.lineTo(p[0], p[1]); c.stroke(); if (g.drops[i]) { c.font = `900 ${9 * a[2]}px ${F}`; c.fillStyle = '#7a1410'; c.fillText('RAISE'[i], (a[0] + b[0]) / 2, (a[1] + A[1]) / 2 + (b[1] - a[1]) / 2 + .5); } }));
  // Bumpers: a skirt on the floor, a chrome body, and a striped cap that flares when hit.
  BUMPS.forEach((t0, i) => { const t = [t0[0], g.bp[i][0], g.bp[i][1], t0[3], t0[4]]; put(t[2] + t[3], () => { const on = g.lit['b' + i] > 0 && !dark, tall = 24, r = t[3];
    const [sx, sy, s0] = see(t[1] + 6, t[2] + 7); c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.ellipse(sx, sy, r * s0 * 1.1, r * s0 * .75, 0, 0, 7); c.fill();
    flat(t[1], t[2], () => { c.fillStyle = '#05060c'; c.beginPath(); c.arc(0, 0, r + 2.2, 0, 7); c.fill(); c.fillStyle = '#e8ecf4'; c.beginPath(); c.arc(0, 0, r + 1, 0, 7); c.fill(); c.fillStyle = on ? '#fff' : t[4]; c.beginPath(); c.arc(0, 0, r - 2, 0, 7); c.fill(); if (!on) { c.fillStyle = 'rgba(5,6,12,.35)'; c.fill(); } });
    const b = see(t[1], t[2]), top = see(t[1], t[2], tall + (on ? -2 : 0)), rr = (r - 6) * b[2], body = c.createLinearGradient(b[0] - rr, 0, b[0] + rr, 0); body.addColorStop(0, '#fff'); body.addColorStop(.3, '#cfd6e4'); body.addColorStop(.7, '#6a7288'); body.addColorStop(1, '#2d3446');
    c.fillStyle = body; c.beginPath(); c.ellipse(b[0], b[1], rr, rr * .6, 0, 0, Math.PI); c.lineTo(top[0] - rr, top[1]); c.lineTo(top[0] + rr, top[1]); c.fill();
    const R2 = (r + 1) * top[2], sq = .62, cap = c.createRadialGradient(top[0] - R2 * .35, top[1] - R2 * .3, R2 * .06, top[0], top[1], R2); cap.addColorStop(0, '#fff'); cap.addColorStop(.35, on ? '#fff6c8' : t[4]); cap.addColorStop(1, on ? t[4] : '#1a0d1e');
    // The cap is a thick disc seen from above, so its rim shows under the face.
    const lip = 4.5 * top[2]; c.fillStyle = '#05060c'; c.beginPath(); c.ellipse(top[0], top[1] + lip, R2 + 1.3, (R2 + 1.3) * sq, 0, 0, 7); c.fill(); c.fillRect(top[0] - R2 - 1.3, top[1], 2 * R2 + 2.6, lip);
    for (const shade of [t[4], 'rgba(5,6,12,.4)']) { c.fillStyle = shade; c.beginPath(); c.ellipse(top[0], top[1] + lip - 1, R2, R2 * sq, 0, 0, 7); c.fill(); c.fillRect(top[0] - R2, top[1], 2 * R2, lip - 1); }
    c.fillStyle = '#05060c'; c.beginPath(); c.ellipse(top[0], top[1], R2 + 1.3, (R2 + 1.3) * sq, 0, 0, 7); c.fill();
    c.fillStyle = cap; c.beginPath(); c.ellipse(top[0], top[1], R2, R2 * sq, 0, 0, 7); c.fill();
    c.save(); c.translate(top[0], top[1]); c.scale(1, sq); for (let k = 0; k < 12; k++) { c.rotate(Math.PI / 6); c.fillStyle = 'rgba(255,255,255,.28)'; c.beginPath(); c.moveTo(R2 * .62, -R2 * .09); c.lineTo(R2 * .96, -R2 * .14); c.lineTo(R2 * .96, R2 * .14); c.lineTo(R2 * .62, R2 * .09); c.fill(); } c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 1.2; c.beginPath(); c.arc(0, 0, R2 * .58, 0, 7); c.stroke(); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.4; c.beginPath(); c.arc(0, 0, R2 * .84, 3.5, 4.5); c.stroke(); c.restore();
    // Its name is on a cream plate across the middle: dark letters on a pale plate read at any size, lit or not.
    { const bw = R2 * 1.02, bh = Math.max(5.2, R2 * .3), name = t[0].toUpperCase(); c.fillStyle = '#05060c'; c.beginPath(); c.roundRect(top[0] - bw - 1.3, top[1] - bh - 1.3, 2 * bw + 2.6, 2 * bh + 2.6, bh + 1.3); c.fill(); c.fillStyle = on ? '#ffffff' : '#fbf1d2'; c.beginPath(); c.roundRect(top[0] - bw, top[1] - bh, 2 * bw, 2 * bh, bh); c.fill();
      c.fillStyle = t[4]; c.fillRect(top[0] - bw + bh * .7, top[1] - bh + 1, 2 * bw - bh * 1.4, .9); c.fillRect(top[0] - bw + bh * .7, top[1] + bh - 1.9, 2 * bw - bh * 1.4, .9); fit(c, name, bh * 1.75, bw * 1.62); c.fillStyle = '#1a0d1e'; c.fillText(name, top[0], top[1] + .6); }
    if (on) glow(t[1], t[2], 70, t[4], .9, tall);
    if (g.got[i]) { c.fillStyle = '#0c3d1b'; c.beginPath(); c.arc(top[0] + R2 * .8, top[1] - R2 * .6, 5.5, 0, 7); c.fill(); c.fillStyle = '#35c25a'; c.beginPath(); c.arc(top[0] + R2 * .8, top[1] - R2 * .6, 4.3, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = `${wt()} 8px ${F}`; c.fillText('\u2713', top[0] + R2 * .8, top[1] - R2 * .6 + .5); } }); });
  for (const b of g.balls) if (b.ride < 0) put(b.y, () => marble(b.x, b.y, 0));
  // Flippers are two arms going in for a handshake: suit sleeve, shirt cuff with a gold link, hand.
  g.fl.forEach((f, i) => put(748, () => { const [px, py] = PIV[i], a = i ? Math.PI - f.a : f.a, x = Math.cos(a), y = Math.sin(a), seg = (col, p, q, w, up) => { const A = see(px + x * p, py + y * p, up), B = see(px + x * q, py + y * q, up); c.strokeStyle = col; c.lineWidth = w * A[2]; c.lineCap = 'round'; c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke(); };
    seg('rgba(0,0,0,.45)', 0, ARM, 16, -4); seg('#04050a', 0, ARM, 16.5, 4); seg(i ? '#27466b' : '#3a3a48', 0, 31, 13, 7); seg(i ? '#5f8fc4' : '#8a8a9e', 3, 29, 3, 11.5); seg(i ? '#1b3351' : '#22222c', 4, 30, 2.5, 3);
    seg('#fff', 34.5, 37.5, 13, 7); seg('#d9dde8', 35, 37, 3, 4); seg('rgba(0,0,0,.3)', 41.5, 42, 12, 7); seg(i ? '#8a573a' : '#f0c8a4', 43, ARM, 12.5, 7); seg(i ? '#c48a66' : '#fff0e0', 44, ARM - 1, 3.5, 11); seg(i ? '#5e3620' : '#c99a78', 45, ARM, 2, 3);
    const L = see(px + x * 36 + y * 4, py + y * 36 - x * 4, 13); c.fillStyle = '#e6c65a'; c.beginPath(); c.arc(L[0], L[1], 1.8, 0, 7); c.fill(); const P = see(px, py, 13); c.fillStyle = '#e8ecf4'; c.beginPath(); c.arc(P[0], P[1], 4, 0, 7); c.fill(); c.strokeStyle = '#05060c'; c.lineWidth = .8; c.stroke(); c.fillStyle = '#59617a'; c.fillRect(P[0] - 3, P[1] - .5, 6, 1); }));
  things.sort((a, b) => a[0] - b[0]); for (const t of things) t[1]();

  // The ramps pass over everything: clear plastic up from the table, then two steel wires back down to the inlane.
  RIDES.slice(0, 2).forEach((p, side) => {
    const pts = []; for (let d = 0; d <= p.total; d += 7) { const a = along(p, Math.min(d, p.total - .01)), b = along(p, Math.min(d + 1, p.total)) ?? a, dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1; pts.push([a[0], a[1], dx / n, dy / n, rise(p, d), d]); }
    // The clear plastic carries the ball up and all the way round the turn at the top; the wires take over only once the path is running
    // straight down the side of the table. Joined on the bend, the two never lined up.
    const L = pts.map(q => see(q[0] - q[3] * 10, q[1] + q[2] * 10, q[4])), Rr = pts.map(q => see(q[0] + q[3] * 10, q[1] - q[2] * 10, q[4])), cut = pts.findIndex(q => q[5] > 296), tint = side ? '255,200,90' : '120,190,255';
    c.strokeStyle = 'rgba(0,0,0,.22)'; c.lineWidth = 7; c.lineJoin = c.lineCap = 'round'; c.beginPath(); for (const q of pts) if (q[4] > 6) { const s = see(q[0] + 5, q[1] + 8); c.lineTo(s[0], s[1]); } c.stroke();
    pts.forEach((q, i) => { if (i % 7 === 4 && q[4] > 12) for (const k of [-10, 10]) { const a = see(q[0] - q[3] * k, q[1] + q[2] * k), b = see(q[0] - q[3] * k, q[1] + q[2] * k, q[4]); c.strokeStyle = '#3b4152'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); } });
    // The plastic part, with rungs: it is a ladder, after all.
    c.fillStyle = `rgba(${tint},.33)`; c.beginPath(); for (let i = 0; i <= cut; i++) c.lineTo(L[i][0], L[i][1]); for (let i = cut; i >= 0; i--) c.lineTo(Rr[i][0], Rr[i][1]); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.3; c.beginPath(); for (let i = 1; i <= cut; i += 2) { c.moveTo(L[i][0], L[i][1]); c.lineTo(Rr[i][0], Rr[i][1]); } c.stroke();
    for (const edge of [L, Rr]) { c.fillStyle = `rgba(${tint},.3)`; c.beginPath(); for (let i = 0; i <= cut; i++) c.lineTo(edge[i][0], edge[i][1]); for (let i = cut; i >= 0; i--) c.lineTo(edge[i][0], edge[i][1] - 7 * edge[i][2]); c.fill(); c.beginPath(); for (let i = 0; i <= cut; i++) c.lineTo(edge[i][0], edge[i][1] - 7 * edge[i][2]); c.strokeStyle = 'rgba(5,6,12,.55)'; c.lineWidth = 2.6; c.stroke(); c.strokeStyle = `rgba(${tint},1)`; c.lineWidth = 1.2; c.stroke(); c.strokeStyle = 'rgba(5,6,12,.4)'; c.lineWidth = .8; c.beginPath(); for (let i = 0; i <= cut; i++) c.lineTo(edge[i][0], edge[i][1]); c.stroke(); }
    // The wire part: two rails and a hoop every so often.
    c.strokeStyle = '#8d97ad'; c.lineWidth = 1; c.beginPath(); for (let i = cut; i < pts.length; i += 3) { c.moveTo(L[i][0], L[i][1]); c.quadraticCurveTo((L[i][0] + Rr[i][0]) / 2, (L[i][1] + Rr[i][1]) / 2 + 5, Rr[i][0], Rr[i][1]); } c.stroke();
    // Both rails are one continuous line: down one side, round a closed end where the ball drops out, and back up the other. They are
    // tinted like their ramp so they do not read as two more walls, and a steel bracket joins them to the plastic.
    const n = L.length - 1, tip = see(pts[n][0] + pts[n][2] * 9, pts[n][1] + pts[n][3] * 9, pts[n][4]);
    for (const [w, col] of [[3.8, '#04050a'], [2.3, side ? '#e6c65a' : '#7fb4f5'], [.8, side ? '#fff6c8' : '#e4f1ff']]) { c.strokeStyle = col; c.lineWidth = w; c.lineJoin = c.lineCap = 'round'; c.beginPath(); for (let i = cut; i <= n; i++) c.lineTo(L[i][0], L[i][1]); c.quadraticCurveTo(tip[0] * 2 - (L[n][0] + Rr[n][0]) / 2, tip[1] * 2 - (L[n][1] + Rr[n][1]) / 2, Rr[n][0], Rr[n][1]); for (let i = n; i >= cut; i--) c.lineTo(Rr[i][0], Rr[i][1]); c.stroke(); }
    for (const [w, col] of [[5, '#04050a'], [3.2, '#b4bdd2'], [1, '#fff']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(L[cut][0], L[cut][1]); c.lineTo(Rr[cut][0], Rr[cut][1]); c.stroke(); }
    for (const b of g.balls) if (b.ride === side) marble(b.x, b.y, rise(p, b.d));
  });
  for (const b of g.balls) if (b.ride === 2) marble(b.x, b.y, 0);

  // The room lights change colour with what is going on, and spotlights sweep the table in a multiball or while the boardroom is open.
  { const mood = g.room > 0 ? `rgba(255,214,90,${.1 + .06 * Math.sin(T / 110)})` : g.wizard ? `hsla(${T / 12 % 360},90%,60%,.12)` : g.crisis ? 'rgba(255,40,60,.13)' : g.boom ? `rgba(80,255,140,${T % 400 < 200 ? .12 : .05})` : g.pf > 1 ? 'rgba(90,150,255,.12)' : null;
    if (mood && !dark) { c.fillStyle = mood; c.fillRect(0, 0, VW, VH); }
    if (!dark && g.started && !g.over && (g.balls.length > 1 || g.room > 0)) { c.save(); c.globalCompositeOperation = 'lighter';
      for (const s of [-1, 1]) { const a = Math.PI / 2 + s * (.5 + .4 * Math.sin(T / 700 + s)), x0 = 200 + s * 170, bx = x0 + Math.cos(a) * 560, by = 70 + Math.sin(a) * 560, beam = c.createLinearGradient(x0, 70, bx, by); beam.addColorStop(0, 'rgba(255,240,180,.3)'); beam.addColorStop(1, 'rgba(255,240,180,0)'); c.fillStyle = beam; c.beginPath(); c.moveTo(x0, 70); c.lineTo(bx - 60, by); c.lineTo(bx + 60, by); c.fill(); }
      c.restore(); } }
  // Depth and glass: the far end of the table sits in a little shade, the corners fall away, and one streak of light lies across the glass.
  if (!dark) { const far = c.createLinearGradient(0, 0, 0, VH * .5); far.addColorStop(0, 'rgba(4,5,22,.34)'); far.addColorStop(1, 'rgba(4,5,22,0)'); c.fillStyle = far; c.fillRect(0, 0, VW, VH * .5);
    const vig = c.createRadialGradient(VW / 2, VH * .56, VH * .3, VW / 2, VH * .56, VH * .72); vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.42)'); c.fillStyle = vig; c.fillRect(0, 0, VW, VH);
    const sheen = c.createLinearGradient(0, 0, VW, VH * .5); sheen.addColorStop(.36, 'rgba(255,255,255,0)'); sheen.addColorStop(.44, 'rgba(255,255,255,.075)'); sheen.addColorStop(.5, 'rgba(255,255,255,.02)'); sheen.addColorStop(.56, 'rgba(255,255,255,.05)'); sheen.addColorStop(.6, 'rgba(255,255,255,0)'); c.fillStyle = sheen; c.fillRect(0, 0, VW, VH); }
  // The apron across the bottom: black steel with two printed cards, as on a real table.
  { const edge = [[14, 748], [118, 748], [158, 792], [212, 792], [252, 748], [356, 748]].map(([x, y]) => see(x, y, 8)), steel = c.createLinearGradient(0, edge[0][1], 0, VH); steel.addColorStop(0, '#2b2f45'); steel.addColorStop(.12, '#15172a'); steel.addColorStop(1, '#090a14');
    c.fillStyle = steel; c.beginPath(); for (const p of edge) c.lineTo(p[0], p[1]); c.lineTo(edge[5][0], VH + 12); c.lineTo(edge[0][0], VH + 12); c.fill(); c.strokeStyle = '#8d97ad'; c.lineWidth = 1.5; c.beginPath(); for (const p of edge) c.lineTo(p[0], p[1]); c.stroke();
    const card = (x, y, w, h, rot, title, lines) => { c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = '#05060c'; c.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4); c.fillStyle = '#f6efd8'; c.fillRect(-w / 2, -h / 2, w, h); c.fillStyle = '#a31c18'; c.fillRect(-w / 2, -h / 2, w, 11); c.fillStyle = '#fff'; c.font = `${wt()} 8.5px ${F}`; c.fillText(title, 0, -h / 2 + 6); c.fillStyle = '#1a1a1a'; c.font = `600 7px ${F2}`; lines.forEach((t, i) => c.fillText(t, 0, -h / 2 + 19 + i * 10)); c.restore(); };   // three lines each: any more and nobody can read them
    for (const [x, y] of [[edge[0][0] + 9, edge[0][1] + 7], [edge[5][0] - 9, edge[5][1] + 7]]) { c.fillStyle = '#05060c'; c.beginPath(); c.arc(x, y, 3.2, 0, 7); c.fill(); c.fillStyle = '#8d97ad'; c.beginPath(); c.arc(x, y, 2.4, 0, 7); c.fill(); c.fillStyle = '#3b4152'; c.fillRect(x - 2, y - .4, 4, .8); }   // screws
    card(76, 551, 114, 46, .05, 'HOW TO SUCCEED IN 1996', ['Shake a hand. Any hand.', 'RAISE x5, knock: boardroom.', 'Office: missions and perks.']);
    card(294, 551, 114, 46, -.05, 'FREE PLAY \u00b7 3 BALLS', ['Six missions: retire at 31.', 'Lost ball = divorce = half.', 'Do not shake the table.']);
    // The strip between the cards is a little sign: the table's name, or whatever clock is running.
    const strip = g.room > 0 && g.room <= 20 ? `BONUS ${usd(hurry(g))}` : g.pf > 1 ? `OVERTIME ${g.pf}X  ${Math.ceil(g.pfT)}s` : g.post > 0 ? `SAFETY NET ${Math.ceil(g.post)}s` : '';
    ink(c, strip && T % 500 < 380 ? strip : 'FIRM HANDSHAKE', MID + 2, 568, strip ? 9 : 10.5, strip ? '#fff' : '#ffe27a', '#05060c', 0, 'italic 900'); }

  // Pop-ups float up from whatever paid.
  for (const p of pops) { c.globalAlpha = Math.min(1, p.life * 2); const [X, Y] = see(p.x, p.y, 30); ink(c, p.text, Math.max(46, Math.min(354, X)), Y - (1 - p.life) * 30, 12, '#fff'); } c.globalAlpha = 1;
  // Court papers drop onto the table for a moment after a divorce.
  if (g.court > 0) { c.save(); c.translate(200, 250); c.rotate(-.05); c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(-118, -46, 248, 104); c.fillStyle = '#fdfaf0'; c.fillRect(-124, -52, 248, 104); c.fillStyle = '#b3201b'; c.fillRect(-124, -52, 248, 6); c.font = `${wt()} 28px ${F}`; c.fillText('Divorced', 0, -16); c.fillStyle = '#111'; c.font = `14px ${F}`; c.fillText('House, car, boat, half the severance', 0, 12); c.fillText('and one very nice lawyer', 0, 32); c.restore(); }
  if (attract && T % 1400 < 900) { c.font = `italic ${wt()} 22px ${F}`; ink(c, g.over ? 'GAME OVER' : 'FIRM HANDSHAKE', 200, 236, 24, '#ffe27a', '#3a1a5e', 0, 'italic 900'); ink(c, g.over ? 'Space or Handshake to play again' : 'Hold Space (or Handshake), then let go', 200, 262, 11, '#fff'); }
  if (fx.paused) { c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(0, 0, VW, VH); ink(c, 'PAUSED', 200, 250, 30, '#fff'); ink(c, 'P to carry on', 200, 280, 12, '#fff'); }
  // A flash across the whole table for the big moments, darkness for a tilt, and a sheen on the glass.
  if (fx.flash > 0 && !dark) { c.fillStyle = `rgba(255,255,255,${Math.min(.35, fx.flash)})`; c.fillRect(0, 0, VW, VH); }
  if (dark) { c.fillStyle = 'rgba(0,0,10,.45)'; c.fillRect(0, 0, VW, VH); }
  const glass = c.createLinearGradient(0, 0, VW, VH); glass.addColorStop(0, 'rgba(255,255,255,.08)'); glass.addColorStop(.25, 'rgba(255,255,255,0)'); glass.addColorStop(.6, 'rgba(255,255,255,0)'); glass.addColorStop(.62, 'rgba(255,255,255,.03)'); glass.addColorStop(.7, 'rgba(255,255,255,0)'); c.fillStyle = glass; c.fillRect(0, 0, VW, VH);
}

/** Paints the backglass: the lit picture in the head of the machine. `w` by `h` in screen dots. */
function backglass(q, w, h, g, T) {
  const k = Math.min(w / 320, h / 200); q.setTransform(1, 0, 0, 1, 0, 0); q.fillStyle = '#05060c'; q.fillRect(0, 0, w, h); q.setTransform(k, 0, 0, k, (w - 320 * k) / 2, (h - 200 * k) / 2);
  q.save(); q.beginPath(); q.rect(0, 0, 320, 200); q.clip();
  const sky = q.createLinearGradient(0, 0, 0, 200); for (const [at, col] of [[0, '#0a0d36'], [.45, '#5a2a86'], [.7, '#e2563e'], [.86, '#ffb347'], [.87, '#14301c'], [1, '#081a0e']]) sky.addColorStop(at, col); q.fillStyle = sky; q.fillRect(0, 0, 320, 200);
  for (let i = 0; i < 60; i++) { q.fillStyle = (i + Math.floor(T / 500)) % 9 ? 'rgba(255,255,255,.6)' : '#fff'; q.fillRect((i * 97) % 320, (i * 53) % 90, 1.2, 1.2); }
  const sun = q.createLinearGradient(0, 95, 0, 174); sun.addColorStop(0, '#fff6b0'); sun.addColorStop(1, '#ff4f3c'); q.fillStyle = sun; q.beginPath(); q.arc(160, 174, 70, Math.PI, 0); q.fill(); q.fillStyle = '#e2563e'; for (let i = 0; i < 6; i++) q.fillRect(88, 128 + i * 8, 144, 1.5 + i * .8);
  for (let i = 0; i < 14; i++) { const x = i < 7 ? 4 + i * 14 : 222 + (i - 7) * 14, bh = 34 + (i * 53) % 70; q.fillStyle = '#0b1030'; q.fillRect(x, 174 - bh, 13, bh); for (let r = 0; r < bh / 7 - 1; r++) for (let m = 0; m < 2; m++) if ((i + r * 3 + m + Math.floor(T / 1700)) % 4) { q.fillStyle = '#ffe27a'; q.fillRect(x + 3 + m * 5, 178 - bh + r * 7, 2.6, 3.2); } }
  // Two arms in suits, shaking on it.
  const bob = g.hold ? Math.sin(T / 40) * 2 : Math.sin(T / 600) * 1.2;
  for (const s of [0, 1]) { q.save(); q.translate(160, 142 + bob); q.scale(s ? -1 : 1, 1); q.fillStyle = '#05060c'; q.beginPath(); q.moveTo(-162, 2); q.lineTo(-40, -19); q.lineTo(-36, 15); q.lineTo(-162, 52); q.fill(); q.fillStyle = s ? '#27466b' : '#3a3a48'; q.beginPath(); q.moveTo(-162, 5); q.lineTo(-42, -16); q.lineTo(-38, 12); q.lineTo(-162, 49); q.fill(); q.strokeStyle = s ? '#5f8fc4' : '#8a8a9e'; q.lineWidth = .8; for (let i = 0; i < 4; i++) { q.beginPath(); q.moveTo(-162, 12 + i * 9); q.lineTo(-42, -11 + i * 6); q.stroke(); }
    q.fillStyle = '#05060c'; q.fillRect(-45, -19, 15, 35); q.fillStyle = '#fff'; q.fillRect(-43, -17, 11, 31); q.fillStyle = '#e6c65a'; q.beginPath(); q.arc(-37, 6, 2.2, 0, 7); q.fill(); q.restore(); }
  q.save(); q.translate(160, 142 + bob); q.lineWidth = 2; q.strokeStyle = '#05060c'; q.fillStyle = '#f0c8a4'; q.beginPath(); q.roundRect(-32, -15, 44, 27, 9); q.fill(); q.stroke(); q.fillStyle = '#c48a66'; q.beginPath(); q.roundRect(-10, -12, 42, 26, 9); q.fill(); q.stroke();
  q.fillStyle = '#f0c8a4'; for (let i = 0; i < 4; i++) { q.beginPath(); q.roundRect(8 + i * 5, -14 + i, 6, 13, 3); q.fill(); q.stroke(); } q.fillStyle = '#c48a66'; q.beginPath(); q.roundRect(-22, -21, 20, 10, 5); q.fill(); q.stroke(); q.restore();
  // The title, in the chrome every logo had.
  const chrome = q.createLinearGradient(0, 14, 0, 82); for (const [at, col] of [[0, '#fff'], [.3, '#ffe27a'], [.5, '#ff9d3c'], [.52, '#7a2a10'], [.7, '#ffd24a'], [1, '#fff6c8']]) chrome.addColorStop(at, col);
  q.textAlign = 'center'; q.textBaseline = 'middle'; q.lineJoin = 'round';
  for (const [t, y, size] of [['FIRM', 34, 44], ['HANDSHAKE', 76, 40]]) { q.save(); q.translate(160, y); q.transform(1, 0, -.18, 1, 0, 0); q.font = `italic ${wt()} ${size}px ${F}`; q.lineWidth = 9; q.strokeStyle = '#05060c'; q.strokeText(t, 2, 3); q.lineWidth = 5; q.strokeStyle = '#3a1a5e'; q.strokeText(t, 0, 0); q.fillStyle = chrome; q.fillText(t, 0, 0); q.lineWidth = .8; q.strokeStyle = '#fff'; q.strokeText(t, 0, 0); q.restore(); }
  ink(q, 'THE 1996 CAREER SIMULATOR', 160, 104, 9, '#fff', '#05060c');
  // What the machine wants you to know, in lights along the bottom.
  const tag = (t, x, on, col) => { q.fillStyle = '#05060c'; q.fillRect(x - 36, 183, 72, 14); q.fillStyle = on ? col : '#1d2138'; q.fillRect(x - 34, 185, 68, 10); fit(q, t, 9.5, 62); q.fillStyle = on ? '#05060c' : '#5a6288'; q.fillText(t, x, 190.5); };
  tag(g.over ? 'GAME OVER' : `BALL ${Math.min(3, g.ballNo)} OF 3`, 44, true, g.over ? '#ff4a3d' : '#8df08d'); tag('SHOOT AGAIN', 121, g.extra > 0 || g.save > 0, '#ffe27a'); tag('PRENUP', 199, g.prenup, '#8df08d'); tag('TILT', 276, g.tilted, '#ff4a3d');
  q.restore();
  // Marquee bulbs chasing round the edge.
  for (let i = 0; i < 44; i++) { const p = i / 44 * 1040, x = p < 320 ? p : p < 520 ? 320 : p < 840 ? 840 - p : 0, y = p < 320 ? 0 : p < 520 ? p - 320 : p < 840 ? 200 : 1040 - p, on = (i + Math.floor(T / 140)) % 3 === 0; q.fillStyle = on ? '#fff3b0' : '#6e4a2c'; q.beginPath(); q.arc(Math.max(3, Math.min(317, x)), Math.max(3, Math.min(197, y)), 2.4, 0, 7); q.fill(); }
}

// ---------- 7. THE PAGE ----------
const CSS = `
.pin{display:grid;grid-template-columns:minmax(0,1fr) clamp(214px,34%,350px);grid-template-rows:minmax(0,1fr) auto;gap:6px 8px;height:100%;min-height:0;box-sizing:border-box;padding:8px;font:14px/1.35 Helvetica,Arial,"Liberation Sans",sans-serif;color:#c8ffd0;background:#07080f radial-gradient(ellipse at 30% 0,#1d1440,#07080f 70%)}
.pin *{box-sizing:border-box}.pin p,.pin ul,.pin ol,.pin h4{margin:0;padding:0;list-style:none}
.pin-table{grid-column:1;grid-row:1;position:relative;min-width:0;min-height:0;overflow:hidden}
.pin-field{position:absolute;inset:0;margin:auto;display:block;touch-action:none;background:#030308;border:2px solid;border-color:#a8744a #4a2f1a #4a2f1a #a8744a;outline:2px solid #2b1a10;outline-offset:-4px;border-radius:5px}
.pin button{font:inherit;color:#111;background:#b9b6ab;border:2px solid;border-color:#fff #1b1b1b #1b1b1b #fff;box-shadow:inset -1px -1px #7d7d78;border-radius:0;padding:4px 8px;min-height:30px;touch-action:none;user-select:none;-webkit-user-select:none;cursor:pointer}
.pin button:active,.pin button[aria-pressed=true]{border-color:#1b1b1b #fff #fff #1b1b1b;box-shadow:inset 1px 1px #7d7d78}.pin button:focus-visible{outline:2px dotted #fff;outline-offset:-5px}
.pin-pads{grid-column:1;grid-row:2;display:grid;grid-template-columns:1.3fr .8fr 1.4fr 1.3fr;gap:5px;width:100%;max-width:560px;justify-self:center}
.pin-side{grid-column:2;grid-row:1/3;display:flex;flex-direction:column;gap:6px;min-height:0;overflow-y:auto;padding:7px;background:#0c0e1c;border:2px solid;border-color:#000 #2a2f55 #2a2f55 #000}
.pin-glass{flex:1 1 130px;min-height:64px;width:100%;display:block;border:2px solid;border-color:#05060c #3a4070 #3a4070 #05060c}
.pin-dmd{flex:none;display:block;width:100%;aspect-ratio:4/1;background:#0d0500;border:4px solid;border-color:#0a0a0e #2e2e38 #2e2e38 #0a0a0e;outline:1px solid #4a4a55;image-rendering:pixelated}
.pin-msg{flex:none;background:#140a00 repeating-linear-gradient(0deg,transparent 0 2px,rgba(0,0,0,.28) 2px 3px);box-shadow:inset 0 0 10px #000;color:#ffb347;text-shadow:0 0 6px #ff8a00;font:19px/1.05 VT323,"Courier New",monospace;letter-spacing:.02em;text-transform:uppercase;border:1px solid #5a3a10;min-height:64px;padding:6px 8px}
.pin-side h4{display:flex;align-items:center;gap:6px;font:400 12px/1 Impact,Haettenschweiler,"DIN Condensed","Arial Narrow",sans-serif;letter-spacing:.16em;color:#ffe27a;text-transform:uppercase;text-shadow:1px 1px #3a1a5e}.pin-side h4::after{content:"";flex:1;height:2px;background:linear-gradient(90deg,#f0609c,#7ad0ff 60%,transparent)}
.pin-lamps{display:grid;grid-template-columns:1fr 1fr;gap:3px}.pin-lamps li{padding:2px 5px;border:1px solid #2a2f55;background:#11142a;color:#4a5280;font:16px/1 VT323,"Courier New",monospace;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pin-lamps li::before{content:"\\25CB  "}.pin-lamps .got{color:#05060c;background:#8df08d;border-color:#8df08d;box-shadow:0 0 8px #8df08d88}.pin-lamps .got::before{content:"\\25CF  "}.pin-lamps .now{color:#ffe27a;border-color:#ffe27a}.pin-lamps .now::before{content:"\\25B6  "}
.pin-top{font:17px/1.15 VT323,"Courier New",monospace;color:#c8ffd0}.pin-top li{display:flex;justify-content:space-between;gap:8px}.pin-top .you{color:#ffe27a}.pin-top b{font-weight:400;color:#6b7499}
.pin-row{display:flex;gap:5px;margin-top:auto}.pin-row button{flex:1;min-width:0;padding:4px 2px;font-size:12px;white-space:nowrap}.pin-keys{font-size:11px;line-height:1.3;color:#6b7499}.short .pin-top,.short .pin-toph{display:none}
.pin.narrow{grid-template-columns:minmax(0,1fr);grid-template-rows:none;height:auto;gap:6px}.narrow .pin-side{display:contents}.narrow .pin-table{grid-column:1;grid-row:auto;order:2}.narrow .pin-pads{grid-row:auto;order:3}.narrow .pin-pads button{min-height:46px}
.narrow .pin-dmd{order:1}.narrow .pin-msg{order:4;min-height:42px;font-size:17px}.narrow .pin-row{order:5;margin:0}.narrow .pin-top{order:6}.narrow .pin-glass,.narrow h4,.narrow .pin-lamps,.narrow .pin-keys{display:none}
`;
const SCORES = 'firm handshake scores', BEST = 'firm handshake best';   // where this browser keeps the table of scores (and where an older version kept one)
// The people you are up against. It is 1996: they all did fine.
const RIVALS = [['DAD', 5000000], ["THE BOSS'S SON", 2500000], ['CHAD IN SALES', 1000000], ['YOUR BROKER', 400000], ['THE INTERN', 20]];
/** Reads this browser's own scores, best first. */
function yours() { try { const list = JSON.parse(localStorage.getItem(SCORES) || '[]'), old = +localStorage.getItem(BEST) || 0; if (old && !list.length) list.push(old);
  return list.map(e => typeof e === 'number' ? ['YOU', e] : e).filter(e => Array.isArray(e) && typeof e[1] === 'number').map(e => [String(e[0]).slice(0, 3), e[1]]).sort((a, b) => b[1] - a[1]).slice(0, 5); } catch { return []; } }   // older saves were bare numbers
/** The table of scores: yours mixed in with the rivals', best first, top six. */
const table = mine => [...RIVALS, ...mine.map(e => [e[0], e[1], true])].sort((a, b) => b[1] - a[1]).slice(0, 6);
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ';
const SHORT = ['ASSISTANT', 'MANAGER', 'VICE PRES', 'CEO', 'CHAIRMAN', 'GOLF PARTNER'];

/** Draws the dot-matrix display for this moment: an announcement if one is running, otherwise the score or the attract show. */
function screen(d, g, sc, T, scores, snd, entry) {
  d.clear();
  const money = (n, y, k = 2, x0 = 0, x1 = DW) => { let t = usd(n); if (d.width(t, k) > x1 - x0 - 2) t = t.replace('$', ''); if (d.width(t, k) > x1 - x0 - 2) k = 1; d.mid(t, y + (k === 1 ? 4 : 0), k, 3, x0, x1); };
  if (sc?.bonus) {                                                   // the end-of-ball count: each line, the multiplier, then the divorce
    const f = sc.bonus, steps = f.tilted ? [['TILT', null, 'NO SEVERANCE']] : [...f.lines.filter(l => l[1]).slice(0, 6), ...(f.mult > 1 ? [[`BONUS X ${f.mult}`, f.bonus]] : []), ...(f.cut ? [['DIVORCE', -f.cut, '', 'split']] : [['PRENUP HOLDS', f.bonus, '', 'star']]), ['SEVERANCE', f.bonus - f.cut]];
    const per = Math.min(.55, 3.4 / steps.length), i = Math.min(steps.length - 1, Math.floor(sc.t / per)), s = steps[i]; if (sc.at !== i) { sc.at = i; snd.play(s[3] === 'split' ? 'out' : 'tick'); }
    const x0 = s[3] ? 32 : 0; if (s[3]) PICS[s[3]](d, 1, sc.t - i * per);
    d.mid(s[0], 2, 1, 2, x0); if (s[1] == null) d.mid(s[2], 16, 1, 3, x0); else money(s[1], 13, 2, x0);
    return;
  }
  if (sc?.over) {                                                    // game over, then the match number for a free game
    const f = sc.over;
    if (sc.t < 2.2) { d.mid('GAME OVER', 2, 2); money(g.money, 20, 1); }
    else { const mine = String(Math.abs(g.money) % 100 - Math.abs(g.money) % 10).padStart(2, '0'), spun = sc.t < 3.8 ? String(Math.floor(T / 90) % 10 * 10).padStart(2, '0') : String(f.num).padStart(2, '0');
      d.mid('MATCH', 2, 1, 2); d.text(mine, 22, 13, 2); d.text(spun, 84, 13, 2, sc.t < 3.8 ? 2 : 3); d.box(60, 19, 8, 2, 1);
      if (sc.t >= 3.8) { if (sc.at !== 9) { sc.at = 9; snd.play(f.hit ? 'jackpot' : 'ding'); } if (f.hit && T % 300 < 150) d.invert(); } }
    return;
  }
  if (sc) {                                                          // an announcement: big line, small line, maybe a picture
    const x0 = sc.pic && PICS[sc.pic] ? 32 : 0, wide = DW - x0, k = d.width(sc.a, 2) <= wide - 2 ? 2 : 1, slide = Math.max(0, 1 - sc.t * 5);
    if (x0) PICS[sc.pic](d, 1, sc.t);
    d.mid(sc.a, (k === 2 ? 2 : 6) - Math.round(slide * 16), k, 3, x0);
    const bw = d.width(sc.b, 1); if (bw <= wide - 2) d.mid(sc.b, 22 + Math.round(slide * 10), 1, 2, x0); else d.text(sc.b, DW - Math.round(sc.t * 60) % (bw + wide) , 22, 1, 2);
    if (sc.t < .5 && T % 160 < 80) d.invert();
    return;
  }
  if (entry) {                                                       // a score good enough for the table: three initials, as tradition demands
    d.mid('TOP EARNER! INITIALS', 0, 1, 2); entry.s.forEach((ch, i) => { if (i !== entry.i || T % 360 < 240) d.text(ch, 44 + i * 15, 8, 2, 3); if (i === entry.i) d.box(44 + i * 15, 23, 11, 1, 3); }); d.mid('FLIP=LETTER SHAKE=OK', 25, 1, 1); return;
  }
  if (!g.started || g.over) {                                        // nobody playing: the attract show
    const page = Math.floor(T / 3200) % 7, t = T % 3200 / 1000, rows = table(scores);
    if (page === 0) { PICS.hands(d, 1, t); d.mid('FIRM', 1, 2, 3, 32); d.mid('HANDSHAKE', 20, 1, 2, 32); }
    else if (page === 1) { if (T % 700 < 480) d.mid(g.over ? 'PLAY AGAIN?' : 'PRESS SPACE', 2, 2); d.mid('HOLD FOR A FIRM GRIP', 22, 1, 2); }
    else if (page === 2 || page === 3) { d.mid('TOP EARNERS', 0, 1, 2); for (let i = 0; i < 3; i++) { const r = rows[i + (page - 2) * 3]; if (r) { const y = 9 + i * 8, v = r[2] ? 3 : 2; const m = usd(r[1]); let who = `${i + 1 + (page - 2) * 3} ${r[0]}`; while (d.width(who, 1) > DW - 5 - d.width(m, 1)) who = who.slice(0, -1); d.text(who, 1, y, 1, v); d.text(m, DW - 1 - d.width(m, 1), y, 1, v); } } }
    else if (page === 4) { PICS.chart(d, 1, t); d.mid('1996', 1, 2, 3, 32); d.mid('EVERYTHING IS FINE', 22, 1, 2, 30); }
    else if (page === 6) { PICS.door(d, 1, t); d.mid('HOLD LEFT FLIPPER', 1, 1, 3, 32); d.mid('AND LAUNCH FOR A', 11, 1, 2, 32); d.mid('SUPER SKILL SHOT', 21, 1, 2, 32); }
    else { PICS.house(d, 1, t); d.mid('FREE PLAY', 2, 2, 3, 32); d.mid('IT IS THE NINETIES', 22, 1, 2, 30); }
    return;
  }
  // While the boardroom is open the whole display is the bonus, counting down.
  if (g.room > 0 && g.room <= 20) { d.mid('YEAR-END BONUS', 0, 1, 2); money(hurry(g), 9); d.box(4, 28, Math.round(120 * g.room / 20), 3, T % 240 < 120 ? 3 : 2); return; }
  // Holding both flippers for a moment (with the ball cradled, say) flips through a status report, as real tables do.
  if (g.bothT > 1.2) { const pages = [['BONUS X', g.mult + 'X'], ['MISSIONS', g.done.filter(Boolean).length + ' OF 6'], ['OPTIONS LOCKED', g.locks + ' OF 3'], ['BOARDROOM VISITS', String(g.rooms)], ['SECOND PENSION AT', g.replay ? 'COLLECTED' : '$3,000,000'], ['GOOD LIFE', LIFE.filter((_, i) => g.got[i]).length + ' OF 7']], p = pages[Math.floor((g.bothT - 1.2) / 1.5) % pages.length]; d.mid('STATUS: ' + p[0], 2, 1, 2); d.mid(p[1], 13, 2, 3); return; }
  // The score, with the ball number and what is going on underneath.
  money(g.money, 1); d.line(0, 18, DW - 1, 18, 1);
  const j = g.job, status = g.tilted ? 'TILT' : g.room > 0 ? (g.room > 20 ? 'THE BOARD IS IN' : `BONUS ${usd(hurry(g))}`) : g.crisis ? 'MIDLIFE CRISIS' : g.pf > 1 && T % 3000 < 1500 ? `OVERTIME ${g.pf}X ${Math.ceil(g.pfT)}S` : g.door > 0 && !j ? `KNOCK ${g.door} MORE` : g.wizard ? 'RETIRED: ALL PAYS 2X' : g.boom ? (g.boom.sup ? 'BUYOUT AT OFFICE' : 'DOT-COM BOOM') : j ? `${JOBS[j.i][0].split(' ').pop()} ${j.n}/${JOBS[j.i][2]} ${Math.ceil(j.t)}S` : SHORT[g.tier] + (g.mult > 1 ? ` ${g.mult}X` : '');
  if (ready(g) && T % 900 < 600) d.mid('HOLD SPACE: HANDSHAKE', 23, 1, 3);
  else { d.text(`BALL ${Math.min(3, g.ballNo)}`, 1, 23, 1, 2); d.text(status, DW - 1 - d.width(status, 1), 23, 1, 3); }
}

/** Puts a playable table inside `root` and returns { stop } to take it away again. */
export function mountPinball(root) {
  if (!document.getElementById('pin-css')) { const s = document.createElement('style'); s.id = 'pin-css'; s.textContent = CSS; document.head.append(s); }
  root.innerHTML = `<div class="pin"><div class="pin-table"><canvas class="pin-field" aria-label="Pinball table. Tap the left or right half to flip; tap anywhere to launch."></canvas></div>
    <div class="pin-pads"><button type="button" data-pad="0">&#9664; Flip</button><button type="button" data-pad="nudge">Nudge</button><button type="button" data-pad="go">Handshake</button><button type="button" data-pad="1">Flip &#9654;</button></div>
    <div class="pin-side"><canvas class="pin-glass" aria-hidden="true"></canvas><canvas class="pin-dmd" aria-hidden="true"></canvas><div class="pin-msg" role="status" data-s="msg"></div>
    <h4>Missions</h4><ul class="pin-lamps" data-s="jobs"></ul><h4>A good life</h4><ul class="pin-lamps" data-s="life"></ul><h4 class="pin-toph">Top earners</h4><ol class="pin-top" data-s="top"></ol>
    <div class="pin-row"><button type="button" data-s="new">New game</button><button type="button" data-s="sound"></button><button type="button" data-s="music"></button></div>
    <p class="pin-keys">Flip: arrows or Z / M (also moves the D-A-D lights). Hold Space: handshake. Up: nudge. P: pause.</p></div></div>`;
  const el = k => root.querySelector(`[data-s="${k}"]`), pin = root.querySelector('.pin'), wrap = root.querySelector('.pin-table'), canvas = root.querySelector('.pin-field'), glass = root.querySelector('.pin-glass'), dmdCanvas = root.querySelector('.pin-dmd');
  const ctx = canvas.getContext('2d'), snd = sounds(), d = display(), calm = matchMedia('(prefers-reduced-motion: reduce)');
  let g = fresh(), pops = [], raf = 0, last = 0, shown = '', scores = yours(), scene = null, waiting = [], floor = null, floors = {}, entry = null, frame = 0, paused = false, sizeTimer = 0;
  const fx = { k: 2, shake: false, shakeT: 0, flash: 0, show: '', showT: 0, paused: false };
  /** Fits the table to the box it has been given and matches the canvas to the screen's real dots, so it stays sharp. */
  const size = () => {
    const narrow = root.clientWidth < 600; pin.classList.toggle('narrow', narrow);
    pin.classList.toggle('short', !narrow && pin.clientHeight < 720);   // a short window drops the side score list: the display already cycles through it
    // The canvas floats inside its box, so it never changes the box's size and this can't chase its own tail.
    // A box with no height of its own (the phone layout, or a page that gives none) gets one worked out from the screen.
    const loose = narrow || pin.clientHeight < 200; if (!loose) wrap.style.height = '';
    const w = wrap.clientWidth, h = loose ? Math.max(260, Math.min(w * VH / VW + 4, innerHeight - (narrow ? 236 : 120))) : wrap.clientHeight; if (loose) wrap.style.height = h + 'px';
    const cw = Math.max(120, Math.floor(Math.min(w - 4, (h - 4) * VW / VH))), ch = Math.round(cw * VH / VW), k = Math.min(3.5, cw * Math.min(3, window.devicePixelRatio || 1) / VW);
    canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
    if (Math.abs(k - fx.k) > .01 || !floor) { fx.k = k; canvas.width = Math.round(VW * k); canvas.height = Math.round(VH * k); clearTimeout(sizeTimer); if (!floor) rebake(); else sizeTimer = setTimeout(rebake, 180); }
  };
  /** Prints the playfield again at the current size (the slow part of a resize, so it waits until the dragging stops). */
  const rebake = () => { floors = {}; floor = printed(); };
  /** The printed playfield for the house as it stands (whole or split, and as grand as your rank), made the first time it is needed and kept. */
  const printed = () => { const hour = (Math.min(3, g.ballNo) - 1) % 3, key = (g.split ? 's' : 'h') + g.tier + hour; if (!floors[key]) { if (Object.keys(floors).length > 3) floors = {}; floors[key] = bake(g.split, g.tier, hour, fx.k); } return floors[key]; };
  /** Refreshes the lists beside the table, but only when something on them changed. */
  const hud = () => {
    const now = [g.msg, g.done.join(''), g.job?.i, g.pick, LIFE.map((_, i) => g.got[i] ? 1 : 0).join(''), snd.on, snd.music, scores.join(), g.over].join('|'); if (now === shown) return; shown = now;
    el('msg').textContent = g.msg;
    el('jobs').innerHTML = JOBS.map((j, i) => `<li class="${g.done[i] ? 'got' : g.job?.i === i ? 'now' : ''}">${j[0].toLowerCase()}</li>`).join('');
    el('life').innerHTML = LIFE.map((t, i) => `<li class="${g.got[i] ? 'got' : ''}">${t}</li>`).join('');
    el('top').innerHTML = table(scores).map(r => `<li class="${r[2] ? 'you' : ''}"><span>${r[0].replace(/[<>&]/g, '')}</span><span>${usd(r[1])}</span></li>`).join('');
    el('sound').textContent = snd.on ? 'Sound: on' : 'Sound: off'; el('music').textContent = snd.music ? 'Music: on' : 'Music: off';
  };
  /** Starts an announcement on the display; a new one waits its turn unless the current one has had its moment. */
  const announce = s => { s.t = 0; if (!scene || scene.t > .7 && !scene.bonus && !scene.over) scene = s; else if (s.bonus || s.over) { scene = s; waiting = []; } else if (waiting.length < 3) waiting.push(s); };
  /** Acts on everything the rules said happened this frame: sounds, pop-ups, announcements, light shows. */
  const react = () => {
    for (const f of g.fx.splice(0)) {
      snd.play(f.t);
      if (f.t === 'show') { announce({ a: f.a, b: f.b, pic: f.pic, dur: 2.3 }); fx.show = f.lights; fx.showT = f.lights === 'off' ? 1.6 : 1.4; if (f.lights === 'sweep') fx.flash = .5; }
      else if (f.t === 'bonus') announce({ bonus: f, dur: 3.5 });
      else if (f.t === 'over') { announce({ over: f, dur: 6 }); if (table([...scores, ['\u0000', g.money]]).some(r => r[0] === '\u0000')) entry = { s: ['A', 'A', 'A'], i: 0, money: g.money }; }   // good enough for the table: ask for initials once the match is over
      else if (f.t === 'shake') fx.shakeT = .5; else if (f.t === 'nudge' || f.t === 'knock') fx.shakeT = .14; else if (f.t === 'open') { fx.shakeT = .35; fx.flash = .4; } else if (f.t === 'jackpot') fx.flash = Math.max(fx.flash, .3);
      if (f.text) pops.push({ ...f, life: 1 });
    }
  };
  /** One frame: step the physics, play what happened, draw. It idles while the table is out of sight.
   *  `tick` asks the browser for the next frame; `draw` is the frame itself, which a test can also call directly. */
  const tick = t => { raf = requestAnimationFrame(tick); draw(t); };
  const draw = t => {
    if (!canvas.offsetParent || !floor) { last = 0; return; }
    // The time since the last frame, never negative: a clock that steps back must not run the physics loop forever.
    const dt = last && !paused ? Math.max(0, Math.min(.033, (t - last) / 1000)) : 0; last = t; frame++;
    for (let n = Math.round(dt * 480); n--;) step(g, 1 / 480);
    react();
    fx.shakeT -= dt; fx.flash -= dt * 1.2; fx.showT -= dt; if (fx.showT <= 0) fx.show = ''; fx.shake = fx.shakeT > 0 && !calm.matches; fx.paused = paused;
    pops = pops.filter(p => (p.life -= dt) > 0).slice(-14);
    if (scene && (scene.t += dt) > scene.dur) scene = waiting.shift() || null;
    snd.mood(paused || g.over || !g.started || !g.balls.some(b => b.in) ? 0 : g.room > 0 || g.wizard ? 3 : live(g) > 1 ? 2 : 1); snd.tune();
    paint(ctx, g, pops, t, floor = printed(), fx); screen(d, g, scene, t, scores, snd, scene ? null : entry); d.paint(dmdCanvas);
    if (frame % 4 === 0 && glass.offsetParent) { const k = Math.min(3, window.devicePixelRatio || 1), w = Math.round(glass.clientWidth * k), h = Math.round(glass.clientHeight * k); if (glass.width !== w || glass.height !== h) { glass.width = w; glass.height = h; } if (w && h) backglass(glass.getContext('2d'), w, h, g, t); }
    hud();
  };
  /** Starts over. */
  const again = () => { g = fresh(); pops = []; scene = null; waiting = []; fx.show = ''; entry = null; };
  /** Entering initials: a flipper changes the letter, the handshake takes it, and the third one saves the score. */
  const initial = k => {
    if (k === 'go') { if (++entry.i > 2) { scores = [...scores, [entry.s.join(''), entry.money]].sort((a, b) => b[1] - a[1]).slice(0, 5); try { localStorage.setItem(SCORES, JSON.stringify(scores)); } catch { /* private window */ } entry = null; snd.play('ding'); return; } }
    else if (k === 0 || k === 1) entry.s[entry.i] = ABC[(ABC.indexOf(entry.s[entry.i]) + (k ? 1 : ABC.length - 1)) % ABC.length];
    snd.play('tick');
  };
  /** Passes a control to the game; after a game over, the handshake starts the next one. */
  const push = (k, down) => { if (paused) return; if (entry) { if (down && !scene) initial(k); return; } if (g.over && k === 'go' && down && (!scene || scene.t > 2.5)) again(); press(g, k, down); };
  const KEYS = { ArrowLeft: 0, z: 0, Z: 0, ArrowRight: 1, m: 1, M: 1, ' ': 'go', ArrowDown: 'go', ArrowUp: 'nudge' }, held = new Map(), unhook = [];
  /** Listens on the page and remembers how to stop listening. */
  const on = (who, what, fn, opt) => { who.addEventListener(what, fn, opt); unhook.push(() => who.removeEventListener(what, fn, opt)); };
  const key = down => e => {
    if (!canvas.offsetParent || root.closest('[data-front="false"]') /* the table's window is behind another: the keys belong to that one */ || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (down && !e.repeat && (e.key === 'p' || e.key === 'P')) { paused = !paused; return; }
    if (!(e.key in KEYS) || (e.key === ' ' && e.target.closest?.('button'))) return;
    e.preventDefault(); if (!e.repeat) push(KEYS[e.key], down);
  };
  on(document, 'keydown', key(true)); on(document, 'keyup', key(false));
  on(root, 'pointerdown', e => { const b = e.target.closest('[data-pad]'); let k = b?.dataset.pad; if (e.target === canvas) { const r = canvas.getBoundingClientRect(); k = ready(g) || g.over ? 'go' : (e.clientX - r.left) / r.width < .5 ? '0' : '1'; } if (k == null) return; e.preventDefault(); k = k === 'go' || k === 'nudge' ? k : +k; held.set(e.pointerId, k); push(k, true); });
  for (const n of ['pointerup', 'pointercancel']) on(document, n, e => { if (held.has(e.pointerId)) { push(held.get(e.pointerId), false); held.delete(e.pointerId); } });
  on(root, 'contextmenu', e => { if (e.target === canvas || e.target.closest('[data-pad]')) e.preventDefault(); });
  on(window, 'blur', () => { for (const k of [0, 1]) press(g, k, false); });
  el('new').onclick = again; el('sound').onclick = () => { snd.toggle(); hud(); }; el('music').onclick = () => { snd.toggleMusic(); hud(); };
  const watch = new ResizeObserver(size); watch.observe(root); watch.observe(wrap); on(window, 'resize', size);
  size(); raf = requestAnimationFrame(tick); hud();
  return { stop() { cancelAnimationFrame(raf); clearTimeout(sizeTimer); watch.disconnect(); unhook.forEach(f => f()); snd.stop(); root.innerHTML = ''; }, frame: draw, get game() { return g; } };
}
