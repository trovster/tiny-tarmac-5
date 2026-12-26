import { LEVELS } from '../world/Levels'
import type { Level } from '../world/Levels'
import { angle, centre, dirOf, DIRS, headingOf, TILE, tileAt, World } from '../world/World'
import type { Point, Tile } from '../world/World'
import { Police } from './Police'
import { Traffic } from './Traffic'
import { CAPACITY, closestOnSegments, TUNING, Vehicle } from './Vehicle'
import type { DriveInput } from './Vehicle'

export { LEVELS }
export const BAG_VALUE = 1000
export const KNOCK_SPEED = 4 // a hit harder than this (m/s) loses a bag
export const CAUGHT_AFTER = 2 // seconds boxed in
const GRACE = 1 // seconds before anything else can be lost
const RETRIEVE = 2.5 // seconds before a lost bag can be picked up again
const BRIBE = 30 // how far behind a police car will still stop for a dumped bag (m)
const WARNING = 2 // seconds of flashing lights before a road is shut
export const BAY = 2.6 // how near the middle of the barn's bay counts as parked (m)

export const starsFor = (level: Level, escaped: boolean, time: number, bags: number) => [escaped, escaped && bags >= level.keep, escaped && time <= level.par]
export const scoreFor = (level: Level, escaped: boolean, time: number, bags: number) =>
  escaped ? bags * BAG_VALUE + Math.max(0, Math.round(level.par * 2 - time)) * 10 : 0

export interface Loose extends Point { id: number; age: number; from: Point }
/** A road that will close. `warn` counts down once it has been set off. */
export interface Closure { tile: Tile; warn?: number; shut: boolean }
export interface RunEvent {
  type: 'warn' | 'shut' | 'knock' | 'dump' | 'pickup' | 'bump' | 'pothole' | 'felled' | 'taken' | 'ram' | 'siren' | 'honk' | 'done' | 'caught'
  at: Point; power?: number; loose?: Loose; why?: 'wall' | 'pothole' | 'police'
}

export const random = (seed: number) => () => { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
}
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const shuffled = <T>(list: T[], next: () => number) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [list[i], list[j]] = [list[j], list[i]] } return list }

/**
 * The roads that will close, in order: always the same for a level. Each is on the best way left after those before
 * it, with another way that starts in good time before it: no need to turn round or back up.
 */
export function closuresFor(world: World): Tile[] {
  const { level } = world, next = random(level.seed), shut = new Set<number>(), list: Tile[] = []
  const from = centre(level.start), to = centre(world.barn)
  while (list.length < level.closures) {
    const path = world.route(level.start, world.barn, level.dir, shut) ?? []
    const around = (t: Tile) => path.slice(0, path.findIndex(p => p[0] === t)).some(([q, d]) => {
      const before = far(centre(q), centre(t))
      return before > 24 && before < 45 && world.route(q, world.barn, d, new Set([...shut, world.key(t)]))
    })
    const choice = shuffled(path.map(p => p[0]).filter(t => far(centre(t), from) > 45 && far(centre(t), to) > 30 && !world.rough(...t)), next)
      .find(t => around(t) && list.every(o => far(centre(o), centre(t)) > 15))
    if (!choice) break
    shut.add(world.key(choice)); list.push(choice)
  }
  return list
}
/** Potholes: beside the middle of a road, one side or the other. */
export function potholesFor(world: World): Point[] {
  const next = random(world.level.seed * 7 + 3), start = centre(world.level.start)
  const tiles = shuffled(world.tiles.filter(t => world.at(...t) === '.' && far(centre(t), start) > 25 && far(centre(t), centre(world.barn)) > 25), next)
  return tiles.slice(0, world.level.potholes).map(t => { const c = centre(t); return { x: c.x + (next() - 0.5) * 5, z: c.z + (next() - 0.5) * 5 } })
}

/** One go at a level: the whole game without any drawing. */
export class Run {
  readonly level: Level
  readonly world: World
  readonly vehicle = new Vehicle()
  readonly traffic: Traffic
  readonly police: Police[]
  readonly closures: Closure[]
  readonly potholes: Point[]
  events: RunEvent[] = []
  time = 0
  running = false
  done = false
  caught = false
  /** Bags on the truck. */
  onboard = CAPACITY
  dropped: Loose[] = []
  /** How boxed in you are, 0 to CAUGHT_AFTER seconds. */
  pinned = 0
  /** How far from the truck the picture can reach (m). Police set off from further away than this. */
  sight = 65
  /** Goes up each time the roads change. */
  version = 0
  private grace = 0
  private parked = 0
  private toppled = 0
  private ids = 0
  private holes = new Map<Point, number>()

