import { apart } from '../game/Vehicle'
import type { Ground, Post, Surface, Wall } from '../game/Vehicle'
import type { Level } from './Levels'
import { seeded } from './Shapes'

export const TILE = 10
export const LANE = 1.5 // how far left of the middle of the road to drive (m)
export type Tile = readonly [col: number, row: number]
export interface Point { x: number; z: number }
/** East, south, west, north: turning right adds one. */
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const
export const centre = ([col, row]: Tile): Point => ({ x: col * TILE, z: row * TILE })
export const tileAt = (x: number, z: number): Tile => [Math.round(x / TILE), Math.round(z / TILE)]
export const headingOf = (d: number) => Math.atan2(DIRS[d][0], DIRS[d][1])
export const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
/** Nearest compass direction to a heading (atan2(x, z)). */
export const dirOf = (yaw: number) => DIRS.reduce((best, [x, z], d) =>
  x * Math.sin(yaw) + z * Math.cos(yaw) > DIRS[best][0] * Math.sin(yaw) + DIRS[best][1] * Math.cos(yaw) ? d : best, 0)
const bar = (x0: number, z0: number, x1: number, z1: number, r = 0.05): Wall => ({ x0, z0, x1, z1, r })

/** Something standing in a clearing, `r` metres across the middle. Logs lie along their yaw. */
export interface Prop extends Point { kind: 'rock' | 'fire' | 'tent' | 'log' | 'stump' | 'stall' | 'clock'; r: number; yaw: number }
const LOG = 1.4 // half a log's length (m)

/** A level as the truck feels it: its map, the roads that have been shut, and whatever is solid and moves. */
export class World implements Ground {
  readonly level: Level
  readonly cols: number
  readonly rows: number
  readonly walls: Wall[]
  /** Tiles that have been shut off, and the barriers round them. */
  readonly shut = new Set<number>()
  barriers: Wall[] = []
  movers: Wall[] = []
  readonly props: Prop[] = []
  /** They go over when they are hit. */
  readonly cacti: Post[] = []
  /** The bay inside the barn. */
  readonly barn: Tile
  private hard: Surface
  private soft: Surface
  private ford: Surface = { grip: 0.7, drag: 12 }

