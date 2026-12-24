# Vroom: engine sounds for your car's browser

A touch-friendly engine-sound site for a car's touchscreen browser.

- **15 engine sounds**: V8, V8 cold start, V12, turbo, rally, sport bike, diesel, flat-plane V8, V10, inline-6, rotary, two-stroke, sci-fi, idle and electric. They are generated live by an engine model (`public/engine-worklet.js`): each cylinder fires into a resonating exhaust pipe in a real firing order, with per-combustion variation, intake roar, turbo spool and blow-off, diesel knock and overrun crackle. There are no audio files to host or license.
- **Rev Pad**: works like a pedal. Touch low on the dial for a light blip, slide up to floor it, hold it flat out to bounce off the rev limiter, and let go to lift off. Tapping any sound tile also makes that engine the one the Rev Pad and Drive Sync use.
- **Drive Sync**: the engine sound follows the car's real speed from the browser's GPS. It gets louder and revs higher as you accelerate, shifts through 6 fake gears, and quiets down when you coast or brake. **Test mode** has a speed slider so you can try it while parked.
- **Dash**: a home screen for the road with a big clock, weather ([Open-Meteo](https://open-meteo.com/), sent a position rounded to about 1 km), speed and trip numbers, directions in Google Maps, Waze or Apple Maps, saved home and work, editable shortcuts to maps, music and chat sites, and the room's latest messages. Typing and editing turn off while moving. It isn't Apple CarPlay: that needs special hardware.
- **Loop**, **volume** and **Stop all** controls.

- **Car-to-Car Rooms**: create a room with a 6-character code, then invite others with a QR code or link. See who's in, tap quick bubbles, type messages when stopped, honk the horn on everyone's car, and hold to talk. Incoming messages can be read aloud, and engine sounds dip while someone talks.
  - **Convoy map**: cars that turn on *Share my location* appear on a live map with speed, distance and a "Stopped" tag; the car that has been in the room longest is the leader.
  - **Live voice**: an instant walkie-talkie over direct links between cars (WebRTC). Hold-to-talk voice is still streamed too, so nobody misses a message.
  - **Saved messages**: typed messages and bubbles are kept for 24 hours (optional, see below), so late joiners see the chat.
  - **Stays connected**: minimising the browser (to look at the map, music, etc.) doesn't leave the room. The site rejoins automatically as the same car when it comes back or reloads, and others see a car that drops out as "away" for 3 minutes before it counts as left. Only the Leave button leaves.
  - **Phone companion**: scan the QR code with a phone to join from it, useful if the car's microphone doesn't work.
- **Location help**: a "Location not working?" tip on the Drive and Map screens with steps for iPhone, Android and car browsers. It opens by itself when location is blocked.
- **Light and dark themes** (automatic by time of day) and a **first-visit tour** (replay with the Tour button).

It is a static site with no build step. Everything is in `public/`.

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

Rooms relay messages through [Supabase](https://supabase.com) Realtime (free plan). No server code is needed.

1. Create a free Supabase account and a new project.
2. In the project, open **Project Settings → API** (or **Data API**) and copy the **Project URL** and the **anon public** key.
3. Put them in `public/config.js` and deploy. Both values are public by design.

4. Optional, for saved messages: open **SQL Editor → New query**, paste `supabase/setup.sql` and click **Run**. Without it rooms still work; messages just aren't kept.

Saved messages last 24 hours and can only be read by someone who knows the room code. Voice clips, locations and horns are never stored. Voice messages are streamed in small pieces while you talk (heard about half a second later), work across iPhone, Android, Tesla and desktop browsers, and are capped at 20 seconds. To test rooms locally without Supabase, open two tabs with `?transport=local`.

### Live voice on mobile networks

Live voice connects cars directly using free STUN servers. Some mobile networks block direct links; then cars fall back to voice clips automatically. To make live voice work everywhere, add a TURN relay server to `ICE_SERVERS` in `public/config.js`.

## Third-party code (all MIT or BSD-2)

- `public/vendor/realtime.js`: `@supabase/realtime-js` (MIT), bundled with esbuild.
- `public/vendor/leaflet/`: Leaflet 1.9.4 (BSD-2-Clause). Map images © OpenStreetMap contributors (openstreetmap.org tile servers, free with credit).
- `public/vendor/qrcode.js`: qrcode-generator 1.4.4 by Kazuhiko Arase (MIT).
