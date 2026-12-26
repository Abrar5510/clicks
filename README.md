# Clicks

**Learn to see with sound, in your own room.**

[Try it](https://clicks-echo.vercel.app) with headphones on. [Demo video](https://youtu.be/sO25tX65mLs) (2:34, with sound).

![The answer to a practice round: the room lit up by the click, with the way through marked](docs/answer.jpg)

Some blind people click their tongue and hear walls, doorways and objects in the echo. It is a
skill, and people can learn it. Clicks turns six photos of your room into a place you can hear,
then trains you in it: first with slow, loud echoes, and step by step with real ones.

Built from scratch for ForgeHacks December 2026, track: AI + Education.

## The problem

In a 2021 study, 26 people, some blind and some sighted, learned to echolocate with clicks. It took
10 weeks and 20 guided sessions of 2 to 3 hours each
([Norman et al., PLOS ONE](https://pmc.ncbi.nlm.nih.gov/articles/PMC8171922)). Few people ever get that
much guided practice, and real echoes are hard to start with: a wall 2 metres away answers in 12
thousandths of a second.

Clicks is for:

- blind and low-vision learners who want extra practice between lessons
- the people who teach them
- anyone curious about hearing space

It is practice, not a mobility aid. It cannot replace a cane, a guide dog or an instructor.

## How it works

![Diagram: photos go through a depth network, a room plan and an echo engine to your headphones, while a listener network, a tutor and a click coach choose what you practise](docs/how-it-works.png)

1. **Depth network.** Depth Anything V2 reads the distance to every pixel of each photo, inside your
   browser. Photos never leave your device.
2. **Room plan.** Overlapping views are matched to each other, made level using the floor, and joined into
   one ring of distances. From that come walls and the gaps between them.
3. **Echo engine.** Adds up what every 2 cm patch of wall sends back, then filters each direction with
   ear responses measured at MIT. Your own recorded click is the sound source.
4. **Practice.** Which way is the gap? Which wall is nearer? Which side is the wall on? After that you find the way out
   with the lights off.

### Where the AI is, and why

| Part | Kind | Why it is needed |
|---|---|---|
| Depth network | Pretrained vision transformer, on the device | Turns ordinary photos into metres, so any phone can bring in a real room. No depth camera needed. |
| Listener | Small neural network, trained for this project | Two walls can sound more different than a wall and a doorway. Plain loudness cannot say how hard a question is. The listener hears every possible question first and rates how clear its clue is. Questions where the clue is missing or misleading are never asked. |
| Tutor | Bayesian model, updated after each answer | Keeps a belief about the faintest clue you can catch in each skill. It picks questions that teach it most about you and that work on your weakest skill, and moves you towards real echoes. |

The echo engine is physics, and the click coach is measurement. Neither is AI, and we do not call them that.

## What we measured

All of this comes from simulation. **No person has tested Clicks yet**, so none of it says how well people learn with it.

**Listener**, on 4,900 clicks in random rooms it never trained on, with 3 dB of random error added to every
loudness value. Guessing scores 50%.

| Echoes | Way through | Near or far | Left or right |
|---|---|---|---|
| Slowed 4x | 89% | 96% | 98% |
| Slowed 3x | 89% | 92% | 97% |
| Slowed 2x | 87% | 94% | 96% |
| Slowed 1.5x | 80% | 88% | 98% |
| Real | 77% | 82% | 96% |

The clue is still there in real echoes, and it gets fainter in the order you would expect. The listener
hears the echo without the click that made it, so its job is easier than yours.

**Tutor**, on 400 simulated learners, each with one weak skill, after 15 questions:

| | Tutor | Random questions |
|---|---|---|
| Found the weak skill | 80% | 70% |
| Questions spent on it | 49% | 34% |

**Room plan**, on random rooms with known walls: 436 of 512 doorways found, and 2 of 493 reports were wrong.

**Echo engine:** a flat wall answers after exactly twice its distance, with the strength theory predicts to within 10%.

## Run it

You need Node 22 or newer. There is no build step.

```bash
git clone https://github.com/Abrar5510/clicks.git
cd clicks
npm install
npm start          # http://localhost:4173
npm test           # engine, room, listener, tutor and click tests
npm run test:browser   # full sessions by pointer, keyboard and phone, while npm start runs; needs Chrome
```

The app itself has no dependencies to install. `npm install` is only for the tests and tools.

To use your own room, stand in the middle, hold your phone sideways and take six photos while
turning right: at 12, 2, 4, 6, 8 and 10 o'clock.

## Made to work with your eyes closed

Every screen works from the keyboard alone. Arrow keys turn you, the space bar clicks. Results are announced to
screen readers, and "Read aloud" speaks them if you do not use one. Directions are clock-face
hours. Animations stop if your system asks for reduced motion.

## Where to look

| File | What is in it |
|---|---|
| `src/echo.js` | Echo engine and the five levels of exaggeration |
| `src/room.js` | Depth to distance ring, walls, gaps and places to stand |
| `src/listener.js`, `src/rounds.js` | The listener, and how questions are made and rated |
| `src/tutor.js` | The tutor |
| `src/click.js` | Click coach |
| `src/scene.js` | The room that lights up as the sound reaches it |
| `src/app.js`, `src/lesson.js`, `src/stage.js` | Screens and practice |
| `tools/` | Builds the ear data and sample rooms, and trains the listener |
| `PLAN.md`, `CHANGELOG.md` | The plan, and what was built when |

## Limits

- First echoes only. There is no reverb, no floor echo and no double bounce.
- Walls are treated as flat and hard. Curtains and sofas send back less in real life.
- The room plan can miss a doorway, or take a large window or an alcove for one.
- Phone photos are assumed to be about 67 degrees wide, like most main cameras.
- The ear responses come from one dummy head. Your ears differ, so some directions may sound off.

## Next

Test it with blind learners and mobility instructors, starting with whether practice here carries over to
real rooms.

## Credits

- [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) Small, metric indoor, Apache-2.0, in the
  [ONNX version by Rishabh12j](https://huggingface.co/Rishabh12j/depth-anything-v2-metric-indoor-small-ONNX), run with
  [ONNX Runtime Web](https://onnxruntime.ai) (MIT)
- Ear responses: [KEMAR HRTF measurements](https://sound.media.mit.edu/resources/KEMAR.html), Bill Gardner and Keith Martin, MIT Media Lab, 1994
- Sample rooms: [Poly Haven](https://polyhaven.com) panoramas, CC0
- Typeface: Atkinson Hyperlegible Next, Braille Institute, SIL Open Font License
- Click measurements: Thaler et al., 2017, "Mouth-clicks used by blind expert human echolocators"
- Earlier work on teaching echolocation in software, including EchoExplorer and Eyedar
- Written with AI coding help from Claude Code

Code: MIT licence.