  constructor(level: Level) {
    this.level = level
    const world = this.world = new World(level)
    this.closures = closuresFor(world).map(tile => ({ tile, shut: false }))
    this.potholes = potholesFor(world)
    this.police = level.police.map(([delay, c, r]) => new Police(delay, centre([c, r])))
    this.traffic = new Traffic(level.traffic)
    this.vehicle.setBoxes(this.onboard)
    this.vehicle.reset(...this.startPose)
  }
  private get startPose(): [number, number, number] { const c = centre(this.level.start); return [c.x, c.z, headingOf(this.level.dir)] }
  get over() { return this.done || this.caught }
  get score() { return scoreFor(this.level, this.done, this.time, this.onboard) }
  get target(): Point { return centre(this.world.barn) }
  private emit(type: RunEvent['type'], more: Partial<RunEvent> = {}) { this.events.push({ type, at: { x: this.vehicle.position.x, z: this.vehicle.position.z }, ...more }) }

  step(dt: number, input: DriveInput) {
    const v = this.vehicle, { world, traffic, police } = this
    if (this.over) input = { steer: 0, throttle: 0, brake: 0, handbrake: 1 }
    else if (input.throttle || input.brake) this.running = true
    if (this.running && !this.over) this.time += dt
    world.movers = [...traffic.movers, ...police.filter(p => p.parked)].map(m => m.wall)
    v.step(dt, input, world)
    traffic.step(dt, v, [...world.barriers, ...police.filter(p => p.out).map(p => p.wall)])
    for (const m of traffic.honks) this.emit('honk', { at: { x: m.x, z: m.z } })
    this.toppled = v.up.y < 0.4 ? this.toppled + dt : 0
    if (this.toppled > 1.5 || !Number.isFinite(v.position.x)) this.recover()
    this.grace -= dt
    for (const b of this.dropped) b.age += dt
    if (this.over || !this.running) return

    for (const p of police) {
      const was = p.out
      if (p.bait) this.bribed(p)
      p.step(dt, world, v, this.others(p))
      if (!was && p.out && this.arrive(p)) this.emit('siren', { at: { x: p.x, z: p.z } })
    }
    const { wall, bump, felled } = v.events
    for (const { x, z } of felled) this.emit('felled', { at: { x, z }, power: v.speed })
    if (wall > 1) this.emit('bump', { power: wall })
    else if (bump > 0.8) this.emit('bump', { power: bump * 0.5 })
    if (wall > KNOCK_SPEED) this.knock('wall')
    this.ram(dt)
    this.holed()
    this.shutting(dt)
    this.collect()
    this.park(dt)
  }

