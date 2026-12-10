# Night Hunt

2D top-down multiplayer survival horror. Hunters search a dark map with a flashlight and a few bullets.
Survivors hide, stay quiet and stay alive until the clock runs out.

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
- 3-10 players (bots fill empty slots). 1 hunter, or 2 with 7+ players. Roles rotate so everyone hunts.
- Each round is 2:30 (3:00 with 7+). The hunter gets a target number of eliminations. The hunter is frozen for the first 8 seconds.
- Survivors: stand still in a bush, or hide in a locker/bed/closet. Running is loud and drains stamina; sneaking is silent. Throw stones to distract. Hold the button beside a downed friend to revive them (4s).
- Hunters: you see only your flashlight cone. Rings show sounds you hear (less exact when far, in rain, or fog). Follow footprints. Search bushes and lockers. 8 bullets in total, and every shot gives you away.
- Points: win +3, kill +1, survive +1, revive +1. Weather changes each round (clear, rain, fog, thunderstorm).

## Development
```
pnpm test        # 33 tests: maps, rules, networking, and the app's Java server/client on a desktop JVM
pnpm sim 10      # all-bot rounds on every map, prints win rates and speed
pnpm build       # bundles the client into dist/
bash scripts/build-apk.sh   # builds dist/NightHunt.apk (needs: pkg install openjdk-17 aapt2 d8 apksigner, plus android.jar)
```
- All tuning numbers are in `shared/constants.js`.
- `shared/` and `server/game.js` are pure JS and run unchanged in Node, the browser and the APK.
- Maps (`shared/maps.js`): buildings are fixed per map; clutter and hide spots change every round.
