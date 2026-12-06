# AutoAnim 2D Studio — Review & Patch Notes

## Scope
Reviewed the uploaded source archive and compared the live raw GitHub renderer/package files. Changes are based on the supplied source tree; the live repository could not be cloned in this environment.

## Changes

- Hardened offline MP4 export: validates project/scenes/duration, checks H.264 and AAC support, checks OffscreenCanvas/OfflineAudioContext/WebCodecs availability, limits duration to five minutes, applies encoder queue backpressure, closes VideoFrame/AudioData objects, awaits both encoder flushes, and surfaces encoder errors instead of returning a possibly broken file.
- Hardened LLM storyboard handling: HTTP/API/JSON/schema failures now surface as actionable errors instead of silently falling back to procedural output. Keyframes are sorted before rendering.
- Improved offline readiness checks: empty projects, invalid durations, missing audio keys, missing blobs, and empty blobs are rejected.
- Fixed GitHub Pages entry path to be relative and restored zoom accessibility in the viewport.
- Removed the separate COI service-worker registration because it shared the application scope with the PWA service worker. The current code path uses WebCodecs and does not use SharedArrayBuffer.
- Added GitHub Actions Pages deployment workflow.
- Updated UI copy and README to disclose that built-in audio is synthetic placeholder audio, not voice-over/TTS.

## Known limitations not solved by this patch

- The built-in WAV generator is a synthesized tone, not speech synthesis. Real Indonesian voice-over requires a TTS provider or user-supplied narration audio.
- Characters remain simple Canvas vector drawings. There is no full character rig, skeletal animation, lip-sync analysis, or imported layered artwork workflow.
- The API integration is OpenAI Chat Completions-compatible and hardcodes `gpt-4o-mini`; it is not a universal adapter for every provider/model.
- The API key is sent directly from the browser. Do not use a high-value production key in a public client-side deployment; a protected backend proxy is required for production.
- A successful TypeScript/build/Android device test could not be completed because package installation timed out and dependencies were unavailable in the execution environment. No claim of a passing production build is made.

## Validation performed

- Inspected source files and live raw GitHub versions of `offlineVideoRenderer.ts` and `package.json`.
- Ran global TypeScript diagnostics. No remaining diagnostics were reported in the changed engine/API files; renderer diagnostics were limited to the missing `mp4-muxer` package in this environment.
- Full app build and real-device MP4 playback remain unverified until dependencies can be installed and the project is run on a supported HTTPS browser/device.
