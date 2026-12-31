// The money helper in the corner of the page that says what a salary really buys in a city.
// It translates pay between cities line by line, keeps mock budgets, and puts a verdict on each job.
// Everything runs in the browser. Nothing the user types here leaves it: budgets are kept in localStorage.
// Upkeep: the numbers in CITY every quarter, and tax() every January. purse_test.js checks both. Each one's source is in SOURCES at the bottom.
const Purse = (() => {
const NAME = 'Tally, the cost of living helper';
const AS_OF = '2026-12-24';                                          // when the numbers below were last brought up to date; he says so once they are over a quarter old

// ---------- numbers ----------
// one, studio: asking rent for a one-bedroom and a studio, the middle of the listing sites; seen: their lowest and highest one-bedroom.
// room: average room with roommates. goods, other: BEA price levels, 100 = US average. power: electricity and gas for a one-bedroom, a month.
// ins: full-coverage car insurance a year, the middle of the quotes found; quotes: the lowest and highest (missing when there was one source).
// gas: a gallon, averaged over 12 months. pass: transit a month. park: parking at home. rins: renters insurance a month.
// st: whose taxes. area: the name of the user's own pay floor in criteria.json. car: 1 when most people there need one. ride: Uber and rentals without a car.
const CITY = {
  atl: {name: 'Atlanta', st: 'GA', area: 'Home', one: 1600, studio: 1455, room: 952, seen: [1530, 1645], goods: 97.6, other: 98.5, power: 108, ins: 3370, quotes: [3252, 3866], gas: 3.47, pass: 95, park: 50, rins: 19, car: 1, ride: 200},
  wood: {name: 'Hometown', st: 'GA', area: 'Home', one: 1570, studio: 1505, room: 952, seen: [1568, 1615], goods: 97.6, other: 98.5, power: 108, ins: 2800, gas: 3.47, pass: 0, park: 0, rins: 19, car: 1, ride: 200},
  vegas: {name: 'Las Vegas', st: 'NV', area: 'Las Vegas', one: 1070, studio: 905, room: 872, seen: [1000, 1298], goods: 98.2, other: 101.5, power: 84, ins: 4170, quotes: [3444, 5667], gas: 4.85, pass: 65, park: 0, rins: 15, car: 1, ride: 200},
  tampa: {name: 'Tampa Bay', st: 'FL', area: 'Tampa Bay', one: 1425, studio: 1300, room: 961, seen: [1273, 1731], goods: 99, other: 99.9, power: 90, ins: 3900, quotes: [3720, 4692], gas: 3.67, pass: 65, park: 0, rins: 24, car: 1, ride: 200},
  phx: {name: 'Phoenix', st: 'AZ', area: 'Phoenix / Scottsdale', one: 1135, studio: 930, room: 899, seen: [1065, 1348], goods: 94.7, other: 105, power: 94, ins: 3140, quotes: [2460, 3839], gas: 4.16, pass: 64, park: 30, rins: 20, car: 1, ride: 200},
  scot: {name: 'Scottsdale', st: 'AZ', area: 'Phoenix / Scottsdale', one: 1800, studio: 1615, room: 899, seen: [1435, 1834], goods: 94.7, other: 105, power: 94, ins: 2540, gas: 4.16, pass: 64, park: 0, rins: 20, car: 1, ride: 200},
  den: {name: 'Denver', st: 'CO', area: 'Denver', one: 1550, studio: 1355, room: 1022, seen: [1398, 1717], goods: 103, other: 97.3, power: 66, ins: 3550, quotes: [2916, 3890], gas: 3.58, pass: 88, park: 60, rins: 15, car: 1, ride: 150},
  dc: {name: 'Washington DC', st: 'DC', area: 'DC area', one: 2145, studio: 1840, room: 1121, seen: [2129, 2302], goods: 105.1, other: 99.9, power: 113, ins: 2660, quotes: [2616, 2868], gas: 3.78, pass: 144, park: 225, rins: 15, car: 0, ride: 80},
  arl: {name: 'Northern Virginia', st: 'VA', area: 'DC area', one: 2430, studio: 2100, room: 1121, seen: [2400, 2519], goods: 105.1, other: 99.9, power: 126, ins: 2140, gas: 3.78, pass: 144, park: 100, rins: 15, car: 0, ride: 80},
  ftl: {name: 'Fort Lauderdale', st: 'FL', area: 'South Florida', one: 1850, studio: 1690, room: 1157, seen: [1850, 2448], goods: 104.1, other: 105.8, power: 90, ins: 3810, quotes: [2952, 4452], gas: 3.73, pass: 70, park: 50, rins: 24, car: 1, ride: 200},
  wpb: {name: 'West Palm Beach', st: 'FL', area: 'South Florida', one: 1885, studio: 1735, room: 1229, seen: [1650, 2211], goods: 104.1, other: 105.8, power: 90, ins: 4930, quotes: [4862, 5004], gas: 3.73, pass: 70, park: 50, rins: 24, car: 1, ride: 200},
  mia: {name: 'Miami', st: 'FL', area: 'South Florida', one: 2300, studio: 2135, room: 1291, seen: [1592, 2479], goods: 104.1, other: 105.8, power: 90, ins: 4110, quotes: [3528, 4812], gas: 3.73, pass: 137, park: 150, rins: 24, car: 1, ride: 150},
  oak: {name: 'Oakland', st: 'CA', area: 'SF Bay Area', one: 2125, studio: 1770, room: 1380, seen: [1912, 2572], goods: 104.6, other: 110, power: 129, ins: 2890, gas: 5.48, pass: 99, park: 100, rins: 15, car: 0, ride: 80},
  sf: {name: 'San Francisco', st: 'CA', area: 'SF Bay Area', one: 4155, studio: 2965, room: 1380, seen: [3807, 4446], goods: 104.6, other: 110, power: 129, ins: 2970, quotes: [2159, 3515], gas: 5.48, pass: 90, park: 360, rins: 15, car: 0, ride: 80},
  sm: {name: 'San Mateo', st: 'CA', area: 'SF Bay Area', one: 3170, studio: 2800, room: 1380, seen: [2747, 3561], goods: 104.6, other: 110, power: 129, ins: 2460, gas: 5.48, pass: 66, park: 100, rins: 15, car: 1, ride: 150},
  nyc: {name: 'New York City', st: 'NYC', area: 'New York City', one: 4300, studio: 3705, room: 1543, seen: [3995, 4665], goods: 111.2, other: 107.4, power: 138, ins: 5250, quotes: [4164, 6334], gas: 3.87, pass: 152, park: 300, rins: 15, car: 0, ride: 80},
};
// Place names employers use, most specific first. Remote work counts as staying home in Hometown.
const PLACE = [['oak', /oakland, c|^oakland|berkeley|emeryville/], ['sm', /san mateo|south san|redwood city|burlingame|foster city|menlo park/], ['sf', /san francisco|(?<!tampa )bay area/], ['nyc', /new york|\bnyc\b|manhattan|brooklyn|queens, n|bronx|long island city/],
  ['dc', /washington,? d|district of columbia|bethesda|silver spring|rockville|gaithersburg|chevy chase|college park, m|national harbor/], ['arl', /arlington, v|alexandria, v|mclean|reston|tysons|fairfax|herndon|chantilly|falls church|vienna, v|ashburn/],
  ['wpb', /palm beach|boca raton|delray|boynton/], ['ftl', /fort lauderdale|hollywood, f/], ['mia', /miami/], ['tampa', /tampa|st\.? pete|saint petersburg, f|clearwater/], ['scot', /scottsdale/], ['phx', /phoenix/], ['den', /denver/], ['vegas', /las vegas|henderson, n|paradise, n/],
  ['wood', /hometown|canton, ga|kennesaw|marietta|acworth|cartersville/], ['atl', /atlanta|alpharetta|roswell, g|cumming|milton, ga|sandy springs|dunwoody|smyrna, g|duluth, g|norcross|peachtree corners|johns creek|chamblee|brookhaven|decatur, ga|east point|, ga\b|georgia/]];

const steps = (x, rows) => { let t = 0, from = 0; for (const [to, r] of rows) { if (x <= from) break; t += (Math.min(x, to) - from) * r; from = to; } return t; };
const over = (a, b) => Math.max(0, a - b), SS = 192300;                 // SS: Social Security is taken up to this much pay in 2027
const FED = [[12800, .10], [52025, .12], [109125, .22], [208325, .24], [264550, .32], [661375, .35], [Infinity, .37]];
const CA = [[11456, .01], [27157, .02], [42861, .04], [59498, .06], [75197, .08], [384109, .093], [460927, .103], [768213, .113], [Infinity, .123]];
const CO = [[25000, .037], [100000, .042], [500000, .044], [750000, .074], [1000000, .079], [Infinity, .084]];
const DC = [[10000, .04], [40000, .06], [60000, .065], [250000, .085], [500000, .0925], [1000000, .0975], [Infinity, .1075]];
const VA = [[3000, .02], [5000, .03], [17000, .05], [Infinity, .0575]];
const NY = [[8500, .038], [11700, .043], [13900, .0505], [80650, .053], [215400, .058], [1077550, .0685], [Infinity, .0965]];
const NYC = [[12000, .03078], [25000, .03762], [50000, .03819], [Infinity, .03876]];
// New York takes the lower brackets back from higher earners, in two steps (worksheets 7 and 8 of form IT-201).
function nyTax(x, pay) {
  const t = steps(x, NY);
  if (pay <= 107650) return t;
  if (x <= 215400) return t + over(x * .058, t) * Math.min(1, (pay - 107650) / 50000);
  return t + 215400 * .058 - steps(215400, NY) + 215400 * (.0685 - .058) * Math.min(1, (pay - 215400) / 50000);
}
// 2027 tax for one single person with one job and the standard deduction, since a new job is paid in 2027. Where a state
// hasn't published 2027 yet (Georgia, California's brackets, DC's deduction) its 2026 rule stands in. Yearly dollars.
// `pay` is the salary after anything taken out before tax, such as health insurance. `state` includes state payroll programs.
function tax(pay, st) {
  const base = over(pay, 16600), fed = steps(base, FED), fica = Math.min(pay, SS) * .062 + pay * .0145 + over(pay, 200000) * .009;
  let state = 0;
  if (st === 'GA') state = over(pay, 15000) * .0499;
  if (st === 'AZ') state = base * .025;
  if (st === 'CO') state = steps(pay >= 300000 ? pay - 1000 : base, CO) + Math.min(pay, SS) * .0043;
  if (st === 'DC') state = steps(over(pay, 15000), DC);
  if (st === 'VA') state = steps(over(pay, 10130), VA);
  if (st === 'CA') state = over(steps(over(pay, 5900), CA), over(158, 6 * Math.ceil(over(pay, 252203) / 2500))) + pay * .014;
  if (st === 'NYC') { const x = over(pay, 8000); state = nyTax(x, pay) + over(steps(x, NYC), (pay <= 250000 ? 63 : 0) + Math.min(x, 12000) * .00171 + over(x, 12000) * .00228) + Math.min(451.81, pay * .00452) + 31.2; }
  return {fed, fica, state, take: pay - fed - fica - state};
}

// Every line of the budget: [key, name, group, amount(city, choices)]. L is the lifestyle: 0 bare bones, 1 normal, 2 comfortable.
const L = (o, ...x) => x[o.life];
const LINES = [
  ['rent', 'Rent', 'Home', (c, o) => c[o.home]],
  ['power', 'Power and gas', 'Home', (c, o) => c.power * (o.home === 'room' ? .5 : 1)],
  ['water', 'Water and trash', 'Home', (c, o) => 51 * (o.home === 'room' ? .5 : 1)],
  ['net', 'Internet', 'Home', (c, o) => 70 * (o.home === 'room' ? .5 : 1)],
  ['rins', 'Renters insurance', 'Home', c => c.rins],
  ['food', 'Groceries', 'Food', (c, o) => L(o, 383, 480, 587) * c.goods / 100],
  ['out', 'Eating out and coffee', 'Food', (c, o) => 202 * L(o, .4, 1, 1.6) * c.other / 100],
  ['drink', 'Drinks', 'Food', (c, o) => 35 * L(o, .3, 1, 1.6) * c.other / 100],
  ['ins', 'Car insurance', 'Getting around', (c, o) => o.car ? c.ins / 12 : 0, 'car'],
  ['gas', 'Gas', 'Getting around', (c, o) => o.car ? 40 * c.gas : 0, 'car'],
  ['fix', 'Repairs and tires', 'Getting around', (c, o) => o.car ? 67 * c.other / 100 : 0, 'car'],
  ['tag', 'Tag, inspection, tolls', 'Getting around', (c, o) => o.car ? 20 : 0, 'car'],
  ['park', 'Parking at home', 'Getting around', (c, o) => o.car ? c.park : 0, 'car'],
  ['loan', 'Car payment', 'Getting around', () => 0, 'car'],
  ['pass', 'Transit pass', 'Getting around', (c, o) => o.car ? 0 : c.pass, 'bus'],
  ['ride', 'Uber and rentals', 'Getting around', (c, o) => (o.car ? 20 : c.ride) * c.other / 100],
  ['prem', 'Health insurance from work', 'Health', () => 139],
  ['doc', 'Doctor, dentist, medicine', 'Health', c => 136 * c.other / 100],
  ['phone', 'Phone', 'Everyday', () => 67],
  ['subs', 'Streaming and apps', 'Everyday', (c, o) => 58 * L(o, .5, 1, 1.4)],
  ['clothes', 'Clothes', 'Everyday', (c, o) => 83 * L(o, .5, 1, 1.6) * c.goods / 100],
  ['clean', 'Household supplies', 'Everyday', c => 41 * c.goods / 100],
  ['care', 'Haircuts and toiletries', 'Everyday', c => 50 * c.other / 100],
  ['stuff', 'Furniture and replacements', 'Everyday', (c, o) => 121 * L(o, .4, 1, 1.4) * c.goods / 100],
  ['fun', 'Going out and hobbies', 'Life', (c, o) => 89 * L(o, .5, 1, 2) * c.other / 100],
  ['pet', 'Pet', 'Life', c => 100 * c.goods / 100],
  ['trips', 'Trips home', 'Life', c => c.st === 'GA' ? 0 : 100],
  ['odd', 'Surprises', 'Life', () => 92],
  ['debt', 'Debt payments', 'Money goals', () => 0],
  ['later', 'Retirement', 'Money goals', () => 0],
];
const YOURS = ['loan', 'debt', 'later'];                                // the user's own figures: the same in every city
const EACH = LINES.filter(l => !YOURS.includes(l[0])).map(l => l[0]);

// One month in one city. `s` is the whole set of choices; edits are kept per city, except his own figures.
function month(id, pay, s) {
  const c = CITY[id], car = s.car === 'auto' ? c.car : +(s.car === 'yes'), o = {home: s.home, life: s.life, car}, lines = {};
  let spend = 0;
  for (const [k, , , f, only] of LINES) {
    const mine = s.edits[(YOURS.includes(k) ? 'all' : id) + '.' + k], off = only === (car ? 'bus' : 'car');
    spend += lines[k] = off ? 0 : mine ?? Math.round(f(c, o));
  }
  // Health insurance from work comes out before tax, so that part of his pay isn't taxed. It is still a cost, in `lines`.
  const pre = Math.min(pay, lines.prem * 12), take = (tax(pay - pre, c.st).take + pre) / 12;
  return {take, tax: pay / 12 - take, lines, spend, left: take - spend, share: (take - spend) / take, car};
}
// How far the money left over could move if rent and car insurance come in at the low or the high end of what was found.
// Those two are the biggest guesses; a figure the user typed himself isn't one. Returns [worst, best].
function range(id, s, m) {
  const c = CITY[id], known = key => (id + '.' + key) in s.edits; let up = 0, down = 0;
  if (s.home !== 'room' && !known('rent')) { const f = c[s.home] / c.one, r = c.seen.map(x => x * f); up += over(r[1], m.lines.rent); down += over(m.lines.rent, r[0]); }
  if (m.car && c.quotes && !known('ins')) { up += over(c.quotes[1] / 12, m.lines.ins); down += over(m.lines.ins, c.quotes[0] / 12); }
  return [m.left - up, m.left + down];
}
const VERDICT = [[.2, 'Comfortable', 'good'], [.1, 'Doable', 'fine'], [0, 'Tight', 'warn'], [-Infinity, "Doesn't work", 'bad']];
const verdict = share => VERDICT.find(v => share >= v[0]);
// The lowest salary, to the nearest $1,000, that passes a test. Everything here rises with pay, so halving finds it.
const lowest = ok => { let lo = 15, hi = 600; if (!ok(hi * 1000)) return null; while (hi - lo > 1) { const m = lo + hi >> 1; ok(m * 1000) ? hi = m : lo = m; } return hi * 1000; };
const needed = (id, s, share = .1) => lowest(p => month(id, p, s).share >= share);
// What to ask for in a city: `least` is the lowest pay worth taking (a tenth left over, and never under the user's own floor
// for that city, which comes from criteria.json through the page), `good` is where it gets comfortable.
let floors = {};
const least = (id, s) => { const n = needed(id, s); return n && Math.max(n, floors[CITY[id].area] || 0); };
const good = (id, s) => { const n = needed(id, s, .2); return n && Math.max(n, least(id, s)); };
// The number to say for a job: the middle of the posted range, or 15% above its bottom when the top is over 1.6 times the bottom (several
// job levels in one range). A job that tops out at $75k or less gets its top. Never under the limit or the bottom of the range, never over the top. the user needs the job, so the top is never the advice. Same sum as fair_ask in tools/job-leads/job_leads.py.
const fairAsk = (low, high, limit) => high <= 75000 ? high : Math.min(high, Math.max(limit, low, Math.floor((high > low * 1.6 ? low * 1.15 : (low + high) / 2) / 1000) * 1000));
// Pay in `to` that leaves the same money each month as `pay` in `from`, living the same way.
const same = (from, pay, to, s) => { const left = month(from, pay, s).left; return lowest(p => month(to, p, s).left >= left); };

// ---------- reading a job ----------
const where = text => { const t = String(text || '').toLowerCase(), hit = PLACE.find(([, r]) => r.test(t)); return /remote|work from home|anywhere/.test(t) && !/hybrid/.test(t) ? 'wood' : hit ? hit[0] : null; };
// Scouts write pay in free text that mixes four things: what the employer posted, a guess, what the user asks for, and
// the user's own floor. "not listed (ask $95,000; Scottsdale floor $75k)" holds no employer pay at all. So the text is cut
// into pieces at brackets, semicolons and "ask", and each piece's numbers go where its words say.
// Returns {low, high, guess, ask}; low and high are null when the employer's pay isn't known.
function payOf(text) {
  // Two clean-ups before reading: bonus and equity figures go ("$10k sign-on bonus" is not pay; a joining word such as
  // "plus" ends the match, so "$90,000 plus bonus" keeps its salary), and so do the feed's own flags such as
  // "floor-inside-range", whose word "floor" would otherwise get the whole piece skipped as the user's own rule.
  const out = {low: null, high: null, guess: false, ask: null}, posted = [], guessed = [];
  const t = String(text || '').replace(/,(?=\d{3})/g, '').replace(/\$?\d+(?:\.\d+)?\s*k?\s+(?:(?!(?:plus|with|and|or|to|base|salary)\b)\w+\s+){0,2}(?:bonus|equity|sign|relocation|stock)/gi, ' ').replace(/\bfloor-[\w-]+/gi, ' ');
  for (const part of t.split(/[;()\n]|(?<!\best)\.\s|(?=\bask(?:ing|ed)?\b)/i)) {
    if (/floor|minimum you/i.test(part)) continue;                      // his own rule, not an offer
    const n = numbers(part); if (!n.length) continue;
    if (/^\s*ask/i.test(part)) out.ask ??= Math.max(...n); else (/\best\b|estimat|guess|likely|probably/i.test(part) ? guessed : posted).push(...n);
  }
  const use = posted.length ? posted : guessed;
  if (use.length) { out.low = Math.min(...use); out.high = Math.max(...use); out.guess = !posted.length; }
  return out;
}
// Yearly dollars in one piece of text: "$110k-130k", "$95000 to $120000", "$45/hr" (40 hours, 52 weeks).
function numbers(t) {
  const n = [], hourly = /\/\s*h|per hour|an hour|hourly/i.test(t);
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(k)?/gi)) { let v = +m[1]; if (m[2]) v *= 1000; else if (hourly && v >= 10 && v < 250) v *= 2080; else if (v < 1000 && /\dk/i.test(t)) v *= 1000; if (v >= 20000 && v <= 400000) n.push(Math.round(v / 100) * 100); }
  return n;
}
// The money side of one job. `at` is the salary its verdict is judged by: the low end of what they pay, else what the user asks for.
function offer(j) {
  const id = where(j.location || j.title), p = payOf(j.pay || (/pay\?/.test(j.flags || '') ? '' : j.flags));
  return id && {id, ...p, at: p.low || p.ask, from: p.low ? (p.guess ? 'guess' : 'posted') : p.ask ? 'ask' : null};
}

