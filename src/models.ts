import { Group, Mesh, MeshBasicMaterial } from 'three'
import type { BufferGeometry, Object3D } from 'three'
import { lettering } from './game/Effects'
import { KINDS } from './game/Traffic'
import type { Kind, Mover } from './game/Traffic'
import type { Police } from './game/Police'
import { clamp, CAPACITY, TUNING } from './game/Vehicle'
import type { Vehicle } from './game/Vehicle'
import { Batch, flat, shade } from './world/Shapes'
const RED = 0xdf3b30
export const DARK = 0x1b2433, STEEL = 0x8f949c, CREAM = 0xf3ead6, GLASS = 0x2c3f4d
/** How far the bed and cab stand above the chassis (m), and the underside of the bed in the body's own frame. */
const RAISE = 0.4, UNDER = 0.85, WHEEL = 0.52
const paint = flat() // shared by everything that moves
/** Moving things are lifted and warmed at night, so the truck and its boxes still stand out. */
export const vehicleMood = (glow: number) => { paint.color.setRGB(1 + glow * 2.4, 1 + glow * 1.5, 1 + glow * 0.5) }
const lamps = { head: new MeshBasicMaterial({ color: 0xfff2cf }), tail: new MeshBasicMaterial({ color: 0x7a1d1a }) }
export const solid = (b: Batch) => b.mesh(paint)

export function wheel(r: number, w: number, hub: number) {
  const b = new Batch()
  b.cylinder(DARK, r, w, { x: -w / 2, rz: -Math.PI / 2 }, 14).cylinder(hub, r * 0.55, w + 0.05, { x: -w / 2 - 0.025, rz: -Math.PI / 2 }, 8).box(STEEL, w + 0.08, r * 0.9, 0.12, { y: -r * 0.45 })
  return b.geometry()
}
/** Where each bag sits on the bed: [x, y, z, size, turn]. Bigger ones at the bottom, so all six show from above. */
const SLOTS: [number, number, number, number, number][] = [
  [-0.65, 1.1, -2.5, 1.5, 0.3], [0.65, 1.1, -2.3, 1.5, -0.4], [-0.6, 1.1, -0.75, 1.55, -0.2], [0.68, 1.1, -0.55, 1.45, 0.5], [0, 1.1, 0.7, 1.4, 0.1], [0, 2.15, -1.55, 1.45, 0.8],
]
const LAYER = [0, 0, 0, 0, 0, 1]
export const boxSize = (i: number) => SLOTS[clamp(i, 0, CAPACITY - 1)][3]

let sackShape: BufferGeometry | undefined
/** A tied sack of money, one metre across, with a pound sign on top. */
function sack() {
  if (sackShape) return sackShape
  const b = new Batch(), cloth = 0xc9a566, dark = shade(cloth, 0.72)
  // Lying on its side, so that the tied neck and the open mouth show from above.
  b.blob(cloth, 0.46, { y: 0.4, z: 0.1, sy: 0.85 })
    .cylinder(cloth, 0.24, 0.22, { y: 0.48, z: -0.26, rx: -Math.PI / 2 }, 8, 0.1)
    .cylinder(0x4a2f1c, 0.14, 0.09, { y: 0.48, z: -0.46, rx: -Math.PI / 2 }, 8)
    .cylinder(dark, 0.09, 0.2, { y: 0.48, z: -0.53, rx: -Math.PI / 2 }, 7, 0.28)
  // The £, painted on top, readable from above.
  const y = 0.83
  for (const [w, d, x, z] of [[0.09, 0.4, -0.07, 0.17], [0.28, 0.08, 0.04, 0.0], [0.24, 0.07, -0.05, 0.17], [0.38, 0.09, 0.01, 0.35]] as const) b.quad(0x1f5c38, w, d, x, z, y)
  return sackShape = b.geometry()
}
/** A bag of loot, `size` across. */
export function bagMesh(size: number) {
  const m = new Mesh(sack(), paint)
  m.scale.setScalar(size); m.castShadow = m.receiveShadow = true
  return m
}

export class Truck {
  readonly root = new Group()
  private body = new Group()
  private wheels: Object3D[] = []
  private boxes: Mesh[]
  private beacons: Mesh
  private head: Mesh
  private tail: Mesh
  private spin = 0
  /** Extra lean of each layer of boxes (rad) and its speed: each follows the one below. */
  private stack = [0, 0, 0]
  private rate = [0, 0, 0]

