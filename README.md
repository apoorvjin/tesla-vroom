# Vroom: engine sounds for your car's browser

A touch-friendly engine-sound site for a car's touchscreen browser.

- **12 real engine recordings**: V8 revs, a V8 cold start, open-header V8s, V8 idle, supercar revs, start-up and launch, turbo boxer revs, a turbo dyno pull, motorcycle revs, and diesel truck start and rev. They are public-domain (CC0) recordings from Freesound.org, trimmed and loudness-matched (`public/sounds/`).
- **Rev Pad**: hold the dial to rev a V8 or turbo engine. It blends a recorded idle loop and a recorded held-rev loop, pitch-shifting both as the revs change, the way racing games do.
- **Drive Sync**: the engine sound follows the car's real speed from the browser's GPS. It gets louder and revs higher as you accelerate, shifts through 6 fake gears, and quiets down when you coast or brake. **Test mode** has a speed slider so you can try it while parked.
- **Loop**, **volume** and **Stop all** controls.

It is a static site with no build step and no dependencies. Everything is in `public/`.

## Run locally

```bash
cd public && python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy to Vercel (free)

1. Push this repo to GitHub.
2. Go to https://vercel.com/new and import the repo.
3. Set **Framework Preset** to `Other` and leave the build command empty. `vercel.json` already sets the output directory to `public`.
4. Click **Deploy**. You get a URL like `https://tesla-vroom.vercel.app`.

Or from the command line: `npm i -g vercel && vercel --prod`.

## Use it in the car

Open the car's web browser, go to your Vercel URL and bookmark it. For Drive Sync, allow location access when the browser asks. Whether the in-car browser keeps playing audio while driving depends on the car's software version, so test it on a short drive.

## Add your own sound

Put an audio file in `public/sounds/` and add a line to `TILES` in `public/sounds.js`:

```js
{ id: 'mine', name: 'My Engine', file: '/sounds/mine.mp3', dur: 5 },
```

Use only recordings you have the rights to (your own, or CC0/public-domain).
