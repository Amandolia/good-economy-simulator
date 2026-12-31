// Starts the status page. The sign-up room starts from door-main.tsx.
import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app'
import { boot } from './lib/boot'
import './index.css'

boot() // The power-on screen and start-up sound, once per tab. It goes up first, so the desktop never flashes before it.

/** Catches a crash anywhere in the page. Without it one bad piece of data left a blank page for good, because the
 *  check that reloads the page after an update died with it. This says so, then reloads: at most once a minute, so
 *  data that keeps crashing the page cannot make it reload in a loop. */
class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  componentDidCatch(err: unknown) {
    console.error(err)
    let last = 0
    try { last = Number(sessionStorage.getItem('ges crashed')) || 0; sessionStorage.setItem('ges crashed', String(Date.now())) } catch { /* private window */ }
    setTimeout(() => location.reload(), Date.now() - last > 60_000 ? 4000 : 60_000)
  }
  render() { return this.state.broken ? <main className="mx-auto max-w-xl px-3 py-10"><section className="win win-main"><div className="win-bar"><h1 className="win-title">Good Economy Simulator</h1></div><div className="win-body p-6 text-center"><p role="alert">Something on the page broke. Reloading by itself in a moment.</p></div></section></main> : this.props.children }
}

createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>)
