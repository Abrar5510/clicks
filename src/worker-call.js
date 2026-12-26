// Ask a worker something and await the answer.
export function connect(url, onNote = () => {}) {
  const worker = new Worker(url, { type: 'module' });
  const waiting = new Map();
  let count = 0;
  worker.onmessage = ({ data }) => {
    if (data.note !== undefined) return onNote(data.note);
    const { ok, fail } = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) fail(new Error(data.error)); else ok(data.result);
  };
  worker.onerror = e => { waiting.forEach(({ fail }) => fail(new Error(e.message || 'A background task stopped.'))); waiting.clear(); };
  return (name, args, transfer = []) => new Promise((ok, fail) => {
    const id = ++count;
    waiting.set(id, { ok, fail });
    worker.postMessage({ id, name, args }, transfer);
  });
}
