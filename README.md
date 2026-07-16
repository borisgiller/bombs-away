# Bombs Away! V1

[![Bombs Away V1 intro screen with logo and campaign controls](docs/readme-intro-v1.png)](https://borisgiller.com/play/bombs-away/)

**A webcam-controlled backyard balloon-defense game.** Move your head to shift the world beneath a fixed sight, then fire with a deliberate blink, mouth gesture, or voice cue.

[Play V1](https://borisgiller.com/play/bombs-away/) · [Portfolio page](https://borisgiller.com/projects/headtracking-shooter.html)

## Why it is interesting

Bombs Away turns an ordinary laptop camera into a physical game controller. MediaPipe face landmarks stay in the browser and drive a head-coupled view: moving your head pans and parallax-shifts the backyard while the laser sight remains centered. It feels closer to looking through a window than steering a cursor.

V1 is a complete ten-level campaign with 275 incoming water balloons, a four-hit shield, stackable upgrade deliveries, pointer-demo fallback, and the approved **Backyard Lab** art direction.

## Controls

- **Move:** lean your head left, right, up, or down to line the world up with the fixed sight.
- **Fire:** use the configured blink, mouth, or supported voice trigger.
- **Pointer demo:** move the pointer and click to preview the game without camera access.
- **Audio:** mute or unmute from the gameplay HUD.

For the intended experience, use one player at a time, face the camera, and keep your body mostly still during the short movement warm-up.

## Privacy

Camera frames, face landmarks, expression scores, and face geometry are processed in browser memory. The game does not upload or persist them. Microphone access is requested only when the optional voice trigger is used.

The face-tracking runtime and public model are fetched from jsDelivr/Google-hosted endpoints at runtime, so V1 is not fully offline. The internal tuning surface is intentionally absent from the normal player flow and does not grant server privileges; settings remain local to the browser.

## Browser support

Desktop Chrome and Edge are the primary V1 targets. A webcam, HTTPS (or localhost), JavaScript, and WebAssembly are required for camera play. Voice recognition is capability-gated and varies by browser; blink and mouth triggers remain the reliable options. Mobile layouts are responsive, but the campaign is designed for a laptop/desktop camera and landscape play.

## Run locally

Requirements: Node.js 22.13+ and npm 10+.

```bash
npm ci
npm run dev
```

Open the URL printed by Vite. Camera permission works on `localhost`.

## Verify a release

```bash
npm run check
```

That command runs the Vitest suite, ESLint, TypeScript project build, and the production Vite build.

## Stack

- React 19, TypeScript, and Vite
- MediaPipe Tasks Vision for in-browser face landmarks
- React Three Fiber / Three.js for the remaining rendering utilities
- Howler and Web Audio for music, samples, and synthesized cues
- Vitest and Testing Library

## V1 limitations

- Face tracking is lighting- and camera-dependent; low light and multiple faces reduce reliability.
- The model/runtime are CDN-hosted rather than vendored for offline play.
- Voice firing depends on browser speech-recognition support.
- The full campaign is intentionally desktop-first and can be demanding on low-end hardware.

## Credits and license

Built by [Boris Giller](https://borisgiller.com/). Third-party sound credits and license links are in [SOUND-CREDITS.md](SOUND-CREDITS.md).

The application source code is available under the MIT License. Original visual assets, music, names, and branding are **not** covered by the MIT License; see [ASSET-LICENSE.md](ASSET-LICENSE.md) for the repository's mixed-license boundary.
