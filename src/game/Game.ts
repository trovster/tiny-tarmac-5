import { Group, Mesh, MeshBasicMaterial, Scene, Vector3, WebGLRenderer } from 'three'
import { bagMesh, boxSize, PoliceModel, Roadblock, TrafficModel, Truck, vehicleMood } from '../models'
import { dispose, Scenery } from '../world/Scenery'
import { Batch } from '../world/Shapes'
import { centre } from '../world/World'
import { UI, unlocked } from '../ui/UI'
import { Bot } from './Bot'
import { Overhead } from './Camera'
import { headlights, Puffs, SkidMarks } from './Effects'
import { Input } from './Input'
import { Light } from './Mood'
import { BAY, LEVELS, Run, starsFor } from './Run'
import type { RunEvent } from './Run'
import { Sound } from './Sound'
import { loadMuted, saveMuted, saveBest } from './Storage'
import { CAPACITY } from './Vehicle'

const STEP = 1 / 120, WHITE = 0xfff6e4, YELLOW = 0xffbe3d, INK = 0x24262c
const DUST = 0xcfc8bb
const LYING = 2 // how big a bag on the ground is drawn (m)
const ease = (t: number) => t * t * (3 - 2 * t)

interface Flight { mesh: Mesh; from: Vector3; to: () => Vector3; age: number; length: number; height: number; spin: number; size: [number, number]; done: () => void }

/** A dashed yellow ring on the ground, with a dark edge so it shows on any road. */
function ring(radius: number) {
  const g = new Batch(), n = Math.round(radius * 3) * 2, r = (a: number, d: number): [number, number] => [Math.cos(a) * d, Math.sin(a) * d]
  for (const [colour, grow, y] of [[INK, 0.1, 0], [YELLOW, 0, 0.012]]) for (let i = 0; i < n; i += 2) {
    const e = grow / radius, a = i / n * Math.PI * 2 - e, b = (i + 1.3) / n * Math.PI * 2 + e
    g.poly(colour, [r(a, radius - 0.42 - grow), r(b, radius - 0.42 - grow), r(b, radius + grow), r(a, radius + grow)], { y })
  }
  return new Mesh(g.geometry(), new MeshBasicMaterial({ vertexColors: true }))
}

/** The arrow round the truck, the marker over the barn, and the bags lying about. All drawn, never felt. */
class Pointers {
  readonly root = new Group()
  private arrow = new Group()
  private marker = new Group()
  private bay = ring(BAY)
  private items = new Map<number, Mesh>()
  constructor() {
    const arrow = (grow: number): [number, number][] => [[0, 1.5 + grow * 1.5], [1.25 + grow * 1.3, -0.35 - grow * 0.4], [0.5 + grow, -0.35 - grow * 0.4], [0.5 + grow, -1.2 - grow], [-0.5 - grow, -1.2 - grow], [-0.5 - grow, -0.35 - grow * 0.4], [-1.25 - grow * 1.3, -0.35 - grow * 0.4]]
    const dark = new MeshBasicMaterial({ color: INK, depthTest: false, transparent: true }), light = new MeshBasicMaterial({ color: YELLOW, depthTest: false, transparent: true })
    const outline = new Mesh(new Batch().poly(INK, arrow(0.24)).geometry(), dark), face = new Mesh(new Batch().poly(WHITE, arrow(0)).geometry(), light)
    outline.renderOrder = 20; face.renderOrder = 21
    this.arrow.add(outline, face)
    const cone = new Mesh(new Batch().cone(WHITE, 1, 1.5, { y: 1.5, rx: Math.PI }, 4).geometry(), light), shell = new Mesh(new Batch().cone(INK, 1.32, 1.95, { y: 1.72, rx: Math.PI }, 4).geometry(), dark)
    shell.renderOrder = 18; cone.renderOrder = 19
    this.marker.add(shell, cone)
    this.root.add(this.arrow, this.marker, this.bay)
  }
  update(run: Run, truck: Vector3, time: number, visible: boolean) {
    const t = run.target, distance = Math.hypot(t.x - truck.x, t.z - truck.z) || 1, dx = (t.x - truck.x) / distance, dz = (t.z - truck.z) / distance, near = distance < 12 || run.over
    this.arrow.visible = visible && !near; this.marker.visible = visible && !run.over
    this.arrow.position.set(truck.x + dx * 6.4, 4.4, truck.z + dz * 6.4)
    this.arrow.rotation.y = Math.atan2(dx, dz); this.arrow.scale.setScalar(1.05 + Math.sin(time * 6) * 0.06)
    this.marker.position.set(t.x, 7 + Math.abs(Math.sin(time * 4)) * 0.9, t.z); this.marker.rotation.y = time * 2
    this.bay.visible = visible && !run.over
    this.bay.position.set(t.x, 0.06, t.z); this.bay.rotation.y = -time * 0.4; this.bay.scale.setScalar(1 + Math.sin(time * 5) * 0.03)
    for (const [id, m] of this.items) if (!run.dropped.some(b => b.id === id)) { m.removeFromParent(); this.items.delete(id) }
    for (const b of run.dropped) {
      let m = this.items.get(b.id)
      if (!m) { this.items.set(b.id, m = bagMesh(LYING)); this.root.add(m) }
      m.visible = b.age > 0.6
      m.position.set(b.x, 0, b.z); m.rotation.y = b.id * 1.3
    }
    return near || !visible ? null : { x: this.arrow.position.x + dx * 2.6, z: this.arrow.position.z + dz * 2.6, metres: Math.max(10, Math.round(distance / 10) * 10) }
  }
  clear() { for (const m of this.items.values()) m.removeFromParent(); this.items.clear() }
}