  constructor() {
    const base = new Batch(), b = new Batch(), head = new Batch(), tail = new Batch(), lift = -0.92
    // Chassis: stays with the wheels while the body sways above it.
    base.box(DARK, 0.3, 0.16, 0.7, { y: 0.45, z: -3.8 }).box(DARK, 1.5, 0.3, 7, { y: 0.45 }).box(DARK, 2.7, 0.34, 0.3, { y: 0.4, z: 3.55 }).box(STEEL, 0.5, 0.45, 1.2, { x: 1.1, y: 0.35, z: 0.2 }).box(STEEL, 0.5, 0.45, 1.2, { x: -1.1, y: 0.35, z: 0.2 })
    // Bed: planks, side rails and a headboard.
    b.box(0x9b3029, 2.9, 0.22, 5.3, { y: 0.85, z: -1.1 })
    for (let i = 0; i < 9; i++) b.box(shade(0x9a7550, 0.9 + (i % 3) * 0.08), 0.29, 0.06, 5.1, { x: -1.24 + i * 0.31, y: 1.06, z: -1.1 })
    for (const s of [-1, 1]) {
      b.box(RED, 0.12, 0.5, 5.3, { x: s * 1.44, y: 1.05, z: -1.1 }).box(shade(RED, 0.72), 0.16, 0.08, 5.3, { x: s * 1.44, y: 1.55, z: -1.1 })
      for (let i = 0; i < 5; i++) b.box(shade(RED, 0.72), 0.17, 0.5, 0.14, { x: s * 1.45, y: 1.05, z: -3.6 + i * 1.25 })
    }
    b.box(RED, 2.9, 0.5, 0.12, { y: 1.05, z: -3.7 }).box(CREAM, 1.6, 0.26, 0.06, { y: 1.16, z: -3.78 })
    b.box(shade(RED, 0.8), 2.9, 1.5, 0.14, { y: 1.05, z: 1.5 })
    // Cab: a fat, round-shouldered box with a big windscreen.
    b.taper(RED, 2.94, 1.15, 2.1, 2.94, 2.1, { y: 0.7, z: 2.68 }).taper(GLASS, 2.84, 0.78, 2.1, 2.5, 1.0, { y: 1.85, z: 2.58 })
    b.taper(0x7fa3b0, 2.3, 0.64, 2.14, 2.06, 1.16, { y: 1.93, z: 2.62 }) // sky in the windscreen
    b.taper(RED, 2.58, 0.24, 1.24, 2.4, 1.02, { y: 2.6, z: 2.42 }).box(CREAM, 0.5, 0.03, 0.96, { y: 2.83, z: 2.42 }).box(CREAM, 2.96, 0.16, 2.12, { y: 1.5, z: 2.68 })
    for (const s of [-1, 1]) {
      b.box(RED, 0.12, 0.85, 0.12, { x: s * 1.32, y: 1.84, z: 3.52, rx: -0.6 }).box(RED, 0.12, 0.85, 0.12, { x: s * 1.3, y: 1.84, z: 1.75 })
      b.box(DARK, 0.4, 0.07, 0.07, { x: s * 1.62, y: 2.1, z: 3.3 }).box(DARK, 0.1, 0.5, 0.34, { x: s * 1.78, y: 1.8, z: 3.3 })
      head.box(0xffffff, 0.5, 0.3, 0.1, { x: s * 1.02, y: 0.98, z: 3.72 })
      tail.box(0xffffff, 0.42, 0.18, 0.08, { x: s * 1.15, y: 0.88, z: -3.78 })
    }
    b.box(DARK, 1.3, 0.42, 0.08, { y: 0.88, z: 3.73 }).cylinder(STEEL, 0.13, 2.1, { x: -1.22, y: 1.1, z: 1.68 }, 8).cylinder(DARK, 0.16, 0.2, { x: -1.22, y: 3.2, z: 1.68 }, 8)
    b.box(DARK, 1.5, 0.08, 0.34, { y: 2.84, z: 2.08 })
    b.box(DARK, 2, RAISE, 6.6, { y: UNDER - RAISE, z: -0.2 }) // the frame, never taller than the bed's floor
    const lights = new Batch()
    for (const s of [-1, 1]) lights.cylinder(0xff9d2e, 0.17, 0.2, { x: s * 0.55, y: 2.92, z: 2.08 }, 8)
    this.beacons = lights.mesh(new MeshBasicMaterial({ vertexColors: true }), false)
    this.head = head.mesh(lamps.head.clone(), false); this.tail = tail.mesh(lamps.tail.clone(), false)
    this.boxes = SLOTS.map(() => bagMesh(1))
    this.body.add(solid(b), this.head, this.tail, this.beacons, ...this.boxes)
    const chassis = solid(base), g = wheel(WHEEL, 0.44, CREAM)
    this.wheels = [[-1, TUNING.rearAxle], [1, TUNING.rearAxle], [-1, TUNING.frontAxle], [1, TUNING.frontAxle]].map(([s, z]) => {
      const pivot = new Group(), m = new Mesh(g, paint)
      m.castShadow = true; pivot.add(m); pivot.position.set(s * TUNING.wheelX, 0, z); return pivot
    })
    chassis.position.y = lift; this.body.position.y = lift + RAISE
    this.root.add(chassis, this.body, ...this.wheels)
  }
  /** World position of a box slot, for boxes hopping on and off. */
  slot(i: number) {
    const [x, y, z] = SLOTS[clamp(i, 0, CAPACITY - 1)]
    this.root.updateMatrixWorld()
    return this.body.localToWorld(this.root.position.clone().set(x, y, z))
  }
  /** Headlamps on or off. */
  lights(on: boolean) { (this.head.material as MeshBasicMaterial).color.set(on ? 0xfff2cf : 0x8f8b80) }
  /**
   * The highest a wheel's middle can be drawn: just under the bed as it leans. A hard sway would carry the wheels up through
   * the planks, so past this they sink into the road instead, which can't be seen from above. See "wheels" in tests/sim.test.mjs.
   */
  private ceiling(x: number) {
    const a = this.body.rotation.z, low = x - Math.sign(a) * 0.25 // the edge of the tyre that the bed comes down on
    return this.body.position.y + UNDER * Math.cos(a) + (low + UNDER * Math.sin(a)) * Math.tan(a) - WHEEL - 0.02
  }
  update(v: Vehicle, alpha: number, dt: number, bags: number, time: number) {
    const { position, rotation } = v.interpolated(alpha)
    this.root.position.copy(position); this.root.quaternion.copy(rotation)
    this.body.rotation.z = v.roll - v.lean
    this.stack.forEach((_, i) => { // each layer chases the one below: further, and a little later
      const goal = (i ? this.stack[i - 1] : 0) + v.lean * 0.3
      this.rate[i] += ((goal - this.stack[i]) * 90 - this.rate[i] * 7) * dt
      this.stack[i] += this.rate[i] * dt
    })
    this.boxes.forEach((m, i) => {
      const [x, y, z, , turn] = SLOTS[i], tilt = this.stack[LAYER[i]]
      m.visible = i < bags
      m.scale.setScalar(SLOTS[i][3])
      m.position.set(x + Math.sin(tilt) * (0.5 + LAYER[i] * 1.1), y, z)
      m.rotation.set(0, turn, -tilt * 0.8)
    })
    this.spin += v.signedSpeed * dt / WHEEL
    this.wheels.forEach((w, i) => {
      w.position.y = Math.min(v.wheels[i].mount.y - v.wheels[i].length + 0.09, this.ceiling(w.position.x))
      w.rotation.set(0, i > 1 ? -v.steerAngle : 0, 0); w.children[0].rotation.x = this.spin
    })
    ;(this.tail.material as MeshBasicMaterial).color.set(v.reversing ? 0xffffff : v.braking ? 0xff4a3a : 0x7a1d1a)
    ;(this.beacons.material as MeshBasicMaterial).color.setScalar(v.reversing ? 0.55 + 0.6 * Math.max(0, Math.sin(time * 9)) : 0.6)
  }
}

