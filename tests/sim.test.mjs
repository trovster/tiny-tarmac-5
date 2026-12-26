import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Raycaster, Vector3 } from 'three'
import { modules } from './harness.mjs'

const { server, result: [{ Vehicle, CAPACITY }, W, L, R, { Bot }, { stickDrive }, Storage, { unlocked }, { Truck }] } =
  await modules(['game/Vehicle', 'world/World', 'world/Levels', 'game/Run', 'game/Bot', 'game/Input', 'game/Storage', 'ui/UI', 'models'])
after(() => server.close())
const DT = 1 / 120, idle = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }
const open = { surfaceAt: () => ({ grip: 1, drag: 1 }), heightAt: () => 0, postsNear: () => [], wallsNear: () => [] }
function truck(boxes = 0, speed = 0) {
  const v = new Vehicle(); v.setBoxes(boxes); v.reset(0, 0, 0); drive(v, 1)
  while (v.speed < speed) v.step(DT, { ...idle, throttle: 1 }, open)
  return v
}
function drive(v, seconds, input = idle, world = open, each) {
  for (let t = 0; t < seconds; t += DT) { v.step(DT, { ...idle, ...(typeof input === 'function' ? input(t) : input) }, world); each?.(v) }
}
/** A swerve: hard one way, then hard the other. */
const flick = t => ({ steer: t < 0.7 ? 1 : t < 1.4 ? -1 : 0, throttle: 1 })
test('truck: settles level and still', () => {
  for (const n of [0, 5]) { const v = truck(n); drive(v, 3); assert(v.up.y > 0.999); assert(v.speed < 0.02); assert.equal(v.grounded, 4) }
})
test('truck: steering right turns to the driver\'s right', () => {
  const v = truck(0, 5); drive(v, 1, { steer: 1 }) // heading south, so right is west
  assert(v.position.x < -0.5, String(v.position.x))
})
test('truck: each bag shed makes it quicker off the mark and faster flat out', () => {
  const run = bags => { const v = truck(bags); drive(v, 2, { throttle: 1 }); const early = v.speed; drive(v, 12, { throttle: 1 }); return [early, v.speed] }
  for (let n = 1; n <= CAPACITY; n++) { const [a, b] = run(n - 1), [c, d] = run(n); assert(a > c && b > d, `${n - 1} bags against ${n}: ${a} ${c}, ${b} ${d}`) }
})
test('wheels: nothing shows through the bed, however hard the truck rocks', () => {
  const model = new Truck(), ray = new Raycaster(), down = new Vector3(), at = new Vector3()
  /** Looks straight down on an empty bed: the first thing to be seen has to be the planks. */
  const check = (v, what) => {
    model.update(v, 1, DT, [], 0); model.root.updateMatrixWorld(true)
    const bed = model.root.children[1]
    for (let x = -1.3; x <= 1.31; x += 0.2) for (const z of [-3.4, -2.7, -2.45, -2.2, -1.95, -1.7, -0.6, 0.6, 1.3]) {
      bed.localToWorld(at.set(x, 2.5, z)); down.set(0, -1, 0).transformDirection(bed.matrixWorld)
      ray.set(at, down)
      const [hit] = ray.intersectObject(model.root).filter(h => h.object.visible)
      assert(hit.object.parent === bed && Math.abs(bed.worldToLocal(hit.point).y - 1.12) < 0.02, `${what}: something shows through the bed at ${x.toFixed(2)}, ${z}`)
    }
  }
  for (const n of [0, 5]) {
    const v = truck(n, 12); let k = 0
    check(v, 'level')
    drive(v, 4, flick, open, v => { if (k++ % 6 === 0) check(v, `${n} boxes, lean ${v.lean.toFixed(2)}`) })
  }
})

