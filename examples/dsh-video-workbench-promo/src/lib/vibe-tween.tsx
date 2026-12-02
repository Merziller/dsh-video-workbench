/**
 * @dsh-video/vibe-tween — Tween.js (official build bundled with three.js) for deterministic Remotion frames.
 */
import { useCurrentFrame, useVideoConfig } from 'remotion'
import { Easing as TweenEasing, Interpolation as TweenInterpolation, Tween } from 'three/examples/jsm/libs/tween.module.js'

export { TweenEasing, TweenInterpolation }

export interface TweenAtOptions {
  startFrame?: number
  durationFrames: number
  delayFrames?: number
  easing?: (k: number) => number
  repeat?: number
  yoyo?: boolean
  interpolation?: (v: number[], k: number) => number
}

/** Tween.js value(s) at a frame, evaluated deterministically at an explicit time. */
export function tweenAt<T extends Record<string, number>>(
  from: T,
  to: Partial<Record<keyof T, number | number[]>>,
  frame: number,
  fps: number,
  opts: TweenAtOptions,
): T {
  const obj = { ...from } as T
  const ms = (f: number): number => (f / Math.max(1, fps)) * 1000
  const tw = new Tween(obj as any).to(to as any, Math.max(1, ms(opts.durationFrames))).easing(opts.easing || TweenEasing.Quadratic.InOut)
  if (opts.delayFrames) tw.delay(ms(opts.delayFrames))
  if (opts.repeat) tw.repeat(opts.repeat)
  if (opts.yoyo) tw.yoyo(true)
  if (opts.interpolation) tw.interpolation(opts.interpolation)
  tw.start(ms(opts.startFrame || 0))
  tw.update(ms(frame))
  return obj
}

export interface TweenStep<T> {
  to: Partial<Record<keyof T, number>>
  durationFrames: number
  easing?: (k: number) => number
  holdFrames?: number
}

/** Chain of Tween.js segments (keyframe-style), each starting where the previous one ended. */
export function tweenSequence<T extends Record<string, number>>(initial: T, steps: Array<TweenStep<T>>, frame: number, fps: number, startFrame = 0): T {
  let state = { ...initial } as T
  let cursor = startFrame
  for (const step of steps) {
    const end = cursor + step.durationFrames
    if (frame >= end) {
      state = { ...state, ...(step.to as any) }
      cursor = end + (step.holdFrames || 0)
      continue
    }
    if (frame >= cursor) state = tweenAt(state, step.to as any, frame, fps, { startFrame: cursor, durationFrames: step.durationFrames, easing: step.easing })
    break
  }
  return state
}

/** Convenience hook: current frame + fps-bound tweenAt. */
export function useTween<T extends Record<string, number>>(from: T, to: Partial<Record<keyof T, number | number[]>>, opts: TweenAtOptions): T {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  return tweenAt(from, to, frame, fps, opts)
}
