// The tutor: keeps a belief about how strong an echo clue must be before you hear it, for each
// skill, updates it after every answer (Bayes' rule on a grid), and picks the next round.
//
// Chance you are right = 50% guessing + what you truly hear, which rises with the clue's strength
// (measured by the listener). Your threshold is the strength at which you are right about 74% of the time.

const LOW = Math.log(0.4), HIGH = Math.log(8), POINTS = 49;
const GRID = Array.from({ length: POINTS }, (_, i) => LOW + (HIGH - LOW) * i / (POINTS - 1));
const SLOPE = 3;        // how sharply hearing sets in around the threshold
const LAPSE = 0.04;     // slips of the finger
const DRIFT = 0.12;     // you change with practice, so old answers fade
const SWEET_SPOT = 0.8; // rounds you would get right about 80% of the time teach best
const START = { mean: Math.log(2), sd: 0.8 };

const logistic = v => 1 / (1 + Math.exp(-v));
export const chance = (strength, threshold) => 0.5 + (0.5 - LAPSE) * logistic(SLOPE * (Math.log(strength) - threshold));
const scaleToOne = p => { const s = p.reduce((a, b) => a + b, 0); return p.map(v => v / s); };
const expect = (p, f) => p.reduce((s, v, i) => s + v * f(GRID[i]), 0);
const bits = p => p <= 0 || p >= 1 ? 0 : -p * Math.log2(p) - (1 - p) * Math.log2(1 - p);

export function newLearner(skills) {
  const prior = scaleToOne(GRID.map(t => Math.exp(-0.5 * ((t - START.mean) / START.sd) ** 2)));
  return { beliefs: Object.fromEntries(skills.map(s => [s, prior])), history: [] };
}

export function threshold(learner, skill) {
  const p = learner.beliefs[skill];
  const mean = expect(p, t => t);
  return { mean, sd: Math.sqrt(expect(p, t => (t - mean) ** 2)) };
}

export const predict = (learner, round) => expect(learner.beliefs[round.skill], t => chance(round.strength, t));

export function answer(learner, round, correct) {
  const seen = learner.beliefs[round.skill].map((p, i) => {
    const c = chance(round.strength, GRID[i]);
    return p * (correct ? c : 1 - c);
  });
  const k = (HIGH - LOW) / (POINTS - 1);
  const spread = GRID.map((t, i) => seen.reduce((s, p, j) => s + p * Math.exp(-0.5 * ((i - j) * k / DRIFT) ** 2), 0));
  return {
    beliefs: { ...learner.beliefs, [round.skill]: scaleToOne(spread) },
    history: [...learner.history, { skill: round.skill, levelIndex: round.levelIndex, strength: round.strength, correct }],
  };
}

// How much one answer to this round would teach the tutor about you, in bits.
export function information(learner, round) {
  const p = learner.beliefs[round.skill];
  return bits(expect(p, t => chance(round.strength, t))) - expect(p, t => bits(chance(round.strength, t)));
}

export function weakest(learner) {
  return Object.keys(learner.beliefs).sort((a, b) => threshold(learner, b).mean - threshold(learner, a).mean)[0];
}

// Best round = teaches the tutor most + works on your weakest skill at the right difficulty.
export function pickRound(learner, rounds, random = Math.random) {
  if (!rounds.length) throw new Error('This room has no fair rounds at this level.');
  const skills = [...new Set(rounds.map(r => r.skill))];
  const levels = skills.map(s => threshold(learner, s).mean);
  const top = Math.max(...levels), bottom = Math.min(...levels);
  const last = learner.history.at(-1)?.skill, before = learner.history.at(-2)?.skill;
  const score = r => {
    const weakness = top - bottom < 1e-6 ? 0.5 : (threshold(learner, r.skill).mean - bottom) / (top - bottom);
    const fit = Math.exp(-(((predict(learner, r) - SWEET_SPOT) / 0.12) ** 2));
    const bored = r.skill === last && r.skill === before ? 0.5 : 0; // never three in a row unless it is all there is
    return information(learner, r) * 4 + 0.35 * weakness * fit + 0.15 * fit - bored;
  };
  // A sample per skill keeps this instant in rooms with thousands of possible pairs.
  const pool = skills.flatMap(s => { const own = rounds.filter(r => r.skill === s); return Array.from({ length: Math.min(60, own.length) }, () => own[Math.floor(random() * own.length)]); });
  return pool.map(r => [score(r) + random() * 0.02, r]).sort((a, b) => b[0] - a[0])[0][1];
}

// Move towards real echoes when rounds here have become easy, back when they are a struggle.
export function nextLevel(learner, levelIndex, maxLevel) {
  const recent = learner.history.slice(-4);
  if (recent.length < 4 || recent.some(h => h.levelIndex !== levelIndex)) return levelIndex;
  const right = recent.filter(h => h.correct).length;
  if (right === 4) return Math.min(maxLevel, levelIndex + 1);
  if (right <= 1) return Math.max(0, levelIndex - 1);
  return levelIndex;
}
