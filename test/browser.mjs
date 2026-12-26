// Plays a whole session in a real browser: once by pointer, once by keyboard alone.
// Usage: npm start (in another window), then node test/browser.mjs [url] [folder for screenshots] [folder with six room photos]
// Needs Chrome: set CHROME to its path if it is not in the usual macOS place.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const [url = 'http://localhost:4173/', shots, photos] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'shell', args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-unsafe-swiftshader'])],
});
const complaints = [];

async function session(name, size, press) {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('console', m => ['error', 'warn'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text()) && complaints.push(`${name}: ${m.text()}`));
  page.on('pageerror', e => complaints.push(`${name}: ${e.message}`));
  page.on('requestfailed', r => complaints.push(`${name}: ${r.url()} ${r.failure()?.errorText}`));
  await page.setViewport(size);
  await page.evaluateOnNewDocument(() => { // note every sound that is really started
    window.heard = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...when) {
      const [l, r] = [0, 1].map(c => this.buffer.getChannelData(c));
      window.heard.push({ peak: l.reduce((m, v, i) => Math.max(m, Math.abs(v), Math.abs(r[i])), 0), stereo: l.some((v, i) => Math.abs(v - r[i]) > 1e-3) });
      return start.apply(this, when);
    };
  });
  await page.goto(url, { waitUntil: 'load' });
  const shot = label => shots && page.screenshot({ path: `${shots}/${name}-${label}.png` });
  const at = screen => page.waitForFunction(s => !document.querySelector(`[data-screen="${s}"]`).hidden, { timeout: 20000 }, screen);
  const has = selector => page.waitForFunction(s => { const e = document.querySelector(s); return e && !e.closest('[hidden]'); }, { timeout: 20000 }, selector);
  const go = async selector => { await has(selector); await press(page, selector); };

  await new Promise(r => setTimeout(r, 1200)); await shot('1-start');
  await go('[data-go="ears"]'); await at('ears'); await shot('2-ears');
  await go('[data-ear="left"]');
  if (await page.$eval('[data-screen="ears"]', e => !e.hidden)) await go('[data-ear="right"]');
  await at('click');
  await go('#record'); await has('#click-result'); await shot('3-click');
  await go('#sample-click'); await at('room'); await shot('4-room');
  await go('#rooms button:nth-child(1)'); await at('look'); await go('#click-now');
  await new Promise(r => setTimeout(r, 700)); await shot('5-look');
  await go('[data-screen="look"] [data-go="practice"]'); await at('practice');
  const asked = [];
  for (let i = 1; i <= 9; i++) {
    await page.waitForFunction(n => document.getElementById('round-count').textContent.startsWith(`Round ${n} `), { timeout: 20000 }, i);
    await has('#choices button'); asked.push(await page.$eval('#ask', e => e.textContent));
    if (i === 1) { await new Promise(r => setTimeout(r, 1500)); await shot('6-round'); }
    await go('#choices button'); await has('#next');
    if (i === 1) { await new Promise(r => setTimeout(r, 700)); await shot('7-answer'); await go('#compare'); await new Promise(r => setTimeout(r, 900)); await shot('8-lit'); }
    await go('#next');
  }
  await at('find'); await go('#find-click'); await new Promise(r => setTimeout(r, 600)); await shot('9-find');
  await go('#here'); await has('#find-done'); await new Promise(r => setTimeout(r, 1500)); await shot('10-found');
  await go('#find-done'); await at('results'); await shot('11-results');
  assert.match(await page.$eval('#result-title', e => e.textContent), /^\d of 9 right$/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('clicks-learner-v1')).learner.history.length), 9, 'progress is kept');
  const heard = await page.evaluate(() => window.heard);
  console.log(`${name}: ${heard.length} sounds, peaks ${Math.min(...heard.map(h => h.peak)).toFixed(2)} to ${Math.max(...heard.map(h => h.peak)).toFixed(2)}, ${heard.filter(h => h.stereo).length} in stereo`);
  assert.ok(heard.length > 6 && heard.every(h => h.peak > 0.05 && h.peak <= 1), 'every sound is audible and unclipped');
  assert.ok(heard.filter(h => h.stereo).length > 3, 'echoes differ between the ears');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing spills sideways');
  console.log(`${name}: finished a session. Asked: ${[...new Set(asked)].join(' / ')}`);
  await page.close();
}

const pointer = async (page, selector) => { await page.$eval(selector, e => e.scrollIntoView({ block: 'center' })); await page.click(selector); };
const keyboard = async (page, selector) => { // only Tab, Shift+Tab and Enter
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(s => document.activeElement === document.querySelector(s), selector)) return page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
  }
  assert.fail(`${selector} cannot be reached with Tab`);
};
// Your own room: six photos, the real depth network, on this machine.
async function ownPhotos(folder) {
  const page = await (await browser.createBrowserContext()).newPage();
  page.on('pageerror', e => complaints.push(`photos: ${e.message}`));
  await page.setViewport({ width: 1100, height: 760 });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('#rooms button'));
  const input = await page.$('#photos');
  const began = Date.now();
  await input.uploadFile(...readdirSync(folder).sort().map(f => join(folder, f)));
  await page.waitForFunction(() => !document.querySelector('[data-screen="look"]').hidden || !document.getElementById('problem').hidden, { timeout: 110000 });
  assert.equal(await page.$eval('#problem', e => e.hidden ? '' : e.textContent), '');
  console.log(`photos: room measured in ${((Date.now() - began) / 1000).toFixed(0)} s. ${await page.$eval('#look-text', e => e.textContent)}`);
  await new Promise(r => setTimeout(r, 1500));
  if (shots) await page.screenshot({ path: `${shots}/photos-look.png` });
}

try {
  await Promise.all([
    photos && ownPhotos(photos),
    session('pointer', { width: 1440, height: 900 }, pointer),
    session('keyboard', { width: 1100, height: 760 }, keyboard),
    session('phone', { width: 390, height: 844, isMobile: true, hasTouch: true }, pointer),
  ]);
  assert.deepEqual(complaints, []);
  console.log('No console errors.');
} finally { await browser.close(); }