type Mode = 'title' | 'playing' | 'paused' | 'results'

export class Game {
  readonly renderer: WebGLRenderer
  readonly input = new Input()
  readonly ui: UI
  run!: Run
  mode: Mode = 'title'
  private scene = new Scene()
  private view = new Overhead()
  private light: Light
  private scenery?: Scenery
  private truck = new Truck()
  private beams = headlights()
  private pointers = new Pointers()
  private skids = new SkidMarks()
  private puffs = new Puffs()
  private flights: Flight[] = []
  private traffic: TrafficModel[] = []
  private police: PoliceModel[] = []
  private blocks = new Map<object, Roadblock>()
  private sound?: Sound
  private muted = loadMuted()
  private bot?: Bot
  private index = 0
  private shown = 0
  private accumulator = 0
  private last = 0
  private time = 0
  private ending = 0
  private ratio = Math.min(devicePixelRatio, 2)
  private slow = 0
  private controller = new AbortController()
  private canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, parent: HTMLElement) {
    this.canvas = canvas
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.light = new Light(this.scene, this.renderer)
    this.scene.add(this.truck.root, this.pointers.root, this.beams, this.skids.mesh, this.puffs.mesh)
    this.ui = new UI(parent, this.input, {
      start: i => this.start(i), resume: () => this.pause(), restart: () => this.start(this.index), menu: () => this.title(), pause: () => this.pause(), mute: () => this.mute(), preview: i => this.light.set(LEVELS[i].id),
    })
    this.ui.muted(this.muted)
    const { signal } = this.controller
    const sizer = new ResizeObserver(() => this.resize())
    sizer.observe(canvas); signal.addEventListener('abort', () => sizer.disconnect())
    addEventListener('blur', () => { if (this.mode === 'playing') this.pause() }, { signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'playing') this.pause() }, { signal })
    // Tapping the road sounds the horn.
    canvas.addEventListener('pointerdown', e => { if (this.mode === 'playing') this.input.press('horn', 'tap' + e.pointerId) }, { signal })
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) canvas.addEventListener(type, e => this.input.release('horn', 'tap' + e.pointerId), { signal })
    // Sound needs a tap or key press first, which ?level= skips.
    const wake = () => { if (this.mode === 'playing') this.wake() }
    addEventListener('pointerdown', wake, { signal }); addEventListener('keydown', wake, { signal })
    this.title()
    this.resize()
    this.renderer.setAnimationLoop(() => this.frame())
  }
  private resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false)
    this.view.resize(w, h); this.view.update(this.run.vehicle, this.run.vehicle.position, 0, this.aside, true)
    this.draw()
  }
  private get aside() { return this.mode === 'title' ? innerWidth > innerHeight ? 0.2 : 0.0001 : 0 }
  private wake() {
    try { this.sound ??= new Sound(this.muted); this.sound.setActive(true) } catch { /* sound is optional */ }
  }
  /** The truck's headlamps. They come on by themselves after dark, and L switches them. */
  private lights(on: boolean) { this.beams.visible = on; this.truck.lights(on) }
  private mood(i: number) {
    const m = this.light.set(LEVELS[i].id)
    this.scenery?.mood(m.glow); vehicleMood(m.glow)
    this.lights(m.glow > 0); this.beams.material.opacity = m.glow ? m.glow ** 2 : 0.6
  }
  private load(run: Run) {
    this.run = run
    if (this.scenery) { this.scenery.root.removeFromParent(); dispose(this.scenery.root) }
    this.scenery = new Scenery(run.world, run.potholes)
    for (const m of [...this.traffic, ...this.police, ...this.blocks.values()]) m.root.removeFromParent()
    this.blocks.clear()
    this.traffic = run.traffic.movers.map(m => new TrafficModel(m.kind, m.colour))
    this.police = run.police.map(() => new PoliceModel())
    this.scene.add(this.scenery.root, ...[...this.traffic, ...this.police].map(m => m.root))
    this.flights.forEach(f => f.mesh.removeFromParent()); this.flights = []
    this.pointers.clear(); this.skids.clear()
    this.shown = run.onboard; this.accumulator = 0; this.ending = 0; this.last = performance.now()
    this.input.clear()
  }
  title() { this.mode = 'title'; this.sound?.setActive(false); this.demo(); this.ui.title() }
  /** The bot drives the latest level behind the title, over and over. */
  private demo() {
    const i = Math.max(0, LEVELS.findLastIndex((_, i) => unlocked(i)))
    this.load(new Run(LEVELS[i])); this.bot = new Bot(this.run)
    for (let t = 0; t < 9; t += STEP) this.run.step(STEP, this.bot.input(STEP)) // start somewhere along the way
    this.run.events = []; this.shown = this.run.onboard; this.mood(i)
    this.view.update(this.run.vehicle, this.run.vehicle.position, 0, this.aside, true)
  }
  start(i: number) {
    this.mode = 'playing'; this.index = i; this.bot = undefined
    this.wake(); this.sound?.play('tap')
    this.load(new Run(LEVELS[i])); this.mood(i); this.ui.play(this.run)
    this.view.update(this.run.vehicle, this.run.vehicle.position, 0, 0, true)
    setTimeout(() => { if (this.mode === 'playing' && this.run.time < 1) this.ui.toast('Get to the safe house and park in the barn') }, 500)
  }
  pause() {
    if (this.mode === 'playing') { this.mode = 'paused'; this.ui.pause(); this.sound?.setActive(false) }
    else if (this.mode === 'paused') { this.mode = 'playing'; this.ui.play(this.run); this.sound?.setActive(true); this.last = performance.now() }
    this.input.clear()
  }
  private mute() { this.muted = !this.muted; saveMuted(this.muted); this.sound?.setMuted(this.muted); this.ui.muted(this.muted) }
  private finish() {
    const { level, time, onboard, done, score } = this.run, stars = starsFor(level, done, time, onboard)
    const saved = done ? saveBest(level.id, time, score, stars) : undefined
    this.mode = 'results'
    this.ui.results(this.index, this.run, stars, saved?.record ?? false, i => this.sound?.play('star', i))
    this.input.clear()
  }

  private fly(from: Vector3, to: () => Vector3, size: [number, number], length: number, height: number, done: () => void, spin = 0) {
    const mesh = bagMesh(size[0]); mesh.position.copy(from); this.scene.add(mesh)
    this.flights.push({ mesh, from, to, age: 0, length, height, spin, size, done })
  }
  private react(e: RunEvent) {
    const { x, z } = e.at, s = this.run, n = s.onboard, quiet = this.mode === 'title', near = Math.max(0, 1 - Math.hypot(x - s.vehicle.position.x, z - s.vehicle.position.z) / 60)
    const say = (text: string, warn = false) => { if (!quiet) this.ui.toast(text, warn) }, sound = (...a: Parameters<Sound['play']>) => { if (!quiet) this.sound?.play(...a) }
    const shake = (by: number) => { if (!quiet) this.view.shake(by) }
    switch (e.type) {
      case 'warn': say('Road closing ahead!', true); sound('warn'); break
      case 'shut': this.puffs.burst(x, 0.5, z, [DUST], 14, 0.4, 5, 0); sound('shut'); shake(0.3); break
      case 'knock':
      case 'dump': {
        this.shown = n
        const b = e.loose!
        this.fly(this.truck.slot(n), () => new Vector3(b.x, 0, b.z), [boxSize(n), LYING], 0.6, e.type === 'dump' ? 3 : 6, () => { this.puffs.burst(b.x, 0.2, b.z, [DUST], 7, 0.4, 3, 0); sound('land') }, 9)
        if (e.type === 'dump') { sound('drop', n); say(e.why === 'police' ? 'The police stopped for the money!' : 'Bag dumped: lighter and faster') }
        else { sound('knock'); shake(0.8); say(e.why === 'pothole' ? 'Pothole! A bag flew off' : e.why === 'police' ? 'Rammed! A bag flew off' : 'Crunch! A bag flew off', true) }
        break
      }
      case 'pickup': {
        const slot = n - 1, b = e.loose!
        this.fly(new Vector3(b.x, 0.1, b.z), () => this.truck.slot(slot), [LYING, boxSize(slot)], 0.34, 2.6, () => { this.shown = Math.min(s.onboard, Math.max(this.shown, slot + 1)) })
        this.puffs.burst(b.x, 0.6, b.z, [YELLOW, WHITE], 8, 0.2, 5); sound('pickup', n); break
      }
      case 'bump': if (e.power! > 2) shake(e.power! * 0.09); sound('bump', e.power); break
      case 'pothole': this.puffs.burst(x, 0.3, z, [DUST], 6, 0.3, 3, 0); shake(0.4); sound('bump', 5); break
      case 'felled': this.puffs.burst(x, 1, z, [0x5f9450, 0x4f7a46, 0xe8728f], 12, 0.25, 6); shake(0.4); sound('bump', 4); break
      case 'ram': this.puffs.burst(s.vehicle.position.x, 1, s.vehicle.position.z, [0xffd070, WHITE], 10, 0.2, 7); sound('bump', e.power); shake(0.6); break
      case 'siren': say('Police! Keep moving, or dump a bag', true); break
      case 'taken': this.puffs.burst(x, 0.6, z, [YELLOW, WHITE], 8, 0.2, 4); break
      case 'honk': sound('honk', 1, near); break
      case 'caught': sound('caught'); say('Caught!', true); this.ending = 1.6; break
      case 'done': this.puffs.burst(x, 2, z, [YELLOW, WHITE, 0x4f9a8f, 0x3b86d8], 40, 0.28, 11); sound('done'); say('Safe!'); this.ending = 1.6; break
    }
  }

  private frame() {
    const now = performance.now(), raw = (now - this.last) / 1000, dt = Math.min(0.1, raw)
    this.last = now
    if (this.input.consume('mute')) this.mute()
    if (this.input.consume('pause') && (this.mode === 'playing' || this.mode === 'paused')) this.pause()
    if (this.mode === 'paused' || document.hidden) return
    if (this.input.consume('lights') && this.mode === 'playing') { this.lights(!this.beams.visible); this.sound?.play('tap') }
    if (this.input.consume('dump') && this.mode === 'playing') this.run.dump()
    if (this.input.consume('reset') && this.mode === 'playing' && !this.run.over) { this.run.recover(); this.view.update(this.run.vehicle, this.run.vehicle.position, 0, 0, true) }
    const s = this.run, v = s.vehicle
    this.time += dt; this.accumulator += dt
    while (this.accumulator >= STEP) {
      this.input.update(STEP, v.yaw)
      s.step(STEP, this.bot ? this.bot.input(STEP) : this.input)
      this.accumulator -= STEP
    }
    for (const e of s.events.splice(0)) this.react(e)

    this.truck.update(v, this.accumulator / STEP, dt, Math.min(this.shown, CAPACITY), this.time)
    this.beams.position.set(this.truck.root.position.x, 0, this.truck.root.position.z); this.beams.rotation.y = v.yaw
    s.traffic.movers.forEach((m, i) => this.traffic[i].update(m, dt))
    s.police.forEach((p, i) => this.police[i].chase(p, dt, this.time + i * 0.17))
    for (const c of s.closures) {
      if (c.warn === undefined) continue
      let block = this.blocks.get(c)
      if (!block) { this.blocks.set(c, block = new Roadblock(centre(c.tile), s.world.sides(c.tile))); this.scene.add(block.root) }
      block.update(this.time, c.shut)
    }
    this.skids.update(v)
    this.smoke(dt)
    this.puffs.update(dt)
    const landed: Flight[] = []
    this.flights = this.flights.filter(f => {
      f.age += dt
      const t = Math.min(1, f.age / f.length), to = f.to()
      f.mesh.position.lerpVectors(f.from, to, t); f.mesh.position.y += Math.sin(Math.PI * t) * f.height
      f.mesh.rotation.set(f.spin * t * 0.7, f.spin * t, 0); f.mesh.scale.setScalar(f.size[0] + (f.size[1] - f.size[0]) * ease(t))
      if (t < 1) return true
      f.mesh.removeFromParent(); landed.push(f); return false
    })
    for (const f of landed) f.done()
    const at = this.truck.root.position
    this.view.update(v, at, dt, this.aside)
    s.sight = Math.max(65, this.view.reach + Math.hypot(this.view.focus.x - at.x, this.view.focus.z - at.z)) // more on a very wide screen
    this.scenery?.update(dt, this.time, this.view.focus, this.view.reach)
    const label = this.pointers.update(s, at, this.time, this.mode === 'playing')
    const siren = s.over ? 0 : Math.max(0, ...s.police.filter(p => p.chasing).map(p => 1 - Math.hypot(p.x - v.position.x, p.z - v.position.z) / 70))
    if (this.mode === 'playing') {
      this.sound?.update(v, this.input.throttle, this.input.isHeld('horn'), siren)
      const p = label && new Vector3(label.x, 4, label.z).project(this.view.camera)
      this.ui.update(s, p && { x: (p.x + 1) / 2 * this.canvas.clientWidth, y: (1 - p.y) / 2 * this.canvas.clientHeight, metres: label.metres })
      if (s.over && (this.ending -= dt) <= 0) this.finish()
    } else this.sound?.update(v, 0, false, 0)
    if (this.mode === 'title' && s.over && (this.ending -= dt) <= -2) this.demo()
    this.draw()
    this.adapt(raw)
  }
  private smoke(dt: number) {
    const v = this.run.vehicle, f = v.forward, theme = this.run.level.theme, dirt = theme === 'desert' ? 0xd9b27a : theme === 'forest' ? 0x8a7452 : 0x8f8a80
    v.wheels.forEach((w, i) => { if (w.grounded && (w.surface.drag > 1.2) && v.speed > 4 && Math.random() < dt * v.speed * 0.7) this.puffs.add(w.point.x, 0.2, w.point.z, w.surface.drag > 10 ? 0xbfe0ee : dirt, 0.4 + Math.random() * 0.5, 0.9, v.velocity.x * 0.1, 0.6, v.velocity.z * 0.1)
      if (w.skid > 0.25 && w.grounded && Math.random() < dt * 26) this.puffs.add(w.point.x, 0.25, w.point.z, 0xf0ebe0, 0.32 + Math.random() * 0.4, 0.75, v.velocity.x * 0.18 + (i % 2 ? 1 : -1) * f.z * 0.6, 0.7, v.velocity.z * 0.18 - (i % 2 ? 1 : -1) * f.x * 0.6) })
    if (Math.random() < dt * (this.input.throttle && this.mode === 'playing' ? 9 : 2.5)) { // exhaust, from the stack behind the cab
      const x = v.position.x + f.x * 1.68 - f.z * 1.22, z = v.position.z + f.z * 1.68 + f.x * 1.22
      this.puffs.add(x, 3.3, z, 0x8d8a88, 0.2 + Math.random() * 0.14, 0.7, 0, 1.4, 0)
    }
  }
  private draw() { this.light.follow(this.view.focus, this.view.reach); this.renderer.render(this.scene, this.view.camera) }
  /** Lowers the resolution, a step at a time, if the device can't keep up. */
  private adapt(raw: number) {
    this.slow = raw > 0.2 ? this.slow : this.slow * 0.98 + raw * 0.02
    if (this.slow > 1 / 45 && this.ratio > 1) { this.ratio = Math.max(1, this.ratio - 0.25); this.slow = 1 / 60; this.renderer.setPixelRatio(this.ratio); this.draw() } // not resize(), which makes the camera jump
  }
  dispose() { this.controller.abort(); this.renderer.setAnimationLoop(null); this.input.dispose(); this.sound?.dispose(); if (this.scenery) dispose(this.scenery.root); this.renderer.dispose(); this.ui.root.remove() }
}
