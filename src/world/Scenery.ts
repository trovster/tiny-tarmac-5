import { CanvasTexture, Color, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import type { Material, Object3D } from 'three'
import { flat, Grid, seeded, shade } from './Shapes'
import { centre, DIRS, TILE } from './World'
import type { Point, Tile, World } from './World'

type XZ = [number, number]
interface Kit { ground: Grid; solid: Grid; glass: Grid; rand: () => number }
const OUT = 4 // tiles of scenery drawn round the edge
const TARMAC = 0x4b4c57, PAVING = 0xa39a90, KERBSTONE = 0xc4bbae, PAINT = 0xd8d2c4
const DIRT = 0x9c7248, SAND = 0xd4a768, ROCK = 0xb4643f, EARTH = 0x7a5b3c, GRASS = 0x5f7a3d, WATER = 0x3f7f9c
const isWay = (k: string) => '.fS='.includes(k)

/** Everything that stands still. Colours are neutral: the level's light sets the mood. */
export class Scenery {
  readonly root = new Group()
  private glass = new MeshLambertMaterial({ vertexColors: true })

  constructor(world: World, potholes: Point[]) {
    const { theme } = world.level, kit: Kit = { ground: new Grid(), solid: new Grid(), glass: new Grid(), rand: seeded(world.level.seed * 101 + 7) }
    const barn = world.barn, bank = world.level.bank
    for (let r = -OUT; r < world.rows + OUT; r++) for (let c = -OUT; c < world.cols + OUT; c++) {
      const k = world.at(c, r), t: Tile = [c, r], at = centre(t), g = kit.ground.at(at.x, at.z), inside = r >= 0 && c >= 0 && r < world.rows && c < world.cols
      const used = c === bank[0] && r === bank[1] || Math.abs(c - barn[0]) + Math.abs(r - barn[1]) === 0
      if (theme === 'city') k === '#' ? block(kit, at, used) : street(kit, world, t)
      else if (theme === 'desert') desert(kit, world, t, used, inside)
      else forest(kit, world, t, used)
      if (k === 'S') g.quad(0x8a6b46, TILE, TILE, 0, 0, 0.02)
    }
    for (const h of potholes) pothole(kit, h)
    this.bank(kit, world)
    this.barn(kit, world)
    this.root.add(...kit.ground.meshes(flat(), false), ...kit.solid.meshes(), ...kit.glass.meshes(this.glass, false))
  }
  /** glow: how brightly the windows are lit, 0 to 1. */
  mood(glow: number) { this.glass.color.set(glow ? 0x6b5a48 : 0xffffff); this.glass.emissive.set(0xffb04a).multiplyScalar(glow) }

  /** A grand cream front with columns, facing the start, with its name over the door. */
  private bank(kit: Kit, world: World) {
    const t = world.level.bank, at = centre(t), s = centre(world.level.start), face = Math.atan2(s.x - at.x, s.z - at.z)
    const b = kit.solid.put(at, face), g = kit.glass.put(at, face)
    b.box(0xe9dfc8, 9.6, 5, 7.6, { z: -0.8 }).box(0xcfc3a8, 9.9, 0.5, 7.9, { y: 5, z: -0.8 }).box(0x7d8a96, 8.4, 0.5, 6.4, { y: 5.5, z: -0.8 })
    for (const x of [-3.9, -2.3, 2.3, 3.9]) b.cylinder(0xfaf4e4, 0.45, 4.4, { x, z: 3.7 }, 12).box(0xfaf4e4, 1.1, 0.3, 1.1, { x, y: 4.4, z: 3.7 })
    b.box(0xe9dfc8, 9.6, 0.5, 2, { y: 4.7, z: 3.6 }).box(0x8a6b46, 2.4, 3.2, 0.2, { z: 3.05 }).box(0xcfc3a8, 6, 0.2, 1.6, { z: 4.2 })
    for (const x of [-3.1, 3.1]) g.box(0x5f8494, 1.1, 2.2, 0.15, { x, y: 1.2, z: 3.05 })
    this.words('BANK', '#1b2433', '#ffbe3d', 6, at, face, 6.3, -0.8)
  }
  /** Red planks round three sides of the bay, its doors swung open, and a roof over the back only, so the truck shows. */
  private barn(kit: Kit, world: World) {
    const at = centre(world.barn), way = world.exits(world.barn)[0], [dx, dz] = DIRS[way], face = Math.atan2(dx, dz)
    const b = kit.solid.put(at, face), red = 0xb8362c, trim = 0xf3ead6
    for (const s of [-1, 1]) {
      b.box(red, 0.6, 3.6, 10, { x: s * 5.1 }).box(trim, 0.7, 0.3, 10.2, { x: s * 5.1, y: 3.6 })
      for (let z = -4; z <= 4; z += 2) b.box(shade(red, 0.78), 0.7, 3.6, 0.16, { x: s * 5.1, z })
      // Doors, open outwards.
      b.box(red, 0.3, 3.2, 3.6, { x: s * 5.6, z: 6.6, ry: s * 0.3 }).box(trim, 0.34, 0.2, 3.7, { x: s * 5.6, y: 1.5, z: 6.6, ry: s * 0.3 })
      b.box(trim, 0.5, 4, 0.5, { x: s * 4.7, z: 5 })
    }
    b.box(red, 10.8, 3.6, 0.6, { z: -5.2 }).gable(0x6b6e75, red, 11.4, 2.4, 3.6, { y: 3.6, z: -4 })
    this.words('SAFE HOUSE', '#fff6e4', '#b8362c', 9, at, face, 6.2, -4)
  }
  private words(text: string, colour: string, back: string, width: number, at: Point, face: number, y: number, z: number) {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, font = 'italic 900 120px Barlow, sans-serif'
    const draw = () => {
      ctx.font = font; canvas.width = Math.ceil(ctx.measureText(text).width) + 70; canvas.height = 150
      ctx.fillStyle = back; ctx.fillRect(0, 0, canvas.width, 150)
      ctx.font = font; ctx.fillStyle = colour; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(text, canvas.width / 2, 80)
    }
    draw()
    const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace; map.anisotropy = 4
    const m = new Mesh(new PlaneGeometry(width, width * canvas.height / canvas.width).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map, emissive: 0x333333, emissiveMap: map }))
    // The lettering reads from the south, whichever way the building faces.
    m.position.set(at.x + Math.sin(face) * z, y, at.z + Math.cos(face) * z)
    this.root.add(m)
  }
}

