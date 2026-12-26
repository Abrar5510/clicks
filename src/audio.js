// Playing sound in each ear, and recording a click.
import { RATE } from './echo.js';

let context;
export async function wakeSound() { // browsers only allow sound after a press
  context ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhones: play even when set to silent
  if (context.state !== 'running') await context.resume();
}

let playing = [];
export function silence() { playing.forEach(p => p.stop()); playing = []; }

// Plays [{ left, right, at }] with `at` in seconds from now; resolves when the last one ends.
export async function play(sounds) {
  await wakeSound();
  const start = context.currentTime + 0.06;
  const own = sounds.map(({ left, right, at = 0 }) => {
    const buffer = context.createBuffer(2, left.length, RATE);
    buffer.copyToChannel(left, 0); buffer.copyToChannel(right, 1);
    const source = new AudioBufferSourceNode(context, { buffer });
    source.connect(context.destination);
    source.start(start + at);
    return source;
  });
  playing = [...playing, ...own];
  await Promise.all(own.map(s => new Promise(done => { s.onended = done; })));
  playing = playing.filter(p => !own.includes(p));
}

const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
  process([input]) { if (input[0]) this.port.postMessage(input[0].slice()); return true; } });`;

// Records with every voice "improvement" off: they would erase a click as if it were noise.
export async function record(seconds, onStart) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot record here. Use the sample click.');
  if (navigator.audioSession) navigator.audioSession.type = 'play-and-record';
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  }).catch(e => {
    throw new Error(e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in your browser’s site settings, or use the sample click.'
      : 'No microphone was found. Plug one in, or use the sample click.');
  });
  const mic = new AudioContext();
  try {
    await mic.resume();
    await mic.audioWorklet.addModule(URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' })));
    const tap = new AudioWorkletNode(mic, 'tap', { numberOfOutputs: 1 });
    const parts = [];
    tap.port.onmessage = e => parts.push(e.data);
    mic.createMediaStreamSource(stream).connect(tap).connect(mic.destination); // the tap outputs silence
    onStart();
    await new Promise(done => setTimeout(done, seconds * 1000));
    const recording = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => { recording.set(p, at); return at + p.length; }, 0);
    return { recording, rate: mic.sampleRate };
  } finally {
    stream.getTracks().forEach(t => t.stop());
    await mic.close();
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
  }
}