  /** Puts a police car on the road as near to its own spot as it can be without being seen to appear. If there is nowhere, it waits. */
  private arrive(p: Police) {
    const { world, closing } = this, at = this.vehicle.position, own = { x: p.x, z: p.z }, taken = [...this.others(p), ...this.traffic.movers]
    const hidden = world.tiles.filter(t => world.at(...t) === '.' && !closing.has(world.key(t)) && far(centre(t), at) > this.sight && taken.every(o => far(centre(t), o) > TILE))
    for (const t of hidden.sort((a, b) => far(centre(a), own) - far(centre(b), own))) {
      const way = world.towards(t, tileAt(at.x, at.z))
      if (way === undefined) continue
      Object.assign(p, centre(t)); p.yaw = headingOf(way); p.place()
      return true
    }
    p.delay = 1
    return false
  }
  private others(p: Police) { return this.police.filter(o => o !== p && o.out) }
  /** From a police car to the truck: which way, and how much room there is (m), negative if they overlap. */
  private between(p: Police) {
    const { position: { x, z }, forward: f } = this.vehicle, reach = TUNING.halfLength - TUNING.halfWidth
    const [a, b] = closestOnSegments(x - f.x * reach, z - f.z * reach, x + f.x * reach, z + f.z * reach, p.wall.x0, p.wall.z0, p.wall.x1, p.wall.z1)
    const dx = a[0] - b[0], dz = a[1] - b[1], d = Math.hypot(dx, dz) || 1
    return { nx: dx / d, nz: dz / d, gap: d - TUNING.halfWidth - p.wall.r }
  }
  /** Police against the truck: a hard hit costs a bag, and staying pressed against a slow truck catches it. */
  private ram(dt: number) {
    const v = this.vehicle
    let touching = false
    for (const p of this.police) {
      if (!p.out || p.parked) continue // a parked one is in the way like any other car: see step()
      const { nx, nz, gap } = this.between(p)
      if (gap < 1.2 && p.stun <= 0 && p.chasing) touching = true
      if (gap >= 0) continue
      const closing = (Math.sin(p.yaw) * p.v - v.velocity.x) * nx + (Math.cos(p.yaw) * p.v - v.velocity.z) * nz
      p.x += nx * gap; p.z += nz * gap; p.settle(this.world, this.others(p)) // the truck is far heavier: the car gives way
      const left = this.between(p)
      if (left.gap < -1e-3) { // but not through a wall: then it is the truck that stops
        const into = Math.min(0, v.velocity.x * left.nx + v.velocity.z * left.nz)
        v.position.x -= left.nx * left.gap; v.position.z -= left.nz * left.gap
        v.velocity.x -= left.nx * into; v.velocity.z -= left.nz * into
      }
      // Against a truck that has all but stopped it doesn't bounce off: it leans on it.
      if (closing > 2 && p.stun <= 0 && p.chasing && v.speed >= 2.5) {
        v.velocity.x += nx * Math.min(closing, 9) * 0.35; v.velocity.z += nz * Math.min(closing, 9) * 0.35
        this.emit('ram', { power: closing })
        if (closing > KNOCK_SPEED + 1.5) this.knock('police')
        p.stun = 3.5; p.v = -4
      }
    }
    this.pinned = touching && v.speed < 2.5 ? this.pinned + dt : Math.max(0, this.pinned - dt * 2)
    if (this.pinned >= CAUGHT_AFTER) { this.caught = true; this.emit('caught') }
  }
  /** A car that is after a dumped bag. It takes it once it gets there, but if you take it back first the chase is on again. */
  private bribed(p: Police) {
    const bag = this.dropped.find(b => b === p.bait)
    if (bag && (!p.parked || bag.age < 0.6)) return // on its way, or the bag is still in the air
    if (bag) { this.dropped.splice(this.dropped.indexOf(bag), 1); this.emit('taken', { at: { x: bag.x, z: bag.z } }) }
    p.bait = undefined
  }
  private holed() {
    const v = this.vehicle
    for (const h of this.potholes) {
      if (far(h, v.position) > 6 || (this.holes.get(h) ?? 0) > this.time || !v.wheels.some(w => w.grounded && far(h, w.point) < 1.1)) continue
      this.holes.set(h, this.time + 1.5)
      const speed = v.speed
      v.velocity.multiplyScalar(0.78)
      v.velocity.y += Math.min(2.2, speed * 0.2)
      this.emit('pothole', { at: h, power: speed })
      if (speed > 10) this.knock('pothole')
    }
  }
  /** Whether the truck could still get to the barn with these roads shut, without turning round or backing up. It needs room to slow down for the first turn. */
  private wayOn(shut: Set<number>) {
    const { world, vehicle: v } = this, d = dirOf(v.yaw), [dx, dz] = DIRS[d]
    let t = tileAt(v.position.x, v.position.z)
    const c = centre(t), past = (v.position.x - c.x) * dx + (v.position.z - c.z) * dz
    for (let room = past + 3 + Math.max(0, v.speed ** 2 - 25) / 18; room > 0; room -= TILE) {
      const next: Tile = [t[0] + dx, t[1] + dz]
      if (!world.open(...next)) break
      if (shut.has(world.key(next))) return false
      t = next
    }
    return !!world.route(t, world.barn, d, shut)
  }
  private shutting(dt: number) {
    const v = this.vehicle
    for (const c of this.closures) {
      if (c.shut) continue
      const d = far(v.position, centre(c.tile))
      if (c.warn === undefined) {
        if (d < 52 && d > 24 && this.time > 3 && this.wayOn(new Set([...this.closing, this.world.key(c.tile)]))) { c.warn = WARNING; this.version++; this.emit('warn', { at: centre(c.tile) }) }
      } else if ((c.warn -= dt) <= 0 && d > TILE / 2 + TUNING.halfLength + 0.5 && !this.police.some(p => p.out && far(p, centre(c.tile)) < TILE / 2 + 2.5)) { // not on top of anyone
        if (!this.wayOn(this.closing)) { c.warn = 0.25; continue } // it has missed the turning: let it through, and shut the road behind it
        c.shut = true; this.world.close(c.tile); this.version++
        this.emit('shut', { at: centre(c.tile) })
      }
    }
  }
  /** Tiles that are shut or about to be. */
  get closing() { return new Set([...this.world.shut, ...this.closures.filter(c => c.warn !== undefined).map(c => this.world.key(c.tile))]) }