/** A building that fills its tile: walls with windows, a parapet and clutter on a flat roof. */
function block(kit: Kit, at: Point, used: boolean) {
  const { rand } = kit
  if (used) return
  const b = kit.solid.at(at.x, at.z), g = kit.glass.at(at.x, at.z)
  kit.ground.at(at.x, at.z).quad(shade(PAVING, 0.9), TILE, TILE, 0, 0)
  const h = 2.6 + rand() * 3.4, wall = [0xe2ddd2, 0xd9a06b, 0xb8725a, 0x8fa5b0, 0xc9b98f, 0x9a8fa8][Math.floor(rand() * 6)]
  b.box(wall, 9.2, h, 9.2).box(shade(wall, 0.8), 9.5, 0.35, 9.5, { y: h - 0.1 }).box(0x8d9196, 8.4, 0.3, 8.4, { y: h + 0.1 })
  for (const s of [-1, 1]) for (let x = -3; x <= 3; x += 2) for (let y = 0.7; y < h - 1; y += 1.6) {
    g.box(0x5f8494, 1.1, 0.9, 0.1, { x, y, z: s * 4.62 }).box(0x5f8494, 0.1, 0.9, 1.1, { x: s * 4.62, y, z: x })
  }
  for (let i = 0; i < 3; i++) { const x = (rand() - 0.5) * 6, z = (rand() - 0.5) * 6; rand() < 0.5 ? b.box(0xc3c6c8, 1.8, 0.7, 1.4, { x, y: h + 0.35, z }) : b.cylinder(0x6b6e75, 0.6, 0.5, { x, y: h + 0.35, z }, 10) }
}
/** Tarmac, pavement along each closed side, and a dashed line down straight stretches. */
function street(kit: Kit, world: World, t: Tile) {
  const at = centre(t), b = kit.ground.at(at.x, at.z), { rand } = kit
  b.quad(shade(TARMAC, 0.96 + rand() * 0.07), TILE, TILE, 0, 0)
  for (let i = 0; i < 6; i++) b.quad(shade(TARMAC, 0.85 + rand() * 0.3), 1 + rand() * 4, 0.5 + rand(), (rand() - 0.5) * 6, (rand() - 0.5) * 8, 0.004 + i * 0.0007)
  const ways = [0, 1, 2, 3].filter(d => world.open(t[0] + DIRS[d][0], t[1] + DIRS[d][1]))
  for (let d = 0; d < 4; d++) {
    if (ways.includes(d)) continue
    const [dx, dz] = DIRS[d], across = dx !== 0
    b.quad(PAVING, across ? 1.3 : TILE, across ? TILE : 1.3, dx * 4.35, dz * 4.35, 0.014 + d * 0.0005).quad(KERBSTONE, across ? 0.22 : TILE, across ? TILE : 0.22, dx * 3.6, dz * 3.6, 0.018)
  }
  if (ways.length === 2 && ways[1] - ways[0] === 2) for (const o of [-2.5, 2.5]) { const ew = ways[0] === 0; b.quad(PAINT, ew ? 2.4 : 0.18, ew ? 0.18 : 2.4, ew ? o : 0, ew ? 0 : o, 0.02) }
}
/** Dirt road with ruts, over whatever ground it crosses. */
function track(kit: Kit, world: World, t: Tile, colour: number, verge: number) {
  const at = centre(t), b = kit.ground.at(at.x, at.z), { rand } = kit
  b.quad(shade(verge, 0.96 + rand() * 0.08), TILE, TILE, 0, 0)
  b.disc(colour, 4, 0, 0, 0.008, 12)
  for (let d = 0; d < 4; d++) {
    const [dx, dz] = DIRS[d]
    if (!isWay(world.at(t[0] + dx, t[1] + dz))) continue
    b.quad(colour, dx ? 5 : 7.6, dz ? 5 : 7.6, dx * 2.5, dz * 2.5, 0.01 + d * 0.0005)
    for (const s of [-1.5, 1.5]) b.quad(shade(colour, 0.8), dx ? 5 : 0.55, dz ? 5 : 0.55, dx * 2.5 + (dz ? s : 0), dz * 2.5 + (dx ? s : 0), 0.016)
  }
  for (let i = 0; i < 12; i++) b.disc(shade(colour, 0.75 + rand() * 0.45), 0.08 + rand() * 0.2, (rand() - 0.5) * 8, (rand() - 0.5) * 8, 0.02, 5)
}
function desert(kit: Kit, world: World, t: Tile, used: boolean, inside: boolean) {
  const k = world.at(...t), at = centre(t), { rand } = kit, g = kit.ground.at(at.x, at.z), b = kit.solid.at(at.x, at.z)
  if (isWay(k)) return track(kit, world, t, DIRT, SAND)
  g.quad(shade(SAND, 0.94 + rand() * 0.1), TILE, TILE, 0, 0)
  for (let i = 0; i < 5; i++) g.quad(shade(SAND, 0.86), 2 + rand() * 3, 0.18, (rand() - 0.5) * 6, (rand() - 0.5) * 9, 0.008, 0.12)
  if (k !== '#' || used) return
  const shape = (r: number): XZ[] => Array.from({ length: 8 }, (_, i) => { const a = i / 8 * Math.PI * 2, d = r * (0.85 + rand() * 0.3); return [Math.cos(a) * d, Math.sin(a) * d] })
  if (rand() < (inside ? 0.72 : 0.5)) { // a mesa
    const h = 1.6 + rand() * 2.4
    b.prism(shade(ROCK, 0.9 + rand() * 0.2), shape(5.2), h, {}, 0.82, shade(ROCK, 1.25))
    if (rand() < 0.6) b.prism(shade(ROCK, 1.1), shape(2.6), 1 + rand() * 1.4, { x: (rand() - 0.5) * 2, y: h, z: (rand() - 0.5) * 2 }, 0.75, shade(SAND, 1.05))
  } else {
    for (let i = 0; i < 1 + rand() * 2; i++) { // cacti and boulders
      const x = (rand() - 0.5) * 6, z = (rand() - 0.5) * 6, h = 2 + rand() * 2
      b.cylinder(0x4f7a46, 0.45, h, { x, z }, 8).blob(0x4f7a46, 0.45, { x, y: h, z })
      for (const s of [-1, 1]) b.box(0x4f7a46, 1, 0.4, 0.4, { x: x + s * 0.7, y: h * 0.45 + s * 0.2, z }).cylinder(0x4f7a46, 0.24, 1, { x: x + s * 1.1, y: h * 0.45 + s * 0.2, z }, 6)
    }
    for (let i = 0; i < 4; i++) b.blob(shade(ROCK, 0.8 + rand() * 0.4), 0.4 + rand() * 0.9, { x: (rand() - 0.5) * 8, y: 0.1, z: (rand() - 0.5) * 8, sy: 0.6 }, 0)
  }
}
function forest(kit: Kit, world: World, t: Tile, used: boolean) {
  const k = world.at(...t), at = centre(t), { rand } = kit, g = kit.ground.at(at.x, at.z), b = kit.solid.at(at.x, at.z)
  const water = (y: number) => { g.quad(shade(WATER, 0.95 + rand() * 0.1), TILE, TILE, 0, 0, y); for (let i = 0; i < 6; i++) g.quad(shade(WATER, 1.4), 1 + rand() * 1.6, 0.16, (rand() - 0.5) * 7, (rand() - 0.5) * 9, y + 0.006) }
  if (k === '~') { water(0); for (let d = 0; d < 4; d += 2) if (world.at(t[0] + DIRS[d][0], t[1]) !== '~') g.quad(0x8a7a52, 1.4, TILE, DIRS[d][0] * 4.4, 0, 0.012); return }
  if (k === '=') { // planks over the water, with rails
    water(0)
    for (let i = 0; i < 16; i++) g.quad(shade(0x9a7550, 0.85 + rand() * 0.3), 0.55, 8, -4.7 + i * 0.63, 0, 0.03)
    for (const s of [-1, 1]) { b.box(0x6d4a33, TILE, 0.18, 0.3, { y: 0.9, z: s * 4.3 }); for (let x = -4.5; x <= 4.5; x += 3) b.box(0x6d4a33, 0.3, 1, 0.3, { x, z: s * 4.3 }) }
    return
  }
  if (k === 'f') { water(0.004); for (let i = 0; i < 40; i++) g.disc(shade(0x9aa0a0, 0.8 + rand() * 0.4), 0.2 + rand() * 0.35, (rand() - 0.5) * 9, (rand() - 0.5) * 5, 0.02, 7); return }
  if (isWay(k)) return track(kit, world, t, EARTH, GRASS)
  g.quad(shade(GRASS, 0.9 + rand() * 0.14), TILE, TILE, 0, 0)
  for (let i = 0; i < 8; i++) g.disc(shade(GRASS, 0.75 + rand() * 0.5), 0.2 + rand() * 0.5, (rand() - 0.5) * 9, (rand() - 0.5) * 9, 0.01 + i * 0.0006, 6)
  if (k === ',' || used) return
  for (const [u, v] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) {
    const x = u + (rand() - 0.5) * 1.6, z = v + (rand() - 0.5) * 1.6, s = 0.8 + rand() * 0.7, c = new Color([0x2f6b45, 0x3f7a3c, 0x5a7f38, 0x2b5a4a][Math.floor(rand() * 4)])
    b.cylinder(0x6d4a33, 0.3 * s, 1.2 * s, { x, z }, 6).cone(c, 2.3 * s, 2.6 * s, { x, y: 0.9 * s, z }, 8).cone(shade(c, 1.15), 1.6 * s, 2.2 * s, { x, y: 2.3 * s, z, ry: 0.4 }, 8)
  }
}
function pothole(kit: Kit, h: Point) {
  const { rand } = kit, g = kit.ground.at(h.x, h.z), edge = (r: number): XZ[] => Array.from({ length: 11 }, (_, i) => { const a = i / 11 * Math.PI * 2, d = r * (0.75 + rand() * 0.45); return [Math.cos(a) * d, Math.sin(a) * d] })
  g.poly(0x8a8078, edge(1.45), { y: 0.024 }).poly(0x2a2420, edge(1.1), { y: 0.028 }).poly(0x0d0c10, edge(0.6), { y: 0.032 })
}

export function dispose(o: Object3D) {
  o.traverse(c => { const m = c as Mesh; m.geometry?.dispose(); (m as InstancedMesh).isInstancedMesh && (m as InstancedMesh).dispose(); for (const x of [m.material ?? []].flat() as Material[]) { (x as MeshBasicMaterial).map?.dispose(); x.dispose() } })
}

