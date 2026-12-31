// Guts' sword, the Dragonslayer, lying under the title. The drawing is made by web/art/sword.py and baked by web/art/bake.mjs.
// The picture is packed into the page's own code ("?inline") and painted onto a canvas. A plain <img> would not do: the
// page's security rule (Content-Security-Policy in status.py) refuses embedded pictures, and this way it can stay strict.
import { useEffect, useRef } from 'react'
import { cn } from 'cn'
import picture from '@/assets/sword.webp?inline'

/** The sword on its side, hilt on the left. Decoration only, so screen readers skip it. */
export function Dragonslayer({ className }: { className?: string }) {
  const spot = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const bytes = Uint8Array.from(atob(picture.split(',')[1]), c => c.charCodeAt(0))
    createImageBitmap(new Blob([bytes], { type: 'image/webp' })).then(sword => spot.current?.getContext('2d')?.drawImage(sword, 0, 0)).catch(console.error)
  }, [])
  return <canvas ref={spot} width={1500} height={222} aria-hidden className={cn('h-auto', className)} />
}