type Build = (b: Batch, colour: number) => void
const windows = (b: Batch, w: number, l: number, y: number, h: number) => { for (const s of [-1, 1]) for (let z = -l / 2 + 0.6; z < l / 2 - 0.3; z += 1.15) b.box(GLASS, 0.06, h, 0.85, { x: s * w / 2, y, z }) }
const saloon = (b: Batch, c: number) => b.taper(c, 2.1, 0.75, 3.9, 1.98, 3.7, { y: 0.35 }).taper(GLASS, 1.86, 0.55, 2.3, 1.45, 1.45, { y: 1.1, z: -0.25 }).taper(c, 1.5, 0.14, 1.5, 1.25, 1.2, { y: 1.64, z: -0.25 })
  .box(STEEL, 2, 0.2, 0.16, { y: 0.4, z: 1.97 }).box(STEEL, 2, 0.2, 0.16, { y: 0.4, z: -1.97 })
const BODIES: Record<Kind, Build> = {
  bus(b, c) {
    b.box(c, 2.6, 1.1, 8.6, { y: 0.4 }).box(CREAM, 2.6, 1.5, 8.5, { y: 1.5 }).taper(shade(CREAM, 0.96), 2.6, 0.22, 8.5, 2.2, 8, { y: 3 })
    windows(b, 2.62, 8, 1.6, 1.05)
    b.box(GLASS, 2.3, 1.1, 0.08, { y: 1.6, z: 4.27 }).box(c, 2.2, 0.03, 1.4, { y: 3.22, z: 2.9 })
    for (const z of [-2, 0.4]) b.box(shade(CREAM, 0.8), 1.3, 0.14, 1.3, { y: 3.22, z })
  },
  van(b, c) {
    b.box(c, 2.3, 1.1, 5.6, { y: 0.35 }).box(c, 2.3, 1.1, 4.2, { y: 1.4, z: -0.7 }).taper(GLASS, 2.2, 0.8, 1.4, 2, 0.6, { y: 1.45, z: 2 }).box(shade(c, 0.8), 2, 0.1, 3.8, { y: 2.5, z: -0.7 })
  },
  car: saloon,
}
/** A car, van or bus going about its business: oversized, and it sways too. */
export class TrafficModel {
  readonly root = new Group()
  protected body = new Group()
  private wheels: Mesh[] = []
  private brakes: Mesh
  private spin = 0
  constructor(kind: Kind, colour: number, build = BODIES[kind], { length, width, axle }: { length: number; width: number; axle: number } = KINDS[kind], hub = STEEL) {
    const b = new Batch(), head = new Batch(), tail = new Batch(), r = kind === 'car' ? 0.4 : 0.48, g = wheel(r, 0.34, hub)
    build(b, colour)
    for (const s of [-1, 1]) { head.box(0xffffff, 0.42, 0.24, 0.08, { x: s * (width / 2 - 0.36), y: 0.72, z: length / 2 + 0.02 }); tail.box(0xffffff, 0.34, 0.2, 0.08, { x: s * (width / 2 - 0.3), y: 0.75, z: -length / 2 - 0.02 }) }
    for (const s of [-1, 1]) for (const z of [-axle, axle]) { const w = new Mesh(g, paint); w.position.set(s * (width / 2 - 0.2), r, z); w.castShadow = true; this.wheels.push(w); this.root.add(w) }
    this.brakes = tail.mesh(lamps.tail.clone(), false)
    this.body.add(solid(b), head.mesh(lamps.head, false), this.brakes)
    this.root.add(this.body)
  }
  protected roll(v: number, dt: number) {
    this.spin += v * dt / 0.48
    for (const w of this.wheels) w.rotation.x = this.spin
    ;(this.brakes.material as MeshBasicMaterial).color.set(Math.abs(v) < 0.3 ? 0xff4a3a : 0x7a1d1a)
  }
  update(m: Mover, dt: number) {
    this.root.position.set(m.x, 0, m.z); this.root.rotation.y = m.yaw; this.body.rotation.z = -m.lean
    this.roll(m.v, dt)
  }
}

