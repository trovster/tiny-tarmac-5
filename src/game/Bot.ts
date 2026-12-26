import { angle, centre, dirOf, DIRS, lane, LANE, TILE, tileAt } from '../world/World'
import type { Point } from '../world/World'
import type { Run } from './Run'
import { apart, clamp } from './Vehicle'
import type { DriveInput } from './Vehicle'

const STOP = 16 // metres from the barn's bay where it starts to aim for the middle of it

/** Drives a level carefully. It proves every level can be escaped, sets the par times and drives behind the title screen. */
export class Bot {
  private line: Point[] = []
  private corners: Point[] = []
  private version = -1
  private i = 0
  private slow = 0
  private back = 0
  private run: Run
  constructor(run: Run) { this.run = run }

  private plan() {
    const { vehicle: v, target, world } = this.run, facing = dirOf(v.yaw), to = tileAt(target.x, target.z), shut = this.run.closing
    // From the next tile if it is too late to turn in this one.
    let from = tileAt(v.position.x, v.position.z)
    const [x, z] = DIRS[facing]
    for (let d = 5 - v.speed * 0.9; d < 0 && world.exits(from, shut).includes(facing); d += TILE) from = [from[0] + x, from[1] + z]
    let states = world.route(from, to, facing, shut)
    for (let k = 1; !states && k < 4; k++) states = world.route(tileAt(v.position.x, v.position.z), to, (facing + k) % 4, shut)
    states ??= []
    this.line = lane(states, LANE); this.i = 0
    this.line = [...this.line.filter(p => Math.hypot(p.x - target.x, p.z - target.z) > 6), target]
    this.corners = states.flatMap(([t, into], i) => i < states.length - 1 && states[i + 1][1] !== into ? [centre(t)] : [])
  }
  input(dt: number): DriveInput {
    const { vehicle: v, target, world } = this.run, p = v.position
    const from = (q: Point) => Math.hypot(q.x - p.x, q.z - p.z)
    if (this.version !== this.run.version || !this.line.length || from(this.line[this.i]) > 9) { this.version = this.run.version; this.plan() }
    while (this.i < this.line.length - 1 && from(this.line[this.i + 1]) <= from(this.line[this.i])) this.i++
    let k = this.i
    const look = 4.5 + v.speed * 0.25
    while (k < this.line.length - 1 && from(this.line[k]) < look) k++
    const aim = this.line[k] ?? target, yaw = v.yaw, error = from(aim) < 1.5 ? 0 : angle(Math.atan2(aim.x - p.x, aim.z - p.z) - yaw) // positive to the left
    let want = 13
    const grip = world.surfaceAt(p.x, p.z).grip
    for (const c of this.corners) {
      const ahead = (c.x - p.x) * Math.sin(yaw) + (c.z - p.z) * Math.cos(yaw)
      if (ahead > -3 && from(c) < 40) want = Math.min(want, Math.sqrt((25 + 10 * Math.max(0, from(c) - 6)) * grip))
    }
    if (Math.abs(error) > 0.6) want = Math.min(want, 4.5)
    if (from(target) < STOP) want = Math.min(want, from(target) < 1.8 || this.run.over ? 0 : Math.sqrt(7 * grip * Math.max(0.4, from(target) - 1)))
    // Traffic in the way within braking distance?
    let blocked = false
    for (let j = this.i, d = 0; j < this.line.length - 1 && d < 6 + v.speed * 1.1; j++) {
      const q = this.line[j]; d = from(q)
      if (d > 3 && world.movers.some(w => apart(q.x, q.z, q.x, q.z, w) < 1.7)) { want = Math.min(want, Math.sqrt(8 * grip * Math.max(0, d - 6))); blocked = d < 9; break }
    }
    // Stuck against something: back up for a moment with the wheels turned the other way.
    this.slow = v.speed < 0.5 && this.run.running && want > (blocked ? -1 : 0.5) ? this.slow + dt : 0
    if (this.slow > (blocked ? 4 : 0.8)) { this.back = 1.4; this.slow = 0 }
    if ((this.back -= dt) > 0) return { steer: Math.sign(error), throttle: 0, brake: 1, handbrake: 0 }
    if (Math.abs(error) > 2.2 && v.speed < 3) this.back = 1
    const speed = v.signedSpeed
    return { steer: clamp(-error * 2.2, -1, 1), throttle: speed < want ? 1 : 0, brake: speed > want + 1 || !want && speed > 0.3 ? 1 : 0, handbrake: want ? 0 : 1 }
  }
}
