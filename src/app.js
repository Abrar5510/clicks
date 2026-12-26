// Screens before practice, and every button, key and drag.
import { play, record, silence, wakeSound } from './audio.js';
import { readClick } from './click.js';
import { PANO } from './room.js';
import { choose, compare, findClick, findDone, finding, here, nextRound, playRound, spokenPlace, startPractice } from './lesson.js';
import { $, clickAt, engine, face, go, oClock, openRoom, problem, sampleClick, say, scene, setReadAloud, state, useRoom } from './stage.js';
import { connect } from './worker-call.js';

const ROOMS = [['small_empty_house', 'Empty house', '20%'], ['lebombo', 'Sunny flat', '34%'], ['photo_studio_loft_hall', 'Old loft', '96%']];
const TURN = 15;
const on = (id, fn) => $(id).addEventListener('click', async () => {
  try { $('problem').hidden = true; await fn(); } catch (e) { problem(e); }
});

// ---- Turning ----
const canTurn = () => state.screen === 'look' || finding();
function turnBy(deg, quiet = false) {
  if (!canTurn()) return;
  face(state.heading + deg);
  if (!quiet) say(`Facing ${oClock(state.heading)}`);
}
document.querySelectorAll('[data-turn]').forEach(b => b.addEventListener('click', () => turnBy(+b.dataset.turn)));
document.addEventListener('keydown', e => {
  const typing = e.target.closest('button, a, input, label');
  const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (way && canTurn()) { e.preventDefault(); turnBy(way * TURN); }
  if (way && state.screen === 'practice') { e.preventDefault(); choose(way < 0 ? 0 : 1); }
  if (e.key === ' ' && !typing) {
    const press = { start: 'hear-one', look: 'click-now', find: 'find-click', practice: 'again' }[state.screen];
    if (press) { e.preventDefault(); if (!e.repeat) $(press).click(); }
  }
});
let drag = null;
$('scene').addEventListener('pointerdown', e => { drag = { x: e.clientX, heading: state.heading }; e.target.setPointerCapture(e.pointerId); });
$('scene').addEventListener('pointermove', e => {
  if (drag && canTurn()) face(drag.heading - (e.clientX - drag.x) / $('scene').clientWidth * 84);
});
$('scene').addEventListener('pointerup', e => {
  const moved = drag && Math.abs(e.clientX - drag.x) > 6;
  drag = null;
  if (canTurn() && moved) say(`Facing ${oClock(state.heading)}`);
  else if (state.screen === 'look') $('click-now').click();
  else if (finding()) $('find-click').click();
});
$('scene').addEventListener('pointercancel', () => { drag = null; });

// Turning your body with the phone in your hand. Works held flat or upright.
let phone = null;
function onPhone({ alpha, beta, gamma }) {
  if (alpha === null || !canTurn()) return;
  const [a, b, g] = [alpha, beta, gamma].map(d => d * Math.PI / 180);
  const top = [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b)];
  const back = [-(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g)), -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g))];
  const now = Math.atan2(top[0] + back[0], top[1] + back[1]) * 180 / Math.PI;
  phone ??= { zero: now - state.heading };
  face(now - phone.zero);
}
if (matchMedia('(pointer: coarse)').matches && 'DeviceOrientationEvent' in window) $('sensor').hidden = false;
on('sensor', async () => {
  if (DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted') {
    throw new Error('Motion access is off. Turn it on in your browser settings, or drag the picture to turn.');
  }
  phone = null;
  addEventListener('deviceorientation', onPhone);
  $('sensor').textContent = 'Turn your body, holding the phone in front of you';
});

// ---- Start ----
on('home', () => { scene.lights(false); scene.mark(null); go('start'); });
on('speak', () => {
  const next = $('speak').getAttribute('aria-pressed') !== 'true';
  $('speak').setAttribute('aria-pressed', next);
  setReadAloud(next);
  if (next) { const s = document.querySelector('[data-screen]:not([hidden])'); say([...s.querySelectorAll('h1, h1 ~ p')].filter(e => !e.closest('[hidden]')).slice(0, 3).map(e => e.textContent).join('. ')); }
});
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', async () => {
  try { await wakeSound(); go(b.dataset.go); } catch (e) { problem(e); }
}));
on('hear-one', async () => { await ready; scene.idle(false); await clickAt(state.heading, { level: 0 }); });

// ---- Which ear ----
let ear = 0;
async function playEar() {
  const silent = new Float32Array(sampleClick.length), loud = sampleClick.map(v => v * 0.5);
  const one = ear ? { left: silent, right: loud } : { left: loud, right: silent };
  await play([{ ...one, at: 0 }, { ...one, at: 0.45 }, { ...one, at: 0.9 }]);
}
on('ear-again', playEar);
document.querySelectorAll('[data-ear]').forEach(b => b.addEventListener('click', () => {
  if ((b.dataset.ear === 'right') === (ear === 1)) return go('click');
  const text = 'It was the other side. Swap your headphones round, and make sure your device is not set to mono sound.';
  $('ear-note').textContent = text; say(text);
}));

