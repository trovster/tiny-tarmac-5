// Lets the bot drive every level and prints how it got on: node tests/play.mjs
import { modules } from './harness.mjs'
const { server, result: [{ Run, LEVELS }, { Bot }] } = await modules(['game/Run', 'game/Bot'])
const DT = 1 / 120
for (const level of LEVELS) {
  const run = new Run(level), bot = new Bot(run), count = {}
  for (let t = 0; !run.over && t < 400; t += DT) {
    run.step(DT, bot.input(DT))
    for (const e of run.events.splice(0)) { const k = e.type === 'knock' ? `knock:${e.why}` : e.type; count[k] = (count[k] ?? 0) + 1 }
  }
  const p = run.vehicle.position
  console.log(level.name.padEnd(12), run.done ? 'escaped' : run.caught ? 'CAUGHT' : 'STUCK', `${run.time.toFixed(1)}s`, `bags ${run.onboard}`, `at ${(p.x / 10).toFixed(1)},${(p.z / 10).toFixed(1)}`, `closures ${run.closures.filter(c => c.shut).length}/${run.closures.length}`, JSON.stringify(count))
}
await server.close()
