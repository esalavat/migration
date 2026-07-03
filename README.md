# Migration — Endless Flight 🕊

A low-poly 3D endless-flight roguelike for the browser and mobile. The flock left without you. Fly north toward the beacon on the horizon — you'll never reach it, but every meter counts.

**Play it:** https://esalavat.github.io/migration/

## The game

You're a bird on migration, seen from behind in third person. Food 🍒 and water 💧 drain as you fly — collect glowing pickups (or skim low over a lake to drink) before a meter empties. Hawks hunt you. A pillar of light marks north; your score is how far you get. When you die, you start over — but the feathers you earned buy permanent upgrades that carry into every future flight.

The world shifts as you go: green meadows give way to autumn forests, cold highlands, and snowfields.

### Controls (no virtual joystick)

- **Drag anywhere** on the screen to steer — left/right to turn, up/down to climb or dive.
- Desktop: arrow keys / WASD.

### Features

- **Sense indicators** — screen-edge markers point to the nearest food and water within your sense range (upgradeable), plus a red warning when a hawk is closing in.
- **Power-ups** (auto-activate on pickup): 🌀 Tailwind speed burst that hawks can't match, 🛡 Shield that absorbs one hawk strike, 🧲 Magnet that pulls pickups to you, and rare golden feathers worth a bonus.
- **Roguelike meta-progression** — earn 🪶 feathers from distance and pickups; spend them on 8 permanent upgrades (slower metabolism, bigger food/water reserves, faster wings, keener eyes, swifter turns, luckier power-ups, a guardian shield).
- **Procedural infinite world** — chunked low-poly terrain with lakes, trees, clouds, and biomes that blend as you fly, under golden-hour lighting.

## Development

Static site, no build step. Three.js is vendored in `vendor/`. Serve locally:

```sh
python3 -m http.server 8080
# open http://localhost:8080
```

## Shipping to the App Store / Play Store

The game is deliberately self-contained (no CDN, no network calls) so it can be wrapped with [Capacitor](https://capacitorjs.com):

```sh
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
npx cap init "Migration" com.esalavat.migration --web-dir .
npx cap add ios && npx cap add android
npx cap open ios      # then archive/submit via Xcode
npx cap open android  # then build an AAB via Android Studio
```

### Monetization

`js/iap.js` defines the in-app purchase surface the game already calls. In the web build the store is disabled; in the Capacitor build, wire a billing plugin (RevenueCat's `@capacitor/purchases-capacitor` is the least painful) into `IAP.init()` / `IAP.purchase()`:

| Product | Type | Effect |
|---|---|---|
| `feathers_small` — $0.99 | consumable | +500 feathers |
| `feathers_big` — $3.99 | consumable | +3000 feathers |
| `golden_feather` — $4.99 | non-consumable | permanently 2× feathers per run (`save.golden = true`) |

Alternatively the app itself can be paid up-front — the web version then serves as the free demo.

## License

MIT © esalavat. Three.js is MIT-licensed by its authors.
