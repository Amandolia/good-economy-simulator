// setup.tsx: 1997 InstallShield-style Setup Wizard window ("Setup Wizard") for Good Economy Simulator.
// Lets a new user upload and tweak their resume, set their target job titles / salary floor / work mode,
// connect whichever AI service they use (Claude, Antigravity, Codex, Gemini, OpenAI/OpenRouter, Ollama),
// and kick off their first hunt round — all without touching a terminal or editing JSON files.
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Art, Dot } from '@/components/bits'
import { useHunt } from '@/lib/hunt'
import './setup.css'

type ProviderInfo = { ready: boolean; bin: string; detail: string }
type SetupState = {
  setup_needed: boolean
  profile: {
    name: string; home_city: string; home_state: string; portfolio_url: string
    target_roles: string[]; skip_words: string[]; salary_floor: number
    remote_ok: boolean; local_ok: boolean; relocate_ok: boolean; relocate_cities: string[]; notes: string
  }
  resume: { filename: string; size: number; updated_at: string; has_file: boolean; text: string }
  ai: {
    engine: string; max_applications_per_day: number
    providers: Record<string, ProviderInfo>
    has_openai_key: boolean; openai_base_url: string; has_gemini_key: boolean
  }
}

const STEPS = [
  ['resume', '1. Resume', 'Upload & tweak'],
  ['hunt', '2. Your Hunt', 'Roles & pay floor'],
  ['ai', '3. AI Service', 'Sign in / connect'],
  ['launch', '4. Launch', 'Check & run'],
] as const

const ENGINE_INFO: [string, string, string, string][] = [
  ['auto', 'Auto (Recommended)', 'Uses whichever signed-in provider is available and falls back automatically.', ''],
  ['claude', 'Claude Code CLI', 'Sign in with your Anthropic / Claude account in a terminal.', 'claude login'],
  ['antigravity', 'Google Antigravity', 'Sign in with Google via the Antigravity CLI.', 'agy'],
  ['codex', 'OpenAI Codex CLI', 'Sign in with ChatGPT / OpenAI in a terminal.', 'codex login'],
  ['gemini', 'Google Gemini', 'Uses GEMINI_API_KEY (saved below) or the `gemini` CLI.', ''],
  ['openai', 'OpenAI / OpenRouter / Compatible API', 'Works with OpenAI, OpenRouter, Groq, Together, or LM Studio.', ''],
  ['ollama', 'Local Ollama (Free)', 'Runs locally on your own machine with zero API keys.', 'ollama serve && ollama pull qwen2.5:14b'],
]

const EMPTY: SetupState = {
  setup_needed: true,
  profile: {
    name: '', home_city: '', home_state: '', portfolio_url: '',
    target_roles: ['Video Producer', 'Video Editor', 'Creative Producer'],
    skip_words: ['intern', 'unpaid'], salary_floor: 75000,
    remote_ok: true, local_ok: true, relocate_ok: false, relocate_cities: [], notes: '',
  },
  resume: { filename: '', size: 0, updated_at: '', has_file: false, text: '' },
  ai: {
    engine: 'auto', max_applications_per_day: 4, providers: {},
    has_openai_key: false, openai_base_url: 'https://api.openai.com/v1', has_gemini_key: false,
  },
}

/** Reads a File as base64 (without the data-URL prefix) for JSON upload to `/api/resume`. */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
    reader.onerror = () => reject(reader.error || new Error('could not read file'))
    reader.readAsDataURL(file)
  })
}

