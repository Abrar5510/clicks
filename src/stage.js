// What every screen shares: the picture, the engine, your room and which way you face.
import { LEVELS, modelClick, wrap } from './echo.js';
import { SKILLS } from './rounds.js';
import { newLearner } from './tutor.js';
import { openScene } from './scene.js';
import { connect } from './worker-call.js';
import { play, silence } from './audio.js';

export const $ = id => document.getElementById(id);
export const pause = seconds => new Promise(done => setTimeout(done, seconds * 1000));
export const engine = connect(new URL('./engine-worker.js', import.meta.url));
export const scene = openScene($('scene'));

const SAVED = 'clicks-learner-v1';
const isLearner = s => Number.isInteger(s?.level) && s.level >= 0 && s.level < LEVELS.length && Array.isArray(s.learner?.history)
  && Object.keys(SKILLS).every(k => Array.isArray(s.learner.beliefs?.[k]) && s.learner.beliefs[k].length === 49 && s.learner.beliefs[k].every(Number.isFinite));
function load() {
  try { const s = JSON.parse(localStorage.getItem(SAVED)); if (isLearner(s)) return s; } catch { /* unreadable or blocked: start fresh */ }
  return { learner: newLearner(Object.keys(SKILLS)), level: 0 };
}
export const state = { ...load(), room: null, places: [], place: 0, heading: 0, screen: 'start' };
export function save() {
  try { localStorage.setItem(SAVED, JSON.stringify({ learner: { ...state.learner, history: state.learner.history.slice(-200) }, level: state.level })); } catch { /* private window: progress lasts until you close it */ }
}

let readAloud = false;
export function setReadAloud(on) { readAloud = on; if (!on) speechSynthesis?.cancel(); }
// Tells screen readers, and reads it out if you asked. Resolves when there is room to play sound.
export async function say(text, spoken = false) {
  $('live').textContent = '';
  await pause(0.05);
  $('live').textContent = spoken ? '' : text; // already announced by moving focus to it
  if (!readAloud || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  const words = new SpeechSynthesisUtterance(text);
  await Promise.race([new Promise(done => { words.onend = words.onerror = done; speechSynthesis.speak(words); }), pause(12)]);
}

export function problem(error) {
  $('problem').textContent = error?.message ?? String(error);
  $('problem').hidden = false;
  if (error?.stack) console.error(error);
}

const leaving = new Set();
export const onLeave = fn => leaving.add(fn);
export function go(screen) {
  silence();
  leaving.forEach(fn => fn()); leaving.clear();
  $('problem').hidden = true;
  state.screen = screen;
  document.querySelectorAll('[data-screen]').forEach(s => { s.hidden = s.dataset.screen !== screen; });
  $('panel').scrollTop = 0;
  const waiting = ['start', 'ears', 'click', 'room'].includes(screen);
  if (waiting) { scene.lights(false); scene.mark(null); }
  scene.idle(waiting);
  $('cue').textContent = '';
  const title = document.querySelector(`[data-screen="${screen}"] h1`);
  title.focus({ preventScroll: true });
  document.dispatchEvent(new CustomEvent('screen', { detail: screen }));
}

export const hour = deg => Math.round(wrap(deg) / 30) % 12 || 12;
export const oClock = deg => `${hour(deg)} o’clock`;

export function face(heading, jump) { state.heading = wrap(heading); scene.face(state.heading, jump); }
export function standIn(place) { state.place = place; scene.spot(state.places[place].spot); }

export const sound = (heading, level = state.level, place = state.place) => engine('sound', { place, level, heading });
// One click facing `heading`, seen and heard.
export async function clickAt(heading, { level = state.level, seen = true } = {}) {
  const wet = await sound(heading, level);
  if (seen) scene.click();
  await play([wet]);
}

const picture = src => new Promise((done, fail) => {
  const img = new Image();
  img.onload = () => done(img); img.onerror = () => fail(new Error('A room picture did not load. Reload the page to try again.'));
  img.src = src;
});
export async function openRoom(id) {
  const base = new URL(`../data/rooms/${id}`, import.meta.url).href;
  const [info, photo, depth] = await Promise.all([
    fetch(`${base}.json`).then(r => { if (!r.ok) throw new Error('That room did not load. Reload the page to try again.'); return r.json(); }),
    picture(`${base}.jpg`), picture(`${base}-depth.png`)]);
  await useRoom({ id, name: info.name, ring: info.ring }, photo, depth);
}
export async function useRoom(room, photo, depth) {
  state.places = await engine('setRoom', { ring: room.ring });
  state.room = room;
  scene.show(photo, depth); scene.lights(false);
  standIn(0); face(0, true);
}
export const sampleClick = modelClick();
