# Vroom: in-car soundboard

A touch-friendly soundboard built for a car's touchscreen browser. Tap a tile and the sound plays through the car speakers while the car is in Park.

- **24 sounds** (engines, horns, lock chimes, sci-fi, fun). They are all generated live with the Web Audio API, so there are no audio files to host or license.
- **Rev Pad**: hold the dial to rev a V8, bike or turbo engine.
- **Loop**, **volume** and **Stop all** controls, plus **Favorites** (saved in the browser).
- **WAV downloads** for the USB drive: a custom lock sound (`LockChime.wav` at the top level of the drive) and Boombox sounds (in a `Boombox/` folder).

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

Open the car's web browser, go to your Vercel URL and bookmark it. Audio plays only while the car is in Park.

## Add your own sound

Add an entry to `SOUNDS` in `public/sounds.js`:

```js
{ id: 'mine', name: 'My Sound', cat: 'fun', icon: 'star', dur: 1,
  play(c, o, t) { /* schedule Web Audio nodes on context c, into node o, starting at time t */ } }
```
