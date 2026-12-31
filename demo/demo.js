// Demo mode for the public copy of Good Economy Simulator. The real page talks to a private server; this copy has
// none, so this file stands in for it: it serves a made-up data set, accepts every change and remembers it until the tab closes, keeps the
// dates fresh, and explains the one room that is switched off. Nothing here is real job-hunt data.
(() => {
  const real = window.fetch.bind(window)
  let made, dial = null, told = {}, ran = 0 // the made-up data, and what this visitor changed: the slider, jobs answered, and when "Run now" was pressed
  let born = 0 // when the made-up data says "now", so every date can be slid forward to the visitor's own now

  /** Slides every date and time in the data forward so the demo always looks like it happened today. */
  const freshen = (o, by) => {
    if (typeof o === 'string') {
      if (/^\d{4}-\d\d-\d\dT/.test(o)) { const t = Date.parse(o); return Number.isNaN(t) ? o : new Date(t + by).toISOString() }
      if (/^\d{4}-\d\d-\d\d$/.test(o)) return new Date(Date.parse(o + 'T12:00:00Z') + by).toISOString().slice(0, 10)
      return o
    }
    if (Array.isArray(o)) return o.map(v => freshen(v, by))
    if (o && typeof o === 'object') { const out = {}; for (const k in o) out[k] = freshen(o[k], by); return out }
    return o
  }
  const json = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

  window.fetch = async (url, opts) => {
    const path = String(url)
    if (opts && opts.method === 'POST') {                              // changes are accepted and kept for this visit only
      let sent = {}
      try { sent = JSON.parse(opts.body) } catch { /* not JSON: nothing to keep */ }
      if (path === '/dial') dial = { ...dial, ...sent }
      if (path === '/run') ran = Date.now()
      if (path === '/answer' && sent.url) told[sent.url] = sent.action
      return json({})
    }
    if (path === '/data' || path.startsWith('/data?')) {
      made ??= await (await real('data.json')).json()                  // fetched once, not every 5 seconds
      born = born || Date.parse(made.now)
      const d = freshen(made, Date.now() - born)
      // Without these two the page undid the visitor: the slider snapped back and an answered job stayed unanswered.
      if (dial) d.dial = { ...d.dial, ...dial }
      if (Date.now() - ran < 30000) d.live = true                      // a pretend round: half a minute, and it finds nothing
      for (const j of d.needs ?? []) if (told[j.url]) j.told = told[j.url]
      return json(d)
    }
    return real(url, opts)
  }

  // The sign-up room needs the private server, so its links show a note here and go nowhere.
  let note
  addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href="/door"], a[href^="/prep"]')
    if (!a) return
    e.preventDefault()
    note ??= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'demo-note', role: 'status' }))
    note.textContent = 'The sign-up room is switched off in this demo.'
    note.hidden = false
    clearTimeout(note.t); note.t = setTimeout(() => { note.hidden = true }, 3500)
  }, true)
})()
