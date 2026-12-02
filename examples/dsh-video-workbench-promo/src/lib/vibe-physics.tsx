/**
 * @dsh-video/vibe-physics — Ammo.js (Bullet physics, WASM) for deterministic Remotion frames.
 * The whole shot is pre-simulated once at a fixed 1/fps step (+ substeps), then sampled per frame.
 */
import React, { useEffect, useState } from 'react'
import { continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'

export type Vec3 = [number, number, number]
export interface PhysicsBodySpec {
  id: string
  shape?: 'box' | 'sphere' | 'cylinder' | 'capsule'
  size?: Vec3 | number
  radius?: number
  height?: number
  mass?: number
  position: Vec3
  rotation?: Vec3
  velocity?: Vec3
  angularVelocity?: Vec3
  restitution?: number
  friction?: number
  spawnFrame?: number
}
export interface PhysicsWorldSpec {
  gravity?: Vec3
  ground?: false | { y?: number; restitution?: number; friction?: number }
  bodies: PhysicsBodySpec[]
  impulses?: Array<{ frame: number; id: string; impulse: Vec3 }>
  substeps?: number
}
export interface PhysicsPose {
  p: Vec3
  q: [number, number, number, number]
  active: boolean
}
export type PhysicsTrack = Array<Record<string, PhysicsPose>>

function loadScript(src: string): Promise<void> {
  return new Promise((res, rej) => {
    const s = document.createElement('script')
    s.src = src
    s.async = true
    s.onload = () => res()
    s.onerror = () => rej(new Error('Ammo.js failed to load: ' + src))
    document.head.appendChild(s)
  })
}

let ammoPromise: Promise<any> | null = null
/** Loads public/ammo.wasm.js + ammo.wasm.wasm (copied by the plugin) once per render tab. */
export function loadAmmo(): Promise<any> {
  if (!ammoPromise) {
    ammoPromise = (async () => {
      const w = window as any
      if (typeof w.Ammo !== 'function') await loadScript(staticFile('ammo.wasm.js'))
      const factory = w.Ammo
      return await factory({ locateFile: (p: string) => staticFile(p.endsWith('.wasm') ? 'ammo.wasm.wasm' : p) })
    })()
  }
  return ammoPromise
}

function simulate(Ammo: any, spec: PhysicsWorldSpec, totalFrames: number, fps: number): PhysicsTrack {
  const v3 = (v: Vec3 | undefined, d: Vec3 = [0, 0, 0]) => {
    const a = v || d
    return new Ammo.btVector3(Number(a[0]) || 0, Number(a[1]) || 0, Number(a[2]) || 0)
  }
  const cfg = new Ammo.btDefaultCollisionConfiguration()
  const dispatcher = new Ammo.btCollisionDispatcher(cfg)
  const broadphase = new Ammo.btDbvtBroadphase()
  const solver = new Ammo.btSequentialImpulseConstraintSolver()
  const world = new Ammo.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, cfg)
  world.setGravity(v3(spec.gravity, [0, -9.81, 0]))
  if (spec.ground !== false) {
    const g = spec.ground || {}
    const shape = new Ammo.btBoxShape(new Ammo.btVector3(200, 0.5, 200))
    const t = new Ammo.btTransform()
    t.setIdentity()
    t.setOrigin(new Ammo.btVector3(0, (g.y ?? 0) - 0.5, 0))
    const body = new Ammo.btRigidBody(new Ammo.btRigidBodyConstructionInfo(0, new Ammo.btDefaultMotionState(t), shape, new Ammo.btVector3(0, 0, 0)))
    body.setRestitution(g.restitution ?? 0.35)
    body.setFriction(g.friction ?? 0.8)
    world.addRigidBody(body)
  }
  const bodies = new Map<string, any>()
  const makeShape = (b: PhysicsBodySpec) => {
    const kind = b.shape || 'box'
    const r = b.radius ?? (typeof b.size === 'number' ? b.size / 2 : 0.5)
    if (kind === 'sphere') return new Ammo.btSphereShape(r)
    if (kind === 'cylinder') return new Ammo.btCylinderShape(new Ammo.btVector3(r, (b.height ?? 1) / 2, r))
    if (kind === 'capsule') return new Ammo.btCapsuleShape(r, b.height ?? 1)
    const s: Vec3 = Array.isArray(b.size) ? b.size : [Number(b.size) || 1, Number(b.size) || 1, Number(b.size) || 1]
    return new Ammo.btBoxShape(new Ammo.btVector3(s[0] / 2, s[1] / 2, s[2] / 2))
  }
  const spawn = (b: PhysicsBodySpec) => {
    const shape = makeShape(b)
    const mass = b.mass ?? 1
    const t = new Ammo.btTransform()
    t.setIdentity()
    t.setOrigin(v3(b.position))
    if (b.rotation) {
      const q = new Ammo.btQuaternion(0, 0, 0, 1)
      q.setEulerZYX(b.rotation[2], b.rotation[1], b.rotation[0])
      t.setRotation(q)
    }
    const inertia = new Ammo.btVector3(0, 0, 0)
    if (mass > 0) shape.calculateLocalInertia(mass, inertia)
    const body = new Ammo.btRigidBody(new Ammo.btRigidBodyConstructionInfo(mass, new Ammo.btDefaultMotionState(t), shape, inertia))
    body.setRestitution(b.restitution ?? 0.3)
    body.setFriction(b.friction ?? 0.6)
    if (b.velocity) body.setLinearVelocity(v3(b.velocity))
    if (b.angularVelocity) body.setAngularVelocity(v3(b.angularVelocity))
    body.setActivationState(4)
    world.addRigidBody(body)
    bodies.set(b.id, body)
  }
  const substeps = Math.max(1, Math.min(16, Math.round(spec.substeps ?? 4)))
  const dt = 1 / Math.max(1, fps)
  const tmp = new Ammo.btTransform()
  const track: PhysicsTrack = []
  for (let f = 0; f < totalFrames; f++) {
    for (const b of spec.bodies) if ((b.spawnFrame ?? 0) <= f && !bodies.has(b.id)) spawn(b)
    for (const imp of spec.impulses || []) {
      if (imp.frame !== f) continue
      const body = bodies.get(imp.id)
      if (body) {
        body.activate()
        body.applyCentralImpulse(v3(imp.impulse))
      }
    }
    const snap: Record<string, PhysicsPose> = {}
    bodies.forEach((body, id) => {
      body.getMotionState().getWorldTransform(tmp)
      const o = tmp.getOrigin()
      const r = tmp.getRotation()
      snap[id] = { p: [o.x(), o.y(), o.z()], q: [r.x(), r.y(), r.z(), r.w()], active: Boolean(body.isActive()) }
    })
    track.push(snap)
    world.stepSimulation(dt, substeps, dt / substeps)
  }
  return track
}

