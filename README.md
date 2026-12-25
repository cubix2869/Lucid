# Lucid

A quiet study companion for macOS. Press Start, forget it is running, get one short and optional interruption if there is credible evidence that you are drifting off, and see a transparent Study Score at the end.

Everything runs on your Mac. Video is measured in memory and dropped. Nothing is saved except your settings and a short summary of each session, and nothing is sent anywhere.

## Run it

You need an Apple silicon Mac and [Node.js](https://nodejs.org) 22.12 or later.

```sh
git clone https://github.com/cubix2869/Lucid.git
cd Lucid
npm ci
npm run package
open release/mac-arm64/Lucid.app
```

Drag `Lucid.app` to Applications if you want to keep it. The build is signed ad hoc, so it is meant for the Mac that built it. The face model, fonts and runtime are all included, and the installed app works offline.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs from source with live reload |
| `npm run typecheck` | TypeScript, strict |
| `npm test` | Unit tests with a fake clock and synthetic signals |
| `npm run test:e2e` | Drives the real app, including the face model on footage of a real person. Needs `ffmpeg`, and downloads the footage once |
| `npm run package` | Builds `Lucid.app` and a `.dmg` in `release/` |
| `npm run simulate` | Runs with a synthetic signal and a diagnostics window |

With `npm run dev`, macOS asks for camera access on behalf of the app that started it, such as Terminal. The packaged app asks for itself.

## Tuning

Every threshold, cooldown, weight and duration is in [`src/shared/config.ts`](src/shared/config.ts), with a comment on each. They are starting hypotheses for a prototype, not validated sleep thresholds.

`npm run simulate` replays normal study, long closures, slow blinks, a head drop, a glance down, lost tracking and a frozen feed through the real detector and prompt rules. The window says "Simulated camera", and those sessions never reach your history. To watch your own signal instead, run `LUCID_DIAGNOSTICS=1 npm run dev`, which also marks the eye landmarks on the preview.

## How it decides

- **Baseline.** Four seconds of usable frames give your own open-eye ratio for each eye, your head angle, and your face's size and position. It stays in memory for that session.
- **Eyes.** The eye aspect ratio of each eye, relative to baseline, with separate thresholds for closing and opening. One bilateral closure of 1.8 seconds counts as a cue, and so do three closures of 0.65 seconds within 35 seconds.
- **Glancing down.** Looking down also lowers the upper lids, below the 0.52 threshold. The model's blink score tells the two apart: a closure needs a score well above the eye ratio, for as long as it lasts, and more so while the head is tilted down. For some people even that score is as high as for shut eyes. But people move the head as they look down, while it stays put as their eyes fall shut, so lids that come down together with the head need much stronger evidence. Lids that are low but clearly not shut count as observed time, and anything in between is unknown.
- **Head position.** A sustained drop and tilt is silent by itself. It needs a slow closure in the last 20 seconds. If the head sinks so far that the eyes can't be seen, they count as unknown, but the head is still followed.
- **Only you.** If two people are in view, Lucid measures the one nearer to the camera and stays with them. When you step away, somebody behind your chair is never measured in your place.
- **Unknown is unknown.** No face, bad light, a steep angle, a frozen feed or a gap over 350 ms never becomes a closure, and never counts as alert or drowsy.
- **Interrupting.** Detection and interruption are separate. A cue in the first minute, during a cooldown or while muted is recorded for the score, and is not shown later.

```
Estimated alertness = 100 × (1 − flagged ÷ usable observed time), in 15-second blocks
Study Score         = 0.60 × your progress + 0.40 × estimated alertness
```

Without enough camera time (two minutes and 60% coverage) the score is your progress alone, and is labelled so. These are product choices, not clinical measurements.

## How it is built

| Folder | Role |
| --- | --- |
| `src/core` | Pure logic: geometry, calibration, detector, prompt policy, blocks, score, Orbit, session states |
| `src/main` | The session controller, which is the only authority on state, plus windows, menu bar, storage and security |
| `src/preload` | One narrow, typed bridge for each window |
| `src/renderer/app`, `panel` | The main window and the corner panel |
| `src/renderer/capture` | The hidden camera page |

The camera page exists only while a session uses the camera. It reads frames from the camera track itself, so its rate does not depend on a visible window, and it alone is exempt from background throttling. It sends about a dozen numbers per frame to the main process. Pausing, ending or quitting stops the tracks and destroys the page.

All pages are sandboxed and isolated, are served from a private `lucid://` origin with a strict content policy, and cannot navigate elsewhere. Only the camera page can open a camera, and nothing can open a microphone. MediaPipe contains usage logging that it tries to send to Google. The content policy refuses it, and the end-to-end test checks this. The packaged app also ignores Electron's debugging switches, so another program can't run code as Lucid and use its camera permission. `e2e/privacy.test.ts` tries the network, other permissions, navigation and malformed messages, and searches everything on disk for pictures and eye measurements.

The corner panel is a non-activating macOS panel. On macOS 27, Electron's own panels still bring their app forward when clicked, so [`nonActivating.ts`](src/main/nonActivating.ts) sets the missing flag through a private AppKit method. If a later macOS removes it, everything still works, but clicking the card may bring Lucid forward.

Your data is in `~/Library/Application Support/Lucid`: `settings.json` and `history.json`. While a session runs, `unfinished.json` holds its summary so far, so that a crash or a flat battery costs a minute at most.

## Who it was checked on

**Really drowsy people.** The [SUST dataset](https://github.com/EsraKavalci/Sivas-University-of-Science-and-Technology-Driver-Drowsiness-Dataset) has phone clips of 19 drivers, recorded without acting, half of them while drowsy. In 162 minutes of the drowsy clips, Lucid saw 12 slow closures of 0.65 seconds or longer, and all were real. In 61 minutes of the others it saw none. With the clips of each recording joined, two closures gave a cue, and both were real. One lasted 2.1 seconds. In the other, a driver with glasses nods off for 9.5 seconds, and Lucid noticed after 2.7. Moments later their head tips back, reflections cover the lenses, and shut eyes read as open.

Drivers open their eyes again quickly, so 79 of their looks down and closures were stretched to 2.5 seconds:

| | Clips | Taken for shut eyes |
| --- | --- | --- |
| Looking down | 25 | 0 |
| Eyes shut, no glasses | 38 | 34 |
| Eyes shut, glasses | 16 | 10 |

The limits were tuned on these same clips, so expect somewhat worse on new faces.

**Eyes shut on purpose.** Two student projects on GitHub ([one](https://github.com/suriya2405/Drowsiness-Detection-using-CNN-and-LSTM), [two](https://github.com/NguyenBuiQuanqHuy/Driver-Drowsiness)) have short webcam and phone clips of people acting. No limit was tuned on them. In 68 clips the eyes visibly shut and stay shut, and Lucid noticed 63. The five it missed are all one person whose glasses catch the light. In 60 clips of people simply sitting there, and 10 of people looking away, it saw no closure. Most of the shut-eye clips begin with the eyes already shut, so a moment of the same person awake was put in front.

**Nodding off with the head falling.** The second project also has 10 clips in which people act this out. Their head falls forward, usually within half a second of the eyes shutting, which hides the eyes, and Lucid noticed none of them. From the camera this looks like bending over a book, so it counts as unknown time. For a cue, the eyes must be seen shut for at least 0.65 seconds before the head goes down, and the head must stay down for 12 seconds.

**Varied faces.** The face model and detector ran on 1,363 short clips of 91 actors aged 20 to 74 from [CREMA-D](https://github.com/CheyneyComputerScience/CREMA-D) (Open Database License; none of it is in this repository). They speak in neutral, happy, sad, angry, fearful and disgusted moods. Nobody got a false cue. Some close their eyes for about a second as they act, and Lucid noticed all 13 of those that began within a clip.

The clips hold no longer closures. So for each person who blinked fully, one frame with shut eyes was held for three seconds, with camera grain added:

| Group | People | Noticed |
| --- | --- | --- |
| African American | 21 | 19 |
| Asian | 5 | 4 |
| Caucasian | 44 | 40 |
| Women | 37 | 37 |
| Men | 34 | 27 |
| Aged 20 to 34 | 37 | 34 |
| Aged 35 to 54 | 25 | 21 |
| Aged 55 and over | 9 | 9 |
| **Everyone** | **71** | **64** |

The other seven read as unclear, which counts as unknown time and not as alert. Four of the 91 people could not be calibrated from their clips, three of them because they moved too much.

Dark skin in good light can be as dark in the picture as light skin in a dim room. So Lucid treats a picture as dim only if it is grainy too, and brightens the rest without the averaging that would blur blinks. For the 12 darkest faces, brightening changed no result.

**Shadow, glasses and hands.** For the people who blinked most, shadow and glasses were then drawn onto the footage. Deep shadow on one side of the face made no difference. Ordinary dark frames hid few closures and thin frames with glare hid about half, but small thick frames close to the eyes hid nearly all of them. None of these caused a false cue, and neither did a drawn mug, hand or fringe over part of the face. A hand over both eyes usually reads as open eyes, not as unknown time. If you wear glasses, press Test next to the camera in Settings: it asks you to close your eyes, and tells you whether Lucid noticed.

Glasses that hide shut eyes would also make you look alert all the time. So if Lucid hardly ever sees you blink in ten minutes or more of good light, its camera time counts as unknown, and the score is your progress alone. That catches the worst cases, not all of them, and none in dim light, where blinks blur for everyone.

## Limits

- Lucid notices visible cues. It cannot tell whether you are concentrating, and it is not a medical or safety device. Don't rely on it to stay awake.
- When you look down at notes, Lucid can usually still follow your eyes. When you bend right over the page they are out of view, and that time counts as unknown. A session spent mostly that way gets a "Productivity only" score.
- Only one person in the footage really nods off. The other long closures in these checks are mostly acted, stretched from short ones, or single frames held still. The dim rooms were made by darkening footage of a few people and adding grain. When it is unsure, Lucid stays quiet, so it may miss a real closure in very dim light, behind glasses, or if your head drops at the same moment as your eyes shut.
- "Head position" is an estimate from the face alone. It does not measure your back.
- macOS has no public way for an app to read the current Focus. The panel therefore appears during a Focus unless you choose "Mute until session ends".
- During active study the display stays on. Otherwise ten minutes on paper would lock your Mac and pause the session. After 45 minutes with no input and no face in view, Lucid lets the Mac sleep. Pausing lets it sleep as usual, and locking the Mac yourself always pauses.

## Where it differs from the specification

Every threshold in the specification is used as given, and each of its test cases has an automated test. These are the deliberate differences:

- **Shut eyes need a second signal.** An eye ratio under 0.52 is not enough by itself, because looking down at a desk also goes below it. The model's blink and gaze scores have to agree, and the head must not have moved along with the lids.
- **A moved camera asks first.** If your view changes during a session, Lucid shows "Recalibrate" and stops judging. It doesn't start a calibration while you work.
- **The head is followed further than the eyes.** At a steep angle the eyes count as unknown, but a head that sinks right after a slow closure can still give a cue.
- **Never seen blinking means unknown.** See the glasses above.
- **Focus can't be read.** macOS offers apps no public way, so there is a mute instead.
- **Small additions.** The camera test checks your eyes, an unfinished session survives a crash, a window whose page crashes comes back, sessions under ten seconds are not saved, and the display stays on while you study.

## Check it on your Mac

Every push runs the unit tests, including the worked example that scores 81, and then these checks on GitHub's Macs. The packaged app is checked on macOS 26, and the rest on 26 and 27.

- The packaged app starts, loads its bundled model with the network cut off, and calibrates.
- With the window minimized, the real face model watches footage of a real person at 9 to 10 frames per second. It notices the one long closure, and ignores blinks, six seconds of looking down, an empty chair and a smile.
- The camera page takes about 300 MB of memory and 6 to 9% of the processor on the test Macs.
- The app in front stays in front while the card shows, when "Play" is clicked, and during Orbit. It gets its keyboard back afterwards. This holds for a window and for a full-screen app.
- The camera process ends on Pause, "Turn off" and End, and the network log shows no contact with any host.

These need a person and a real camera, and are **not verified yet**:

- [ ] In Settings, press Test next to the camera, with glasses if you wear them, in the light you study in. Close your eyes when it asks. It should say that it can tell.
- [ ] Blink, stretch, drink and write on paper for ten minutes. Nothing should appear.
- [ ] After the first minute, sit safely and close your eyes for three seconds. The card should appear in the corner, without taking the keyboard.
- [ ] Check that the green camera light goes out after Pause, End and Quit.
- [ ] Lock the screen during a session. It should be paused when you return.
- [ ] Turn on Reduce Motion in System Settings, and try Orbit from Settings.

## Distributing it

A build that other people can open needs an Apple Developer ID. In `electron-builder.yml`, remove `identity`, set `hardenedRuntime: true` and add `notarize: true`, then provide your signing certificate and Apple credentials as [electron-builder describes](https://www.electron.build/code-signing-mac). The camera entitlement is already in `build/entitlements.mac.plist`.

## Licences

Lucid is under the [MIT licence](LICENSE). It includes the MediaPipe Face Landmarker model and runtime (Apache 2.0), DM Sans and Hanken Grotesk (SIL Open Font License 1.1), React (MIT), koffi (MIT) and Electron (MIT). Their texts are in [`licenses/`](licenses), and [`licenses/README.md`](licenses/README.md) lists sources and versions.
