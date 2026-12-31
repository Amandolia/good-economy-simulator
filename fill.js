// Runs inside a sign-up or sign-in page of a known hiring site (door.py swaps Drew's details in for the word ME below and runs it
// again every second and a half until the form has gone off). No AI is involved anywhere in this file.
//
// What it does, in order:
//   0. picks "Sign in with email" on a page that first asks how to sign in (Workday)
//   1. opens the "create an account" form when the page starts on a sign-in form
//   2. fills in his email, name and phone, and picks the United States where a sign-up form asks for a country
//   3. ticks the account terms, or accepts them in the window they open in (SuccessFactors), and unticks marketing that came ticked
//   4. types the password door.py made for this site into both password boxes (since 2026-12-28, Drew's request)
//   5. presses the button that makes the account, once everything required is filled
//   6. on a sign-in page of an account the crew made earlier: fills the login and password and signs in
//
// What it never does: read a password out of the page, join a mailing list, or press anything while an "I am human"
// check is showing. Those checks, and emailed codes, stay with Drew.
//
// It answers door.py with {did, login}: `did` is '' (nothing), 'opened', 'filled', 'human', 'sent' or 'signed';
// `login` is the name it put in the username box, so the account book knows what to sign in with.
(() => {
  const me = ME, seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 40 && r.height > 8 && r.left > -5 && s.visibility !== 'hidden' && +s.opacity > .1; };
  const all = q => [...document.querySelectorAll(q)].filter(seen), secrets = all('input[type=password]');
  // The thing to press that carries one of these words. Workday lays an unseen "click filter" over its buttons and only
  // listens there, so that is looked for first, by size alone (it may be see-through).
  const button = words => [...document.querySelectorAll('[data-automation-id=click_filter]')].filter(e => e.getBoundingClientRect().width > 40).concat(all('button, input[type=submit], [role=button]'))
    .find(e => words.test((e.innerText || e.value || e.getAttribute('aria-label') || '').trim()) && !e.disabled);
  // Sets a box the way the page's own code notices.
  const put = (box, words) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, words); for (const what of ['input', 'change', 'blur']) box.dispatchEvent(new Event(what, {bubbles: true})); };
  const about = box => [box.name, box.id, box.autocomplete, box.placeholder, box.getAttribute('aria-label'), ...[...(box.labels || [])].map(l => l.innerText),
    ...(box.getAttribute('aria-labelledby') || '').split(' ').map(i => (document.getElementById(i) || {}).innerText)].filter(Boolean).join(' ');
  const human = all('iframe').some(f => /captcha|challenge|incapsula|turnstile/i.test(f.src + f.title));
  let login = '';
  const say = did => ({did, login});

  // 1. A sign-in form with a "Create Account" link: press the link, once. Two password boxes mean the sign-up form is already open.
  if (me.create && secrets.length === 1 && !secrets[0].value && !window.__opened) {
    const link = all('a, button:not([type=submit]), [role=button], [role=link]').find(e => /^(or )?(create (an |a new |your |new )?account|register( now)?|sign up|not a registered user yet\??)$/i.test((e.innerText || '').trim()));
    if (link) { window.__opened = true; link.click(); return say('opened'); }
  }
  // 0. A page that only offers ways to sign in (Workday: Google, LinkedIn or email): take "with email", once.
  if (!secrets.length && !window.__chose) {
    const way = all('a, button, [role=button]').find(e => /^(sign in|sign up|log ?in|continue) with e-?mail$/i.test((e.innerText || '').trim()));
    if (way) { window.__chose = true; way.click(); return say('opened'); }
  }
  if (!secrets.length) return say('');                       // only a page that asks for a password is a sign-up or sign-in form

  // 2. Fill the empty boxes it is sure about, each one once, so whatever Drew clears stays clear.
  //    A "username" box gets his email, unless the form asks for the email separately: then it wants a plain name
  //    (Bowdoin's says "cannot include special characters"), and gets his name in small letters.
  const boxes = all('input:not([type]), input[type=text], input[type=email]');
  const isUser = t => /user ?-?_?name|userid|login/i.test(t), isMail = t => /e-?mail/i.test(t);
  const both = boxes.some(b => isUser(about(b)) && !isMail(about(b))) && boxes.some(b => isMail(about(b)) && !isUser(about(b)));
  let done = 0;
  for (const box of boxes) {
    const t = about(box);
    if (/middle|prefer|search|maiden|company|leave .*blank|robot/i.test(t)) continue;
    const plain = isUser(t) && !isMail(t);
    const words = plain ? (me.signin && me.login) || (both && me.user) || me.email : isMail(t) ? me.email : /first|given/i.test(t) ? me.first : /last|family|surname/i.test(t) ? me.last : /phone|mobile/i.test(t) && !/ext|type|code/i.test(t) ? me.phone || '' : '';
    if (plain || (isMail(t) && secrets.length === 1)) login = login || box.value || words;
    if (!words || box.value || box.dataset.filled || box.readOnly || box.disabled) continue;
    box.dataset.filled = 1;
    put(box, words);
    done++;
  }

  // 6. Signing in to an account the crew made: one password box, and door.py only sends `signin` with its own account.
  if (me.signin) {
    if (secrets.length !== 1 || !me.password) return say(done ? 'filled' : '');
    if (human) return say('human');
    if (!secrets[0].value && !secrets[0].dataset.filled) { secrets[0].dataset.filled = 1; put(secrets[0], me.password); return say('filled'); }
    const go = button(/^(sign in|log ?in|submit|continue)$/i);
    if (go && secrets[0].value && !window.__sent) { window.__sent = true; go.click(); return say('signed'); }
    return say(done ? 'filled' : '');
  }
  if (!me.create || secrets.length !== 2) return say(done ? 'filled' : '');   // a sign-up form asks for the password twice

  // 3. The account terms. Anything about marketing, alerts or texts is left alone.
  for (const box of [...document.querySelectorAll('input[type=checkbox]')]) {
    if (box.closest(':is([class*=cookie i], [id*=cookie i]):not(body, html)') || /cookie/i.test(box.id + box.name)) continue;      // cookie settings also say "consent"; they stay as they are
    const t = [...[...(box.labels || [])].map(l => l.innerText), box.getAttribute('aria-label'), box.name, box.id, (box.closest('label, [role=group], p, li, div') || {}).innerText].filter(Boolean).join(' ').slice(0, 400);
    // Mail he never asked for, ticked before he got here (Cox Media does this): off, once.
    if (box.checked && !box.dataset.filled && /marketing|newsletter|promot|new job posting|job alert/i.test(t) && !/terms|privacy|agree|consent/i.test(t)) { box.dataset.filled = 1; box.click(); continue; }
    if (box.checked || box.dataset.filled || !/terms|privacy|agree|consent|acknowledge|i understand/i.test(t) || /market|newsletter|alert|text message|\bsms\b|offers|promot|talent (community|network)|notif|other (jobs|opportunit)/i.test(t)) continue;
    box.dataset.filled = 1; box.click(); done++;
  }

  // Country lists (home and phone code): the United States, once. The privacy window below won't open without it.
  for (const list of all('select')) {
    if (list.value || list.dataset.filled || !/country/i.test(about(list))) continue;
    const us = [...list.options].find(o => /^united states( of america)?( \(\+1\))?$/i.test(o.text.trim()));
    if (us) { list.dataset.filled = 1; list.value = us.value; list.dispatchEvent(new Event('change', {bubbles: true})); done++; }
  }
  // Terms behind a "Read and accept" link: open the window, then press Accept inside it. Only inside it, so a cookie banner's
  // button is never the one pressed. Nothing is sent until this is done.
  const terms = all('a, button, [role=button]').find(e => /^read and accept .*(privacy|terms)/i.test((e.innerText || '').trim()));
  if (terms && window.__terms !== 'accepted') {
    window.__since = 0;
    const yes = all('[role=dialog] button, .dialogBoxWrapper button').find(e => /^(accept|i accept|agree|i agree)$/i.test((e.innerText || '').trim()));
    if (window.__terms && yes) { window.__terms = 'accepted'; yes.click(); }
    else if (!window.__terms && !done) { window.__terms = 'open'; terms.click(); }     // `!done`: a round later, once the country has settled
    return say('filled');
  }

  // 4. The password door.py made for this site, in both boxes, once. Boxes Drew (or Bitwarden) already filled are left alone.
  if (me.password && !secrets[0].value && !secrets[1].value && !secrets[0].dataset.filled) {
    for (const box of secrets) { box.dataset.filled = 1; put(box, me.password); }
    done++;
  }

  // 5. Both password boxes filled, alike and unchanged for a moment: make the account, once. With a password of our own
  //    a second and a half is enough; one Drew picked in Bitwarden gets four seconds, time to save it there.
  const same = secrets[0].value.length >= 8 && secrets[0].value === secrets[1].value;
  if (human) return say('human');
  if (!same || all('input[required], select[required], input[aria-required=true], select[aria-required=true]').some(e => e.type === 'checkbox' ? !e.checked : !e.value)) window.__since = 0;
  else if (!window.__since) window.__since = Date.now();
  else if (Date.now() - window.__since > (me.password ? 1500 : 4000) && !window.__sent) {
    const go = button(/^(create( an| my)? (account|profile)|register|sign up|submit)$/i);
    if (go) { window.__sent = true; go.click(); return say('sent'); }
  }
  return say(done ? 'filled' : '');
})()
