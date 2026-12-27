# Pacific 126

Drive a Porsche 911 GT3 along a fictional 126 km route in your browser. Switch between daylight and night, drive through rain, or open the dashboard media player.

## Run locally

Use Python 3.8 or later. Run this command from the repository root.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory public
```

On Windows use `py -3` in place of `python` if needed. On macOS or Linux use `python3`.

Open [localhost:8000](http://localhost:8000/) in a WebGL 2 browser. Try [lower graphics](http://localhost:8000/?q=0) on slower devices. Opening the HTML file directly skips the HTTP server required for module and asset loading.

## Controls

| Keys | Action |
| --- | --- |
| W / S or ↑ / ↓ | Accelerate / brake |
| A / D or ← / → | Steer |
| Space | Handbrake |
| R | Reset |
| N | Open media |
| Esc or P | Pause |
| H | Toggle HUD |

## Editing the game

The browser runs the files in [public](public/) directly. No build step or package installation is required.

- [index.html](public/index.html) contains the loading screen, recovery controls and HUD markup.
- [game.js](public/assets/game.js) contains the game loop, rendering, physics and bundled dependencies including Three.js. This is a formatted release bundle. The original module layout and some variable names are unavailable. Start at `startPacific` near the end. Search for `pacReadPacked` and `pacCockpit` for asset loading.
- [coast-weather.js](public/assets/coast-weather.js) controls lighting, rain and windshield effects.
- [drive-hud.js](public/assets/drive-hud.js) and [drive-hud.css](public/assets/drive-hud.css) control the route display and keyboard hints.
- [media-drive.js](public/assets/media-drive.js) handles media transitions. [cabin.js](public/sound/cabin.js) handles cabin audio.

Run `node tests/motion.mjs` with Node.js 22.12+ to check windshield motion during acceleration, braking and blocked movement at four frame rates.

## Hosting

Serve the contents of `public/` at the site root. Serve packed files as stored. The loader decompresses them in the browser. The optional Cloudflare Pages [cache rules](public/_headers) use long lifetimes for versioned assets. Change the filenames and references when replacing those assets.

Optional media features require an internet connection. Searches go to yt.chocolatemoo53.com. Playback and metadata use YouTube services and depend on availability and embedding permissions. No music tracks are bundled.

## License and credits

Original Pacific 126 code is available under the [MIT License](LICENSE). Third-party libraries, models, recordings, textures and data retain their own terms. See [credits and modifications](public/credits.txt) and the [fflate license](public/assets/inflate-license.txt). Keep these notices with redistributed copies.

Pacific 126 is an independent project and is unaffiliated with Porsche AG.
