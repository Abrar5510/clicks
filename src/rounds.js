// Turns a room into practice rounds, and rates how hard each one is by asking the listener.
import { LEVELS, wallEchoes, hearEchoes, energy, decibels, signed, wrap } from './echo.js';
import { distanceAt } from './room.js';
import { features, listen } from './listener.js';

export const SKILLS = {
  doorway: { title: 'Way through', ask: 'Which one faces the way through?', learn: 'A gap sends back less. Listen for the quieter, later echo.' },
  nearer: { title: 'Near or far', ask: 'Which one faces the nearer surface?', learn: 'Near surfaces answer sooner, and louder.' },
  side: { title: 'Left or right', ask: 'Which side is the closer wall on?', learn: 'The closer wall is louder in the ear next to it.' },
};
const STEP = 10;                 // a heading every 10 degrees
const CLEAR = { near: 0.3, side: 0.35 }; // smallest true difference worth asking about (log distance)
const TAUGHT = 2;                // dB: the clue the feedback describes must really be there
const FAIR = 0.5;                // the listener must favour the right answer by at least this much

const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;

// What is truly there when you face `heading`.
export function truthAt({ walls, openings }, heading) {
  const reach = d => Math.min(8, distanceAt(walls, d));
  const nearest = side => Math.min(...[50, 60, 70, 80, 90, 100, 110].map(d => reach(heading + side * d)));
  const open = openings.some(o => Math.abs(signed(heading - o.az)) < o.angle * 0.35);
  const sure = open || [-12, 0, 12].every(d => Number.isFinite(distanceAt(walls, heading + d))); // the photos showed what is there
  return { open: +open, sure, near: Math.log(mean([-8, -4, 0, 4, 8].map(d => reach(heading + d)))), side: Math.log(nearest(1) / nearest(-1)) };
}

// Every fair round this room offers at one level. `strength` is how clearly the listener
// hears the answer, in units of its own typical error: 1 is a strain, 4 is plain.
export function roundsFor({ room, levelIndex, hrtf, click, net }) {
  const level = LEVELS[levelIndex];
  const echoes = wallEchoes(room.walls, level.stretch);
  const headings = [...Array.from({ length: 360 / STEP }, (_, i) => i * STEP), ...room.openings.map(o => wrap(o.az))];
  const spots = headings.map(heading => ({ heading, truth: truthAt(room, heading) })).filter(s => s.truth.sure).map(s => {
    const wet = hearEchoes(echoes, hrtf, s.heading, click, level.beam);
    const [left, right] = [decibels(energy(wet.left)), decibels(energy(wet.right))];
    return { ...s, heard: listen(net, features(wet, level)), loud: Math.max(left, right), tilt: left - right };
  });
  const error = net.spread[levelIndex];
  const metres = s => Math.exp(s.truth.near);
  const pairs = (skill, ok, gap) => spots.flatMap(a => spots.filter(b => ok(a, b)).map(b =>
    ({ skill, levelIndex, headings: [a.heading, b.heading], metres: [metres(a), metres(b)], strength: gap(a, b) })));
  return {
    echoes,
    rounds: [
      ...pairs('doorway', (a, b) => a.truth.open && !b.truth.open && b.loud - a.loud > TAUGHT, (a, b) => (a.heard.open - b.heard.open) / error.open / Math.SQRT2),
      ...pairs('nearer', (a, b) => !a.truth.open && !b.truth.open && b.truth.near - a.truth.near > CLEAR.near && a.loud > b.loud,
        (a, b) => (b.heard.near - a.heard.near) / error.near / Math.SQRT2),
      ...spots.filter(s => Math.abs(s.truth.side) > CLEAR.side && s.tilt * s.truth.side > 0).map(s => ({
        skill: 'side', levelIndex, headings: [s.heading], answer: s.truth.side > 0 ? 'left' : 'right',
        strength: s.heard.side * Math.sign(s.truth.side) / error.side,
      })),
    ].filter(r => r.strength > FAIR), // headings[0] is the right answer in pairs; the app shuffles
  };
}
