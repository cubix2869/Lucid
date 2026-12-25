# Third-party components

| Component | Version | Licence | Source |
| --- | --- | --- | --- |
| MediaPipe Face Landmarker model, `face_landmarker.task` (float16, version 1) | SHA-256 `64184e22…e0bc9ff` | Apache 2.0 | [Google, MediaPipe models](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) |
| `@mediapipe/tasks-vision` runtime | 1.5.0 | Apache 2.0 | [google-ai-edge/mediapipe](https://github.com/google-ai-edge/mediapipe) |
| DM Sans, from `@fontsource-variable/dm-sans` | 5.3.1 | SIL OFL 1.1 | [googlefonts/dm-fonts](https://github.com/googlefonts/dm-fonts) |
| Hanken Grotesk, from `@fontsource-variable/hanken-grotesk` | 5.3.1 | SIL OFL 1.1 | [marcologous/hanken-grotesk](https://github.com/marcologous/hanken-grotesk) |
| React | 19.3.1 | MIT | [facebook/react](https://github.com/facebook/react) |
| koffi | 3.5.1 | MIT | [Koromix/koffi](https://github.com/Koromix/koffi) |
| Electron | 45.8.2 | MIT, with Chromium's own notices | [electron/electron](https://github.com/electron/electron) |

The end-to-end tests also download `head-pose-face-detection-male.mp4` from [Intel's sample-videos](https://github.com/intel-iot-devkit/sample-videos) (CC BY 4.0) and cut a test feed from it. The video is not part of this repository or of the app. `tests/fixtures` holds a few hundred measurements, such as eye openness and head angle, taken from that video and from a clip by Wolfgang Langer on Pexels.

Tested with Node.js 22.24 and 24, TypeScript 7.1.2, Vite 8.4.6, electron-vite 6.0.0, electron-builder 26.18.0 and Vitest 5.1.2.
