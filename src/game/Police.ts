import { angle, centre, dirOf, lane, LANE, tileAt } from '../world/World'
import type { Point, World } from '../world/World'
import { clamp, closestOnSegments } from './Vehicle'
import type { Vehicle, Wall } from './Vehicle'

const HALF = 1.3, WIDTH = 1.15 // half the length of its capsule, and half its width (m)
export const POLICE_SPEED = 10.4

/** A police car. It follows the roads towards the truck, and goes straight for it once it can see it. */
export class Police {
  x: number; z: number; yaw = 0; v = 0
  /** Seconds it sits still after ramming. */
  stun = 0
  delay: number
  private path: Point[] = []
  private think = 0
  private stuck = 0
  private back = 0
  wall: Wall = { x0: 0, z0: 0, x1: 0, z1: 0, r: WIDTH }
  constructor(delay: number, at: Point) { this.delay = delay; this.x = at.x; this.z = at.z; this.place() }
  get out() { return this.delay <= 0 }
  place() {
    const fx = Math.sin(this.yaw) * HALF, fz = Math.cos(this.yaw) * HALF
    Object.assign(this.wall, { x0: this.x - fx, z0: this.z - fz, x1: this.x + fx, z1: this.z + fz })
  }
  private plan(world: World, to: Point) {
    const from = tileAt(this.x, this.z), goal = tileAt(to.x, to.z), d = dirOf(this.yaw)
    let path = world.route(from, goal, d)
    for (let k = 1; !path && k < 4; k++) path = world.route(from, goal, (d + k) % 4)
    this.path = path ? lane(path, LANE) : []
  }
  step(dt: number, world: World, truck: Vehicle) {
    if (this.delay > 0) {
      this.delay -= dt
      if (this.delay <= 0) this.yaw = Math.atan2(truck.position.x - this.x, truck.position.z - this.z)
      return
    }
    const to = truck.position, near = Math.hypot(to.x - this.x, to.z - this.z)
    this.stun -= dt
    let aim: Point = to
    if (near > 25 || !world.clear(this, to, 1)) {
      if ((this.think -= dt) <= 0 || !this.path.length) { this.think = 0.6; this.plan(world, to) }
      let i = 0
      for (let k = 1; k < this.path.length; k++) if (Math.hypot(this.path[k].x - this.x, this.path[k].z - this.z) < Math.hypot(this.path[i].x - this.x, this.path[i].z - this.z)) i = k
      while (i < this.path.length - 1 && Math.hypot(this.path[i].x - this.x, this.path[i].z - this.z) < 5) i++
      aim = this.path[i] ?? centre(tileAt(to.x, to.z))
    }
    const error = angle(Math.atan2(aim.x - this.x, aim.z - this.z) - this.yaw)
    let want = this.stun > 0 ? (this.stun > 2.2 ? -4 : 0) : (near > 55 ? 12 : POLICE_SPEED) * (Math.abs(error) > 0.5 ? 0.45 : 1)
    if (near < 9 && truck.speed < 2.5) want = Math.min(want, 3)
    if (world.surfaceAt(this.x, this.z).drag > 2) want *= 0.7
    if ((this.back -= dt) > 0) want = -4
    this.v += clamp(want - this.v, -16 * dt, 7 * dt)
    this.yaw += clamp(error, -1, 1) * 3 * dt * (this.v < 0 ? -1 : Math.min(1, this.v / 3 + 0.25))
    const px = this.x, pz = this.z
    this.x += Math.sin(this.yaw) * this.v * dt; this.z += Math.cos(this.yaw) * this.v * dt
    this.place()
    for (const w of world.wallsNear(this.x, this.z, 3)) {
      if (w === this.wall) continue
      const [a, b] = closestOnSegments(this.wall.x0, this.wall.z0, this.wall.x1, this.wall.z1, w.x0, w.z0, w.x1, w.z1)
      const dx = a[0] - b[0], dz = a[1] - b[1], d = Math.hypot(dx, dz), room = WIDTH + w.r - d
      if (room > 0 && d > 1e-4) { this.x += dx / d * room; this.z += dz / d * room; this.place() }
    }
    const moved = Math.hypot(this.x - px, this.z - pz) / dt
    this.stuck = want > 2 && moved < 1 ? this.stuck + dt : 0
    if (this.stuck > 0.8) { this.back = 1; this.stuck = 0 }
  }
}
