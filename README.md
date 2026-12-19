# Vroom: engine sounds for your car's browser

A touch-friendly engine-sound site for a car's touchscreen browser.

- **9 engine sounds**: V8, V8 cold start, V12, turbo, rally, sport bike, diesel, idle and electric. They are generated live by an engine model (`public/engine-worklet.js`): each cylinder fires into a resonating exhaust pipe in a real firing order, with per-combustion variation, intake roar, turbo spool and blow-off, diesel knock and overrun crackle. There are no audio files to host or license.
- **Rev Pad**: works like a pedal. Touch low on the dial for a light blip, slide up to floor it, hold it flat out to bounce off the rev limiter, and let go to lift off. Tapping any sound tile also makes that engine the one the Rev Pad and Drive Sync use.
- **Drive Sync**: the engine sound follows the car's real speed from the browser's GPS. It gets louder and revs higher as you accelerate, shifts through 6 fake gears, and quiets down when you coast or brake. **Test mode** has a speed slider so you can try it while parked.
- **Loop**, **volume** and **Stop all** controls.

- **Car-to-Car Rooms**: create a room with a 6-character code (or invite link), see who's in, tap quick bubbles, type messages when stopped, and hold to talk (short voice clips, walkie-talkie style). Incoming messages can be read aloud, and engine sounds dip while someone talks.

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

Add an entry to `SOUNDS` in `public/sounds.js`:

```js
{ id: 'mine', name: 'My Engine', dur: 1,
  play(c, o, t) { /* schedule Web Audio nodes on context c, into node o, starting at time t */ } }
```

## Set up Car-to-Car Rooms (one time)

Rooms relay messages through [Supabase](https://supabase.com) Realtime (free plan). No database tables or server code are needed.

1. Create a free Supabase account and a new project.
2. In the project, open **Project Settings → API** (or **Data API**) and copy the **Project URL** and the **anon public** key.
3. Put them in `public/config.js` and deploy. Both values are public by design.

Nothing is stored: a room exists while cars are in it. Voice clips are capped at 15 seconds. To test rooms locally without Supabase, open two tabs with `?transport=local`.

The realtime client in `public/vendor/realtime.js` is `@supabase/realtime-js` (MIT license), bundled with esbuild.