// ---------- what he remembers ----------
const START = {pay: 120000, city: 'sf', base: 'atl', home: 'one', life: 1, car: 'auto', edits: {}};
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const fresh = s => { const o = {...START, ...s, edits: {...(s || {}).edits}}; if (!CITY[o.city]) o.city = 'sf'; if (!CITY[o.base]) o.base = 'atl'; return o; };
let s = fresh(read('purse now', {})), saved = read('purse budgets', []), job = null, kept = null, jobs = [], box, body, lip, tip;

// ---------- drawing ----------
const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.flat().filter(k => k != null && k !== '')); return e; };
const usd = n => (n < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US'), gap = n => Math.round(n) === 0 ? 'same' : (n > 0 ? '+' : '−') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
const k = n => n == null ? 'over $600k' : '$' + Math.round(n / 1000) + 'k';
const CSS = `
.pz,.pz *{box-sizing:border-box;margin:0}.pz{--g:#8fbf8a;--a:#d9b45b;--r:#ff7a70;color:#f0ebe0;font:15px/1.5 -apple-system,BlinkMacSystemFont,Inter,"Segoe UI",system-ui,sans-serif}
.pz button,.pz input,.pz select{font:inherit;color:inherit}.pz button{cursor:pointer}.pz :focus-visible,.pzchip:focus-visible{outline:2px solid #c4202c;outline-offset:2px}
#pzTab{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));z-index:40;display:flex;align-items:flex-end;gap:10px;max-width:calc(100vw - 28px);pointer-events:none;clip-path:inset(-999px -999px 0 -999px)}
#pzTab .say{position:relative;pointer-events:auto;background:#e6dfcf;color:#141210;border:2px solid #0b0b0b;padding:12px 14px;font-size:14px;line-height:1.4;width:270px;max-width:calc(100vw - 140px);margin-bottom:52px}#pzTab .say::after{content:'';position:absolute;right:-9px;bottom:12px;width:14px;height:14px;background:#e6dfcf;border:solid #0b0b0b;border-width:2px 2px 0 0;transform:rotate(45deg)}#pzTab .say b{display:block;padding-right:26px}#pzTab .say .acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}#pzTab .say .acts button{min-height:36px;padding:0 12px;background:none;border:1px solid #141210;color:#141210}#pzTab .say .acts button:first-child{background:#141210;color:#f0ebe0;font-weight:600}#pzTab .say .no{position:absolute;right:0;top:0;width:40px;height:40px;background:none;border:0;font-size:18px;color:#141210}
#pzTab .me{background:none;border:0;padding:0;width:124px;height:124px;flex:none;pointer-events:none;touch-action:manipulation;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}#pzTab .me .sack{pointer-events:auto}#pzTab .me .face{pointer-events:none}#pzTab .me.peek{transform:translateY(50%)}body #pzTab.pz .me:focus-visible{outline:0}#pzTab .me:focus-visible svg{filter:drop-shadow(2px 0 #fff) drop-shadow(-2px 0 #fff) drop-shadow(0 2px #fff) drop-shadow(0 -2px #fff)}@media(pointer:coarse){#pzTab .me{pointer-events:auto}}.pz svg{display:block;width:100%;height:100%}.pz .tally{display:block;width:100%;aspect-ratio:1}.pz .tally svg{overflow:visible}.pz .flip{opacity:0}
.pz .tally{--lcd:#b9d8a0;--l:14;--r:14}.pz .tally.good{--lcd:#9be38f;--l:150;--r:150}.pz .tally.warn{--lcd:#f0d46a;--l:104;--r:104;--sh:-3}.pz .tally.bad{--lcd:#ff8a70;--l:0;--r:0;--sh:6;--sx:1.02;--sy:.97}
.pz .tally.hov{--sx:.98;--sy:1.04}.pz .tally.alert{--l:14;--r:162;--sh:0;--sx:.99;--sy:1.03}.pz .tally.calc{--l:14;--r:128;--tilt:-2}.pz .tally.wave{--r:168}.pz .tally.zz{--lcd:#93a58c;--l:4;--r:4;--sh:5;--sx:1.03;--sy:.94;--tilt:3}.pz .tally.press{--sx:1.08;--sy:.9}
.pz .lcd{fill:var(--lcd)}.pz .sack{transform-origin:60px 112px;transform:rotate(calc(var(--tilt,0)*1deg)) scale(var(--sx,1),var(--sy,1))}
.pz .arm{transform:translateY(calc(var(--sh,0)*1px))}.pz .arm.l{transform-origin:26px 61px}.pz .arm.r{transform-origin:94px 61px}.pz .arm.l .fore{transform-origin:19px 61px;transform:rotate(calc(var(--l)*1deg))}.pz .arm.r .fore{transform-origin:101px 61px;transform:rotate(calc(var(--r)*-1deg))}
.pz .leg.l{transform-origin:43px 101px}.pz .leg.r{transform-origin:77px 101px}.pz .eyes{transform-origin:60px 36px;transform:translate(calc(var(--ex,0)*1px),calc(var(--ey,0)*1px))}.pz .bl .eyes:not(.nb){transform:translate(calc(var(--ex,0)*1px),calc(var(--ey,0)*1px)) scaleY(.1)}
.pz .pip{opacity:0;transform-origin:102px 21px}.pz .alert .pip{opacity:1}
@media(prefers-reduced-motion:no-preference){.pz .sack{transition:transform .3s cubic-bezier(.3,1.5,.5,1)}.pz .arm,.pz .fore{transition:transform .38s cubic-bezier(.3,1.4,.5,1)}.pz .lcd{transition:fill .4s}.pz .eyes{transition:transform .09s}
#pzTab .me{transition:transform .3s cubic-bezier(.3,1.3,.5,1)}#pzTab .me.peek{transition:transform .4s ease-in .6s}
.pz .in{animation:pzin .75s cubic-bezier(.3,1.5,.5,1)}@keyframes pzin{0%{transform:translateY(150px) rotate(-14deg)}}
.pz .hop .leg.l,.pz .toss .leg.l{animation:pzkick .85s}.pz .hop .leg.r,.pz .toss .leg.r{animation:pzkick .85s reverse}@keyframes pzkick{30%,60%{transform:rotate(34deg) translateY(3px)}45%{transform:rotate(-30deg) translateY(4px)}}
.pz .hop .arm.l,.pz .toss .arm.l,.pz .shake .arm.l{animation:pzflail .28s linear 3}.pz .hop .arm.r,.pz .toss .arm.r,.pz .shake .arm.r{animation:pzflail .28s linear 3 reverse}@keyframes pzflail{0%,100%{transform:rotate(-30deg)}50%{transform:rotate(30deg)}}
.pz .lean .leg.r{animation:pzstep .6s steps(1) 3}.pz .shake .leg.l,.pz .shake .leg.r{animation:pzstep .22s steps(1) 3}.pz .shake .leg.r{animation-delay:.11s}@keyframes pzstep{50%{transform:translateY(-5px)}}
.pz .tap .leg.l{animation:pztap .6s steps(1)}@keyframes pztap{25%,75%{transform:rotate(-16deg)}50%{transform:none}}
.pz .wave .arm.r{animation:pzwave 1s ease-in-out}@keyframes pzwave{20%,60%{transform:rotate(-16deg)}40%,80%{transform:rotate(12deg)}}
.pz .calc .arm.r .fore{animation:pzcount .5s steps(1) infinite}@keyframes pzcount{50%{transform:rotate(-108deg)}}.pz .d1,.pz .d2,.pz .d3{animation:pzdot .9s steps(1) infinite}.pz .d2{animation-delay:.3s}.pz .d3{animation-delay:.6s}@keyframes pzdot{0%{opacity:0}34%{opacity:1}}
.pz .hop .sack,.pz .toss .sack{animation:pzhop .85s}@keyframes pzhop{18%{transform:scale(1.14,.8)}45%{transform:translateY(-24px) scale(.93,1.09) rotate(5deg)}72%{transform:scale(1.12,.84)}86%{transform:scale(.97,1.04)}}
.pz .shake .sack{animation:pzshake .7s}@keyframes pzshake{15%,55%{transform:rotate(-9deg)}35%,75%{transform:rotate(9deg)}}
.pz .lean .sack{animation:pzlean 1.9s ease-in-out}@keyframes pzlean{25%,70%{transform:rotate(-15deg) translateX(-7px)}}
.pz .nod .sack{animation:pznod .7s}@keyframes pznod{25%,65%{transform:translateY(5px) scale(1.04,.94)}45%{transform:none}}
.pz .shift .sack{animation:pzshift 1.8s ease-in-out}@keyframes pzshift{30%,70%{transform:rotate(3deg) translateX(2px)}}
.pz .jolt .sack{animation:pzjolt .45s}@keyframes pzjolt{30%{transform:translateY(-9px) scale(.95,1.08)}60%{transform:scale(1.06,.93)}}
.pz .pop .sack{animation:pzpop .5s cubic-bezier(.3,1.6,.5,1)}@keyframes pzpop{0%{transform:scale(.4)}}
.pz .alert .pip{animation:pzpip .5s cubic-bezier(.3,1.8,.5,1)}@keyframes pzpip{0%{opacity:0;transform:translateY(12px) scale(.2)}}
.pz .zzz{animation:pzz 5s steps(1) infinite}@keyframes pzz{0%{opacity:0}40%{opacity:1}}.pz .drop{animation:pzdrop 1.4s ease-in}@keyframes pzdrop{0%{opacity:0;transform:translateY(-5px)}30%{opacity:1}}
.pz .toss .flip{animation:pztoss 1.15s cubic-bezier(.3,.6,.6,1);transform-box:fill-box;transform-origin:center}@keyframes pztoss{0%{opacity:1;transform:translateY(8px)}12%{opacity:1}50%{opacity:1;transform:translateY(-46px) rotateX(900deg)}92%{opacity:1}100%{opacity:0;transform:translateY(8px) rotateX(1800deg)}}}
#pzBox{position:fixed;inset:0 0 0 auto;width:min(760px,100vw);z-index:50;background:#0f0f0f;border-left:2px solid #5c564c;overflow-y:auto;overscroll-behavior:contain;padding:max(18px,env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) max(40px,env(safe-area-inset-bottom)) 18px}#pzBox[hidden],#pzTab[hidden],#pzTab .say[hidden]{display:none}
.pz .hi{display:grid;grid-template-columns:84px minmax(0,1fr) 44px;gap:14px;align-items:start}.pz .shut{width:44px;height:44px;border:1px solid #5c564c;background:none;font-size:20px}
.pz .big{font-size:clamp(20px,4.6vw,27px);line-height:1.22;font-weight:650}.pz .sub{color:#aaa396;margin-top:6px}.pz .for{color:#d9b45b;font-size:13.5px;margin-bottom:4px}
.pz .set{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:20px 0 6px;padding:16px;background:#1a1816}.pz label{display:block;font-size:13px;color:#aaa396}.pz .set input,.pz .set select{display:block;width:100%;height:44px;margin-top:4px;padding:0 10px;font-size:16px;color:#f0ebe0;background:#080808;border:1px solid #5c564c;border-radius:0}
.pz h3{font-size:18px;font-weight:650;margin:30px 0 8px;color:#f0ebe0}.pz .tot{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;margin-top:14px}.pz .tot div{background:#1a1816;padding:12px 14px}.pz .tot b{display:block;font-size:clamp(20px,5vw,28px);line-height:1.2;font-variant-numeric:tabular-nums}.pz .tot span{font-size:13px;color:#aaa396}
.pz .good{color:var(--g)}.pz .fine{color:#e6dfcf}.pz .warn{color:var(--a)}.pz .bad{color:var(--r)}
.pz .ct{display:grid;grid-template-columns:minmax(0,118px) minmax(0,1fr) 74px 62px;gap:0 10px;align-items:center;width:100%;min-height:40px;padding:4px 8px;background:none;border:0;text-align:left;font-size:14px;font-variant-numeric:tabular-nums}.pz button.ct:hover{background:#211f1c}.pz .ct[aria-current=true]{background:#2a2622;box-shadow:inset 3px 0 #c4202c}.pz .ct>:nth-child(n+3){text-align:right}.pz .hd{color:#aaa396;font-size:13px;min-height:0}
.pz .tot.n2{grid-template-columns:repeat(2,minmax(0,1fr))}.pz .tot+.dim{margin-top:8px}.pz .tot{grid-auto-rows:1fr}
.pz .jb{display:grid;grid-template-columns:minmax(0,1fr) 128px 74px;gap:0 12px;align-items:center;width:100%;min-height:52px;padding:6px 8px;background:none;border:0;border-top:1px solid #2e2b27;text-align:left;font-size:14px;font-variant-numeric:tabular-nums}.pz .jb.hd{min-height:0;border:0}.pz button.jb:hover{background:#211f1c}.pz .jb>:nth-child(n+2){text-align:right}.pz .jb .dim{font-size:13px}.pz .jb strong,.pz .jb strong+span{display:block}
.pz .bar{height:14px;position:relative;background:#211f1c}.pz .bar i{position:absolute;top:0;bottom:0;background:currentColor}.pz .bar u{position:absolute;top:-3px;bottom:-3px;width:1px;background:#aaa396}
.pz .ln{display:grid;grid-template-columns:minmax(0,1fr) 66px 86px 66px;gap:0 10px;align-items:center;min-height:42px;border-top:1px solid #2e2b27;font-size:14.5px;font-variant-numeric:tabular-nums}.pz .ln>:nth-child(n+2){text-align:right}.pz .grp{font-weight:650;border-top:2px solid #5c564c;margin-top:12px}.pz .ln input{width:100%;height:36px;padding:0 8px;font-size:16px;text-align:right;background:#080808;border:1px solid #5c564c;border-radius:0}.pz .ln input.own{border-color:#d9b45b;color:#f3d58a}.pz .dim{color:#aaa396}
.pz .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.pz .row input{flex:1 1 180px;height:44px;padding:0 12px;font-size:16px;background:#080808;border:1px solid #5c564c;border-radius:0}.pz .btn{min-height:44px;padding:0 16px;background:none;border:1px solid #5c564c}.pz .btn:hover{border-color:#e6dfcf}.pz .go{background:#e6dfcf;color:#141210;font-weight:650}.pz .sv{display:grid;grid-template-columns:minmax(0,1fr) auto 44px;gap:8px;align-items:center;border-top:1px solid #2e2b27;padding:6px 0;margin-top:0}.pz .sv button{min-height:44px;background:none;border:0;text-align:left}.pz .sv .x{text-align:center;color:#aaa396}
.pz details{margin-top:26px;color:#aaa396;font-size:13.5px}.pz summary{cursor:pointer;min-height:32px}.pz details p{margin:0 0 8px}.pz a{color:#e6dfcf}
.pzchip{display:inline-block;margin-top:4px;padding:3px 10px;min-height:28px;font:600 13px/20px -apple-system,BlinkMacSystemFont,Inter,"Segoe UI",system-ui,sans-serif;background:none;border:1px solid currentColor;cursor:pointer;text-align:left}.pzchip.good{color:#8fbf8a}.pzchip.fine{color:#e6dfcf}.pzchip.warn{color:#d9b45b}.pzchip.bad{color:#ff7a70}
@media(max-width:560px){.pz .jb{grid-template-columns:minmax(0,1fr) 92px 50px;gap:0 8px;padding-inline:6px}.pz .set{grid-template-columns:1fr 1fr}.pz .hi{grid-template-columns:64px minmax(0,1fr) 44px;gap:10px}.pz .ln{grid-template-columns:minmax(0,1fr) 54px 78px 56px;gap:0 6px;font-size:13.5px}.pz .ct{grid-template-columns:minmax(0,96px) minmax(0,1fr) 62px 48px;gap:0 7px;font-size:13px;padding-inline:6px}#pzTab .me{width:96px;height:96px}#pzTab .say{font-size:13.5px;margin-bottom:38px;max-width:calc(100vw - 126px)}}
`;
// ---------- Tally himself ----------
// A beige desk calculator with a face on his screen, drawn in chunky pixels to match the page. His screen is green and
// smiling when the pay is good, amber and uneasy when it is tight, red and sweating when it doesn't work.
// He is built once and then posed: every stance is a few numbers the stylesheet eases between (how far each arm is
// raised, how tall he stands), and every face is a row in LOOKS that is swapped in behind a blink.
const K = '#1b1b1b';
// One pixel block. The colour 'L' means "whatever the screen shows", so the holes in a face follow the screen as it changes colour.
const px = (f, x, y, w, hh, cls) => `<rect ${f === 'L' ? `class="lcd${cls ? ' ' + cls : ''}"` : `fill="${f}"${cls ? ` class="${cls}"` : ''}`} x="${x}" y="${y}" width="${w}" height="${hh}"/>`;
const two = f => f(0) + f(24);                                        // the same eye drawn twice, 24 apart
const eye = (x, y, w, hh) => two(dx => px(K, x + dx, y, w, hh));
const dollar = dx => px(K, 46 + dx, 30, 2, 13) + px(K, 43 + dx, 32, 8, 2) + px(K, 43 + dx, 32, 2, 5) + px(K, 43 + dx, 36, 8, 2) + px(K, 49 + dx, 36, 2, 5) + px(K, 43 + dx, 40, 8, 2);
const cross = x => px(K, x, 32, 3, 3) + px(K, x + 6, 32, 3, 3) + px(K, x + 3, 35, 3, 3) + px(K, x, 38, 3, 3) + px(K, x + 6, 38, 3, 3);
const frown = y => px(K, 55, y, 10, 3) + px(K, 52, y + 3, 3, 3) + px(K, 65, y + 3, 3, 3), sweat = px('#6fc0de', 82, 30, 3, 5, 'drop');
// Every face: e is the eyes (they blink and glance as one), m the mouth, x anything else. nb marks eyes that can't blink.
// Three for each verdict, so he doesn't wear one expression all day, then the ones for what he is doing.
const LOOKS = {
  good0: {e: px(K, 44, 36, 3, 3) + px(K, 47, 33, 3, 3) + px(K, 50, 36, 3, 3) + px(K, 67, 36, 3, 3) + px(K, 70, 33, 3, 3) + px(K, 73, 36, 3, 3), m: px(K, 52, 43, 3, 3) + px(K, 55, 46, 10, 3) + px(K, 65, 43, 3, 3)},   // beaming
  good1: {e: two(dollar), m: px(K, 52, 45, 16, 7) + px('#fff', 54, 47, 12, 3)},                                       // dollar signs for eyes
  good2: {nb: 1, e: px(K, 42, 33, 14, 7) + px(K, 64, 33, 14, 7) + px(K, 56, 34, 8, 2) + px('#fff', 44, 34, 3, 2) + px('#fff', 66, 34, 3, 2), m: px(K, 54, 47, 10, 3) + px(K, 64, 44, 3, 3)},   // sunglasses and a smirk
  fine0: {e: eye(46, 33, 4, 6), m: px(K, 54, 45, 12, 3)},                                                              // level
  fine1: {e: px(K, 46, 35, 4, 5) + px(K, 70, 33, 4, 7), x: px(K, 68, 29, 8, 2) + px(K, 44, 32, 8, 2), m: px(K, 54, 46, 10, 3)},   // one eyebrow up
  fine2: {e: eye(46, 34, 4, 5), m: px(K, 53, 44, 3, 3) + px(K, 56, 47, 8, 3) + px(K, 64, 44, 3, 3)},                 // a small, content smile
  warn0: {e: px(K, 45, 35, 6, 3) + px(K, 69, 35, 6, 3), m: px(K, 52, 46, 4, 3) + px(K, 56, 44, 4, 3) + px(K, 60, 46, 4, 3) + px(K, 64, 44, 4, 3)},   // a wobbly mouth
  warn1: {e: two(dx => px(K, 44 + dx, 32, 8, 8) + px('L', 45 + dx, 33, 6, 6) + px(K, 48 + dx, 35, 3, 3)), m: px(K, 57, 44, 6, 6) + px('L', 59, 46, 2, 2)},   // wide eyes, whistling
  warn2: {e: px(K, 45, 34, 6, 4) + px(K, 69, 34, 6, 4), m: px(K, 50, 44, 20, 7) + px('#fff', 51, 45, 18, 5) + px(K, 55, 45, 1, 5) + px(K, 60, 45, 1, 5) + px(K, 65, 45, 1, 5), x: sweat},   // gritted teeth
  bad0: {nb: 1, e: cross(44) + cross(67), m: frown(44), x: sweat},                                                    // crossed-out eyes and sweat
  bad1: {e: two(dx => px(K, 43 + dx, 30, 9, 9) + px('#fff', 45 + dx, 32, 5, 5) + px(K, 47 + dx, 34, 2, 2)), m: px(K, 55, 43, 10, 9) + px('#b3201b', 57, 47, 6, 5)},   // wide-eyed shock
  bad2: {nb: 1, e: two(dx => px(K, 44 + dx, 34, 8, 3) + px('#6fc0de', 46 + dx, 37, 3, 12)), m: frown(46)},          // tears
  sleep: {nb: 1, e: px(K, 44, 37, 8, 2) + px(K, 68, 37, 8, 2), m: px(K, 56, 46, 8, 3), x: `<g class="zzz">${px(K, 77, 28, 5, 2) + px(K, 79, 30, 2, 2) + px(K, 77, 32, 5, 2)}</g>`},   // dozing, with a z that comes and goes
  think: {e: eye(45, 35, 4, 5), x: px(K, 44, 31, 7, 2) + px(K, 68, 31, 7, 2), m: px(K, 51, 46, 4, 4, 'd1') + px(K, 58, 46, 4, 4, 'd2') + px(K, 65, 46, 4, 4, 'd3')},   // working it out: brows down, three dots ticking
  hi: {e: two(dx => px(K, 45 + dx, 31, 5, 8) + px('#fff', 46 + dx, 32, 2, 2)), m: px(K, 52, 44, 16, 3) + px(K, 54, 47, 12, 4) + px('#b3201b', 56, 47, 8, 2)},   // bright eyes and an open grin, for hello
  alert: {e: eye(45, 32, 5, 7), x: px(K, 44, 28, 7, 2) + px(K, 68, 28, 7, 2), m: px(K, 57, 44, 6, 6) + px('L', 59, 46, 2, 2)},   // brows up, a small "oh"
  press: {nb: 1, e: px(K, 44, 32, 3, 3) + px(K, 47, 35, 3, 3) + px(K, 44, 38, 3, 3) + px(K, 73, 32, 3, 3) + px(K, 70, 35, 3, 3) + px(K, 73, 38, 3, 3), m: px(K, 54, 46, 12, 3)},   // eyes screwed shut while he is being pressed
};
const mug = key => { const f = LOOKS[key] || LOOKS.fine0; return `<g class="eyes${f.nb ? ' nb' : ''}">${f.e}</g>${f.m}${f.x || ''}`; };
// Which face and stance he wears. `st` is plain facts about him; the strongest thing going on wins: being pressed, then
// asleep, then a passing reaction (mask), working something out, having something to say, and last the verdict itself.
// Returns {tone, on, face}: the verdict colour, the stance classes to switch on, and a key of LOOKS. No drawing here, so purse_test.js can check it.
const FLAGS = ['zz', 'calc', 'alert', 'hov', 'press'];
const wear = st => { const tone = st.as || st.tone, on = st.zz ? ['zz'] : FLAGS.filter(f => st[f]);
  return {tone, on, face: st.zz ? 'sleep' : st.press ? 'press' : st.mask || (st.calc ? 'think' : st.alert ? 'alert' : tone + (st.pick || 0) % 3)}; };
// The drawing. Its outer element is called "tally" and not "ring" as it once was, because the page's own stylesheet draws a square frame around anything called "ring".
// (The function keeps its old name from when he was a coin pouch; the animations still call his body the "sack" and his receipt the "flip".)
// Each arm is a stub at the shoulder and a forearm that turns at the elbow, so one drawing can hang, point, wave or cheer.
const purse = (mood, pick = 0) => {
  const ring = h('span', 'tally ' + mood), t = document.createElement('template');
  // Twelve keys. The last column is red, like the equals key on every calculator of the time.
  let keys = '';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) keys += px(K, 35 + c * 13, 61 + r * 13, 11, 11) + px(c === 3 ? '#b3201b' : '#f4f1e6', 36 + c * 13, 62 + r * 13, 9, 8);
  const arm = (x, fx) => `${px(K, x, 58, 10, 6)}<g class="fore">${px(K, fx, 60, 6, 13)}${px(K, fx - 1, 71, 8, 6)}</g>`;
  t.innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true" shape-rendering="crispEdges"><ellipse cx="60" cy="113" rx="34" ry="5" fill="#000" opacity=".35" shape-rendering="auto"/>
    <g class="flip">${px(K, 51, 2, 18, 14)}${px('#fff', 53, 4, 14, 10)}${px('#17692f', 56, 6, 8, 2)}${px('#17692f', 56, 10, 5, 2)}</g><g class="sack">
    <g class="leg l">${px(K, 40, 100, 6, 6)}${px(K, 36, 104, 16, 8)}</g><g class="leg r">${px(K, 74, 100, 6, 6)}${px(K, 68, 104, 16, 8)}</g><g class="arm l">${arm(16, 16)}</g><g class="arm r">${arm(94, 98)}</g>
    ${px(K, 26, 16, 68, 90)}${px('#d8d4c4', 28, 18, 64, 86)}${px('#fff', 28, 18, 64, 3)}${px('#fff', 28, 18, 3, 86)}${px('#8a877a', 89, 18, 3, 86)}${px('#8a877a', 28, 101, 64, 3)}
    ${px(K, 34, 25, 52, 31)}${px('L', 36, 27, 48, 27)}${px('#ffffff66', 36, 27, 48, 3)}<g class="face">${mug(mood + pick % 3)}</g>${keys}
    <g class="pip">${px(K, 97, 0, 11, 21)}${px('#ffe95a', 98, 1, 9, 19)}${px(K, 101, 3, 3, 10)}${px(K, 101, 15, 3, 3)}</g></g></svg>`;
  ring.append(t.content.firstChild); return ring; };
// How long each of his one-off moves lasts, in milliseconds. None of them loops.
const ACTS = {hop: 850, toss: 1150, lean: 1900, shake: 700, nod: 700, shift: 1800, jolt: 450, pop: 500, wave: 1000, tap: 600};
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;   // then he changes face and stance but never moves by himself
// One living copy of him inside `host`: the drawing plus what he is up to. There are two, in the corner and at the top of his panel.
// `after` runs whenever he changes, so the corner can decide whether he should be standing.
function actor(host, after = () => {}) {
  const st = {tone: 'fine', pick: 0}, ring = purse('fine'), part = ring.querySelector('.face');
  let shown = 'fine0', sw = 0, done, mask, busy = false, gx = 0, gy = 0;
  host.replaceChildren(ring);
  // A new face arrives behind a blink, so one expression never snaps into the next.
  const swap = key => { shown = key; clearTimeout(sw); if (calm()) { sw = 0; ring.classList.remove('bl'); part.innerHTML = mug(key); return; }
    ring.classList.add('bl'); sw = setTimeout(() => { part.innerHTML = mug(key); sw = setTimeout(() => { sw = 0; ring.classList.remove('bl'); }, 40); }, 90); };
  const paint = () => { const w = wear(st); ring.classList.remove('good', 'fine', 'warn', 'bad'); ring.classList.add(w.tone); for (const f of FLAGS) ring.classList.toggle(f, w.on.includes(f)); if (w.face !== shown) swap(w.face); after(); };
  // Where his eyes point, in whole pixels of his own drawing: up to 3 sideways and 2 up or down.
  const eyes = (x, y) => { if (x === gx && y === gy) return; gx = x; gy = y; ring.style.setProperty('--ex', x); ring.style.setProperty('--ey', y); };
  return {st, eyes, busy: () => busy,
    // Change facts about him and redraw: set({tone: 'bad'}), set({zz: true}).
    set(change) { Object.assign(st, change); paint(); },
    // Play one move from ACTS. `big` moves are worth standing up for.
    act(name, big) { if (calm()) return; ring.classList.remove(...Object.keys(ACTS)); void ring.offsetWidth; ring.classList.add(name); busy = !!big; clearTimeout(done); after(); done = setTimeout(() => { ring.classList.remove(name); busy = false; after(); }, ACTS[name] + 60); },
    // Wear another face, and another verdict colour if `as` is given, for a moment.
    flash(face, as, ms = 1600) { clearTimeout(mask); st.mask = face; st.as = as; paint(); mask = setTimeout(() => { st.mask = st.as = null; paint(); }, ms); },
    blink() { if (sw || ring.classList.contains('bl')) return; ring.classList.add('bl'); setTimeout(() => sw || ring.classList.remove('bl'), 110); },
    // Look toward a point on the page.
    gaze(x, y) { if (calm()) return; const r = ring.getBoundingClientRect(), dx = x - r.left - r.width / 2, dy = y - r.top - r.height * .3, d = Math.hypot(dx, dy) || 1; eyes(Math.round(3 * dx / d), Math.round(2 * dy / d)); },
  };
}
// A dry remark for each mood, picked in turn. The verdict and the numbers above it are always the real ones.
const QUIPS = {good: ['The math is smiling. I checked twice.', 'Carry the one... yes, you can have nice things.', 'Finally, a number I enjoy displaying.'], fine: ['It adds up. Barely, but it adds up.', 'Not rich, not doomed. A classic.', 'I have seen worse. I have displayed worse.'],
  warn: ['I ran it three times hoping for a different answer.', 'Tight. Like my buttons.', 'Technically survivable. I am only a calculator.'], bad: ['I am a calculator, not a miracle worker.', 'In 1996 this paid for a house. Just saying.', 'My screen does not go lower than this.']};
let quips = 0;
const quip = tone => QUIPS[tone][quips++ % QUIPS[tone].length];

// What he says, first the answer, then the translation.
function talk() {
  const c = CITY[s.city], b = CITY[s.base], m = month(s.city, s.pay, s), [, word, tone] = verdict(m.share), eq = same(s.city, s.pay, s.base, s), need = needed(s.city, s);
  const lead = {good: `${k(s.pay)} is comfortable in ${c.name}.`, fine: `${k(s.pay)} is doable in ${c.name}.`, warn: `${k(s.pay)} is tight in ${c.name}.`, bad: `${k(s.pay)} doesn't work in ${c.name}.`}[tone];
  const more = (m.left >= 0 ? `You'd keep about ${usd(m.left)} a month after everything below.` : `You'd be short about ${usd(-m.left)} a month.`) + (s.city === s.base ? '' : ` It feels like ${k(eq)} in ${b.name}.`) + (m.share < .1 ? ` You'd want ${need ? 'at least ' : ''}${k(need)} there, living this way.` : '');
  return {lead, more, tone, m, word};
}
const LIVE = [['home', 'Home', [['room', 'Room, with roommates'], ['studio', 'Studio'], ['one', 'One-bedroom']]], ['car', 'Getting around', [['auto', 'What fits the city'], ['yes', 'With a car'], ['no', 'Without a car']]], ['life', 'Spending', [[0, 'Bare bones'], [1, 'Normal'], [2, 'Comfortable']]]];

