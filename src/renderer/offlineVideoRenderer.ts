import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { AnimationProject } from '../types/animation';
import { getTotalDuration, renderFrameAtTime } from '../engine/canvas2dEngine';
import { getAssetBlob } from '../store/offlineDb';

/**
 * MESIN RENDER 100% OFFLINE (CLIENT-SIDE)
 * Menggunakan WebCodecs VideoEncoder + AudioEncoder + mp4-muxer
 * Berjalan murni di perangkat Android tanpa mengirim 1 byte pun ke internet.
 */
export async function renderProjectOfflineToMp4(params: {
  project: AnimationProject;
  onProgress: (pct: number, status: string) => void;
}): Promise<Blob> {
  const { project, onProgress } = params;

  if (typeof VideoEncoder === 'undefined') {
    throw new Error(
      'Browser Anda belum mendukung WebCodecs API. Gunakan Google Chrome / Brave terbaru di Android.'
    );
  }

  const isPortrait = project.aspectRatio === '9:16';
  // Resolusi HD yang optimal untuk memori RAM HP Android
  const width = isPortrait ? 720 : 1280;
  const height = isPortrait ? 1280 : 720;
  const fps = project.fps || 30;
  const totalDuration = getTotalDuration(project);
  const totalFrames = Math.ceil(totalDuration * fps);

  onProgress(2, 'Menyiapkan OffscreenCanvas & Hardware Encoder...');

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Gagal menginisialisasi konteks 2D OffscreenCanvas.');

  // Skalakan koordinat desain (1080x1920 atau 1920x1080) ke resolusi render (720x1280)
  const scaleFactor = isPortrait ? width / 1080 : width / 1920;

  // Gabungkan audio dari IndexedDB offline menjadi 1 buffer PCM mono
  const sampleRate = 44100;
  const totalAudioSamples = Math.ceil(totalDuration * sampleRate);
  const combinedPcm = new Float32Array(totalAudioSamples);

  onProgress(8, 'Memuat trek audio dari IndexedDB lokal...');
  const audioCtx = new OfflineAudioContext(1, totalAudioSamples, sampleRate);
  let audioOffsetSec = 0;

  for (const scene of project.scenes) {
    if (scene.audioAssetKey) {
      const wavBlob = await getAssetBlob(scene.audioAssetKey);
      if (wavBlob) {
        try {
          const arrBuf = await wavBlob.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(arrBuf);
          const channelData = decoded.getChannelData(0);
          const startSample = Math.floor(audioOffsetSec * sampleRate);
          for (let i = 0; i < channelData.length && startSample + i < totalAudioSamples; i++) {
            combinedPcm[startSample + i] = channelData[i];
          }
        } catch (e) {
          console.warn('Lewati decode audio adegan:', e);
        }
      }
    }
    audioOffsetSec += scene.duration;
  }

  const hasAudioEncoder = typeof AudioEncoder !== 'undefined';

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: 'avc',
      width,
      height
    },
    audio: hasAudioEncoder
      ? {
          codec: 'aac',
          numberOfChannels: 1,
          sampleRate
        }
      : undefined,
    fastStart: 'in-memory'
  });

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => console.error('VideoEncoder Error:', e)
  });

  videoEncoder.configure({
    codec: 'avc1.42001f', // H.264 Baseline Profile (kompatibel luas dengan galeri Android)
    width,
    height,
    bitrate: 2_500_000,
    framerate: fps
  });

  let audioEncoder: AudioEncoder | null = null;
  if (hasAudioEncoder) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => console.error('AudioEncoder Error:', e)
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2', // AAC-LC
      numberOfChannels: 1,
      sampleRate,
      bitrate: 96_000
    });
  }

  // Render frame demi frame secara offline
  const designWidth = isPortrait ? 1080 : 1920;
  const designHeight = isPortrait ? 1920 : 1080;

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const timeSec = frameIdx / fps;

    ctx.save();
    ctx.scale(scaleFactor, scaleFactor);
    renderFrameAtTime(ctx, project, timeSec, designWidth, designHeight);
    ctx.restore();

    const timestampMicros = Math.round(timeSec * 1_000_000);
    const frame = new VideoFrame(canvas, { timestamp: timestampMicros });
    const keyFrame = frameIdx % (fps * 2) === 0;
    videoEncoder.encode(frame, { keyFrame });
    frame.close();

    // Beri ruang napas bagi thread UI Android agar tidak freeze / thermal throttle
    if (frameIdx % 10 === 0) {
      const pct = 15 + Math.round((frameIdx / totalFrames) * 70);
      onProgress(pct, `Merender Frame ${frameIdx + 1} / ${totalFrames} (Mode Offline)...`);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // Encode Audio AAC secara offline
  if (audioEncoder) {
    onProgress(88, 'Menggabungkan trek audio AAC...');
    const chunkSize = 1024;
    for (let offset = 0; offset < totalAudioSamples; offset += chunkSize) {
      const slice = combinedPcm.subarray(offset, Math.min(offset + chunkSize, totalAudioSamples));
      const audioData = new AudioData({
        format: 'f32',
        sampleRate,
        numberOfFrames: slice.length,
        numberOfChannels: 1,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: slice
      });
      audioEncoder.encode(audioData);
      audioData.close();
    }
    await audioEncoder.flush();
    audioEncoder.close();
  }

  onProgress(95, 'Menyelesaikan kontainer video MP4...');
  await videoEncoder.flush();
  videoEncoder.close();
  muxer.finalize();

  const { buffer } = muxer.target;
  onProgress(100, 'Render Selesai!');
  return new Blob([buffer], { type: 'video/mp4' });
}
