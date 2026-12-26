// Runs the echo engine and the listener off the main thread, so the page never stutters.
import { LEVELS, loadHrtf, modelClick, render } from './echo.js';
import { planFromRing, placesToStand, standAt } from './room.js';
import { roundsFor } from './rounds.js';

const state = { hrtf: null, net: null, click: modelClick(), places: [], cache: new Map() };

// The listener learned from the model click, so rounds are always rated with that one.
function prepared(place, level) {
  const key = `${place}/${level}`;
  if (!state.cache.has(key)) {
    state.cache.set(key, roundsFor({ room: state.places[place], levelIndex: level, hrtf: state.hrtf, click: modelClick(), net: state.net }));
  }
  return state.cache.get(key);
}

const actions = {
  async init() {
    const get = async file => {
      const r = await fetch(new URL(`../data/${file}`, import.meta.url));
      if (!r.ok) throw new Error(`Could not load ${file} (${r.status})`);
      return r;
    };
    state.hrtf = loadHrtf(await (await get('hrtf.bin')).arrayBuffer());
    state.net = await (await get('listener.json')).json();
  },
  setRoom({ ring }) {
    const plan = planFromRing(ring);
    state.places = placesToStand(plan).map(spot => standAt(plan, spot));
    state.cache = new Map();
    return state.places.map(p => ({ spot: p.spot, openings: p.openings }));
  },
  setClick({ click }) { state.click = click ?? modelClick(); },
  rounds: ({ place, level }) => prepared(place, level).rounds,
  sound({ place, level, heading }) {
    return render({ echoes: prepared(place, level).echoes, hrtf: state.hrtf, heading, click: state.click, level: LEVELS[level] });
  },
};

self.onmessage = async ({ data: { id, name, args } }) => {
  try {
    const result = await actions[name](args ?? {});
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
