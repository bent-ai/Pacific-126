# Pacific 126 Multiplayer

Drive a Porsche 911 GT3 along a fictional 126 km route with two lanes in each direction. Play solo or share a room with up to seven other drivers. Switch between day and night, drive in rain and customize your car.

[Play on Cloudflare Pages](https://bentdoai.pages.dev) or [play on ChatGPT Sites](https://pacific-126.bentdoai.chatgpt.site). Both links share a lobby. A locally hosted copy runs its own rooms.

## Start the game

Install Node.js 22.12 or later. Windows users can double-click **Play-LAN.cmd** for a trusted local network or **Play-Local.cmd** for this computer only. Leave the terminal open. The launcher opens the game on port 8126 and installs the locked dependency if missing.

Alternatively run these commands from the project root.

```sh
npm ci
npm start
```

Open [localhost:8080](http://localhost:8080/) in a WebGL 2 browser. Try [lower graphics](http://localhost:8080/?q=0) for slower devices. Run `node server.mjs --lan` to listen on a private IPv4 interface. Other devices on the same network can open the printed address. A local address is reachable only within that network.

## Multiplayer

1. In **Drive → Multiplayer**, choose a live room, enter an eight-character code or create a room with an optional password. Room names and codes are visible to everyone on the server. Use a separate game password. LAN mode uses plain HTTP.
2. Use **Copy invite** to share the link. Passwords are separate. **Regroup** moves you alongside or behind another driver.
3. Press **Esc → Multiplayer** for player status, speed and round-trip latency. The host can change traffic density, rain, night, password and room lock. A locked room blocks new joins. If the host leaves, the next driver becomes host. Empty rooms disappear.
4. Open **Paint garage** to choose one of eight finishes and customize the color. Applied paint is stored locally and visible to other drivers.
5. Press **N** for media. Your car slows and becomes translucent to others. It returns to normal over three seconds after you select Drive.
6. Driver locations refresh every 200 ms from the room stream. On the map, select another driver's marker or row to move nearby. Other drivers and traffic keep moving while you are in ghost mode.

## Route map

Press **M** or select **Map** in solo or multiplayer. Click or tap anywhere on the map to jump to the nearest point on the road. Hover to preview the distance. Switch between the full route and a closer view. Solo drivers can also pick a named destination. With the map canvas focused, use the arrow keys, Home or End to choose a distance and Enter to jump.

The game checks both forward lanes and nearby positions before placing your car. If there is no clear space, the map stays open. Your car keeps its speed and gear while the simulation returns to normal speed over three seconds.

The map uses a simplified route line. Miniature houses, farmland, bridge markers and the lighthouse are drawn on the canvas. Nearby plots share symbols at small scales. Trees illustrate local vegetation density. Symbol sizes and the coastline are stylized.

Turn on **Night** to see lit windows, a lighthouse beam and reflections on the water. In multiplayer, the map follows the host's night setting even if it changes while the map is open.

Players do not collide with each other. AI traffic runs around the host. Guests far from the host may see empty roads. Guest collisions with AI affect their own car locally. Keep the host tab active for smooth traffic.

## Controls

| Keys | Action |
| --- | --- |
| W / S or ↑ / ↓ | Accelerate / brake |
| A / D or ← / → | Steer |
| Space | Handbrake |
| R | Reset |
| N | Open media |
| M | Open or close the route map |
| G | Toggle manual / automatic transmission |
| Q / E | Shift down / up |
| Esc or P | Pause |
| H | Toggle HUD |

## Editing the game

The browser runs the files in [public](public/) directly. The relay uses the ws package. No frontend build step is required.

- [index.html](public/index.html) contains the loading screen, recovery controls and HUD markup.
- [game.js](public/assets/game.js) contains the game loop, rendering, physics and bundled dependencies including Three.js. This is a formatted release bundle. The original module layout and some variable names are unavailable. Start at `startPacific` near the end. Search for `pacReadPacked` and `pacCockpit` for asset loading.
- [coast-weather.js](public/assets/coast-weather.js) controls lighting, rain and windshield effects.
- [drive-hud.js](public/assets/drive-hud.js) and [drive-hud.css](public/assets/drive-hud.css) control the route display and keyboard hints.
- [convoy.js](public/assets/convoy.js) connects to the multiplayer server. [convoy-map.js](public/assets/convoy-map.js) draws the live route and [convoy-landing.js](public/assets/convoy-landing.js) checks landing positions.
- [media-drive.js](public/assets/media-drive.js) handles media transitions. [cabin.js](public/sound/cabin.js) handles cabin audio.

Run `npm test` to check room permissions, map markers, landing safety, network messages, traffic braking, weather motion, road geometry and bridge physics.

## Hosting

Run `node server.mjs` as one persistent process. Set HOST and PORT to match the deployment environment. Internet hosting requires HTTPS and WebSocket forwarding on the same domain, preserving the Host header. Rooms and traffic snapshots live in memory. Static file hosting alone cannot provide the lobby or relay.

Optional media features require an internet connection. Searches go to yt.chocolatemoo53.com. Playback and metadata use YouTube services and depend on availability and embedding permissions. No music tracks are bundled.

## License and credits

Original Pacific 126 code is available under the [MIT License](LICENSE). Third-party libraries, models, recordings, textures and data retain their own terms. See [credits and modifications](public/credits.txt) and the [fflate license](public/assets/inflate-license.txt). Keep these notices with redistributed copies.

Pacific 126 is an independent project and is unaffiliated with Porsche AG.
