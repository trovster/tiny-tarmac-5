![Tiny Tarmac: Escape! A red truck piled with bags of money on a city street, a police car behind it and a roadblock ahead](public/assets/img/og-image.jpg)

# Tiny Tarmac: Escape!

> **Don't get caught!**

[![Play Tiny Tarmac: Escape!](play-the-game.svg)](https://tiny-tarmac-escape.games.trovster.com)
<br>
[Find out more](https://games.trovster.com/tiny-tarmac/escape/)

The truck from [Tiny Tarmac](https://games.trovster.com/tiny-tarmac/) has turned to crime. You've left the bank with six bags of money on the back. Every road is closing. Find the one that isn't, get to the safe house and park in the barn.

## How to play

Follow the arrow to the barn and stop in the yellow ring. On the way:

- **Roadblocks.** Roads shut as you get near them: the barriers flash, then drop. It only happens while there is another way that you can take without backing up.
- **Police.** They come from out of sight, follow you through the streets and ram you. Stop with one against you for two seconds and you're caught. Dump a bag, and the nearest one behind you stops for the money and gives up the chase.
- **The market square.** In the city you can cut across it, round the clock and the stalls.
- **Clearings.** Out of town there are ways through between the roads. The ground is soft, so they are slower, and rocks, logs and campfires stop you dead. A cactus goes over, but it costs you speed.
- **Potholes.** They slow you down, and hit fast they cost you a bag.
- **Traffic.** Later levels have cars, vans and buses that are not interested in your problems.
- **Weight.** A hard knock throws a bag off; go back for it if you dare. Or dump bags on purpose: each one gone makes the truck quicker, shakes off a police car, and lowers the score.

Each bag that reaches the barn is worth £1,000, with a bonus for speed. There are three stars a level: escape, keep enough of the bags, and beat the bot's time. Escaping a level opens the next.

| Level | Where | What's there |
| --- | --- | --- |
| Downtown | A town with a church, a park and a market square | Two roads close, one police car |
| Rush Hour | A bigger city, at dusk | Traffic, two police cars |
| Dust Devil | Desert | Dirt roads between cliffs, clearings of cactus and rock, two police cars |
| Canyon Run | Desert at sunset | Traffic, four closures, three police cars |
| Backwoods | Forest at night | Dirt tracks, clearings with campfires, a river with bridges and a ford |

| | Keyboard | Touch |
| --- | --- | --- |
| Steer | ← → or A D | Pads, bottom left (or a thumbstick, in the pause menu) |
| Drive / brake and reverse | ↑ ↓ or W S | Pedals, bottom right |
| Handbrake | Space | Pedal |
| Dump a bag | E or X, or click the button | Button |
| Horn | H | Tap the screen |
| Lights on or off | L | – |
| Reset to the road | R | Button |
| Pause / mute | P or Escape / M | Buttons |

It plays on iPhones, iPads and desktops, and works offline once it has loaded.

## Develop

```bash
npm install
npm run dev          # http://localhost:5173/
npm test             # the truck, the maps, closures, loot, police and the bot
npm run build
node tests/play.mjs  # the bot drives every level and reports its time
```

`?unlock` opens every level, `?level=3` starts one, and `?touch=1` shows the touch controls on a desktop.

Three.js, TypeScript and Vite; every model is built in code. The simulation draws nothing, so the tests replay whole getaways:

- `src/world/Levels.ts` has each level: its map, one character for each 10 m tile, police, traffic and numbers to beat. `World.ts` turns a map into walls and routes.
- `src/game/Run.ts` has the rules, closures and potholes, `Police.ts` the chasers, `Traffic.ts` everyone else, and `Bot.ts` the driver who sets the times to beat and plays behind the title.
- `src/world/Scenery.ts` draws the desert and forest, `City.ts` the city (Tiny Tarmac's own streets, shops and houses), and `src/models.ts` the truck, loot, police, roadblocks and traffic.

Which roads close and where the potholes are comes from each level's `seed`. After changing a seed or a map, run `npm test` and `node tests/play.mjs`, and set the level's `par` a little above the bot's time.

See `docs/artwork.md` to regenerate the icons, logo and launch images (`npm run artwork`).
