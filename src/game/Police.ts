import { angle, centre, dirOf, lane, LANE, tileAt } from '../world/World'
import type { Point, World } from '../world/World'
import { clamp, closestOnSegments } from './Vehicle'
import type { Vehicle, Wall } from './Vehicle'

const HALF = 1.3, WIDTH = 1.15 // half the length of its capsule, and half its width (m)
export const POLICE_SPEED = 10.4

/** A police car. It follows the roads towards the truck, and goes straight for it once it can see it. Money on the road ends its chase. */
export class Police {
  x: number; z: number; yaw = 0; v = 0
  /** Seconds it sits still after ramming. */
  stun = 0
  delay: number
  /** A bag it has given up the chase for, until it has been picked up. */
  bait?: Point
  /** It got to the money, and stays there. */
  parked = false
  private path: Point[] = []
  private think = 0
  /** Seconds it has been trying to get away from `mark`. */
  private stuck = 0
  private mark: Point
  /** 1, or -1 to go round things on the other side, after getting stuck. */
  private keep = 1
  private back = 0
  /** Where it last was on the road. */
  private safe: Point
  wall: Wall = { x0: 0, z0: 0, x1: 0, z1: 0, r: WIDTH }
  constructor(delay: number, at: Point) { this.delay = delay; this.x = at.x; this.z = at.z; this.safe = this.mark = at; this.place() }
  get out() { return this.delay <= 0 }
  get chasing() { return this.out && !this.bait && !this.parked }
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
  /** Moves it out of anything it has driven or been pushed into. Walls come last, because they never give way, and it goes back to where it was if it has been squeezed through one. */
  settle(world: World, others: Police[]) {
    this.place()
    const solid = [...others.map(o => o.wall), ...world.wallsNear(this.x, this.z, 3)]
    for (const w of [...solid, ...solid]) { // twice, because getting out of one can put it into another
      if (w === this.wall) continue
      const [a, b] = closestOnSegments(this.wall.x0, this.wall.z0, this.wall.x1, this.wall.z1, w.x0, w.z0, w.x1, w.z1)
      const dx = a[0] - b[0], dz = a[1] - b[1], d = Math.hypot(dx, dz), room = WIDTH + w.r - d
      if (room > 0 && d > 1e-4) { this.x += dx / d * room; this.z += dz / d * room; this.place() }
    }
    const t = tileAt(this.x, this.z)
    if (world.open(...t) && !world.shut.has(world.key(t))) this.safe = { x: this.x, z: this.z }
    else { Object.assign(this, this.safe); this.place() }
  }
  /** others: the rest of the police on the road, which are as solid as any other car. */
  step(dt: number, world: World, truck: Vehicle, others: Police[] = []) {
    if (this.delay > 0) { this.delay -= dt; return }
    const to: Point = this.bait ?? truck.position, near = Math.hypot(to.x - this.x, to.z - this.z)
    this.stun -= dt
    if (this.bait && near < 4) this.parked = true
    let aim: Point = to
    if (near > 25 || !world.clear(this, to, 1)) {
      if ((this.think -= dt) <= 0 || !this.path.length) { this.think = 0.6; this.plan(world, to) }
      let i = 0
      for (let k = 1; k < this.path.length; k++) if (Math.hypot(this.path[k].x - this.x, this.path[k].z - this.z) < Math.hypot(this.path[i].x - this.x, this.path[i].z - this.z)) i = k
      while (i < this.path.length - 1 && Math.hypot(this.path[i].x - this.x, this.path[i].z - this.z) < 5) i++
      aim = this.path[i] ?? centre(tileAt(to.x, to.z))
    }
    // Round another police car, rather than into the back of it: on the nearer side, unless there is no room or it got stuck there.
    const hx = Math.sin(this.yaw), hz = Math.cos(this.yaw)
    for (const o of others) {
      const dx = o.x - this.x, dz = o.z - this.z, ahead = dx * hx + dz * hz, left = dx * hz - dz * hx
      if (ahead < 0 || ahead > 8 || Math.abs(left) > 2.8) continue
      const beside = (by: number) => ({ x: o.x + hz * by, z: o.z - hx * by }), side = (left > 0 ? -3.6 : 3.6) * this.keep
      aim = beside(world.clear(this, beside(side), WIDTH) ? side : -side)
    }
    const error = this.parked ? 0 : angle(Math.atan2(aim.x - this.x, aim.z - this.z) - this.yaw)
    let want = this.stun > 0 ? (this.stun > 2.2 ? -4 : 0) : (near > 55 ? 12 : POLICE_SPEED) * (Math.abs(error) > 0.5 ? 0.45 : 1)
    if (this.bait) want = Math.min(want, Math.sqrt(24 * Math.max(0, near - 3.4)))
    else if (near < 9 && truck.speed < 2.5) want = Math.min(want, 3)
    if (world.surfaceAt(this.x, this.z).drag > 2) want *= 0.7
    if ((this.back -= dt) > 0) want = -4
    if (this.parked) want = 0
    this.v += clamp(want - this.v, -16 * dt, 7 * dt)
    this.yaw += clamp(error, -1, 1) * 3 * dt * (this.v < 0 ? -1 : Math.min(1, this.v / 3 + 0.25))
    this.x += Math.sin(this.yaw) * this.v * dt; this.z += Math.cos(this.yaw) * this.v * dt
    this.settle(world, others)
    for (const c of world.postsNear(this.x, this.z)) if (Math.hypot(c.x - this.x, c.z - this.z) < HALF + c.r) { c.down = true; c.dx = Math.sin(this.yaw); c.dz = Math.cos(this.yaw); this.v *= 0.6 }
    const leaning = !this.bait && near < 6.5 && truck.speed < 2.5 // on a truck that has stopped, which is what it wants
    if (want <= 2 || leaning || Math.hypot(this.x - this.mark.x, this.z - this.mark.z) > 0.8) { this.mark = { x: this.x, z: this.z }; this.stuck = 0 }
    else if ((this.stuck += dt) > 0.8) { this.back = 1; this.stuck = 0; this.keep = -this.keep }
  }
}
