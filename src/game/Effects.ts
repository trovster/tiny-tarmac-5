import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from 'three'
import type { Vehicle } from './Vehicle'

const m4 = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3()

/** Ring buffer of tyre marks: the oldest are overwritten. Black where a tyre slides, and a faint trail wherever the ground is soft. */
const MARKS = 2600
export class SkidMarks {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>
  private positions = new Float32Array(MARKS * 12)
  private shades = new Float32Array(MARKS * 16)
  private next = 0
  private trails = new Map<number, { x: number; z: number; sx: number; sz: number }>()
  constructor() {
    const g = new BufferGeometry(), index: number[] = []
    for (let i = 0; i < MARKS; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    g.setIndex(index); g.setAttribute('position', new BufferAttribute(this.positions, 3)); g.setAttribute('color', new BufferAttribute(this.shades, 4))
    this.mesh = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide }))
    this.mesh.frustumCulled = false
  }
  update(v: Vehicle) {
    v.wheels.forEach((w, key) => {
      const skid = w.skid >= 0.2, soft = w.surface.drag > 2
      if (!w.grounded || !skid && !soft) { this.trails.delete(key); return }
      const { x, z } = w.point, y = w.point.y + 0.068, last = this.trails.get(key)
      if (!last) { this.trails.set(key, { x, z, sx: 0, sz: 0 }); return }
      const dx = x - last.x, dz = z - last.z, d = Math.hypot(dx, dz)
      if (d < (skid ? 0.3 : 0.55)) return
      const sx = -dz / d * 0.19, sz = dx / d * 0.19, px = last.sx || sx, pz = last.sz || sz
      if (d < 3) {
        this.positions.set([last.x - px, y, last.z - pz, last.x + px, y, last.z + pz, x + sx, y, z + sz, x - sx, y, z - sz], this.next * 12)
        const c = soft ? [0.16, 0.13, 0.06, skid ? 0.42 : 0.22] : [0.02, 0.02, 0.025, 0.62]
        for (let i = 0; i < 4; i++) this.shades.set(c, this.next * 16 + i * 4)
        this.next = (this.next + 1) % MARKS
        this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.color.needsUpdate = true
      }
      this.trails.set(key, { x, z, sx, sz })
    })
  }
  clear() { this.positions.fill(0); this.trails.clear(); this.mesh.geometry.attributes.position.needsUpdate = true }
}

/** Chunky round puffs: tyre smoke, dust and sparks. */
const PUFFS = 120
export class Puffs {
  readonly mesh = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshLambertMaterial({ flatShading: true, emissive: 0xffffff, emissiveIntensity: 0.12 }), PUFFS)
  private list = Array.from({ length: PUFFS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 9, life: 1, size: 0, fall: 0 }))
  private next = 0
  private colour = new Color()
  constructor() { this.mesh.frustumCulled = false; this.mesh.castShadow = true; for (let i = 0; i < PUFFS; i++) this.mesh.setColorAt(i, this.colour.set(0xffffff)); this.update(0) }
  add(x: number, y: number, z: number, colour: number, size: number, life: number, vx = 0, vy = 0.6, vz = 0, fall = 0) {
    const i = this.next; this.next = (i + 1) % PUFFS
    Object.assign(this.list[i], { x, y, z, vx, vy, vz, age: 0, life, size, fall })
    this.mesh.setColorAt(i, this.colour.set(colour)); this.mesh.instanceColor!.needsUpdate = true
  }
  burst(x: number, y: number, z: number, colours: number[], n: number, size: number, speed: number, fall = 9) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.8); this.add(x, y, z, colours[i % colours.length], size * (0.5 + Math.random()), 0.45 + Math.random() * 0.45, Math.cos(a) * v, 1 + Math.random() * speed * 0.7, Math.sin(a) * v, fall) }
  }
  update(dt: number) {
    this.list.forEach((o, i) => {
      o.age += dt
      const t = o.age / o.life
      if (t < 1) {
        o.x += o.vx * dt; o.y = Math.max(0.05, o.y + o.vy * dt); o.z += o.vz * dt; o.vy -= o.fall * dt
        if (!o.fall) { o.vx *= 1 - 2 * dt; o.vz *= 1 - 2 * dt }
      }
      const r = t < 1 ? o.size * (o.fall ? 1 - t * 0.7 : Math.sin(Math.PI * Math.min(1, t * 0.82 + 0.18))) : 0
      this.mesh.setMatrixAt(i, m4.compose(p.set(o.x, o.y, o.z), q.identity(), s.setScalar(r)))
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

/** A picture made from a brightness (0 to 1) for each point (0 to 1 across and down), added to whatever it is drawn over. */
export function glow(w: number, h: number, colour: number, level: (u: number, v: number) => number) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, image = ctx.createImageData(w, h)
  canvas.width = w; canvas.height = h
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = level((x + 0.5) / w, (y + 0.5) / h) * 255; image.data.set([v, v, v, 255], (y * w + x) * 4) }
  ctx.putImageData(image, 0, 0)
  return new MeshBasicMaterial({ map: new CanvasTexture(canvas), color: colour, transparent: true, blending: AdditiveBlending, depthWrite: false })
}

/** A fan of light on the road ahead of the truck. */
export function headlights() {
  const beam = (x: number, far: number) => { const spread = 0.05 + far * 0.2, across = Math.abs(x) / spread; return Math.exp(-across * across) }
  const material = glow(128, 256, 0xffdf9e, (u, v) => { const far = 1 - v; return Math.min(1, 0.42 * (beam(u - 0.44 + far * 0.08, far) + beam(u - 0.56 - far * 0.08, far)) * (1 - far) ** 1.5 * Math.min(1, far * 8)) })
  const m = new Mesh(new PlaneGeometry(17, 18).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.14, 12.6), material)
  return m
}

/** A round pool of light on the ground. */
export const pool = (colour: number) => glow(128, 128, colour, (u, v) => 0.8 * Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.5) * 2) ** 1.8)

/** Words lying flat, `width` metres across, that read from behind (+z ahead). On a plain background, or none. */
export function lettering(text: string, colour: string, width: number, back?: string) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, font = 'italic 900 120px Barlow, sans-serif'
  ctx.font = font; canvas.width = Math.ceil(ctx.measureText(text).width) + 70; canvas.height = 150
  const map = new CanvasTexture(canvas), draw = () => {
    ctx.clearRect(0, 0, canvas.width, 150)
    if (back) { ctx.fillStyle = back; ctx.fillRect(0, 0, canvas.width, 150) }
    ctx.font = font; ctx.fillStyle = colour; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(text, canvas.width / 2, 80, canvas.width - 40)
    map.needsUpdate = true
  }
  map.colorSpace = SRGBColorSpace; map.anisotropy = 4
  draw(); void document.fonts.load(font).then(draw) // again once the font has arrived, if it hadn't
  const material = back ? new MeshLambertMaterial({ map, emissive: 0x333333, emissiveMap: map }) : new MeshLambertMaterial({ map, transparent: true })
  return new Mesh(new PlaneGeometry(width, width * canvas.height / canvas.width).rotateX(-Math.PI / 2), material)
}