// One line on how sure the total is, and which figure would settle it best.
function sure(m) {
  const [lo, hi] = range(s.city, s, m), c = CITY[s.city];
  if (hi - lo < 50) return null;
  const ins = m.car && c.quotes && !((s.city + '.ins') in s.edits);
  const flat = s.home !== 'room' && !((s.city + '.rent') in s.edits);   // a rent he typed in himself is no longer a guess
  if (!flat && !ins) return null;
  return h('p', 'dim', `Depending on the ${flat ? 'apartment' : ''}${flat && ins ? ' and the ' : ''}${ins ? 'car insurance quote' : ''}, you'd end up anywhere from ${lo < 0 ? usd(-lo) + ' short' : usd(lo)} to ${hi < 0 ? usd(-hi) + ' short' : usd(hi) + ' left'} a month.` + (ins ? ` Quotes there run ${usd(c.quotes[0])} to ${usd(c.quotes[1])} a year, so type in a real one below.` : ''));
}

function draw() {
  write('purse now', {...s, ...(job && kept)});                          // looking at a job doesn't replace his own salary and city
  const t = talk(), m = t.m, a = month(s.base, s.pay, s), c = CITY[s.city], b = CITY[s.base];
  // Every city at this salary: bars grow right from the line when money is left, left when it runs out.
  const all = Object.keys(CITY).map(id => ({id, m: month(id, s.pay, s), need: needed(id, s)})).sort((x, y) => y.m.left - x.m.left), hiV = Math.max(1, ...all.map(x => x.m.left)), loV = Math.min(0, ...all.map(x => x.m.left)), span = hiV - loV, zero = 100 * -loV / span;
  const cities = h('div', '', h('div', 'ct hd', h('span', '', 'City'), h('span', '', 'Left each month'), h('span', '', ''), h('span', '', 'Need')), all.map(x => {
    const i = h('i'), u = h('u'), n = 100 * Math.abs(x.m.left) / span; i.style.cssText = `width:${n}%;left:${x.m.left < 0 ? zero - n : zero}%`; u.style.left = zero + '%';
    const r = h('button', 'ct', h('span', '', CITY[x.id].name), h('span', 'bar ' + verdict(x.m.share)[2], i, u), h('span', verdict(x.m.share)[2], usd(x.m.left)), h('span', 'dim', x.need ? k(x.need) : '$600k+')); r.type = 'button'; r.dataset.f = 'c' + x.id; r.setAttribute('aria-current', x.id === s.city); r.onclick = () => { mine(); set('city', x.id); }; return r; }));
  // Line by line. The middle figure can be typed over; his own figures turn gold and Undo brings back the estimate.
  const row = (...x) => h('div', 'ln', ...x), rows = [], groups = [...new Set(LINES.map(l => l[2]))];
  for (const g of groups) {
    const ls = LINES.filter(l => l[2] === g && (!l[4] || (l[4] === 'car' ? m.car || a.car : !m.car || !a.car))), sum = z => ls.reduce((n, l) => n + z.lines[l[0]], 0), gd = sum(m) - sum(a);
    const top = row(h('span', '', g), h('span', '', usd(sum(a))), h('span', '', usd(sum(m))), h('span', gd > 0 ? 'bad' : gd < 0 ? 'good' : 'dim', gap(gd))); top.classList.add('grp'); rows.push(top);
    for (const [key, name, , , only] of ls) {
      const at = (YOURS.includes(key) ? 'all' : s.city) + '.' + key, off = only === (m.car ? 'bus' : 'car'), d = m.lines[key] - a.lines[key], i = h('input', at in s.edits ? 'own' : '');
      i.type = 'text'; i.inputMode = 'numeric'; i.value = m.lines[key]; i.disabled = off; i.dataset.f = key; i.setAttribute('aria-label', `${name} in ${c.name}, a month`); i.onfocus = () => i.select();
      i.onchange = () => { const v = i.value.replace(/[^\d.]/g, ''); if (v === '') delete s.edits[at]; else s.edits[at] = Math.min(99999, Math.round(+v || 0)); later(); };
      rows.push(row(h('span', '', name), h('span', 'dim', usd(a.lines[key])), off ? h('span', 'dim', 'none') : i, h('span', d > 0 ? 'bad' : d < 0 ? 'good' : 'dim', gap(d))));
    }
  }
  const taxes = row(h('span', '', 'Taxes'), h('span', '', usd(a.tax)), h('span', '', usd(m.tax)), h('span', m.tax > a.tax ? 'bad' : m.tax < a.tax ? 'good' : 'dim', gap(m.tax - a.tax))); taxes.classList.add('grp');
  const typed = Object.keys(s.edits).length, undo = h('button', 'btn', `Undo my ${typed} change${typed === 1 ? '' : 's'}`); undo.type = 'button'; undo.onclick = () => { s.edits = {}; draw(); };
  const keepBox = h('input'); keepBox.type = 'text'; keepBox.maxLength = 60; keepBox.dataset.f = 'keep'; keepBox.placeholder = `${c.name}, ${k(s.pay)}`; keepBox.setAttribute('aria-label', 'Name for this budget');
  const save = h('button', 'btn go', 'Save this budget'); save.type = 'button'; save.onclick = () => { saved.unshift({name: keepBox.value.trim() || keepBox.placeholder, s: fresh(s)}); saved = saved.slice(0, 40); write('purse budgets', saved); draw(); };
  const shelf = saved.map((x, n) => { const o = fresh(x.s), z = month(o.city, o.pay, o), open = h('button', '', x.name), del = h('button', 'x', '×'); open.type = del.type = 'button'; del.setAttribute('aria-label', 'Delete ' + x.name);
    open.onclick = () => { s = fresh(x.s); mine(); controls(); draw(); box.scrollTop = 0; }; del.onclick = () => { if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Sure?'; setTimeout(() => { delete del.dataset.sure; del.textContent = '×'; }, 4000); return; } saved.splice(n, 1); write('purse budgets', saved); draw(); };
    return h('div', 'sv', open, h('span', verdict(z.share)[2], `${usd(z.left)} left`), del); });
  words.replaceChildren(...[job ? h('div', 'for', job.name) : '', h('p', 'big', t.lead), h('p', 'sub', t.more)].filter(Boolean)); pal.set({tone: t.tone}); feel();
  body.replaceChildren(...[
    h('div', 'tot', h('div', '', h('span', '', 'Take-home a month'), h('b', '', usd(m.take))), h('div', '', h('span', '', 'Living costs'), h('b', '', usd(m.spend))), h('div', '', h('span', '', 'Left over'), h('b', t.tone, usd(m.left)))),
    sure(m), ask(), side(),
    h('h3', '', `${k(s.pay)} in every city`), cities, h('p', 'dim', '"Need" is the salary that leaves a tenth of your take-home spare, living this way. Your own pay floors are not part of it.'),
    h('h3', '', `${c.name} next to ${b.name}, line by line`), h('p', 'dim', 'Type over any amount. Car payment, debt and retirement start at $0, so fill those in first.'),
    h('p', 'dim', `Listing sites put an ordinary one-bedroom in ${c.name} at ${c.seen[0] === c.seen[1] ? 'about ' + usd(c.seen[0]) : usd(c.seen[0]) + ' to ' + usd(c.seen[1])}.` + (s.home === 'room' ? '' : ` Many landlords want yearly pay of 36 times the rent, about ${k(m.lines.rent * 36)} for this one.`)),
    h('p', old() ? 'warn' : 'dim', `Prices from ${new Date(AS_OF + 'T12:00').toLocaleDateString('en-US', {month: 'long', year: 'numeric'})}${old() ? ', more than a quarter ago. They need a refresh.' : '.'}`),
    row(h('span', 'dim', 'A month'), h('span', 'dim', brief(s.base)), h('span', 'dim', brief(s.city)), h('span', 'dim', 'Gap')), taxes, ...rows, typed ? h('div', 'row', undo) : '',
    h('h3', '', 'Saved budgets'), h('div', 'row', keepBox, save), ...shelf, notes()].filter(Boolean));
  body.querySelector('.ln').style.marginTop = '8px'; const un = body.querySelector('.row .btn:not(.go)'); if (un) un.parentNode.style.marginTop = '14px';
  corner(); chips();
}
// He took over from the job he was looking at, so what is on screen is now his own calculation.
const mine = () => { job = kept = null; };

// The figures for a salary talk: what they pay, the least to accept, and where it gets comfortable.
function ask() {
  const name = CITY[s.city].name, low = least(s.city, s), high = good(s.city, s), floor = floors[CITY[s.city].area], cell = (label, v) => h('div', '', h('span', '', label), h('b', '', v));
  if (!low) return null;
  const safe = job && job.low && !job.guess && fairAsk(job.low, job.high, low);
  const range = job && job.low && (job.low === job.high ? k(job.low) : `${k(job.low)}–${k(job.high).slice(1)}`), cells = [cell('Don\'t go below', k(low)), cell('Comfortable from', k(high))];
  if (safe && job.high >= low) cells.unshift(cell('Ask for', k(safe)));
  if (range) cells.unshift(cell(job.guess ? 'Pay, a guess' : 'They posted', range)); else if (job && job.ask) cells.unshift(cell('You asked for', k(job.ask)));
  const say = !job || !job.low || job.guess ? '' : job.high < low ? ' Even the top of their range is under your limit.' : job.high > job.low ? job.high <= 75000 ? ` It tops out at ${k(job.high)}, so asking for the top is fine here.` : safe > (job.low + job.high) / 2 ? ` Your limit is already high in their range, so say ${k(safe)} and no more.` : ` ${k(safe)} is a fair number for what they posted, so it won't scare them off.` : '';
  return h('div', '', h('h3', '', `What to ask for in ${name}`), h('div', 'tot n' + cells.length, cells), h('p', 'dim', (floor === low ? `The limit is your own pay floor for ${name}.` : 'The limit leaves a tenth of your take-home spare.') + say));
}
// the user's real jobs next to each other, best first by what the low end of the pay leaves him each month.
function side() {
  const rows = jobs.map(j => ({j, l: label(j)})).filter(x => x.l && x.l.at).map(x => ({...x, m: month(x.l.id, x.l.at, s), t: x.l.high > x.l.at && month(x.l.id, x.l.high, s)})).sort((a, b) => b.m.left - a.m.left);
  if (!rows.length) return null;
  return h('div', '', h('h3', '', 'Your jobs, side by side'), h('p', 'dim', `Judged by the low end of the pay. "Feels like" is the same life in ${CITY[s.base].name}.`),
    h('div', 'jb hd', h('span', '', 'Job'), h('span', '', 'Left each month'), h('span', '', 'Feels like')),
    rows.map(({j, l, m, t}) => { const what = l.from === 'ask' ? `your ${k(l.at)} ask` : `${l.high > l.low ? k(l.low) + ' to ' + k(l.high) : k(l.low)}${l.guess ? ', a guess' : ''}`;
      const b = h('button', 'jb', h('span', '', h('strong', '', j.employer), h('span', 'dim', `${j.stage} · ${CITY[l.id].name} · ${what}`)), h('span', verdict(m.share)[2], usd(m.left) + (t ? ` to ${usd(t.left)}` : '')), h('span', 'dim', k(same(l.id, l.at, s.base, s))));
      b.type = 'button'; b.onclick = () => look(j, l); return b; }));
}
// Redraw after the browser has moved the cursor, then put it back where it was.
const later = () => setTimeout(() => { const f = document.activeElement && document.activeElement.dataset.f; draw(); const e = f && body.querySelector(`[data-f="${f}"]`); if (e) e.focus(); });
const set = (key, v) => { s[key] = v; controls(); const f = document.activeElement && document.activeElement.dataset.f; draw(); const e = f && box.querySelector(`[data-f="${f}"]`); if (e) e.focus({preventScroll: true}); };
const shutter = () => { const x = h('button', 'shut', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = close; return x; };
let panel;
const brief = id => ({sf: 'SF', nyc: 'NYC', vegas: 'Vegas', dc: 'DC', ftl: 'Ft Laud', tampa: 'Tampa', wpb: 'W Palm', arl: 'N Virginia'})[id] || CITY[id].name;      // for the narrow columns
const old = () => Date.now() - new Date(AS_OF + 'T12:00') > 100 * 864e5;
function controls() {
  const pick = (key, label, opts, num) => { const e = h('select'); e.id = 'pz-' + key; e.dataset.f = 'set' + key; for (const [v, n] of opts) { const o = h('option', '', n); o.value = v; e.append(o); } e.value = s[key]; e.onchange = () => { if (key === 'city') mine(); set(key, num ? +e.value : e.value); }; return h('label', '', label, e); };
  const names = Object.entries(CITY).map(([id, c]) => [id, c.name]).sort((x, y) => x[1].localeCompare(y[1])), pay = h('input'); pay.id = 'pz-pay'; pay.type = 'text'; pay.inputMode = 'numeric'; pay.dataset.f = 'setpay'; pay.value = s.pay.toLocaleString('en-US');
  pay.oninput = () => { const t = pay.value.trim(); let v = +t.replace(/[^\d.]/g, ''); if (/k$/i.test(t) || v < 1000) v *= 1000; if (v >= 15000 && v <= 600000) { s.pay = Math.round(v); draw(); } }; pay.onblur = () => pay.value = s.pay.toLocaleString('en-US');
  panel.replaceChildren(h('label', '', 'Salary a year', pay), pick('city', 'City', names), pick('base', 'Compare with', names), ...LIVE.map(([key, label, o]) => pick(key, label, o, key === 'life')));
}
function notes() { const d = h('details', '', h('summary', '', 'Where the numbers come from')); d.append(...SOURCES.map(x => h('p', '', x))); return d; }
// ---------- in the corner ----------
// He keeps to himself: he blinks, now and then glances about or shifts his weight, and dozes off when nobody has touched
// the page for a while. He never speaks first. A job he hasn't mentioned gets one raised hand and a "!" tag, and clicking
// him is what opens the bubble. Standing on a window he sinks until only his face shows, so he covers as little as he can.
let me, tab, words, guy, pal, on = null, hush, pending = null, up, under = false, awake = Date.now(), waved = 0, track = 0, hunt = null, felt = null, typing;
const DOZE = 180000;                                                    // three minutes of nobody touching the page, and he nods off
const corner = () => { if (!on) guy.set({tone: talk().tone}); };
// True when he is standing on something the user may want to read or press: anything but the bare desktop behind the windows.
// Looks at three spots down his body. If the page ever loses its "desktop" layer this answers yes, which only keeps him small.
function covered() {
  const r = tab.getBoundingClientRect(), x = r.right - me.offsetWidth / 2, bare = e => !e || e === document.documentElement || e === document.body || e.id === 'root' || e.classList.contains('desktop');
  return r.width ? [.3, .55, .8].some(f => !bare(document.elementsFromPoint(x, r.bottom - me.offsetHeight * f).find(e => !tab.contains(e)))) : under;
}
// Sink or stand. He stands when he has the floor to himself, and over a window only while the user is pointing at him, reading his bubble, or he has something to show.
const stand = () => me.classList.toggle('peek', under && tip.hidden && !guy.st.hov && !guy.st.alert && !guy.busy() && !me.matches(':focus-visible'));
// Jobs still ahead of him. Ones already sent keep their verdict but aren't worth interrupting for.
const onPage = () => [...document.querySelectorAll('.pzchip')].filter(b => !b.closest('#jobs')).map(b => b.job), idOf = j => j.url || j.employer + j.title;
const quiet = () => { tip.hidden = true; on = null; clearTimeout(hush); guy.set({tone: talk().tone}); };
const rest = () => { clearTimeout(hush); hush = setTimeout(quiet, 16000); };
function speak(j) {
  const l = j && label(j), t = talk(), list = onPage(), btn = (text, go) => { const b = h('button', '', text); b.type = 'button'; b.onclick = go; return b; }, no = btn('×', quiet); no.className = 'no'; no.setAttribute('aria-label', 'Hide');
  const tone = l ? l.tone : t.tone; on = l ? j : null;
  const more = list.length > (l ? 1 : 0) && btn(l ? 'Next job' : 'Check my jobs', () => speak(list[(list.findIndex(x => l && idOf(x) === idOf(j)) + 1) % list.length]));
  tip.replaceChildren(no, h('b', '', l ? `It looks like you're going for ${j.employer}.` : t.lead), h('div', '', l ? `${l.text}.` : t.more), h('i', '', quip(tone)), h('div', 'acts', btn('Show the budget', () => l ? look(j, l) : open()), more || ''));
  pending = null; clearTimeout(up); tip.hidden = false; guy.set({tone, pick: quips, alert: false}); guy.act({good: 'toss', fine: 'hop', warn: 'lean', bad: 'shake'}[tone]); rest();
  if (l) { const told = read('purse told', []).filter(x => x !== idOf(j)); told.push(idOf(j)); write('purse told', told.slice(-200)); }
}
// A job he hasn't mentioned yet: he raises a hand and a "!" for a few seconds, once per job, and says nothing. Clicking him while it is up starts with that job.
function notice() {
  if (!tip.hidden || guy.st.alert || Date.now() - notice.from < 4000) return;
  const told = read('purse told', []), shown = read('purse shown', []), fresh = onPage().filter(j => !told.includes(idOf(j)) && !shown.includes(idOf(j)));
  if (!fresh.length) return;
  write('purse shown', [...shown, ...fresh.map(idOf)].slice(-300)); pending = fresh[0]; guy.set({alert: true});
  clearTimeout(up); up = setTimeout(() => { pending = null; guy.set({alert: false}); }, 9000);
}
notice.from = Date.now();
// What moved in the hunt since the page last heard: an interview arrived ('cheer'), the user cleared something that was waiting on him ('done'),
// or something new is waiting on him ('ask'). Null the first time and when nothing moved. `was` and `now` are {needs, talks} counts.
const news = (was, now) => !was ? null : now.talks > was.talks ? 'cheer' : now.needs < was.needs ? 'done' : now.needs > was.needs ? 'ask' : null;
// He reacts to that news without a word, since the page already says what it is: a cheer, a pleased nod, or a look toward the page with his brows up.
function react(what) {
  if (!what || !guy || document.hidden || tab.hidden || guy.st.zz || !tip.hidden) return;
  if (what === 'cheer') { guy.flash('good0', 'good', 2000); guy.act('toss', true); }
  if (what === 'done') { guy.flash('hi', null, 1600); guy.act('nod', true); }
  if (what === 'ask') { guy.flash('alert', null, 2600); if (!calm()) { guy.eyes(-3, 0); setTimeout(() => guy.eyes(0, 0), 2600); } }   // with reduced motion he changes face but does not glance over
}
// Any sign of the user: he is no longer alone, and wakes with a start if he had dozed off.
const stir = () => { awake = Date.now(); if (guy.st.zz) { guy.set({zz: false}); guy.act('jolt'); } };
// His eyes follow the pointer while it is close, a pixel or two, and settle when it leaves. Checked at most eleven times a second.
const follow = e => { stir(); if (track || tab.hidden || calm()) return; track = setTimeout(() => { track = 0; const r = me.getBoundingClientRect(); Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height * .4) < 240 ? guy.gaze(e.clientX, e.clientY) : guy.eyes(0, 0); }, 90); };
// His small signs of life: a blink every few seconds and, about twice a minute, a glance, a new expression, a shift of weight or a tap of the foot.
function life() {
  setTimeout(life, 2800 + Math.random() * 4200);
  if (document.hidden || calm()) return;
  const who = box.hidden ? guy : pal, n = Math.random(); if (who.st.zz || who.st.calc) return;
  who.blink();
  if (who !== guy || !tip.hidden || guy.st.hov || guy.st.alert || guy.busy() || Math.random() > .16) return;
  if (n < .4) { guy.eyes(n < .2 ? -3 : 3, 0); setTimeout(() => guy.eyes(0, 0), 1300); } else if (n < .6) guy.set({pick: guy.st.pick + 1}); else guy.act(n < .85 ? 'shift' : 'tap');
}
// Every second and a half: what he is standing on, whether the user has wandered off, and whether a job on the page is new to him.
function mind() {
  if (document.hidden || tab.hidden) return;
  under = covered(); stand();
  if (!guy.st.zz && tip.hidden && !guy.st.hov && Date.now() - awake > DOZE) { pending = null; guy.set({zz: true, alert: false}); }
  if (!guy.st.zz) notice();
}
// In his panel he takes in each new answer: once the typing stops, a different verdict gets its gesture and a fresh face.
function feel() {
  const tone = pal.st.tone; if (box.hidden || pal.st.calc || tone === felt) return;
  const first = felt === null; felt = tone; pal.set({pick: first ? 0 : pal.st.pick + 1}); pal.act(first ? 'pop' : {good: 'toss', fine: 'nod', warn: 'lean', bad: 'shake'}[tone]);
}
// While the user types in the panel he works it out too: eyes on the field, brows down, counting on his fingers.
function think(e) {
  const r = e.target.getBoundingClientRect(); pal.set({calc: true}); pal.gaze(r.left + r.width / 2, r.top + r.height / 2);
  clearTimeout(typing); typing = setTimeout(() => { pal.set({calc: false}); pal.eyes(0, 0); feel(); }, 900);
}
let from;
function open(set) { if (set) { s = fresh({...s, ...set}); controls(); } draw(); from = document.activeElement; tip.hidden = true; on = null; clearTimeout(hush); box.hidden = false; tab.hidden = true; box.scrollTop = 0; box.focus({preventScroll: true}); guy.set({hov: false, press: false}); clearTimeout(typing); pal.set({calc: false}); pal.eyes(0, 0); felt = null; feel(); }
function close() { box.hidden = true; tab.hidden = false; if (job && kept) { s = fresh({...s, ...kept}); controls(); } job = kept = null; draw(); under = covered(); guy.act('hop', true); if (from && from.isConnected) from.focus({preventScroll: true}); }

// ---------- on the jobs ----------
// A one-line verdict for a job card, or null when the place isn't one of the cities above. Uses his latest choices.
const label = j => {
  const o = offer(j); if (!o) return null;
  const name = CITY[o.id].name;
  if (!o.at) return {...o, tone: 'fine', text: `Pay not shown. Ask for ${k(least(o.id, s))} or more in ${name}`};
  const m = month(o.id, o.at, s), v = verdict(m.share), say = o.high > o.low && fairAsk(o.low, o.high, least(o.id, s)), top = say && verdict(month(o.id, say, s).share), left = m.left < 0 ? `short ${usd(-m.left)}` : `${usd(m.left)} left`;
  const start = o.from === 'ask' ? `Pay not shown. Your ${k(o.at)} ask: ` : o.from === 'guess' ? `If the ${k(o.low)} guess is right: ` : '', word = start ? v[1].toLowerCase() : v[1];
  // When a fair ask changes the answer, say so. The top of the range is never held up as the goal.
  return {...o, tone: v[2], text: `${start}${word} in ${name}${start ? '' : ' at ' + k(o.at)}, ${left} a month` + (top && top !== v ? `. ${top[1]} at ${k(say)}, a fair ask` : '')};
};
const title = j => [j.employer, j.title].filter(Boolean).join(', ');
// Open the budget on a job, remembering what the user was working out himself.
function look(j, l) { kept ??= {pay: s.pay, city: s.city}; job = {name: title(j), ...l}; open({city: l.id, pay: l.at || least(l.id, s) || s.pay}); }
const paint = b => { const l = label(b.job); if (!l) return false; b.className = 'pzchip ' + l.tone; b.textContent = l.text; b.onclick = () => look(b.job, l); return true; };
const chips = () => document.querySelectorAll('.pzchip').forEach(paint);
const chip = j => { const b = h('button'); b.type = 'button'; b.job = j; return paint(b) ? h('div', '', b) : null; };

const SOURCES = [
  'Taxes: 2027 rules for one single person with one job and the standard deduction, from the IRS and each state. Georgia, California\'s brackets and DC\'s deduction are still 2026, because 2027 isn\'t out. Health insurance is taken out before tax. DC and Northern Virginia assume you live where you work.',
  'Georgia may drop to 4.865% for 2027. That would add about $9 a month at $90k. Check in January.',
  'Rent: the middle of up to four listing sites (Zumper, Apartment List, RentCafe, ApartmentAdvisor), December 2026. Fort Lauderdale, West Palm Beach and Hometown had only two, so HUD\'s fiscal 2027 rent counts there as a third. Weakest: New York, San Mateo, West Palm Beach and Fort Lauderdale.',
  'New York is the whole city. Expect about $4,800 in Manhattan, $4,300 in Brooklyn and $3,650 in Queens. The Manhattan figure is partly from search results.',
  'Studios: the one-bedroom times the usual gap between the two on the same sites. Rooms: SpareRoom, July to September 2026, by metro.',
  'Power: what renters in small apartments really use (EIA survey, 2020) at September 2026 prices, plus gas for those who pay it. By state, and PG&E rates in the Bay Area.',
  'Car insurance: the middle of city quotes for full coverage and a clean record, from NerdWallet, ValuePenguin, Insurify, The Zebra and others, 2026. Some were read in search results only. Hometown, Scottsdale, Northern Virginia, Oakland and San Mateo rest on one source. A real quote beats all of these.',
  'Gas: the average of December 2025 to November 2026 by metro, from the Bureau of Labor Statistics, for 1,000 miles a month at 25 miles a gallon. Today\'s pump price is lower in most places. Las Vegas is estimated from AAA.',
  'Groceries: USDA food plans, November 2026, for a man living alone: low-cost, moderate or liberal.',
  'Everyday lines: what people living alone spent in 2025, from the Bureau of Labor Statistics, brought up to November 2026 prices line by line. It covers all ages, retired people too.',
  'City differences in groceries and services: BEA regional price levels for 2025, the newest there are.',
  'Transit: published fares, with San Francisco and Miami at their early 2027 prices. DC depends on your trip; $144 buys $4.50 rides.',
  'Health insurance: the average a worker pays for single coverage in 2026, from KFF. Renters insurance: MoneyGeek for Georgia, Arizona and Florida, about $15 elsewhere.',
  'Estimates to replace with your own: parking, tag and tolls, Uber, internet, surprises, pet and trips home.',
  'A guide for comparing jobs, not financial advice.',
];

function start() {
  document.head.append(h('style', '', CSS));
  // One click opens his bubble, a second opens the calculator. While his "!" is up the bubble starts with the job he flagged.
  tip = h('div', 'say'); tip.hidden = true; tip.setAttribute('role', 'status'); me = h('button', 'me in'); me.type = 'button'; me.setAttribute('aria-label', NAME); me.onclick = () => tip.hidden ? speak(pending) : open();
  tab = h('div', 'pz', tip, me); tab.id = 'pzTab'; guy = actor(me, stand); panel = h('div', 'set'); body = h('div');
  // The top of the panel is built once and only its words change, so the copy of him that lives there keeps moving smoothly while the user types.
  const seat = h('div'); words = h('div'); lip = h('div', 'hi', seat, words, shutter()); pal = actor(seat);
  box = h('aside', 'pz', lip, panel, body); box.id = 'pzBox'; box.hidden = true; box.tabIndex = -1; box.setAttribute('aria-label', NAME);
  document.body.append(tab, box); addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) close(); });
  try { localStorage.removeItem('purse picture'); } catch {}            // left over from when he could wear a picture
  controls(); draw();
  // He keeps quiet while the pointer is on him, so the bubble never vanishes mid-read.
  tab.onpointerenter = () => clearTimeout(hush); tab.onpointerleave = () => tip.hidden || rest();
  // Pointing at him: he perks up, and waves if he hasn't just done so. Pressing him squashes him.
  me.onpointerenter = () => { guy.set({hov: true}); if (tip.hidden && Date.now() - waved > 8000) { waved = Date.now(); guy.act('wave'); } };
  me.onpointerleave = me.onpointercancel = () => guy.set({hov: false, press: false}); me.onpointerdown = () => guy.set({press: true}); me.onpointerup = () => guy.set({press: false}); me.onfocus = me.onblur = stand;
  // Once he has hopped in: a hello, then he settles.
  me.onanimationend = e => { if (e.target === me) { me.classList.remove('in'); guy.flash('hi', null, 1500); guy.act('wave'); } };
  box.addEventListener('input', think);
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(type, stir, {passive: true, capture: true});
  addEventListener('pointermove', follow, {passive: true}); addEventListener('resize', () => { under = covered(); stand(); });
  setTimeout(life, 3000); setInterval(mind, 1500);
}
// The page hands over its data here. Drawn again only when the jobs changed and the panel isn't in use.
function feed(d) {
  floors = d.floors || floors;
  const now = {needs: (d.needs || []).length, talks: (d.interviews || []).length}, what = news(hunt, now); hunt = now; react(what);
  const live = d.jobs.filter(j => ['applied', 'unconfirmed', 'blocked'].includes(j.result) && j.reply !== 'rejected'), seen = new Set();
  const next = [...d.interviews.map(i => ({...i, stage: 'Interview'})), ...live.map(j => ({...j, stage: j.result === 'blocked' ? 'Needs you' : 'Applied'})), ...d.queue.map(j => ({...j, stage: 'In line'})), ...(d.waiting || []).map(j => ({...j, stage: 'Lead'}))]
    .filter(j => { const key = title(j).toLowerCase(); return !seen.has(key) && seen.add(key); });
  if (JSON.stringify(next) === JSON.stringify(jobs)) return;
  jobs = next; if (box && box.hidden) draw();
}
return {start, open, close, chip, feed, _: {tax, month, needed, same, where, payOf, offer, CITY, fresh, EACH, verdict, least, good, fairAsk, range, floors: f => floors = f, wear, news, faces: Object.keys(LOOKS)}};
})();
if (typeof document === 'object') Purse.start(); else module.exports = Purse._;
