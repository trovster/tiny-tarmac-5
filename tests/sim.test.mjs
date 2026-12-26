import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Raycaster, Vector3 } from 'three'
import { modules } from './harness.mjs'

const { server, result: [{ Vehicle, CAPACITY, apart }, W, L, R, { Bot }, { stickDrive }, Storage, { unlocked }, { Truck }, { Scenery }, { Police }] } =
  await modules(['game/Vehicle', 'world/World', 'world/Levels', 'game/Run', 'game/Bot', 'game/Input', 'game/Storage', 'ui/UI', 'models', 'world/Scenery', 'game/Police'])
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
    for (const t of w.tiles) assert(String(t) === String(level.start) || w.towards(level.start, t) !== undefined, `${level.name}: can't get to ${t}`)
    for (const [, c, r] of level.police) assert(w.open(c, r), `${level.name}: police in a wall`)
    for (const { corners } of level.traffic) corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length]
      for (let c = Math.min(a[0], b[0]); c <= Math.max(a[0], b[0]); c++) for (let r = Math.min(a[1], b[1]); r <= Math.max(a[1], b[1]); r++) assert(w.open(c, r), `${level.name}: traffic through ${c},${r}`)
    })
  }
})
test('clearings: there is a way round everything in them, whichever way you turn', () => {
  for (const level of L.LEVELS.slice(2)) {
    const w = new W.World(level)
    assert(w.props.length > 5, level.name)
    for (const t of w.tiles) if (w.rough(...t) && w.at(...t) !== '*') for (const a of w.exits(t)) for (const b of w.exits(t)) {
      if (a === b || [a, b].some(d => w.at(t[0] + W.DIRS[d][0], t[1] + W.DIRS[d][1]) === '*')) continue // the camp or outcrop itself: routes go round it
      const [x, z] = W.DIRS[b], inn = (a + 2) % 4, room = W.lane([[t, inn], [[t[0] + x, t[1] + z], b]], W.LANE).slice(0, 7)
      for (const p of room) for (const c of w.cacti) assert(far(p, c) > 1.5 + c.r, `${level.name}: a cactus in the way at ${t}`)
      for (const p of room) assert(w.clear(p, p, 1.45), `${level.name}: something solid in the way at ${t}, ${a} to ${b}`)
    }
  }
})
test('clearings: rocks and campfires stop the truck, nose first, tail first and side on', () => {
  for (const level of L.LEVELS.slice(2)) for (const yaw of [0, Math.PI, Math.PI / 2]) {
    const r = new R.Run({ ...level, police: [] }), p = r.world.props.find(p => p.kind === (level.theme === 'forest' ? 'fire' : 'rock'))
    r.world.walls.splice(0, Infinity, { x0: p.x, z0: p.z, x1: p.x, z1: p.z, r: p.r }) // only this one
    place(r, { x: p.x, z: p.z - 9 }, yaw); r.world.cacti.length = 0
    for (let t = 0; t < 2; t += DT) {
      r.vehicle.velocity.z = Math.max(r.vehicle.velocity.z, 6); r.step(DT, idle2)
      const v = r.vehicle, reach = Math.min(...[-2.25, -1, 0, 1, 2.25].map(d => far(p, { x: v.position.x + v.forward.x * d, z: v.position.z + v.forward.z * d })))
      assert(reach > p.r + 1.5 - 0.15, `${level.name}: ${reach.toFixed(2)} m from the middle of a ${p.kind} ${p.r} m across, facing ${yaw.toFixed(1)}`)
    }
  }
})
test('scenery: nothing you could hit stands in the open unless it is solid', () => {
  const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 300 }) : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}, set: () => true })
  globalThis.document = { createElement: () => ({ getContext: () => ctx }), fonts: { load: async () => {} } }
  for (const level of L.LEVELS.slice(2)) {
    const w = new W.World(level), { root } = new Scenery(w, []), barn = W.centre(w.barn), seen = new Set()
    for (const m of root.children) {
      if (!m.castShadow || m.isInstancedMesh) continue
      const p = m.geometry.attributes.position
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = W.tileAt(x, z)
        if (y < 1 || y > 3.2 || !w.open(...t) || far({ x, z }, barn) < 13 || w.props.some(o => far(o, { x, z }) < o.r + 0.6)) continue // bushes and grass are lower than this
        seen.add(`${t}: ${(x - t[0] * 10).toFixed(1)}, ${y.toFixed(1)}, ${(z - t[1] * 10).toFixed(1)}`)
      }
    }
    assert.deepEqual([...seen].slice(0, 5), [], level.name)
  }
  delete globalThis.document
})
test('river: crossed only by its bridges and the ford, in one unbroken line', () => {
  const { map } = L.LEVELS[4], col = map[0].indexOf('~')
  for (const row of map) assert('~=f'.includes(row[col]) && !/[~=f]/.test(row.slice(0, col) + row.slice(col + 1)), row)
})
test('cacti: they go over when the truck or the police drive into them, and cost speed, not a bag', () => {
  const r = new R.Run({ ...L.LEVELS[2], police: [] }), [c, d] = r.world.cacti
  place(r, { x: c.x - 6, z: c.z }); r.vehicle.velocity.x = 9
  wait(r, 0.4)
  assert(c.down && r.vehicle.speed < 8 && r.onboard === CAPACITY)
  assert(r.events.some(e => e.type === 'felled'))
  const slow = new R.Run({ ...L.LEVELS[2], police: [] }), [s] = slow.world.cacti // pulling away from just behind one
  place(slow, { x: s.x - 5, z: s.z }); wait(slow, 2.5, { throttle: 1 })
  assert(s.down && slow.vehicle.position.x > s.x, `stuck at ${slow.vehicle.position.x} behind a cactus at ${s.x}`)
  const p = new Police(0, { x: d.x, z: d.z - 0.5 }); p.step(DT, r.world, r.vehicle)
  assert(d.down)
})
test('closures: as many as the level asks, the same every time, and never cutting the start off from the safe house', () => {
  for (const level of L.LEVELS) {
    const w = new W.World(level), list = R.closuresFor(w)
    assert.equal(list.length, level.closures, level.name)
    assert.deepEqual(R.closuresFor(new W.World(level)), list)
    for (const [, c, r] of level.police) assert(list.every(t => t[0] !== c || t[1] !== r), `${level.name}: a road shuts where police set off`)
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
test('closures: a road only shuts while there is a way on from the truck without turning round', () => {
  for (const level of L.LEVELS) {
    const r = new R.Run(level), bot = new Bot(r)
    let shut = 0
    for (let t = 0; !r.over && t < 200; t += DT) {
      r.step(DT, bot.input(DT)); const v = r.vehicle
      if (r.world.shut.size > shut) { shut = r.world.shut.size; assert(r.world.route(W.tileAt(v.position.x, v.position.z), r.world.barn, W.dirOf(v.yaw)), `${level.name}: shut in with ${shut} roads shut`) }
    }
    assert(shut >= Math.min(2, level.closures), `${level.name}: only ${shut} shut`)
  }
  const r = run(), c = { tile: [12, 13], warn: 0.1, shut: false }; r.closures.push(c); r.running = true
  place(r, { x: 98, z: 130 }); wait(r, 1)
  assert(!c.shut, 'it is past the last turning before that road')
  place(r, { x: 70, z: 130 }); wait(r, 1)
  assert(c.shut, 'there is a turning first')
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
/** How far two police cars are into each other (m). */
const overlap = (a, b) => a.wall.r + b.wall.r - Math.max(0, apart(a.wall.x0, a.wall.z0, a.wall.x1, a.wall.z1, { ...b.wall, r: 0 }))
test('police: they always set off from out of sight, however near their own spot the truck is, and still find it', () => {
  for (const level of L.LEVELS) {
    const r = new R.Run(level), bot = new Bot(r), out = new Set()
    for (let t = 0; !r.over && t < 200; t += DT) {
      r.step(DT, bot.input(DT))
      for (const p of r.police) if (p.out && !out.has(p)) { out.add(p); assert(far(p, r.vehicle.position) > r.sight - 1, `${level.name}: appears ${far(p, r.vehicle.position).toFixed(0)} m away`) }
    }
    assert(out.size, level.name)
  }
  const r = run({ police: [[0.1, 4, 13]] }); r.running = true
  wait(r, 0.2)
  assert(r.police[0].out && far(r.police[0], r.vehicle.position) > r.sight - 1)
  wait(r, 25)
  assert(r.caught)
})
test('police: they are solid to each other, in a chase and head on', () => {
  for (const level of L.LEVELS.slice(1)) {
    const r = new R.Run(level), bot = new Bot(r)
    for (let t = 0; !r.over && t < 200; t += DT) {
      r.step(DT, bot.input(DT))
      const out = r.police.filter(p => p.out)
      out.forEach((p, i) => { for (const q of out.slice(i + 1)) assert(overlap(p, q) < 0.15, `${level.name}: ${overlap(p, q).toFixed(2)} m into each other after ${r.time.toFixed(1)} s`) })
      for (const p of out) assert(r.world.open(...W.tileAt(p.x, p.z)), `${level.name}: police off the road at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`)
    }
  }
  const w = new W.World(L.LEVELS[0]), a = new Police(0, { x: 60, z: 130 }), b = new Police(0, { x: 80, z: 130 }), v = new Vehicle()
  v.reset(120, 130, 0); a.yaw = Math.PI / 2; b.yaw = -Math.PI / 2; a.v = b.v = 9
  for (let t = 0; t < 4; t += DT) { a.step(DT, w, v, [b]); b.step(DT, w, v, [a]); assert(overlap(a, b) < 0.15, `head on: ${overlap(a, b)}`) }
  assert(a.x > 85, `the first is stuck behind the second at ${a.x}`)
})
test('police: one that is shoved against a wall holds the truck up, and does not go through', () => {
  const r = run({ police: [[0, 1, 13]] }), [p] = r.police
  place(r, { x: 60, z: 129 }, 0); p.delay = 0; Object.assign(p, { x: 60, z: 133.2, yaw: Math.PI / 2 }); p.place() // side on, between the truck and the south wall
  for (let t = 0; t < 3; t += DT) { r.pinned = 0; p.stun = 2; r.step(DT, { ...idle2, throttle: 1 }); assert(p.z < 134 && r.between(p).gap > -0.05, `through the wall, or the truck is through it: ${p.z}, ${r.between(p).gap}`) }
})
test('police: dumping a bag stops the nearest one behind, for good, and no other', () => {
  const r = run({ police: [[0, 1, 13], [0, 1, 13], [0, 1, 13]] }), [near, behind, ahead] = r.police
  place(r, { x: 60, z: 130 }); r.vehicle.velocity.x = 9
  Object.assign(near, { x: 48, z: 130 }); Object.assign(behind, { x: 38, z: 130 }); Object.assign(ahead, { x: 72, z: 130 })
  for (const p of r.police) { p.yaw = Math.PI / 2; p.v = 9; p.delay = 0; p.place() }
  r.dump()
  assert.deepEqual(r.police.map(p => p.chasing), [false, true, true])
  assert.equal(r.events.find(e => e.type === 'dump').why, 'police')
  wait(r, 3, { throttle: 1 })
  assert(near.parked && Math.abs(near.v) < 0.01 && r.dropped.every(b => b !== near.bait), 'it stops, and takes the money')
  assert(r.events.some(e => e.type === 'taken'))
  const { x, z } = near
  wait(r, 5, { throttle: 1 })
  assert(far(near, { x, z }) < 1 && !near.chasing && behind.chasing, 'and stays there')
})
test('police: one that has stopped for money cannot catch you, but is still in the way', () => {
  const r = run({ police: [[0, 1, 13]] }), [p] = r.police
  place(r, { x: 60, z: 130 }); p.delay = 0; Object.assign(p, { x: 50, z: 130, yaw: Math.PI / 2 }); p.place(); r.dump()
  wait(r, 6)
  assert(p.parked && !r.caught && r.pinned === 0)
  r.vehicle.reset(p.x - 12, p.z, Math.PI / 2); r.vehicle.velocity.x = 9
  wait(r, 3, { throttle: 1 })
  assert(r.vehicle.position.x < p.x, 'drove through it')
})
test('police: take the bag back before it gets there, and it is after you again', () => {
  const r = run({ police: [[0, 1, 13]] }), [p] = r.police
  place(r, { x: 60, z: 130 }); p.delay = 0; Object.assign(p, { x: 34, z: 130 }); p.place(); r.dump()
  assert(!p.chasing)
  r.dropped.length = 0; wait(r, 0.1)
  assert(p.chasing)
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
