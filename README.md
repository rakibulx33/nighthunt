# Night Hunt

2D top-down multiplayer survival horror in a black-and-white, Limbo-like world.
The power is out. Survivors scattered across a dark map must bring it back together, open the gate and get out, or trap the hunter to open it early. The hunter, with a flashlight and a few bullets, must stop them.

## Play

**Install the APK** (`dist/NightHunt.apk`, copied to Downloads): tap it, allow "install unknown apps" if asked.

| I want to… | Do this |
|---|---|
| Try it alone | **Play now with bots** (works offline, no server) |
| Host for friends | Everyone joins the same Wi-Fi or your phone's hotspot. Tap **Host a game**. The lobby shows the address (like `192.168.43.1:3000`) and a 4-letter room code. Keep the app open on screen while playing. |
| Join | Tap **Join a game**, type the host's address and the room code |
| Join without the APK | Open `http://<host address>` in Chrome |

Alternatively run the server from a terminal: `pnpm install && pnpm start` (prints the address).

## Rules in short
- 3-10 players (bots fill empty slots). 1 hunter, or 2 with 7+ players. **Roles are drawn once and stay for the whole match**: the hunter never becomes a survivor. In practice you can pick "Play as" Survivor, Hunter or Random.
- Everyone knows the map's switches and the gate from the first second, and survivors can move at once. The hunter is frozen for a short head start (4-12 s, by difficulty).
- **Survivor mission, in stages**
  1. **Restore the power.** Hold the action button at each glowing switch. Two survivors repair 1.7x faster, three 2.2x. A machine is loud and shows the hunter a flare where it is. While you repair, a **surge check** appears: tap SURGE when its ring turns green, or the machine bangs and loses progress.
  2. **Or trap the hunter.** Pick up a trap crate, set a trap in the dark and lure him over it. A snare freezes him for 4 s. Enough snares (2-4, by difficulty) **knock him out** for 15 s, open the gate at once and give you a speed boost. When he wakes he is enraged for 20 s.
  3. **Escape.** When the last switch is on, the gate charges for ~8 s and a siren sounds. Stand in its light for about 2 s to get out. **At least 2 survivors must escape** (1 if only 2 are in the match). Hidden and downed survivors cannot escape.
- **Hunter mission**: keep fewer than that from escaping. Hold the action button at a switch to **sabotage** it (takes back half), **disarm** traps you can see, **seal the gate** for 15 s when they reach it (0-2 times, by difficulty). You only see what your flashlight touches; rings show sounds, and machines are loud. 8 bullets or fewer, and every shot gives you away.
- **The game leans against whoever is winning.** Each restored switch raises the hunter's *threat*: faster, then a quicker reload and longer footprints, then the scent pulse. Each lost teammate gives the rest stamina regeneration. If nothing happens for 50 s the hunter is tipped off about a survivor.
- **Winning a round**: survivors when `need` have escaped; the hunter when too few are left inside to get there, or when time runs out. The match goes to the side with more round wins.
- Points: win +3, escape +2, trap spring +2, repair +1 per switch's worth, sabotage +1, down +1, kill +1, revive +1. Weather changes each round (clear, rain, fog, thunderstorm).

### Difficulty (chosen in the lobby, or on the home screen for practice)
| | Easy | Normal | Hard | Nightmare |
|---|---|---|---|---|
| Switches / solo repair time | 2 / 9 s | 3 / 8 s | 3 / 10 s | 3 / 12 s |
| Snares to knock him out | 2 | 3 | 3 | 4 |
| Hunter speed / beam | 0.92 / 0.90 | 1.00 / 1.00 | 1.02 / 1.02 | 1.05 / 1.05 |
| Head start / bullets | 12 s / 10 | 8 s / 8 | 6 s / 7 | 5 s / 6 |
| Gate lockdowns / round time | 0 / 4:30 | 1 / 4:00 | 2 / 3:30 | 2 / 3:00 |
All of these are in `shared/difficulty.js`. `pnpm sim` plays bot-only rounds: survivors won about 74% (Easy), 46% (Normal), 28% (Hard) and 18% (Nightmare) in the last run. Bots stand in for people, so treat these as a guide, not a promise.

### Controls and HUD
Settings, the pause menu and the home screen all open **Controls & HUD**: drag every button on a live preview, tap one to resize it, and set button size and opacity, stick size, aim speed, HUD size, left-handed layout, floating or fixed move stick, which HUD parts show (minimap, mission tracker, team list, event feed, noise meter, objective markers), plus presets (Standard, Left-handed, Compact, Large). Saved on the device. Keyboard: WASD move, mouse aim; survivor Shift run, C sneak, E action (hold), G stone, T trap, Space surge, Q comms (1-4); hunter click fire, E action (hold), R reload, Q scent, F light, X listen.

## Development
```
pnpm test        # maps, rules, the exit gate, networking, and the app's Java server/client on a desktop JVM
pnpm sim 8       # all-bot rounds on every map for each difficulty (or: node tests/sim.mjs 8 hard)
pnpm build       # bundles the client into dist/
bash scripts/build-apk.sh   # builds dist/NightHunt.apk (needs: pkg install openjdk-17 aapt2 d8 apksigner, plus android.jar)
```
- Tuning numbers are in `shared/constants.js` and `shared/difficulty.js`. The round's missions are in `server/missions.js`.
- `shared/` and `server/game.js` are pure JS and run unchanged in Node, the browser and the APK.
- Maps (`shared/maps.js`): buildings are fixed per map; clutter and hide spots change every round.