// ---- Your click ----
let mine = null;
on('record', async () => {
  const button = $('record');
  button.disabled = true;
  try {
    const { recording, rate } = await record(2.5, () => { button.textContent = 'Click now'; scene.click(); });
    const read = readClick(recording, rate);
    $('click-result').hidden = false;
    $('click-verdict').textContent = read.ok ? 'That is a good click.' : read.tips.join(' ');
    document.querySelector('.measures').hidden = !read.click;
    $('keep-click').hidden = !read.click;
    if (read.click) {
      mine = read.click;
      $('m-ms').textContent = `${read.ms} ms`;
      $('m-hz').textContent = `${(read.hz / 1000).toFixed(1)} kHz`;
      $('m-db').textContent = `${Math.round(read.aboveNoise)} dB`;
    }
    say($('click-verdict').textContent);
    if (read.click) await play([{ left: mine.map(v => v * 0.5), right: mine.map(v => v * 0.5) }]);
  } finally {
    button.disabled = false; button.textContent = 'Record again';
    button.focus();
  }
});
on('sample-click', async () => { await engine('setClick', { click: null }); go('room'); });
on('keep-click', async () => { await engine('setClick', { click: mine }); go('room'); });

// ---- Rooms ----
$('rooms').replaceChildren(...ROOMS.map(([id, name, at]) => {
  const b = Object.assign(document.createElement('button'), { type: 'button' });
  const photo = document.createElement('span');
  photo.style.backgroundImage = `url(data/rooms/${id}-small.jpg)`; photo.style.setProperty('--at', at);
  b.append(photo, name);
  b.addEventListener('click', async () => { try { await openRoom(id); go('look'); } catch (e) { problem(e); } });
  return b;
}));

const FEWEST = 6, MOST = 12;
let measureDepth = null;
function onProgress({ stage, part, photo }) {
  $('photo-progress').value = stage === 'download' ? part * 0.4 : 0.4 + part * 0.6;
  const text = stage === 'download' ? `Downloading the depth network, ${Math.round(part * 100)}%` : `Measuring photo ${photo}`;
  if ($('photo-note').textContent !== text) $('photo-note').textContent = text;
}
$('photos').addEventListener('change', async ({ target }) => {
  // Phones and cameras number their files in the order you took them.
  const files = [...target.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  target.value = '';
  $('problem').hidden = true;
  try {
    if (files.length < FEWEST || files.length > MOST) throw new Error(`You added ${files.length} photo${files.length === 1 ? '' : 's'}. Add six, all at once: one at 12, 2, 4, 6, 8 and 10 o’clock.`);
    $('photo-progress').hidden = false; $('photo-progress').value = 0;
    say('Measuring your room. This takes a minute or so.');
    const photos = await Promise.all(files.map(f => createImageBitmap(f, { resizeWidth: 1036, resizeQuality: 'high' }).catch(() => {
      throw new Error(`${f.name} could not be opened. Save it as a JPEG and add the photos again.`);
    })));
    measureDepth ??= connect(new URL('./depth-worker.js', import.meta.url), onProgress);
    const { ring, seen, color, depth } = await measureDepth('measure', { photos, step: 360 / photos.length }, photos);
    const grey = new Uint8ClampedArray(depth.length * 4);
    depth.forEach((v, i) => { grey.fill(v, i * 4, i * 4 + 4); });
    await useRoom({ id: 'mine', name: 'Your room', ring }, new ImageData(color, PANO.w, PANO.h), new ImageData(grey, PANO.w, PANO.h));
    $('photo-note').textContent = 'Your photos stay on this device.';
    if (seen < 0.8) say(`Your photos cover ${Math.round(seen * 100)}% of the room. The rest is a guess.`);
    go('look');
  } catch (e) { problem(e); $('photo-note').textContent = 'Your photos stay on this device.'; } finally { $('photo-progress').hidden = true; }
});

// ---- Turn and listen ----
function setLights(lit) { $('lights').textContent = lit ? 'Turn the lights off' : 'Turn the lights on'; scene.lights(lit); }
on('lights', () => setLights($('lights').textContent === 'Turn the lights on'));
on('click-now', async () => { silence(); await clickAt(state.heading, { level: 0 }); });
const enter = {
  ears() { ear = Math.random() < 0.5 ? 0 : 1; $('ear-note').textContent = ''; setTimeout(() => state.screen === 'ears' && playEar().catch(problem), 900); },
  look() {
    const doors = spokenPlace();
    $('look-text').textContent = `You are standing in ${state.room.id === 'mine' ? 'your room' : `the ${state.room.name.toLowerCase()}`}. ${doors} ${state.places[state.place].openings.length ? 'Click towards one, then towards a wall. A wall answers; a gap goes quiet.' : 'Click towards the nearest wall, then a far one. Near walls answer sooner.'}`;
    setLights(true); scene.mark(null);
    say($('look-text').textContent);
  },
  practice() { startPractice().catch(problem); },
};
document.addEventListener('screen', ({ detail }) => { enter[detail]?.(); });

on('next', nextRound);
on('compare', compare);
on('again', () => playRound());
on('find-click', findClick);
on('here', here);
on('find-done', findDone);

const ready = (async () => { await engine('init'); if (!state.room) await openRoom(ROOMS[0][0]); face(300, true); scene.idle(state.screen === 'start'); })();
ready.catch(problem);
