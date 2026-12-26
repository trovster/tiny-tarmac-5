import { Color, DirectionalLight, HemisphereLight, PCFShadowMap, Vector3 } from 'three'
import type { Scene, WebGLRenderer } from 'three'
import type { LevelId } from '../world/Levels'

interface Mood { sun: number; power: number; from: [number, number, number]; sky: number; earth: number; fill: number; back: number; glow: number; haze: string }
/** The light for each level. `from` is where the sun is; `haze` tints the edges of the picture (style.css). */
const MOODS: Record<LevelId, Mood> = {
  city: { sun: 0xffe6c4, power: 3, from: [-0.72, 0.9, -0.42], sky: 0xb9c0e0, earth: 0x8a8090, fill: 1.5, back: 0x6e6a78, glow: 0, haze: '#e8bd78' },
  rush: { sun: 0xff9d6c, power: 2.2, from: [-0.95, 0.6, -0.32], sky: 0x8f8ac8, earth: 0x4f4668, fill: 1.5, back: 0x2c2c48, glow: 0.7, haze: '#2a2050' },
  dust: { sun: 0xfff0cc, power: 3.1, from: [0.4, 1.2, -0.3], sky: 0xc8d8ee, earth: 0x9a7b58, fill: 1.4, back: 0xc7925c, glow: 0, haze: '#d9a25a' },
  canyon: { sun: 0xffa066, power: 3, from: [-0.95, 0.55, -0.32], sky: 0xb3a0d0, earth: 0x7a5060, fill: 1.5, back: 0x9a5a48, glow: 0.2, haze: '#8a3f50' },
  woods: { sun: 0xbfd0ff, power: 1.8, from: [-0.5, 1.1, -0.5], sky: 0x7c97c8, earth: 0x35405a, fill: 1.5, back: 0x1c3030, glow: 0.8, haze: '#0c1c28' },
}

export class Light {
  private sun = new DirectionalLight()
  private sky = new HemisphereLight()
  private from = new Vector3()
  private scene: Scene
  current: Mood = MOODS.city
  constructor(scene: Scene, renderer: WebGLRenderer) {
    this.scene = scene
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap
    this.sun.castShadow = true; this.sun.shadow.mapSize.setScalar(2048)
    this.sun.shadow.normalBias = 0.05; this.sun.shadow.bias = -0.0004; this.sun.shadow.radius = 1
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 170
    scene.add(this.sun, this.sun.target, this.sky)
  }
  set(id: LevelId) {
    const m = this.current = MOODS[id]
    this.sun.color.set(m.sun); this.sun.intensity = m.power; this.from.set(...m.from).normalize()
    this.sky.color.set(m.sky); this.sky.groundColor.set(m.earth); this.sky.intensity = m.fill
    this.scene.background = new Color(m.back)
    document.documentElement.style.setProperty('--haze', m.haze); document.body.dataset.mood = id
    return m
  }
  /** Keeps the shadows sharp by covering only what can be seen. Moves in whole texels so edges don't crawl. */
  follow(focus: Vector3, reach: number) {
    const c = this.sun.shadow.camera, size = Math.ceil(reach / 4) * 4, texel = size * 2 / 2048
    if (c.right !== size) { c.right = c.top = size; c.left = c.bottom = -size; c.updateProjectionMatrix() }
    this.sun.target.position.set(Math.round(focus.x / texel) * texel, 0, Math.round(focus.z / texel) * texel)
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.from, 85)
  }
}
