// The shape of what status.py sends at /data and /door/state. Only the parts the pages use.
export type Job = {
  employer: string; title: string; url: string; location?: string; pay?: string; score?: number; scout?: string; at?: string; result?: string; reply?: string
  note?: string; why?: string; held?: string; needs?: string; ask?: string[]; answers?: [string, unknown][]; gaps?: string[]; told?: string; signup?: boolean
  flags?: string; posted?: string; place?: string; who?: string; verdict?: string; date?: string; broken?: boolean
}
export type Interview = Job & { day?: string; time?: string; prep?: string }
export type Mate = { name: string; role: string; next: string; status: string; doing?: string; since?: string; last?: string; result?: string; hold?: string; face?: string }
export type Racer = { scout: string; turf: string; points: number; found: number; applied: number; interview: number; crowns: number
  race: { place: number; points: number; leads: number; found: number; applied: number; ready?: number; interview: number; offer: number; misses: number } }
export type Pace = { plan_usd: number; daily_share: number; used: number; per_app: number; other: number; sent_today: number; awake_left: number; full_days: number; days_left: number
  read: { pct: number; at: string; since: number } | null; own: number; own_known: boolean; stop: number }
export type Learned = { what: string; good: number; of?: number; passed?: number }
export type Happening = { at: string; who: string; text: string }
export type Find = { site: string; what: string; url: string; status: string; fix?: string; asked?: string }
export type Spend = { who: string; usd: number; trips: number }
export type Hunt = {
  now: string; version: string; live: boolean; asleep: boolean; hold: string; crew: Mate[]; needs: Job[]; jobs: Job[]; queue: Job[]; waiting: Job[]; passes: Job[]; replies: Job[]
  interviews: Interview[]; events: Happening[]; board: Racer[]; crowns: { week: string; scouts: string[]; points: number }[]; deal: { pile: number; each: number; at: string }; race_ends: string
  trouble: { kind: string; at: string; text: string }[]; week: number; most: number; checked: number; stages: Record<'Applied' | 'Interviewing' | 'Closed', number>; tracker_at: string
  watch: { at: string; postings?: number; down?: string[] }; watching: { employers: number; names: string[]; looking: string[]; boards: string[]; mail: string[] }; resting: { name: string; why: string; until: string }[]
  rounds: { at: string; new: number }[]; leads: Record<string, number>; spend: { week: Spend[]; today: Spend[] }; dial: { apps: number; share: number }; pace: Pace; tight: boolean; resets: string
  learned: { up: Learned[]; down: Learned[]; trying: Learned[]; jobs: number; passed: number; resting: number; tuned_at?: string; tuned_did?: string; tuned_say?: string; answered?: { employer: string; how: string }[] }
  online?: { at: string; finds: Find[]; first_page?: string; unchecked?: string[] }
  setup_needed?: boolean
}
export type Room = { open: boolean; unsaved?: number /* finished accounts not in Bitwarden yet */; auto?: boolean /* Otis is making accounts by himself: only watch */; busy?: boolean; waiting?: number; me?: Record<string, string>; at?: number; of?: number; employer?: string; title?: string; site?: string; known?: boolean; kind?: string; found?: boolean; steps?: string; setup?: boolean }