  constructor(level: Level) {
    this.level = level
    this.rows = level.map.length; this.cols = level.map[0].length
    this.barn = this.tiles.find(t => this.at(...t) === 'S')!
    const desert = level.theme === 'desert', city = level.theme === 'city'
    this.hard = { grip: city ? 1 : 0.85, drag: city ? 1 : 1.6 }
    this.soft = city ? { grip: 0.95, drag: 1.2 } : { grip: desert ? 0.65 : 0.75, drag: desert ? 8 : 9 }
    this.walls = this.edges()
    this.furnish(desert, city)
  }
  at(col: number, row: number) { return this.level.map[row]?.[col] ?? '#' }
  /** Part of a clearing, or of the market square. */
  rough(col: number, row: number) { return ',*'.includes(this.at(col, row)) }
  open(col: number, row: number) { return !'#~pc'.includes(this.at(col, row)) }
  get tiles(): Tile[] { return this.level.map.flatMap((line, r) => [...line].flatMap((_, c) => this.open(c, r) ? [[c, r] as Tile] : [])) }
  key(t: Tile) { return t[1] * this.cols + t[0] }
  /** Ways out of a tile. */
  exits(t: Tile, shut: Set<number> = this.shut) {
    return [0, 1, 2, 3].filter(d => { const n: Tile = [t[0] + DIRS[d][0], t[1] + DIRS[d][1]]; return this.open(...n) && !shut.has(this.key(n)) })
  }
  /** Runs of closed tiles along each side of an open row (or column) become one long wall. */
  private edges(): Wall[] {
    const walls: Wall[] = [], h = TILE / 2
    for (const [across, length, width] of [[false, this.cols, this.rows], [true, this.rows, this.cols]] as const) {
      const free = (i: number, j: number) => across ? this.open(j, i) : this.open(i, j)
      for (let j = 0; j < width; j++) for (const s of [-1, 1]) {
        let start = -1
        for (let i = 0; i <= length; i++) {
          const edge = i < length && free(i, j) && !free(i, j + s)
          if (edge && start < 0) start = i
          if (!edge && start >= 0) {
            const a = start * TILE - h, b = i * TILE - h, k = j * TILE + s * h
            walls.push(across ? bar(k, a, k, b) : bar(a, k, b, k))
            start = -1
          }
        }
      }
    }
    return walls
  }
  /**
   * Fills the clearings. A camp or an outcrop has a tile to itself. Everything else stands where four tiles meet, or against
   * the rock or trees, so the middle of every other tile stays free to drive through, whichever way you turn.
   */
  private furnish(desert: boolean, city: boolean) {
    const rand = seeded(this.level.seed * 53 + 11), any = (a: number, b: number) => a + rand() * (b - a)
    const cactus = (x: number, z: number) => { this.cacti.push({ x, z, r: 0.45, dx: 0, dz: 0, down: false, wobble: 0 }) }
    const put = (kind: Prop['kind'], x: number, z: number, r: number, yaw = any(0, Math.PI * 2)) => {
      const l = kind === 'log' ? LOG : 0, dx = Math.sin(yaw) * l, dz = Math.cos(yaw) * l
      this.props.push({ kind, x, z, r, yaw }); this.walls.push(bar(x - dx, z - dz, x + dx, z + dz, r))
    }
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      if (this.at(c, r) === '*') {
        const { x, z } = centre([c, r])
        if (city) put('clock', x, z, 1.9, 0)
        else if (desert) { put('rock', x, z, 2.5); put('rock', x + 2.9, z + 1.7, 1.3); put('rock', x - 1.5, z + 3, 1); cactus(x - 3.3, z - 1.2); cactus(x + 1.6, z - 3.3); cactus(x + 1, z + 3.6) }
        else { put('fire', x, z + 0.6, 1.5); put('tent', x - 2.8, z - 3, 1.7, 0.75); put('tent', x + 2.8, z - 3, 1.7, -0.75); put('log', x - 3.3, z + 1.2, 0.5, 0.15); put('log', x + 3.3, z + 1.2, 0.5, -0.15); put('log', x, z + 4, 0.5, Math.PI / 2) }
      }
      // The corner that this tile shares with the three to the south and east of it.
      const four: Tile[] = [[c, r], [c + 1, r], [c, r + 1], [c + 1, r + 1]], ways = four.filter(t => this.open(...t)), x = (c + 0.5) * TILE, z = (r + 0.5) * TILE
      if (!ways.length || ways.length === 3 || !ways.every(t => this.at(...t) === ',')) continue
      if (city) { if (ways.length === 4) put('stall', x, z, 1.7, 0); continue }
      // A drift across a road is too small to dodge in, so only cacti grow there: they give way.
      const drift = [-1, 0, 1, 2].flatMap(u => [-1, 0, 1, 2].filter(v => this.rough(c + u, r + v))).length < 6
      const what = rand(), dx = ways.reduce((n, t) => n + (t[0] - c) * 2 - 1, 0) / ways.length, dz = ways.reduce((n, t) => n + (t[1] - r) * 2 - 1, 0) / ways.length // which way is open
      if (ways.length === 4) {
        if (desert && (drift || what < 0.5)) for (const s of [-1, 1]) cactus(x + s * any(0.6, 1.2), z + s * any(-1, 1))
        else if (!drift && what < 0.85) desert ? put('rock', x, z, any(1.1, 1.7)) : what < 0.35 ? put('log', x, z, 0.5) : what < 0.6 ? put('stump', x, z, 0.8) : put('rock', x, z, any(0.9, 1.4))
      } else if (!drift && (dx || dz)) {
        if (what < 0.35) desert ? cactus(x + dx * 1.3, z + dz * 1.3) : put('stump', x + dx, z + dz, 0.8)
        else if (what < 0.75) desert || what < 0.5 ? put('rock', x + dx, z + dz, any(0.8, 1)) : put('log', x + dx * 1.1, z + dz * 1.1, 0.5, Math.atan2(dz, -dx))
      }
    }
  }
  /** The sides of a tile that a road comes in by: where its barriers go. */
  sides(t: Tile) { return [0, 1, 2, 3].filter(d => this.open(t[0] + DIRS[d][0], t[1] + DIRS[d][1])) }
  close(t: Tile) {
    this.shut.add(this.key(t))
    const c = centre(t), h = TILE / 2
    for (const d of this.sides(t)) {
      const [x, z] = DIRS[d]
      this.barriers.push(bar(c.x + x * h - z * h, c.z + z * h - x * h, c.x + x * h + z * h, c.z + z * h + x * h, 0.45))
    }
  }
  surfaceAt(x: number, z: number) { const k = this.at(...tileAt(x, z)); return ',*'.includes(k) ? this.soft : k === 'f' ? this.ford : this.hard }
  heightAt() { return 0 }
  postsNear(x: number, z: number) { return this.cacti.filter(p => !p.down && Math.abs(p.x - x) < 7 && Math.abs(p.z - z) < 7) }
  wallsNear(x: number, z: number, reach = 5) {
    const near = (w: Wall) => x > Math.min(w.x0, w.x1) - w.r - reach && x < Math.max(w.x0, w.x1) + w.r + reach && z > Math.min(w.z0, w.z1) - w.r - reach && z < Math.max(w.z0, w.z1) + w.r + reach
    return [...this.walls, ...this.barriers, ...this.movers].filter(near)
  }
  /** Nothing solid between two points, for a driver `r` wide on each side. */
  clear(a: Point, b: Point, r = 1.5) { return [...this.walls, ...this.barriers].every(w => apart(a.x, a.z, b.x, b.z, w) > r) }

  /** Best way from one tile to another without turning round. `dir` is the way the driver is facing. */
  route(from: Tile, to: Tile, dir: number, shut: Set<number> = this.shut): [Tile, number][] | undefined {
    interface State { tile: Tile; dir: number; cost: number; last?: State }
    const key = (t: Tile, d: number) => this.key(t) * 4 + d, best = new Map<number, number>([[key(from, dir), 0]]), edge: State[] = [{ tile: from, dir, cost: 0 }]
    while (edge.length) {
      let k = 0
      for (let i = 1; i < edge.length; i++) if (edge[i].cost < edge[k].cost) k = i
      const [s] = edge.splice(k, 1), { tile: t, dir: d } = s
      if (s.cost > best.get(key(t, d))!) continue
      if (t[0] === to[0] && t[1] === to[1]) {
        const path: [Tile, number][] = []
        for (let q: State | undefined = s; q; q = q.last) path.unshift([q.tile, q.dir])
        return path
      }
      for (const n of this.exits(t, shut)) {
        if (n === (d + 2) % 4) continue
        const next: Tile = [t[0] + DIRS[n][0], t[1] + DIRS[n][1]], kind = this.at(...next)
        const cost = s.cost + (kind === '*' ? 40 : kind === ',' ? 2 : kind === 'f' ? 2.5 : 1) + (n === d ? 0 : 0.4)
        if (cost < (best.get(key(next, n)) ?? Infinity)) { best.set(key(next, n), cost); edge.push({ tile: next, dir: n, cost, last: s }) }
      }
    }
  }
  /** Which way to set off from one tile for another. */
  towards(from: Tile, to: Tile) {
    const ways = [0, 1, 2, 3].flatMap(d => { const p = this.route(from, to, d); return p && p.length > 1 ? [p] : [] })
    return ways.sort((a, b) => a.length - b.length)[0]?.[1][1] as number | undefined
  }
}

/** A smooth line through a list of [tile, direction entered], `off` metres left of the middle of the road. */
export function lane(path: [Tile, number][], off: number, loop = false): Point[] {
  const points: Point[] = [], last = path.length - 1
  path.forEach(([tile, into], i) => {
    const out = i < last ? path[i + 1][1] : loop ? path[0][1] : into, c = centre(tile)
    const [ix, iz] = DIRS[into], [ox, oz] = DIRS[out], h = TILE / 2
    // Left of a direction (x, z) is (z, -x).
    const a = { x: c.x - ix * h + iz * off, z: c.z - iz * h - ix * off }, b = { x: c.x + ox * h + oz * off, z: c.z + oz * h - ox * off }
    const m = into === out ? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } : { x: c.x + (iz + oz) * off, z: c.z - (ix + ox) * off }
    for (let k = 0; k < 6; k++) {
      const t = k / 6, u = 1 - t
      points.push({ x: u * u * a.x + 2 * u * t * m.x + t * t * b.x, z: u * u * a.z + 2 * u * t * m.z + t * t * b.z })
    }
    if (i === last && !loop) points.push(b)
  })
  return points
}