/** Formats byte counts as human-readable KB/MB. */
const kb = (n: number) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`

/** The 1997 Setup Wizard window. `close` closes the window when the user is done. */
export function SetupWizard({ close }: { close: () => void }) {
  const { refresh } = useHunt()
  const [step, setStep] = useState(0)
  const [data, setData] = useState<SetupState>(EMPTY)
  const [demoMode, setDemoMode] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [rolesText, setRolesText] = useState(EMPTY.profile.target_roles.join(', '))
  const [skipText, setSkipText] = useState(EMPTY.profile.skip_words.join(', '))
  const [relocText, setRelocText] = useState('')
  const [openaiKey, setOpenaiKey] = useState('')
  const [geminiKey, setGeminiKey] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  /** Loads current profile, resume, criteria, and detected AI providers from `/api/setup`. */
  const load = async (quiet = true) => {
    try {
      const r = await fetch('/api/setup', { cache: 'no-store' })
      if (!r.ok) { setDemoMode(true); return }
      const got = (await r.json()) as SetupState
      setData(got)
      setRolesText(got.profile.target_roles.join(', '))
      setSkipText(got.profile.skip_words.join(', '))
      setRelocText(got.profile.relocate_cities.join(', '))
      setDemoMode(false)
      if (!quiet) toast.success('Re-checked AI services')
    } catch {
      setDemoMode(true)
    }
  }

  useEffect(() => { void load(true) }, [])

  const setProf = <K extends keyof SetupState['profile']>(k: K, v: SetupState['profile'][K]) =>
    setData(cur => ({ ...cur, profile: { ...cur.profile, [k]: v } }))

  /** Uploads a resume file (.pdf, .docx, .txt, .md) and fills the editable text well with extracted text. */
  const onFile = async (file: File | undefined) => {
    if (!file) return
    if (demoMode) { toast('Demo mode: run `python3 status.py` locally to save your resume'); return }
    setUploading(true)
    try {
      const b64 = await readBase64(file)
      const r = await fetch('/api/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, content_base64: b64 }),
      })
      const out = await r.json()
      if (!r.ok) throw new Error(out.error || 'upload failed')
      setData(cur => ({ ...cur, resume: out }))
      toast.success(out.extracted ? `Uploaded ${out.filename} and extracted text` : `Uploaded ${out.filename} — paste or tweak plain text below if needed`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not upload resume')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  /** Saves profile, resume text, criteria, and AI settings via `POST /api/setup`. */
  const saveAll = async (andRun = false) => {
    if (demoMode) {
      toast('Demo mode: clone the repo and run `python3 status.py` to save setup')
      return
    }
    setSaving(true)
    try {
      const splitList = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean)
      const payload = {
        profile: {
          ...data.profile,
          target_roles: splitList(rolesText),
          skip_words: splitList(skipText),
          relocate_cities: splitList(relocText),
        },
        resume_text: data.resume.text,
        ai: {
          engine: data.ai.engine,
          max_applications_per_day: data.ai.max_applications_per_day,
          openai_api_key: openaiKey,
          openai_base_url: data.ai.openai_base_url,
          gemini_api_key: geminiKey,
        },
      }
      const r = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const out = await r.json()
      if (!r.ok) throw new Error(out.error || 'could not save setup')
      setData(out)
      setOpenaiKey('')
      setGeminiKey('')
      await refresh()
      if (andRun) {
        const run = await fetch('/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        toast.success(run.ok ? 'Setup saved — first hunt round started!' : 'Setup saved (a round is already running)')
        close()
      } else {
        toast.success('Setup saved')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save setup')
    } finally {
      setSaving(false)
    }
  }

  const readyCount = Object.values(data.ai.providers).filter(p => p.ready).length
  const engineReady = data.ai.engine === 'auto'
    ? readyCount > 0 || Boolean(openaiKey || geminiKey)
    : Boolean(data.ai.providers[data.ai.engine]?.ready || (data.ai.engine === 'openai' && openaiKey) || (data.ai.engine === 'gemini' && geminiKey))
  const resumeReady = Boolean(data.resume.has_file || data.resume.text.trim().length > 40)
  const huntReady = Boolean(rolesText.trim())
  const activeEngine = ENGINE_INFO.find(([k]) => k === data.ai.engine) || ENGINE_INFO[0]

  return (
    <div className="wiz">
      <div className="wiz-body">
        {/* Classic 1997 InstallShield left sidebar */}
        <aside className="wiz-rail">
          <div className="wiz-brand">
            <Art name="setup" className="size-10" />
            <div>
              <b>SETUP.EXE</b>
              <span>GES &rsquo;97 Wizard</span>
            </div>
          </div>
          <ol className="wiz-steps">
            {STEPS.map(([id, title, sub], i) => {
              const ok = i === 0 ? resumeReady : i === 1 ? huntReady : i === 2 ? engineReady : (resumeReady && huntReady && engineReady)
              return (
                <li key={id}>
                  <button type="button" className={step === i ? 'active' : ''} onClick={() => setStep(i)}>
                    <Dot state={ok ? 'on' : step === i ? 'idle' : 'off'} />
                    <span><b>{title}</b><small>{sub}</small></span>
                  </button>
                </li>
              )
            })}
          </ol>
          <div className="wiz-rail-foot">
            <p>Everything stays local on your machine in gitignored files.</p>
          </div>
        </aside>

        {/* Right bevelled workspace */}
        <div className="wiz-pane">
          {demoMode && (
            <p className="wiz-banner">Preview mode: run <code>python3 status.py</code> locally to upload your resume and save settings.</p>
          )}

          {step === 0 && (
            <section className="wiz-section">
              <header className="wiz-head">
                <h3>1. Upload &amp; Tweak Your Resume</h3>
                <p>Drop in a PDF, DOCX, TXT, or Markdown resume. Your AI crew uses this text to score jobs and tailor applications.</p>
              </header>

              <div className="wiz-drop well" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void onFile(e.dataTransfer.files[0]) }}>
                <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md" className="sr-only" onChange={e => void onFile(e.target.files?.[0])} />
                <div>
                  <b>{data.resume.filename ? `Loaded: ${data.resume.filename} (${kb(data.resume.size)})` : 'No resume file uploaded yet'}</b>
                  <p>{data.resume.filename ? 'Drop a new file here to replace it, or tweak the extracted text below.' : 'Drag and drop a PDF / DOCX / TXT file here, or click Browse.'}</p>
                </div>
                <button type="button" className="btn font-bold" disabled={uploading} onClick={() => fileRef.current?.click()}>
                  {uploading ? 'Reading…' : 'Browse…'}
                </button>
              </div>

              <label className="wiz-field">
                <span>Resume text &amp; highlights (editable — tweak bullets, tools, or projects for this hunt):</span>
                <textarea
                  className="wiz-textarea well"
                  rows={10}
                  value={data.resume.text}
                  onChange={e => setData(cur => ({ ...cur, resume: { ...cur.resume, text: e.target.value } }))}
                  placeholder="Paste your resume text here, or upload a PDF/DOCX above to extract it automatically…"
                />
              </label>
            </section>
          )}

          {step === 1 && (
            <section className="wiz-section">
              <header className="wiz-head">
                <h3>2. Tune Your Job Hunt</h3>
                <p>Tell the scouts what roles to chase, what to skip, and your minimum pay floor.</p>
              </header>

              <div className="wiz-grid-2">
                <label className="wiz-field">
                  <span>Your Name</span>
                  <input className="wiz-input well" value={data.profile.name} onChange={e => setProf('name', e.target.value)} placeholder="Alex Rivera" />
                </label>
                <label className="wiz-field">
                  <span>Portfolio / LinkedIn URL</span>
                  <input className="wiz-input well" value={data.profile.portfolio_url} onChange={e => setProf('portfolio_url', e.target.value)} placeholder="https://yoursite.com" />
                </label>
                <label className="wiz-field">
                  <span>Home City</span>
                  <input className="wiz-input well" value={data.profile.home_city} onChange={e => setProf('home_city', e.target.value)} placeholder="Austin" />
                </label>
                <label className="wiz-field">
                  <span>State / Region</span>
                  <input className="wiz-input well" value={data.profile.home_state} onChange={e => setProf('home_state', e.target.value)} placeholder="TX" />
                </label>
              </div>

              <label className="wiz-field">
                <span>Target Job Titles (comma-separated)</span>
                <input className="wiz-input well" value={rolesText} onChange={e => setRolesText(e.target.value)} placeholder="Video Producer, Video Editor, Creative Producer" />
              </label>

              <div className="wiz-grid-2">
                <label className="wiz-field">
                  <span>Words to Skip (comma-separated)</span>
                  <input className="wiz-input well" value={skipText} onChange={e => setSkipText(e.target.value)} placeholder="intern, unpaid, newsroom" />
                </label>
                <div className="wiz-grid-2">
                  <label className="wiz-field">
                    <span>Min Salary ($/yr)</span>
                    <input type="number" step={5000} min={0} className="wiz-input well" value={data.profile.salary_floor} onChange={e => setProf('salary_floor', Math.max(0, Number(e.target.value) || 0))} />
                  </label>
                  <label className="wiz-field">
                    <span>Max Apps / Day</span>
                    <input type="number" min={0} max={20} className="wiz-input well" value={data.ai.max_applications_per_day} onChange={e => setData(cur => ({ ...cur, ai: { ...cur.ai, max_applications_per_day: Math.max(0, Math.min(20, Number(e.target.value) || 0)) } }))} />
                  </label>
                </div>
              </div>

              <div className="wiz-checks">
                <label><input type="checkbox" checked={data.profile.remote_ok} onChange={e => setProf('remote_ok', e.target.checked)} /> Remote</label>
                <label><input type="checkbox" checked={data.profile.local_ok} onChange={e => setProf('local_ok', e.target.checked)} /> Local / Hybrid</label>
                <label><input type="checkbox" checked={data.profile.relocate_ok} onChange={e => setProf('relocate_ok', e.target.checked)} /> Open to relocating</label>
              </div>

              {data.profile.relocate_ok && (
                <label className="wiz-field">
                  <span>Relocation Cities (comma-separated)</span>
                  <input className="wiz-input well" value={relocText} onChange={e => setRelocText(e.target.value)} placeholder="Denver, New York, Seattle" />
                </label>
              )}

              <label className="wiz-field">
                <span>Extra rules / preferences for the AI crew (optional)</span>
                <textarea className="wiz-textarea well" rows={3} value={data.profile.notes} onChange={e => setProf('notes', e.target.value)} placeholder="e.g. Prefer hands-on IC roles, skip short-term freelance contracts under 6 months…" />
              </label>
            </section>
          )}

          {step === 2 && (
            <section className="wiz-section">
              <header className="wiz-head">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3>3. Connect Your AI Service</h3>
                    <p>Pick whichever AI you already pay for or run locally. Auto uses whatever is signed in.</p>
                  </div>
                  <button type="button" className="btn" onClick={() => void load(false)}>Re-check</button>
                </div>
              </header>

              <div className="wiz-providers well" role="radiogroup" aria-label="AI Engine">
                {ENGINE_INFO.map(([key, label, desc]) => {
                  const info = data.ai.providers[key]
                  const ok = key === 'auto' ? readyCount > 0 : Boolean(info?.ready)
                  const selected = data.ai.engine === key
                  return (
                    <label key={key} className={`wiz-prov ${selected ? 'selected' : ''}`}>
                      <input type="radio" name="ai-engine" checked={selected} onChange={() => setData(cur => ({ ...cur, ai: { ...cur.ai, engine: key } }))} />
                      <Dot state={ok ? 'on' : 'idle'} />
                      <span className="min-w-0 flex-1">
                        <b>{label}</b>
                        <small>{key === 'auto' ? `${readyCount} provider(s) ready — ${desc}` : (info?.detail || desc)}</small>
                      </span>
                    </label>
                  )
                })}
              </div>

              {data.ai.engine === 'openai' && (
                <div className="wiz-secret panel">
                  <div className="wiz-grid-2">
                    <label className="wiz-field">
                      <span>API Base URL (OpenAI, OpenRouter, Groq, LM Studio…)</span>
                      <input className="wiz-input well" value={data.ai.openai_base_url} onChange={e => setData(cur => ({ ...cur, ai: { ...cur.ai, openai_base_url: e.target.value } }))} placeholder="https://api.openai.com/v1" />
                    </label>
                    <label className="wiz-field">
                      <span>API Key {data.ai.has_openai_key ? '(saved in .env ✓)' : ''}</span>
                      <input type="password" className="wiz-input well" value={openaiKey} onChange={e => setOpenaiKey(e.target.value)} placeholder={data.ai.has_openai_key ? '•••••••• (leave blank to keep)' : 'sk-...'} autoComplete="off" />
                    </label>
                  </div>
                </div>
              )}

              {data.ai.engine === 'gemini' && (
                <div className="wiz-secret panel">
                  <label className="wiz-field">
                    <span>Gemini API Key {data.ai.has_gemini_key ? '(saved in .env ✓)' : ''}</span>
                    <input type="password" className="wiz-input well" value={geminiKey} onChange={e => setGeminiKey(e.target.value)} placeholder={data.ai.has_gemini_key ? '•••••••• (leave blank to keep)' : 'AIza...'} autoComplete="off" />
                  </label>
                </div>
              )}

              {activeEngine[3] && (
                <div className="wiz-cmd well">
                  <span>Sign-in / start command:</span>
                  <code>{activeEngine[3]}</code>
                  <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(activeEngine[3]); toast.success('Command copied') }}>Copy</button>
                </div>
              )}
            </section>
          )}

          {step === 3 && (
            <section className="wiz-section">
              <header className="wiz-head">
                <h3>4. Ready to Launch</h3>
                <p>Review your setup below, then save and let your 10-agent crew start scouting.</p>
              </header>

              <ul className="wiz-check-list well">
                <li>
                  <Dot state={resumeReady ? 'on' : 'idle'} />
                  <div>
                    <b>Resume</b>
                    <span>{data.resume.filename ? `${data.resume.filename} (${data.resume.text.trim().length} chars ready)` : data.resume.text.trim() ? `Pasted text (${data.resume.text.trim().length} chars)` : 'Not uploaded yet — go back to Step 1'}</span>
                  </div>
                </li>
                <li>
                  <Dot state={huntReady ? 'on' : 'idle'} />
                  <div>
                    <b>Job Hunt Criteria</b>
                    <span>{rolesText || 'No roles set'} &middot; floor ${data.profile.salary_floor.toLocaleString()}/yr &middot; up to {data.ai.max_applications_per_day}/day</span>
                  </div>
                </li>
                <li>
                  <Dot state={engineReady ? 'on' : 'off'} />
                  <div>
                    <b>AI Service</b>
                    <span>Engine: <code>{data.ai.engine}</code> ({engineReady ? 'ready' : 'sign in or add a key in Step 3'})</span>
                  </div>
                </li>
              </ul>

              <div className="wiz-launch-box panel">
                <p>Saving writes your settings locally (<code>profile.json</code>, <code>config.json</code>, and <code>job-leads/criteria.json</code>). Duplicate-apply guards ensure the crew never applies to the same job twice.</p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button type="button" className="btn font-bold" disabled={saving} onClick={() => void saveAll(true)}>
                    {saving ? 'Saving…' : 'Save & Start First Round'}
                  </button>
                  <button type="button" className="btn" disabled={saving} onClick={() => void saveAll(false)}>
                    Save Only
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Classic 1997 Wizard bottom button bar */}
      <footer className="wiz-foot">
        <span className="wiz-progress">Step {step + 1} of {STEPS.length}</span>
        <div className="flex gap-1.5">
          <button type="button" className="btn" disabled={step === 0} onClick={() => setStep(s => Math.max(0, s - 1))}>&lt; Back</button>
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn font-bold" onClick={() => setStep(s => Math.min(STEPS.length - 1, s + 1))}>Next &gt;</button>
          ) : (
            <button type="button" className="btn font-bold" disabled={saving} onClick={() => void saveAll(false)}>{saving ? 'Saving…' : 'Finish'}</button>
          )}
          <button type="button" className="btn" onClick={close}>Close</button>
        </div>
      </footer>
    </div>
  )
}
