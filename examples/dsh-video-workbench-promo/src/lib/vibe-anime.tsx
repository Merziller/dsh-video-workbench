/**
 * @dsh-video/vibe-anime — Anime.js v4 timelines / staggers / easings for deterministic Remotion frames.
 */
import React, { useLayoutEffect, useRef } from 'react'
import { useCurrentFrame, useVideoConfig } from 'remotion'
import { createTimeline, createSpring, cubicBezier, eases, linear as animeLinear, stagger, steps, utils } from 'animejs'

export { createSpring as animeSpring, eases as animeEases, stagger as animeStagger, utils as animeUtils }

export type AnimeTimeline = ReturnType<typeof createTimeline>

/**
 * Anime.js timeline stage. `build(tl, root)` runs once with a PAUSED timeline; target elements inside
 * `root` (e.g. root.querySelectorAll('.bar')). The timeline is then seeked to the current frame on every
 * render, so the result is identical in every render worker.
 */
export const AnimeStage: React.FC<{
  build: (tl: AnimeTimeline, root: HTMLElement) => void
  children?: React.ReactNode
  style?: React.CSSProperties
  className?: string
}> = ({ build, children, style, className }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const tlRef = useRef<AnimeTimeline | null>(null)
  const frameRef = useRef(frame)
  frameRef.current = frame
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return undefined
    const tl = createTimeline({ autoplay: false })
    build(tl, root)
    tlRef.current = tl
    tl.seek((frameRef.current / Math.max(1, fps)) * 1000)
    return () => {
      try {
        tl.revert()
      } catch {
        // already reverted
      }
      tlRef.current = null
    }
    // build is intentionally captured once: the timeline is rebuilt only on remount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useLayoutEffect(() => {
    if (tlRef.current) tlRef.current.seek((frame / Math.max(1, fps)) * 1000)
  }, [frame, fps])
  return (
    <div ref={rootRef} className={className} style={{ position: 'absolute', inset: 0, ...style }}>
      {children}
    </div>
  )
}

/** Anime.js easing as a pure t → t function: 'outElastic(1, .5)', 'inOutExpo', 'outBounce', 'cubicBezier(.2,.8,.2,1)', 'steps(6)'. */
export function animeEase(name: string = 'outQuad'): (t: number) => number {
  const m = String(name || '').trim().match(/^([a-zA-Z]+)\s*(?:\((.*)\))?$/)
  const key = m ? m[1] : 'outQuad'
  const args = m && m[2] ? m[2].split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n)) : []
  // parametric easing factories exported next to eases (irregular() is excluded: it uses Math.random)
  const factories: Record<string, any> = { cubicBezier, steps, linear: animeLinear }
  if (factories[key] && args.length) {
    const f = factories[key](...args)
    return typeof f === 'function' ? f : (t: number) => t
  }
  const e: any = (eases as any)[key]
  if (typeof e !== 'function') return (t: number) => t
  if (args.length) {
    const f = e(...args)
    return typeof f === 'function' ? f : (t: number) => t
  }
  let probe: any
  try {
    probe = e()
  } catch {
    probe = undefined
  }
  return typeof probe === 'function' ? probe : (t: number) => Number(e(t))
}

/** Anime.js stagger evaluated for item `index` of `total` (grid / from-center / eased staggers, pure function). */
export function animeStaggerAt(index: number, total: number, value: number | [number, number], params: Record<string, any> = {}): number {
  // anime.js v4 stagger functions are called as (target, index, targetsArray, ...); pass an explicit total too
  const n = Math.max(1, Math.round(Number(total) || 1))
  const fn: any = (stagger as any)(value, { ...params, total: n })
  const v = typeof fn === 'function' ? fn(null, index, Array.from({ length: n }), 0, null) : fn
  return Number.parseFloat(String(v)) || 0
}
