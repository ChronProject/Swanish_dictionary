// Runs the Kokoro voice away from the page, so that the page doesn't freeze while it works.
// In: { type: 'load', voice }, then { type: 'say', id, ids, speed } for each piece of text, as Kokoro's phoneme ids;
// { type: 'cancel' } drops the pieces not started yet. Out: { type: 'ready' } or { type: 'failed', error },
// then { id, audio } (24 kHz) or { id, error } for each piece, in order.
import * as ort from './ort.wasm.bundle.min.mjs';

const base = new URL('./', import.meta.url).href;
ort.env.wasm.wasmPaths = { wasm: base + 'ort-wasm-simd-threaded.wasm' };   // the rest is in the bundle
// more than one thread only where the page is cross-origin isolated; GitHub Pages isn't
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

// The 92 MB model is kept in the browser's cache storage after the first time
async function cached(url) {
  let cache = null;
  try {
    cache = await caches.open('swanish-kokoro-1');
    const hit = await cache.match(url);
    if (hit) return await hit.arrayBuffer();
  } catch { cache = null; }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const buffer = await res.arrayBuffer();
  try { await cache?.put(url, new Response(buffer)); } catch { /* no room: it is fetched again next time */ }
  return buffer;
}

let ready = null, queue = [], busy = false;

function load(voice) {
  ready ||= (async () => {
    const [model, style] = await Promise.all([cached(base + 'kokoro-82m-q8.onnx'), cached(`${base}voices/${voice}.bin`)]);
    const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
    return { session, style: new Float32Array(style) };
  })();
  return ready;
}

async function work() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const { id, ids, speed } = queue.shift();
    try {
      const { session, style } = await ready;
      // the voice has one style vector for each length of input, 256 numbers each
      const at = Math.min(Math.max(ids.length - 2, 0), 509) * 256;
      const out = await session.run({
        input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        style: new ort.Tensor('float32', style.slice(at, at + 256), [1, 256]),
        speed: new ort.Tensor('float32', [speed], [1]),
      });
      const audio = out.waveform.data;
      postMessage({ id, audio }, [audio.buffer]);
    } catch (e) {
      postMessage({ id, error: String(e?.message || e) });
    }
  }
  busy = false;
}

onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      await load(data.voice);
      postMessage({ type: 'ready' });
    } catch (e) {
      postMessage({ type: 'failed', error: String(e?.message || e) });
    }
  } else if (data.type === 'say') {
    queue.push(data);
    work();
  } else if (data.type === 'cancel') {
    queue = [];
  }
};