const WHITE = 0xf4f3ee, NAVY = 0x1f3a8a, LIME = 0xe8e23a
const POLICE_SIZE = { length: 4.9, width: 2.4, axle: 1.5 } // as big as it feels: see Police.ts
/** Built like the truck: a fat, round-shouldered cab with sky in the windscreen, a pale band, mirrors and dark bumpers. */
const policeBody: Build = b => {
  b.box(DARK, 2, 0.3, 4.5, { y: 0.3 }).taper(WHITE, 2.4, 0.66, 4.7, 2.4, 4.6, { y: 0.44 })
  // Blue and yellow checks along both sides, standing out enough to show from above.
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) for (const k of [0, 1]) b.box((i + k) % 2 ? NAVY : LIME, 0.1, 0.24, 0.57, { x: s * 1.21, y: 0.6 + k * 0.24, z: -2 + i * 0.57 })
  // Bonnet and boot, each with a navy panel, and a raised middle.
  b.taper(WHITE, 2.3, 0.14, 1.42, 2.1, 1.3, { y: 1.1, z: 1.58 }).box(NAVY, 2.12, 0.02, 0.34, { y: 1.235, z: 2.02 }).taper(shade(WHITE, 0.9), 1.1, 0.07, 0.8, 0.95, 0.7, { y: 1.22, z: 1.42 })
  b.taper(WHITE, 2.3, 0.12, 0.8, 2.1, 0.7, { y: 1.1, z: -1.9 }).box(NAVY, 2.12, 0.02, 0.3, { y: 1.215, z: -2 })
  b.taper(GLASS, 2.24, 0.68, 2.6, 1.9, 1.62, { y: 1.1, z: -0.3 }).taper(0x7fa3b0, 1.86, 0.54, 2.66, 1.6, 1.72, { y: 1.17, z: -0.28 })
  b.taper(WHITE, 1.98, 0.2, 1.84, 1.8, 1.62, { y: 1.74, z: -0.3 })
  for (const s of [-1, 1]) {
    b.box(WHITE, 0.12, 0.84, 0.12, { x: s * 1.03, y: 1.08, z: 0.92, rx: -0.62 }).box(WHITE, 0.12, 0.84, 0.12, { x: s * 1.03, y: 1.08, z: -1.52, rx: 0.62 }).box(WHITE, 0.12, 0.7, 0.14, { x: s * 1.02, y: 1.1, z: -0.3 })
    b.box(DARK, 0.3, 0.07, 0.07, { x: s * 1.3, y: 1.25, z: 0.72 }).box(DARK, 0.12, 0.3, 0.24, { x: s * 1.46, y: 1.12, z: 0.72 })
    b.box(DARK, 0.1, 0.5, 0.12, { x: s * 0.5, y: 0.42, z: 2.54 }) // push bar
  }
  b.box(DARK, 2.46, 0.3, 0.26, { y: 0.36, z: 2.36 }).box(DARK, 2.46, 0.3, 0.26, { y: 0.36, z: -2.36 }).box(DARK, 1.2, 0.24, 0.06, { y: 0.74, z: 2.34 }).box(STEEL, 1.3, 0.1, 0.1, { y: 0.84, z: 2.54 })
  b.box(CREAM, 0.8, 0.2, 0.05, { y: 0.42, z: 2.5 }).box(LIME, 0.8, 0.2, 0.05, { y: 0.42, z: -2.5 })
  b.box(DARK, 1.76, 0.1, 0.56, { y: 1.93, z: 0.06 }) // under the lights
}
const lamp = (colour: number, x: number) => new Batch().box(0xffffff, 0.74, 0.26, 0.42, { x, y: 2.02, z: 0.06 }).box(0xffffff, 0.3, 0.12, 0.06, { x: x * 0.8, y: 0.8, z: 2.38 }).mesh(new MeshBasicMaterial({ color: colour }), false)
export class PoliceModel extends TrafficModel {
  private red = lamp(0xff2a2a, -0.44)
  private blue = lamp(0x2a6aff, 0.44)
  constructor() {
    super('van', WHITE, policeBody, POLICE_SIZE, CREAM)
    const name = lettering('POLICE', '#1f3a8a', 1.5)
    name.position.set(0, 1.95, -0.68); this.body.add(this.red, this.blue, name)
  }
  /** The red and blue lights take turns, unless it has given up. */
  blink(time: number, lit = true) {
    const on = Math.floor(time * 6) % 2 === 0
    ;(this.red.material as MeshBasicMaterial).color.set(lit && on ? 0xff3a2a : 0x6a1410); (this.blue.material as MeshBasicMaterial).color.set(lit && !on ? 0x3a8aff : 0x14286a)
  }
  chase(p: Police, dt: number, time: number) {
    this.root.visible = p.out
    this.root.position.set(p.x, 0, p.z); this.root.rotation.y = p.yaw
    this.roll(p.v, dt); this.blink(time, !p.parked)
  }
}

/** The barriers across the roads into a closed tile. */
export class Roadblock {
  readonly root = new Group()
  /** sides: the ways into the tile, 0 east, 1 south, 2 west, 3 north. */
  constructor(at: { x: number; z: number }, sides: number[]) {
    const b = new Batch()
    for (const d of sides) {
      b.offset = { x: at.x + [5, 0, -5, 0][d], z: at.z + [0, 5, 0, -5][d], ry: d % 2 ? 0 : Math.PI / 2 }
      for (const x of [-3.6, 0, 3.6]) b.box(STEEL, 0.2, 0.9, 1, { x })
      for (let i = 0; i < 10; i++) b.box(i % 2 ? CREAM : RED, 0.96, 0.55, 0.35, { x: -4.32 + i * 0.96, y: 0.75 })
      for (const x of [-4.4, 4.4]) b.cylinder(0xf07a22, 0.35, 0.9, { x }, 8, 0.1)
    }
    this.root.add(solid(b))
  }
  /** shut: false while it is only a warning: the barriers flicker, because you can still drive through. */
  update(time: number, shut: boolean) { this.root.visible = shut || Math.floor(time * 8) % 2 === 0 }
}
