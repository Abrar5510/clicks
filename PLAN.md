# Clicks: build plan

**Learn to see with sound, in your own room.**
ForgeHacks December 2026, AI + Education. Build window: 20–27 Dec 2026, 12:00 PM ET.

## Problem and users

Some blind people click their tongue and hear walls, doors and objects from the echo.
Sighted and blind people can both learn it: in a 2021 study, 26 people improved over
10 weeks, in 20 sessions of 2 to 3 hours each with an instructor
([Norman et al., PLOS ONE](https://pmc.ncbi.nlm.nih.gov/articles/PMC8171922)).
Few people ever get that much guided practice. Clicks lets anyone start practising with
headphones and a few photos of a room they already know.

Users: blind and low-vision learners who want extra practice between lessons, people who
teach them, and curious sighted people.

**Not claimed:** that this replaces training with an instructor, or that it makes anyone
safer to walk around. No human trial has been run.

## How it works

```
photos ─► depth network ─► distance ring ─► wall plan ─► echo engine ─► headphones
 (or a      (in browser,      (360 x 1°)     + openings     (physics +      │
 sample)     metres)                                         real ears)     ▼
                                  tutor picks the next round ◄──── your answer
```

| Part | What it does | AI or not |
|---|---|---|
| Depth | Depth Anything V2 (metric, indoor) turns each photo into metres, on the device | Neural network |
| Listener | Small network trained on simulated clicks; rates how hard each question is before you hear it | Neural network, trained here |
| Tutor | Bayesian model of which echo differences you can and can't hear; picks the round it learns most from | Machine learning, online |
| Echo engine | Sums the reflection from every patch of wall, then filters it by direction with measured ear responses | Physics |
| Click coach | Measures your click against published figures for expert clicks | Signal analysis |

## Decisions

- **Web app, not an iPhone LiDAR app.** Anyone can open a link, and photos work on every phone.
- **No live monitoring of the microphone.** A real echo from a wall 2 m away takes 12 ms.
  Browser audio adds more delay than that. So you record your click once and it becomes the
  sound source for every round.
- **Exaggerate, then fade.** Early rounds slow the echo down and make it louder. The tutor
  moves you towards real speed and real loudness.
- **Usable without sight.** Everything works from the keyboard and is announced.
- **Photos never leave the device.**

## Stages

Each stage ends with its tests passing and a commit. No stage starts before that.

1. **Echo engine** (`src/echo.js`). Gate: arrival times match 2r/c, left and right are
   correct, and a wall and an opening differ clearly at every level, including real speed.
2. **Room from photos** (`src/room.js`, `src/depth-worker.js`). Gate: known synthetic rooms are
   recovered, and the real doorways in the sample panoramas are found.
3. **Listener and tutor** (`src/listener.js`, `src/tutor.js`). Gate: on simulated learners it finds the weak skill, and does
   so in fewer rounds than random practice.
4. **Click coach** (`src/click.js`). Gate: accepts model clicks, rejects speech, hum and noise.
5. **App** (`index.html`, `src/app.js`). Gate: full session by mouse and by keyboard alone,
   own-photo flow works in a real browser, no console errors.
6. **Ship.** Public repo, live link checked signed out, README, architecture diagram.
7. **Video** under 3:00, with real echoes from the engine so viewers can try it.
8. **Submit** on Devpost, then check the public page.

## If time runs short

Cut in this order: several photos per room, click coach, extra sample rooms.
Never cut: echo engine, one photo to one room, tutor, accessibility.
