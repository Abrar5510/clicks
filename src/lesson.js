// Practice rounds, finding the way out, and what you learned.
import { LEVELS, RATE, signed, wrap } from './echo.js';
import { SKILLS } from './rounds.js';
import { answer, nextLevel, pickRound, threshold, weakest } from './tutor.js';
import { play, silence } from './audio.js';
import { $, clickAt, engine, face, go, hour, onLeave, pause, problem, save, say, scene, sound, standIn, state } from './stage.js';

const ROUNDS = 9, MOVE_EVERY = 3;      // after three rounds you stand somewhere else in the room
const REPEATS = 2, GAP = 0.25, BETWEEN = 0.55; // each direction is clicked twice
const CLOSE = 12;                      // degrees past the edge of a gap that still count as facing it
let lesson = null;

// Fair rounds here; if this spot has none at this level, try the other spots, then an easier level.
async function fairRounds() {
  for (let level = state.level; level >= 0; level--) {
    for (let k = 0; k < state.places.length; k++) {
      const place = (state.place + k) % state.places.length;
      const rounds = await engine('rounds', { place, level });
      if (rounds.length) return { place, level, rounds };
    }
  }
  throw new Error('This room gives no clear echoes to compare. Choose another room, or retake the photos from the middle.');
}

export async function startPractice() {
  const mine = lesson = { count: 0, right: 0, startedAt: state.level, asked: [] };
  scene.lights(false); scene.mark(null);
  onLeave(() => { if (lesson === mine) lesson = null; });
  await nextRound();
}

export async function nextRound() {
  const mine = lesson;
  if (!mine) return;
  if (mine.count === ROUNDS) return startFinding(mine);
  silence();
  if (mine.count && mine.count % MOVE_EVERY === 0) standIn((state.place + 1) % state.places.length);
  scene.idle(false); scene.lights(false); scene.mark(null); // dark again, so nothing gives the answer away
  const { place, level, rounds } = await fairRounds();
  if (lesson !== mine) return;
  standIn(place);
  const round = pickRound(state.learner, rounds);
  // The right answer comes first in the data, so shuffle what you hear.
  const flip = round.headings.length === 2 && Math.random() < 0.5;
  const headings = flip ? [...round.headings].reverse() : round.headings;
  const metres = round.metres && (flip ? [...round.metres].reverse() : round.metres);
  Object.assign(mine, { count: mine.count + 1, now: { ...round, level, headings, metres, right: round.answer ? (round.answer === 'left' ? 0 : 1) : +flip }, answered: false });
  const pair = headings.length === 2, skill = SKILLS[round.skill];
  $('round-count').textContent = `Round ${mine.count} of ${ROUNDS}`;
  $('ask').textContent = skill.ask;
  $('hint').textContent = pair ? 'You face one way for two clicks, then another way for two clicks.' : 'You face one way for two clicks.';
  $('choices').replaceChildren(...(pair ? ['First', 'Second'] : ['Left', 'Right']).map((label, i) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'dome', textContent: label });
    b.addEventListener('click', () => choose(i));
    return b;
  }));
  for (const id of ['choices', 'hint', 'again']) $(id).hidden = false;
  $('feedback').hidden = true;
  $('realness').value = level + 1;
  $('realness').textContent = `${level + 1} of ${LEVELS.length}`;
  $('level-name').textContent = LEVELS[level].name;
  $('ask').focus({ preventScroll: true });
  await say(`${skill.ask}`, true);
  await pause(0.7);
  if (lesson === mine && !mine.answered) await playRound();
}

async function sounds() {
  const { headings, level } = lesson.now;
  const wet = await Promise.all(headings.map(h => sound(h, level)));
  const step = wet[0].left.length / RATE + GAP;
  return wet.flatMap((w, which) => Array.from({ length: REPEATS }, (_, k) =>
    ({ ...w, which, first: k === 0, at: (which * REPEATS + k) * step + which * BETWEEN })));
}

let turn = 0;
export async function playRound({ lit = false } = {}) {
  const mine = lesson, id = ++turn;
  if (!mine?.now) return;
  silence();
  const list = await sounds();
  if (lesson !== mine || id !== turn) return;
  const pair = mine.now.headings.length === 2;
  $('cue').classList.toggle('corner', lit);
  const timers = list.map(s => setTimeout(() => {
    if (id !== turn || lesson !== mine) return;
    if (pair && s.first && !lit) $('cue').textContent = s.which + 1;
    if (lit) { if (s.first) face(mine.now.headings[s.which]); $('cue').textContent = pair ? s.which + 1 : ''; scene.click(); }
  }, s.at * 1000));
  await play(list);
  if (id !== turn) timers.forEach(clearTimeout);
  else $('cue').textContent = '';
}

const m = v => `${v.toFixed(1)} metres`;
function explain({ skill, right, metres }) {
  if (skill === 'doorway') return `The way through was the ${['first', 'second'][right]} one. ${SKILLS.doorway.learn}`;
  if (skill === 'nearer') return `The ${['first', 'second'][right]} surface is ${m(metres[right])} away, the other is ${m(metres[1 - right])}. ${SKILLS.nearer.learn}`;
  return `The closer wall is on your ${['left', 'right'][right]}. ${SKILLS.side.learn}`;
}

