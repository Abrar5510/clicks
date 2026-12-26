import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/tutor.js';
import { SKILLS } from '../src/rounds.js';
import { rng } from '../tools/random-room.mjs';

const skills = Object.keys(SKILLS);

test('right answers lower your threshold, wrong ones raise it, and nothing is changed in place', () => {
  const start = T.newLearner(skills), round = { skill: 'side', strength: 2, levelIndex: 0 };
  const good = T.answer(start, round, true), bad = T.answer(start, round, false);
  assert.ok(T.threshold(good, 'side').mean < T.threshold(start, 'side').mean);
  assert.ok(T.threshold(bad, 'side').mean > T.threshold(start, 'side').mean);
  assert.equal(start.history.length, 0);
  assert.equal(T.threshold(good, 'nearer').mean, T.threshold(start, 'nearer').mean);
});

// Simulated people with a hidden threshold per skill. Not a claim about real learners.
function simulate(choose, rounds, seed) {
  const rand = rng(seed);
  const truth = Object.fromEntries(skills.map(s => [s, Math.log(1 + 0.6 * rand())]));
  const weak = skills[Math.floor(rand() * 3)];
  truth[weak] = Math.log(3.2 + 1.8 * rand());
  let learner = T.newLearner(skills);
  const picks = [];
  for (let i = 0; i < 15; i++) {
    const r = choose(learner, rounds, rand);
    picks.push(r.skill);
    learner = T.answer(learner, r, rand() < T.chance(r.strength, truth[r.skill]));
  }
  const error = skills.reduce((s, k) => s + Math.abs(T.threshold(learner, k).mean - truth[k]), 0) / 3;
  return { found: T.weakest(learner) === weak, onWeak: picks.filter(s => s === weak).length / picks.length, error };
}

test('in 15 rounds the tutor spots a simulated learner\'s weak skill more often than random practice', () => {
  const rand = rng(3);
  const bank = Array.from({ length: 600 }, (_, i) => ({ skill: skills[i % 3], levelIndex: 0, strength: Math.exp(Math.log(0.6) + rand() * Math.log(12)) }));
  const random = (_, rounds, r) => rounds[Math.floor(r() * rounds.length)];
  const N = 400;
  const run = choose => {
    const all = Array.from({ length: N }, (_, i) => simulate(choose, bank, i + 1));
    const avg = k => all.reduce((s, x) => s + Number(x[k]), 0) / N;
    return { found: avg('found'), onWeak: avg('onWeak'), error: avg('error') };
  };
  const tutor = run(T.pickRound), chance = run(random);
  const pct = v => `${Math.round(v * 100)}%`;
  console.log(`  weak skill found: tutor ${pct(tutor.found)}, random ${pct(chance.found)}; time spent on it: ${pct(tutor.onWeak)} vs ${pct(chance.onWeak)}; threshold error ${tutor.error.toFixed(2)} vs ${chance.error.toFixed(2)}`);
  assert.ok(tutor.found > chance.found + 0.03);
  assert.ok(tutor.onWeak > chance.onWeak + 0.05);
});

test('four right in a row moves you towards real echoes; a bad run moves you back', () => {
  const run = marks => ({ history: marks.map(correct => ({ correct, levelIndex: 2 })) });
  assert.equal(T.nextLevel(run([true, true, true, true]), 2, 4), 3);
  assert.equal(T.nextLevel(run([true, false, true, true]), 2, 4), 2);
  assert.equal(T.nextLevel(run([false, false, true, false]), 2, 4), 1);
});
