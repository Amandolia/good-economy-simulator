// What the page needs to know about pinball.js, which is plain JavaScript so the mockup can use the same file.
/** Puts a playable table inside `root`. Call stop() to take it away again. */
export function mountPinball(root: HTMLElement): { stop(): void }
export const pinballCore: unknown
