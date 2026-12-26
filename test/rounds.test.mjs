import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../src/echo.js';
import { roundsFor, truthAt, SKILLS } from '../src/rounds.js';
import { planFromRing, placesToStand, standAt } from '../src/room.js';

const skills = Object.keys(SKILLS);
const read = f => readFileSync(new URL(`../data/${f}`, import.meta.url));
const bin = read('hrtf.bin');
const hrtf = E.loadHrtf(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const net = JSON.parse(read('listener.json'));
const click = E.modelClick();

for (const id of ['small_empty_house', 'lebombo', 'photo_studio_loft_hall']) {
  test(`${id}: every level offers all three skills from the places you can stand, and the answers are true`, () => {
    const plan = planFromRing(JSON.parse(read(`rooms/${id}.json`)).ring);
    const places = placesToStand(plan).map(spot => standAt(plan, spot));
    assert.ok(places.length >= 3, `${places.length} places`);
    const counts = [0, 2, 4].map(levelIndex => {
      const total = Object.fromEntries(skills.map(s => [s, 0]));
      for (const room of places) {
        const { echoes, rounds } = roundsFor({ room, levelIndex, hrtf, click, net });
        const loud = new Map();
        const db = h => loud.get(h) ?? loud.set(h, (w => E.decibels(Math.max(E.energy(w.left), E.energy(w.right))))(E.hearEchoes(echoes, hrtf, h, click, E.LEVELS[levelIndex].beam))).get(h);
        for (const r of rounds) {
          if (r.skill === 'doorway') assert.ok(db(r.headings[0]) < db(r.headings[1]), 'the gap is quieter, as the feedback says');
          if (r.skill === 'side') {
            const w = E.hearEchoes(echoes, hrtf, r.headings[0], click, E.LEVELS[levelIndex].beam);
            assert.equal(r.answer, E.energy(w.left) > E.energy(w.right) ? 'left' : 'right', 'the closer side is the louder ear');
          }
          if (r.skill === 'nearer') assert.ok(db(r.headings[0]) > db(r.headings[1]), 'the nearer surface is louder, as the feedback says');
          const [a, b] = r.headings.map(h => truthAt(room, h));
          if (r.skill === 'doorway') assert.ok(a.open && !b.open);
          if (r.skill === 'nearer') assert.ok(a.near < b.near);
          if (r.skill === 'side') assert.equal(r.answer, a.side > 0 ? 'left' : 'right');
          total[r.skill]++;
        }
      }
      return skills.map(s => total[s]);
    });
    console.log(`  ${id}: ${places.length} places, ${counts.map(c => c.join('/')).join('  ')} (doorway/nearer/side at levels 1, 3, 5)`);
    assert.ok(counts.flat().every(c => c >= 5), id);
  });
}