const trackCache = new Map<string, PhysicsTrack>()
const pending = new Map<string, Promise<PhysicsTrack>>()

/** Deterministic Bullet simulation of the shot; null until ready (the render is delayed meanwhile). */
export function usePhysicsTrack(spec: PhysicsWorldSpec, totalFrames: number): PhysicsTrack | null {
  const { fps } = useVideoConfig()
  const key = JSON.stringify([spec, totalFrames, fps])
  const [track, setTrack] = useState<PhysicsTrack | null>(() => trackCache.get(key) || null)
  const [handle] = useState<number | null>(() => (trackCache.has(key) ? null : delayRender('Ammo.js physics pre-simulation')))
  useEffect(() => {
    if (track || handle === null) return undefined
    let alive = true
    let p = pending.get(key)
    if (!p) {
      p = loadAmmo().then((Ammo) => simulate(Ammo, spec, totalFrames, fps))
      pending.set(key, p)
    }
    p.then((res) => {
      trackCache.set(key, res)
      if (alive) setTrack(res)
      continueRender(handle)
    }).catch((err) => {
      console.error('[vibe-physics]', err)
      continueRender(handle)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return track
}

export function physicsPoseAt(track: PhysicsTrack | null, frame: number, id: string): PhysicsPose | null {
  if (!track || !track.length) return null
  const f = Math.max(0, Math.min(track.length - 1, Math.round(frame)))
  return track[f][id] || null
}

/** Quaternion → Euler angles in degrees (x, y, z), for SVG/CSS rotation. */
export function quatToEulerDeg(q: [number, number, number, number]): Vec3 {
  const [x, y, z, w] = q
  const sinr = 2 * (w * x + y * z)
  const cosr = 1 - 2 * (x * x + y * y)
  const rx = Math.atan2(sinr, cosr)
  const sinp = 2 * (w * y - z * x)
  const ry = Math.abs(sinp) >= 1 ? Math.sign(sinp) * (Math.PI / 2) : Math.asin(sinp)
  const siny = 2 * (w * z + x * y)
  const cosy = 1 - 2 * (y * y + z * z)
  const rz = Math.atan2(siny, cosy)
  const k = 180 / Math.PI
  return [rx * k, ry * k, rz * k]
}

/**
 * Side-view (orthographic x/y) SVG renderer for a physics shot. `renderBody` draws one body at its screen
 * position (px) and z-rotation (deg); `unitPx` = pixels per physics metre, `originPx` = screen point of (0, 0).
 */
export const PhysicsSvgStage: React.FC<{
  spec: PhysicsWorldSpec
  totalFrames: number
  unitPx?: number
  originPx?: [number, number]
  renderBody: (id: string, screen: { x: number; y: number; rotDeg: number; pose: PhysicsPose; spec: PhysicsBodySpec }) => React.ReactNode
  children?: React.ReactNode
}> = ({ spec, totalFrames, unitPx = 120, originPx, renderBody, children }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const track = usePhysicsTrack(spec, totalFrames)
  const o = originPx || [width / 2, height * 0.82]
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" style={{ position: 'absolute', inset: 0 }}>
      {children}
      {spec.bodies.map((b) => {
        const pose = physicsPoseAt(track, frame, b.id)
        if (!pose) return null
        const rot = quatToEulerDeg(pose.q)[2]
        return <g key={b.id}>{renderBody(b.id, { x: o[0] + pose.p[0] * unitPx, y: o[1] - pose.p[1] * unitPx, rotDeg: -rot, pose, spec: b })}</g>
      })}
    </svg>
  )
}