export function choose(i) {
  const mine = lesson;
  if (!mine?.now || mine.answered) return;
  mine.answered = true; turn++;
  silence(); $('cue').textContent = '';
  const correct = i === mine.now.right;
  mine.right += correct;
  const before = state.level;
  state.learner = answer(state.learner, { ...mine.now, levelIndex: mine.now.level }, correct);
  // Judge the level only on rounds played at it.
  state.level = nextLevel(state.learner, state.level, LEVELS.length - 1);
  save();
  const moved = state.level > before ? ' Four in a row, so the next echoes are closer to real.' : state.level < before ? ' The next echoes are clearer, so you can catch them again.' : '';
  const text = `${correct ? 'Yes.' : 'Not this time.'} ${explain(mine.now)}${moved}`;
  $('verdict').textContent = text;
  for (const id of ['choices', 'hint', 'again']) $(id).hidden = true;
  $('feedback').hidden = false;
  $('next').textContent = mine.count === ROUNDS ? 'Go on' : 'Next';
  const { headings, right, skill } = mine.now;
  face(headings.length === 2 ? headings[right] : headings[0]);
  if (skill === 'doorway') scene.mark(nearestOpening(headings[right]).opening);
  scene.click();
  $('next').focus({ preventScroll: true });
  say(text);
}

export function compare() { scene.lights(true); playRound({ lit: true }).catch(problem); }

function nearestOpening(heading) {
  return state.places[state.place].openings
    .map(opening => ({ opening, off: Math.abs(signed(heading - opening.az)) }))
    .sort((a, b) => a.off - b.off)[0];
}

// ---- Find the way out ----
let hunt = null;
async function startFinding(done) {
  const place = state.places.findIndex(p => p.openings.length);
  if (place < 0) return showResults(done, null);
  standIn(place); scene.idle(false); scene.lights(false); scene.mark(null);
  const starts = Array.from({ length: 24 }, (_, i) => i * 15).filter(h => nearestOpening(h).off > nearestOpening(h).opening.angle / 2 + 35);
  face(starts.length ? starts[Math.floor(Math.random() * starts.length)] : wrap(state.places[place].openings[0].az + 180), true);
  go('find');
  hunt = { done, clicks: 0, over: false };
  $('find-actions').hidden = false; $('find-done').hidden = true;
  $('find-text').textContent = 'The lights are off. Turn, click, and stop when you are facing a way through.';
  say(`Find the way out. ${$('find-text').textContent} Arrow keys turn you, the space bar clicks.`);
}
export const finding = () => state.screen === 'find' && hunt && !hunt.over;
export async function findClick() { if (!finding()) return; hunt.clicks++; await clickAt(state.heading); }
export function here() {
  if (!finding()) return;
  hunt.over = true;
  silence();
  const { opening, off } = nearestOpening(state.heading);
  const miss = Math.max(0, off - opening.angle / 2), found = miss <= CLOSE;
  Object.assign(hunt, { found, miss, off });
  scene.mark(opening); scene.lights(true); scene.click();
  if (!found) setTimeout(() => state.screen === 'find' && face(opening.az), 900);
  const used = `${hunt.clicks} click${hunt.clicks === 1 ? '' : 's'}`;
  const text = found ? `You found it, with ${used}. You are facing the gap.`
    : `Not quite. The nearest gap was ${Math.round(miss)} degrees further ${signed(opening.az - state.heading) > 0 ? 'right' : 'left'}. You used ${used}.`;
  $('find-text').textContent = text;
  $('find-actions').hidden = true; $('find-done').hidden = false;
  $('find-done').focus({ preventScroll: true });
  say(text);
}
export function findDone() { showResults(hunt.done, hunt); }

// ---- Results ----
const LOW = Math.log(0.4), HIGH = Math.log(8);
const known = mean => Math.round(100 * (HIGH - mean) / (HIGH - LOW));
function showResults(done, found) {
  const beliefs = Object.keys(SKILLS).map(id => ({ id, title: SKILLS[id].title, tried: state.learner.history.filter(h => h.skill === id).length, ...threshold(state.learner, id) }));
  const tried = beliefs.filter(b => b.tried);
  const weak = tried.length > 1 && SKILLS[weakest({ ...state.learner, beliefs: Object.fromEntries(tried.map(b => [b.id, state.learner.beliefs[b.id]])) })];
  $('result-title').textContent = `${done.right} of ${done.count} right`;
  $('result-text').textContent = [
    found && (found.found ? 'You found the way out with the lights off.' : 'You missed the way out this time.'),
    weak && `“${weak.title}” is the hardest for you, so you will get more of it next time.`,
    `You are on echoes that are ${['very exaggerated', 'exaggerated', 'a little exaggerated', 'almost real', 'fully real'][state.level]}.`,
  ].filter(Boolean).join(' ');
  $('skills').replaceChildren(...beliefs.map(b => {
    const li = document.createElement('li'), name = document.createElement('b'), bar = document.createElement('i');
    const score = b.tried ? `${known(b.mean)}%` : 'not tried yet';
    name.append(Object.assign(document.createElement('span'), { textContent: b.title }), Object.assign(document.createElement('span'), { textContent: score }));
    bar.style.setProperty('--known', b.tried ? score : '0%');
    li.append(name, bar);
    return li;
  }));
  go('results');
  scene.lights(true);
  say(`${$('result-title').textContent}. ${$('result-text').textContent}`);
}
export function spokenPlace() {
  const at = [...new Set(state.places[state.place].openings.map(o => hour(o.az)))].sort((a, b) => a % 12 - b % 12);
  if (!at.length) return 'There is no way through from here.';
  const hours = at.length === 1 ? at[0] : `${at.slice(0, -1).join(', ')} and ${at.at(-1)}`;
  return `If ahead is 12 o’clock, there ${at.length === 1 ? 'is a way through' : `are ways through`} at ${hours} o’clock.`;
}
