// faces.js and purse.js are plain scripts loaded before the app; these are the parts it calls.
import type { Hunt, Job } from '@/types'
declare global {
  const portrait: (name: string) => string
  const Purse: { chip: (j: Job) => HTMLElement | null; feed: (d: Hunt) => void; open: () => void }
}
/** A picture packed into the code as text. */
declare module '*.webp?inline' { const src: string; export default src }
