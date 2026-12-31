// Proves the money helper's sums, and the rules for which face Tally wears. Run after changing any number in purse.js:  node purse_test.js
// Not part of selftest.py on purpose: a wrong price must never stop a job round.
const assert = require('assert'), P = require('./purse.js'), s = P.fresh({});

// Taxes, checked by hand against the 2027 rules: [pay, state, federal, payroll, state and city].
for (const [pay, st, fed, fica, state] of [[60000, 'GA', 4952, 4590, 2245.5], [90000, 'VA', 10689.5, 6885, 4335.02], [150000, 'CO', 24375, 11475, 6189.6], [300000, 'NYC', 66946.5, 17172.6, 31019.18]]) {
  const t = P.tax(pay, st); for (const [k, v] of Object.entries({fed, fica, state})) assert(Math.abs(t[k] - v) < .03, `${st} ${pay} ${k}: ${t[k]}, expected ${v}`);
}

// Pay as scouts really write it: [text, low, high, guess, ask].
for (const [text, low, high, guess, ask] of [
  ['not listed (ask $95,000; Scottsdale floor $75k; the form has no salary field)', null, null, false, 95000],     // his floor is not their pay
  ['not posted; est. $60k-80k; ask $75,000', 60000, 80000, true, 75000], ['$110,000-$131,500 base + equity + benefits (ask $131,500)', 110000, 131500, false, 131500],
  ['$37.41/hr (~$77.8k/yr)', 77800, 77800, false, null], ['$40-50/hr (~$83.2k-$104k annualized); RH contract', 83200, 104000, false, null], ['$117k-125k 7y', 117000, 125000, false, null],
  ['$90,000 plus bonus', 90000, 90000, false, null], ['$110,000 to $130,000 plus equity', 110000, 130000, false, null], ['$80k-$90k and bonus', 80000, 90000, false, null], ['$70k-85k floor-inside-range', 70000, 85000, false, null], ['$95k + $10k sign-on bonus', 95000, 95000, false, null],
  ['Posted at $85,000 to $95,000 to start. That clears your floor; aim for the upper half.', 85000, 95000, false, null], ['not listed', null, null, false, null],
]) assert.deepStrictEqual(P.payOf(text), {low, high, guess, ask}, text);

for (const [place, id] of [['Remote US', 'wood'], ['Scottsdale, AZ (hybrid)', 'scot'], ['Tysons Corner, VA', 'arl'], ['Washington, DC', 'dc'], ['West Palm Beach, FL', 'wpb'], ['San Mateo, CA (hybrid, must be Bay Area local)', 'sm'], ['Atlanta, GA (on-site)', 'atl'], ['New York, NY 10036', 'nyc'], ['Greater Tampa Bay Area, FL', 'tampa'], ['Boise, ID', null]]) assert.strictEqual(P.where(place), id, place);

// Every city is complete, its middle figures lie inside what was found, and more pay never leaves clearly less.
for (const [id, c] of Object.entries(P.CITY)) {
  assert(c.seen[0] <= c.one && c.one <= c.seen[1] && c.studio <= c.one && c.room < c.one, id + ' rent'); if (c.quotes) assert(c.quotes[0] <= c.ins && c.ins <= c.quotes[1], id + ' insurance');
  const m = P.month(id, 100000, s), [lo, hi] = P.range(id, s, m); assert(Object.values(m.lines).every(Number.isFinite) && lo <= m.left && m.left <= hi, id);
  for (let p = 40000; p < 250000; p += 5000) assert(P.month(id, p + 5000, s).left > P.month(id, p, s).left, id + ' ' + p);
}
P.floors({'DC area': 95000}); assert.strictEqual(P.least('dc', s), Math.max(95000, P.needed('dc', s)), 'never below his own floor');
// What to ask for: [low, high, limit, ask]. The middle, or near the bottom of a very wide range.
for (const [low, high, limit, ask] of [[72500, 180700, 65000, 83000], [85000, 95000, 65000, 90000], [104000, 143000, 95000, 123000], [114000, 234000, 65000, 131000], [98960, 148440, 125000, 125000], [60000, 64000, 70000, 64000], [65000, 75000, 66000, 75000], [77800, 77800, 65000, 77800]]) assert.strictEqual(P.fairAsk(low, high, limit), ask);
// Tally's face and stance, [what is going on, face, stance]: the strongest thing wins, and sleep hides everything else.
for (const [st, face, on, tone] of [[{tone: 'good', pick: 4}, 'good1', []], [{tone: 'bad', hov: true}, 'bad0', ['hov']], [{tone: 'fine', calc: true, alert: true}, 'think', ['calc', 'alert']], [{tone: 'fine', alert: true}, 'alert', ['alert']],
  [{tone: 'warn', mask: 'hi', as: 'good', calc: true}, 'hi', ['calc'], 'good'], [{tone: 'fine', press: true, calc: true}, 'press', ['calc', 'press']], [{tone: 'bad', zz: true, press: true, alert: true, mask: 'hi'}, 'sleep', ['zz']]])
  assert.deepStrictEqual(P.wear(st), {tone: tone || st.tone, on, face}, JSON.stringify(st));
// Every face he can be asked to wear is drawn.
for (const tone of ['good', 'fine', 'warn', 'bad']) for (let pick = 0; pick < 7; pick++) assert(P.faces.includes(P.wear({tone, pick}).face), tone + pick);
for (const face of ['sleep', 'think', 'alert', 'press', 'hi']) assert(P.faces.includes(face), face);
// What he makes of the hunt moving, [before, after, reaction]: silent the first time, and an interview outranks the rest.
for (const [was, now, what] of [[null, {needs: 3, talks: 1}, null], [{needs: 3, talks: 1}, {needs: 3, talks: 1}, null], [{needs: 3, talks: 1}, {needs: 2, talks: 1}, 'done'], [{needs: 3, talks: 1}, {needs: 4, talks: 1}, 'ask'], [{needs: 3, talks: 1}, {needs: 4, talks: 2}, 'cheer'], [{needs: 3, talks: 2}, {needs: 3, talks: 1}, null]])
  assert.strictEqual(P.news(was, now), what, JSON.stringify([was, now]));
console.log('purse test passed');
