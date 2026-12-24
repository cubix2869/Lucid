// Puts the face model and the MediaPipe runtime where the app serves them from.
// Everything comes from this repository and node_modules, so it works offline.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const target = join(root, 'src/renderer/public/mediapipe');
const model = join(root, 'assets/models/face_landmarker.task');
const MODEL_SHA256 = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff';

const actual = createHash('sha256').update(readFileSync(model)).digest('hex');
if (actual !== MODEL_SHA256) {
  console.error(`The face model does not match its checksum.\n  expected ${MODEL_SHA256}\n  found    ${actual}`);
  process.exit(1);
}
mkdirSync(target, { recursive: true });
copyFileSync(model, join(target, 'face_landmarker.task'));
const wasm = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  copyFileSync(join(wasm, file), join(target, file));
}
