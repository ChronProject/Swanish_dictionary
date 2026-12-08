Kokoro, the neural voice behind the Listen button (speech.js, worker.js).

kokoro-82m-q8.onnx, tokenizer.json and voices/bf_emma.bin are from Kokoro-82M v1.0 as exported to ONNX by
onnx-community (https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX, revision
1939ad2a8e416c0acfeecc08a694d14ef25f2231; the model file is onnx/model_quantized.onnx there, renamed).
Kokoro-82M is by hexgrad (https://huggingface.co/hexgrad/Kokoro-82M) and is under the Apache License,
version 2.0: see LICENSE-kokoro.txt.

ort.wasm.bundle.min.mjs and ort-wasm-simd-threaded.wasm are ONNX Runtime Web 1.31.1
(https://github.com/microsoft/onnxruntime), unchanged, under the MIT License: see LICENSE-onnxruntime.txt.

speech.js turns each word's IPA into Kokoro's phoneme symbols and sends them to worker.js, which runs the
model. When the voice can't load, the Listen button uses eSpeak NG (espeak/) instead.

The voice is about two and a half times faster on several threads, which a browser allows only on a cross-origin
isolated page. ../coi-serviceworker.js (coi-serviceworker 0.1.7, https://github.com/gzuidhof/coi-serviceworker,
unchanged, MIT License: see LICENSE-coi-serviceworker.txt) is a service worker that adds the headers for that,
since GitHub Pages can't send them. It has to sit beside index.html to cover the page. Without it the voice
runs on one thread.