const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const idle2 = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }
/** A level with nobody after you and nothing shut, unless asked for. */
const run = (more = {}) => new R.Run({ ...L.LEVELS[0], police: [], closures: 0, potholes: 0, ...more })
const wait = (r, seconds, input = {}) => { for (let t = 0; t < seconds; t += DT) r.step(DT, { ...idle2, ...input }) }
const place = (r, p, yaw = Math.PI / 2) => { r.vehicle.reset(p.x, p.z, yaw); r.running = true }

test('levels: square maps, a sealed edge, a barn with one way in, a clear start and police on the road', () => {
  for (const level of L.LEVELS) {
    const w = new W.World(level)
    assert(level.map.every(r => r.length === w.cols), level.name)
    assert.equal(level.map.join('').split('S').length, 2, `${level.name}: one barn`)
    assert.equal(w.exits(w.barn).length, 1, `${level.name}: barn door`)
    assert(w.open(...level.start) && !w.open(...level.bank), level.name)
    for (const [c, r] of w.tiles) assert(c > 0 && r > 0 && c < w.cols - 1 && r < w.rows - 1, `${level.name}: open at the edge ${c},${r}`)
    for (const t of w.tiles) assert(w.connected(level.start, t), `${level.name}: can't get to ${t}`)
    for (const [, c, r] of level.police) assert(w.open(c, r), `${level.name}: police in a wall`)
    for (const { corners } of level.traffic) corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length]
      for (let c = Math.min(a[0], b[0]); c <= Math.max(a[0], b[0]); c++) for (let r = Math.min(a[1], b[1]); r <= Math.max(a[1], b[1]); r++) assert(w.open(c, r), `${level.name}: traffic through ${c},${r}`)
    })
  }
})
test('closures: as many as the level asks, the same every time, and never cutting the start off from the safe house', () => {
  for (const level of L.LEVELS) {
    const w = new W.World(level), list = R.closuresFor(w)
    assert.equal(list.length, level.closures, level.name)
    assert.deepEqual(R.closuresFor(new W.World(level)), list)
    for (const t of list) { w.close(t); assert(w.route(level.start, w.barn, level.dir), `${level.name}: cut off by ${t}`) }
  }
})
test('closures: the road flashes first, then shuts with barriers you cannot drive through', () => {
  const r = run({ closures: 1 }), [c] = r.closures, at = W.centre(c.tile)
  r.running = true
  for (const d of r.world.sides(c.tile)) { const [x, z] = W.DIRS[d]; r.vehicle.reset(at.x + x * 30, at.z + z * 30, 0); if (r.world.tiles) break }
  wait(r, 3.2)
  assert(c.warn !== undefined && !c.shut, 'warned')
  wait(r, 2.5)
  assert(c.shut && r.world.barriers.length >= 2)
  const events = r.events.map(e => e.type)
  assert(events.indexOf('warn') < events.indexOf('shut'))
  const [dx, dz] = W.DIRS[r.world.sides(c.tile)[0]]
  assert(!r.world.clear({ x: at.x + dx * 9, z: at.z + dz * 9 }, at), 'barrier in the way')
})
test('loot: a hard hit throws a bag off, which you can go back for', () => {
  const r = run()
  place(r, { x: 30, z: 130 }, Math.PI) // facing north up a street
  place(r, { x: 10, z: 100 }, -Math.PI / 2) // straight at the wall
  r.vehicle.velocity.set(-9, 0, 0)
  wait(r, 1)
  assert.equal(r.onboard, CAPACITY - 1)
  const [bag] = r.dropped
  wait(r, 3)
  place(r, bag)
  wait(r, 0.2)
  assert.equal(r.onboard, CAPACITY)
})
test('loot: dumping makes the truck lighter at once, and the score lower', () => {
  const r = run(), mass = r.vehicle.load.mass
  place(r, { x: 50, z: 130 }); r.dump()
  assert.equal(r.onboard, CAPACITY - 1)
  assert(r.vehicle.load.mass < mass)
  for (let i = 0; i < 10; i++) { wait(r, 1.1); r.dump() }
  assert.equal(r.onboard, 0)
  assert(R.scoreFor(r.level, true, 30, 6) > R.scoreFor(r.level, true, 30, 5))
  assert.equal(R.scoreFor(r.level, false, 30, 6), 0)
})
test('potholes: they slow you, and at speed they cost a bag', () => {
  const r = run({ potholes: 1 }), [hole] = r.potholes
  place(r, { x: hole.x - 1.25, z: hole.z - 2.3 }, 0)
  r.vehicle.velocity.z = 12
  wait(r, 0.3)
  assert(r.events.some(e => e.type === 'pothole'))
  assert(r.vehicle.speed < 11)
  assert.equal(r.onboard, CAPACITY - 1)
})
test('caught: boxed in for two seconds ends it; driving off does not', () => {
  const stopped = run({ police: [[0, 1, 13]] })
  place(stopped, { x: 90, z: 130 })
  wait(stopped, 15)
  assert(stopped.caught && !stopped.done)
  assert(stopped.events.some(e => e.type === 'caught'))
  assert.equal(stopped.score, 0)
  const moving = run({ police: [[0, 1, 13]] })
  place(moving, { x: 60, z: 130 })
  wait(moving, 6, { throttle: 1 })
  assert(!moving.caught)
})
test('barn: stopping in the bay escapes', () => {
  const r = run()
  place(r, r.target, Math.PI)
  wait(r, 1)
  assert(r.done && r.score > 6000)
})
test('recovering puts the truck upright on open road', () => {
  const r = run()
  r.vehicle.reset(NaN, 0, 0); wait(r, 0.1)
  assert(r.world.open(...W.tileAt(r.vehicle.position.x, r.vehicle.position.z)))
})
for (const level of L.LEVELS) test(`bot: escapes ${level.name} within par, the same way every time`, () => {
  const go = () => { const r = new R.Run(level), bot = new Bot(r); for (let t = 0; !r.over && t < 300; t += DT) r.step(DT, bot.input(DT)); return r }
  const r = go()
  assert(r.done, `${r.caught ? 'caught' : 'stuck'} at ${r.vehicle.position.x.toFixed(0)},${r.vehicle.position.z.toFixed(0)} after ${r.time.toFixed(0)}s`)
  assert(r.time <= level.par && r.time > level.par * 0.75, `par ${level.par} against ${r.time.toFixed(1)}`)
  assert.equal(go().time, r.time)
})
test('thumbstick: turns the short way round to the heading, and backs up when pulled behind', () => {
  assert.equal(stickDrive(0.1, 0, 0).throttle, 0)
  assert(stickDrive(1, 0, 0).steer < 0); assert(stickDrive(1, 0, Math.PI).steer > 0)
  const ahead = stickDrive(0, 1, 0); assert.equal(ahead.throttle, 1); assert(Math.abs(ahead.steer) < 1e-6)
  const back = stickDrive(0, -1, 0); assert.equal(back.throttle, 0); assert.equal(back.brake, 1)
})

test('stars', () => {
  const [level] = L.LEVELS
  assert.deepEqual(R.starsFor(level, true, level.par, level.keep), [true, true, true])
  assert.deepEqual(R.starsFor(level, true, level.par + 1, level.keep - 1), [true, false, false])
  assert.deepEqual(R.starsFor(level, false, 1, 6), [false, false, false])
})
test('progress: escaping a level opens the next, stars are kept, and unreadable data starts fresh', () => {
  const data = new Map()
  globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
  assert(unlocked(0) && !unlocked(1))
  Storage.saveBest('city', 50, 6000, [true, false, true])
  assert(unlocked(1) && !unlocked(2))
  assert.equal(Storage.saveBest('city', 60, 7000, [true, true, false]).record, true)
  assert.deepEqual(Storage.loadBest('city'), { time: 50, score: 7000, stars: [true, true, true] })
  data.set('tt5:best:city', '{nonsense')
  assert.equal(Storage.loadBest('city'), null)
})
