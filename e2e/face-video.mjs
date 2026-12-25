// Builds the camera feed for the end-to-end tests from footage of a real person.
// The tests play it through Chromium's fake camera, so the whole app, with the
// real face model, watches a real face without anyone sitting there.
//
//   node e2e/face-video.mjs [output folder]
//
// Source: "head-pose-face-detection-male.mp4" from Intel's sample-videos,
// licensed CC BY 4.0. It is downloaded on first use, kept out of the repository
// and never shipped. Changes: cropped, cut into the order below, and one frame
// with shut eyes held for 2.8 seconds.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const out = process.argv[2] ?? join(root, 'e2e/.cache');
const video = join(out, 'face-real.y4m');
const source = join(out, 'person.mp4');
const COMMIT = '57978890822836f2b4743852f04f62fc511757e4';
const SHA256 = '994ca625f091d1422b93d97a4bd67c4de1e5ed7064c9079a68cd7526c96bfd68';
const FPS = 12;

const dimVideo = join(out, 'face-dim.y4m');

if (existsSync(video) && existsSync(dimVideo)) process.exit(0);
mkdirSync(out, { recursive: true });
if (!existsSync(source)) {
  const name = 'head-pose-face-detection-male.mp4';
  // curl honours proxy settings on every platform that runs this.
  execFileSync('curl', [
    '-sfL', '--retry', '3', '-o', source,
    `https://raw.githubusercontent.com/intel-iot-devkit/sample-videos/${COMMIT}/${name}`,
  ]);
}
if (createHash('sha256').update(readFileSync(source)).digest('hex') !== SHA256) {
  throw new Error(`Unexpected contents. Delete ${source} and try again.`);
}

const face = 'crop=400:300:184:20,scale=640:480:flags=bicubic';
const wall = 'crop=160:120:600:0,scale=640:480:flags=bicubic';
/** Plays the source from one second to another. */
const play = (from, to, view = face) => `trim=${from}:${to},setpts=PTS-STARTPTS,${view}`;
const hold = (at, seconds) =>
  `trim=start_frame=${at}:end_frame=${at + 1},setpts=PTS-STARTPTS,${face},loop=${seconds * FPS - 1}:1`;

const scenes = [
  // Seconds 0 to 20: looking ahead, with ordinary blinks.
  play(0, 7),
  play(13.3, 18.8),
  play(35.5, 43),
  // 20 to 22.8: the one long closure.
  hold(1173, 2.75),
  play(47, 57),
  // 32.8 to 39.9: a blink, and then six seconds looking down.
  play(97.3, 104.4),
  // 39.9 to 43: nobody there.
  play(0, 3.1, wall),
  play(70.5, 77.5),
];
const graph = [
  `[0:v]fps=${FPS},split=${scenes.length}${scenes.map((_, i) => `[s${i}]`).join('')}`,
  ...scenes.map((scene, i) => `[s${i}]${scene},setsar=1,fps=${FPS}[v${i}]`),
  // Sensor noise, without which the held frame would rightly be called frozen.
  `${scenes.map((_, i) => `[v${i}]`).join('')}concat=n=${scenes.length},noise=alls=5:allf=t[out]`,
].join(';');
execFileSync('ffmpeg', [
  '-loglevel', 'error', '-y', '-i', source,
  '-filter_complex', graph, '-map', '[out]', '-pix_fmt', 'yuv420p', video,
]);
// The first 26 seconds again, in a dim room with a grainy camera.
execFileSync('ffmpeg', [
  '-loglevel', 'error', '-y', '-t', '26', '-i', video,
  '-vf', 'fps=30,colorchannelmixer=rr=.4:gg=.4:bb=.4,noise=alls=18:allf=t', '-pix_fmt', 'yuv420p', dimVideo,
]);
console.log(video, dimVideo);
