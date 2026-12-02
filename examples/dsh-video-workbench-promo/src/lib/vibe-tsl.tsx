/**
 * @dsh-video/vibe-tsl — TSL Textures (procedural Three.js Shading Language materials) rendered through
 * three/webgpu (WebGL2 backend) inside delayRender/continueRender, one deterministic frame at a time.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { continueRender, delayRender, useCurrentFrame, useVideoConfig } from 'remotion'
import { Color as ThreeColor } from 'three'
import * as THREEG from 'three/webgpu'
import * as TSLTextures from 'tsl-textures'

/** Names of the procedural textures shipped by tsl-textures (marble, wood, camouflage, planet, clouds, caustics, ...). */
export const TSL_TEXTURE_NAMES: string[] = Object.keys(TSLTextures).filter((k) => {
  const f = (TSLTextures as any)[k]
  return typeof f === 'function' && f.defaults && typeof f.defaults === 'object'
})

export interface TslTextureStageProps {
  texture: string
  params?: Record<string, any>
  shape?: 'sphere' | 'box' | 'torusKnot' | 'plane' | 'icosahedron'
  spin?: number
  tilt?: number
  zoom?: number
  metalness?: number
  roughness?: number
  emissive?: boolean
  width?: number
  height?: number
  style?: React.CSSProperties
}

// tsl-textures converts params with `instanceof Color` from the main 'three' build, so colours must come from there
function normalizeParams(params: Record<string, any> = {}): Record<string, any> {
  const out: Record<string, any> = {}
  for (const [k, v] of Object.entries(params)) {
    out[k] = typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? new ThreeColor(v) : v
  }
  return out
}

function makeGeometry(shape: string): any {
  if (shape === 'box') return new THREEG.BoxGeometry(1.6, 1.6, 1.6, 64, 64, 64)
  if (shape === 'torusKnot') return new THREEG.TorusKnotGeometry(0.75, 0.26, 256, 48)
  if (shape === 'plane') return new THREEG.PlaneGeometry(3.6, 2.1, 128, 128)
  if (shape === 'icosahedron') return new THREEG.IcosahedronGeometry(1.15, 24)
  return new THREEG.SphereGeometry(1.15, 192, 96)
}

/** A lit 3D object wearing a TSL procedural texture; rotation is driven by the frame number. */
export const TslTextureStage: React.FC<TslTextureStageProps> = (props) => {
  const frame = useCurrentFrame()
  const { fps, width: vw, height: vh } = useVideoConfig()
  const W = Math.round(props.width || vw)
  const H = Math.round(props.height || vh)
  const outRef = useRef<HTMLCanvasElement | null>(null)
  const ctxRef = useRef<{ renderer: any; scene: any; camera: any; mesh: any; glCanvas: HTMLCanvasElement } | null>(null)
  const frameRef = useRef(frame)
  frameRef.current = frame
  const [initHandle] = useState(() => delayRender('TSL texture stage init'))

  const drawFrame = async (f: number): Promise<void> => {
    const c = ctxRef.current
    if (!c) return
    const t = f / Math.max(1, fps)
    c.mesh.rotation.y = t * Math.PI * 2 * (props.spin ?? 0.06)
    c.mesh.rotation.x = (props.tilt ?? 0.22) + Math.sin(t * 0.6) * 0.08
    await c.renderer.renderAsync(c.scene, c.camera)
    const out = outRef.current
    const ctx = out ? out.getContext('2d') : null
    if (out && ctx) {
      ctx.clearRect(0, 0, out.width, out.height)
      ctx.drawImage(c.glCanvas, 0, 0, out.width, out.height)
    }
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const glCanvas = document.createElement('canvas')
        glCanvas.width = W
        glCanvas.height = H
        const renderer: any = new THREEG.WebGPURenderer({ canvas: glCanvas, antialias: true, alpha: true, forceWebGL: true } as any)
        renderer.setPixelRatio(1)
        renderer.setSize(W, H, false)
        await renderer.init()
        const scene = new THREEG.Scene()
        const camera = new THREEG.PerspectiveCamera(32, W / H, 0.1, 100)
        camera.position.set(0, 0, 5.2 / Math.max(0.2, props.zoom ?? 1))
        scene.add(new THREEG.AmbientLight(0xffffff, 0.6))
        const key = new THREEG.DirectionalLight(0xffffff, 2.4)
        key.position.set(3, 4, 5)
        scene.add(key)
        const rim = new THREEG.DirectionalLight(0xffd7a0, 1.3)
        rim.position.set(-4, 1.5, -3)
        scene.add(rim)
        const mat: any = new THREEG.MeshStandardNodeMaterial({ metalness: props.metalness ?? 0.1, roughness: props.roughness ?? 0.55 })
        const fn: any = (TSLTextures as any)[props.texture] || (TSLTextures as any).marble
        const node = fn({ ...(fn.defaults || {}), ...normalizeParams(props.params) })
        mat.colorNode = node
        if (props.emissive) mat.emissiveNode = node
        const mesh = new THREEG.Mesh(makeGeometry(props.shape || 'sphere'), mat)
        scene.add(mesh)
        if (!alive) return
        ctxRef.current = { renderer, scene, camera, mesh, glCanvas }
        await drawFrame(frameRef.current)
      } catch (err) {
        console.error('[TslTextureStage]', err)
      } finally {
        continueRender(initHandle)
      }
    })()
    return () => {
      alive = false
      const c = ctxRef.current
      ctxRef.current = null
      try {
        c?.renderer.dispose()
      } catch {
        // ignore
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useLayoutEffect(() => {
    if (!ctxRef.current) return
    const h = delayRender('TSL texture frame ' + frame)
    drawFrame(frame)
      .catch((err) => console.error('[TslTextureStage]', err))
      .finally(() => continueRender(h))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame])

  return <canvas ref={outRef} width={W} height={H} style={{ width: '100%', height: '100%', display: 'block', ...props.style }} />
}
