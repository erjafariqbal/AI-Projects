import { useEffect, useRef } from 'react'

// Slowly drifting colour blobs, a spotlight that follows the mouse, two parallax layers and
// a glossy light sweep. All motion stops when "Reduce motion" is on.
export default function Background() {
  const ref = useRef(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    let frame = 0
    let x = window.innerWidth / 2
    let y = window.innerHeight / 3
    let surface = null // the glass under the pointer, which gets a moving reflection
    const apply = () => {
      frame = 0
      if (surface?.isConnected) {
        const box = surface.getBoundingClientRect()
        surface.style.setProperty('--cx', `${x - box.left}px`)
        surface.style.setProperty('--cy', `${y - box.top}px`)
      }
      const el = ref.current
      if (!el) return
      el.style.setProperty('--mx', `${x}px`)
      el.style.setProperty('--my', `${y}px`)
      el.style.setProperty('--px', (x / window.innerWidth - 0.5).toFixed(3))
      el.style.setProperty('--py', (y / window.innerHeight - 0.5).toFixed(3))
    }
    const onMove = e => {
      x = e.clientX
      y = e.clientY
      surface = e.target.closest?.('.card, .tile, .column, .toolbar, .summary, .report-head, .panel') ?? null
      if (!frame) frame = requestAnimationFrame(apply)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div className="bg" ref={ref} aria-hidden="true">
      <div className="bg-layer bg-layer-a">
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
      </div>
      <div className="bg-layer bg-layer-b">
        <span className="blob b4" />
        <span className="blob b5" />
        <span className="blob b6" />
      </div>
      <div className="bg-aurora" />
      <div className="bg-spotlight" />
      <div className="bg-sweep" />
    </div>
  )
}