  private throwOff(spot: Point) {
    const { x, z } = this.vehicle.position
    const loose: Loose = { ...spot, id: ++this.ids, age: 0, from: { x, z } }
    this.onboard--; this.vehicle.setBoxes(this.onboard)
    this.dropped.push(loose); this.grace = GRACE
    return loose
  }
  /** Behind the truck, or under its tail if there is a wall there. */
  private behind(distance: number): Point {
    const v = this.vehicle, f = v.forward
    for (let d = distance; d > 0; d -= 1) { const p = { x: v.position.x - f.x * d, z: v.position.z - f.z * d }; if (this.world.clear(v.position, p, 0.8)) return p }
    return { x: v.position.x, z: v.position.z }
  }
  private knock(why: RunEvent['why']) {
    if (this.grace > 0 || !this.onboard || this.over) return
    this.emit('knock', { loose: this.throwOff(this.behind(6 + (this.ids % 3))), why })
  }
  /** Throws a bag off on purpose: for speed, and to stop the nearest police car behind, which gives up the chase to pick it up. */
  dump() {
    if (!this.onboard || this.over || this.grace > 0.6) return
    this.running = true
    const { position: at, forward: f } = this.vehicle, loose = this.throwOff(this.behind(7))
    const [car] = this.police.filter(p => p.chasing && far(p, at) < BRIBE && (p.x - at.x) * f.x + (p.z - at.z) * f.z < 0).sort((a, b) => far(a, at) - far(b, at))
    if (car) car.bait = loose
    this.emit('dump', { loose, why: car && 'police' })
  }
  private collect() {
    const v = this.vehicle, f = v.forward
    for (const b of [...this.dropped]) {
      if (b.age < RETRIEVE) continue
      const dx = b.x - v.position.x, dz = b.z - v.position.z
      if (Math.abs(dx * f.x + dz * f.z) > TUNING.halfLength + 0.9 || Math.abs(dx * f.z - dz * f.x) > TUNING.halfWidth + 0.9) continue
      this.dropped.splice(this.dropped.indexOf(b), 1)
      this.onboard++; v.setBoxes(this.onboard); this.emit('pickup', { loose: b })
    }
  }
  private park(dt: number) {
    const v = this.vehicle
    this.parked = far(v.position, this.target) < BAY && v.speed < 1.2 ? this.parked + dt : 0
    if (this.parked > 0.4) { this.done = true; this.pinned = 0; this.emit('done') }
  }
  /** Puts the truck back in the middle of the road where it is, facing on towards the barn. */
  recover() {
    const v = this.vehicle, { world } = this
    const x = Number.isFinite(v.position.x) ? v.position.x : this.startPose[0], z = Number.isFinite(v.position.z) ? v.position.z : this.startPose[1], yaw = v.yaw || 0
    let best = centre(this.level.start), near = Infinity
    for (const t of world.tiles) { const p = centre(t), d = far(p, { x, z }); if (d < near && !world.shut.has(world.key(t))) { best = p; near = d } }
    const t = tileAt(best.x, best.z), ways = world.exits(t).map(headingOf), onward = world.towards(t, world.barn)
    v.reset(best.x, best.z, onward !== undefined ? headingOf(onward) : ways.reduce((a, b) => Math.abs(angle(b - yaw)) < Math.abs(angle(a - yaw)) ? b : a, ways[0] ?? 0))
    this.toppled = 0
  }
}
