import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { AnimationProject } from '../types/animation';
import { getTotalDuration, preloadProjectAssets, renderFrameAtTime } from '../engine/canvas2dEngine';
import { getAssetBlob } from '../store/offlineDb';

type RenderParams = {
  project: AnimationProject;
  onProgress: (pct: number, status: string) => void;
};

const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function waitForEncoderQueue(encoder: VideoEncoder | AudioEncoder, limit = 8) {
  while (encoder.encodeQueueSize > limit) {
    await new Promise<void>((resolve) => {
      const onDequeue = () => {
        encoder.removeEventListener('dequeue', onDequeue);
        resolve();
      };
      encoder.addEventListener('dequeue', onDequeue, { once: true });
      // Avoid hanging forever on browser implementations that omit dequeue.
      setTimeout(() => {
        encoder.removeEventListener('dequeue', onDequeue);
        resolve();
      }, 100);
    });
  }
}

export async function renderProjectOfflineToMp4({ project, onProgress }: RenderParams): Promise<Blob> {
  if (!project || !Array.isArray(project.scenes) || project.scenes.length === 0) {
    throw new Error('Proyek tidak memiliki adegan untuk dirender.');
  }
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('WebCodecs tidak tersedia. Gunakan Chrome/Edge Android terbaru pada HTTPS.');
  }
  if (typeof OffscreenCanvas === 'undefined') {
    throw new Error('OffscreenCanvas tidak didukung browser ini.');
  }
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    throw new Error('AudioEncoder AAC tidak tersedia. Ekspor dihentikan agar tidak menghasilkan MP4 tanpa audio.');
  }
  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('OfflineAudioContext tidak tersedia untuk menyiapkan trek audio.');
  }

  const isPortrait = project.aspectRatio === '9:16';
  const width = isPortrait ? 720 : 1280;
  const height = isPortrait ? 1280 : 720;
  const fps = Math.min(60, Math.max(12, Number(project.fps) || 30));
  const totalDuration = getTotalDuration(project);
  if (!Number.isFinite(totalDuration) || totalDuration <= 0 || totalDuration > 300) {
    throw new Error('Durasi proyek tidak valid. Maksimum durasi render saat ini 5 menit.');
  }
  if (project.scenes.some((s) => !Number.isFinite(s.duration) || s.duration <= 0)) {
    throw new Error('Ada durasi adegan yang tidak valid. Periksa storyboard sebelum render.');
  }
  const totalFrames = Math.ceil(totalDuration * fps);
  const sampleRate = 44100;
  const totalAudioSamples = Math.ceil(totalDuration * sampleRate);

  onProgress(2, 'Memeriksa dukungan codec H.264 dan AAC...');
  const videoConfig: VideoEncoderConfig = {
    codec: 'avc1.42001f', width, height, bitrate: 2_500_000, framerate: fps,
    latencyMode: 'quality', hardwareAcceleration: 'no-preference'
  };
  const audioConfig: AudioEncoderConfig = {
    codec: 'mp4a.40.2', sampleRate, numberOfChannels: 1, bitrate: 96_000
  };
  const [videoSupport, audioSupport] = await Promise.all([
    VideoEncoder.isConfigSupported(videoConfig), AudioEncoder.isConfigSupported(audioConfig)
  ]);
  if (!videoSupport.supported) throw new Error('Perangkat tidak mendukung konfigurasi H.264 yang diminta.');
  if (!audioSupport.supported) throw new Error('Perangkat tidak mendukung AAC-LC untuk ekspor MP4.');

  onProgress(6, 'Memuat aset karakter dan pose...');
  await preloadProjectAssets(project);

  onProgress(8, 'Mencampur voice-over, musik, dan efek suara...');
  const offlineAudio = new OfflineAudioContext(1, totalAudioSamples, sampleRate);
  for (const track of project.audioTracks || []) {
    const blob = await getAssetBlob(track.assetKey);
    if (!blob) throw new Error(`File audio untuk trek "${track.label}" tidak ditemukan. Unggah ulang file tersebut.`);
    const decoded = await offlineAudio.decodeAudioData(await blob.arrayBuffer());
    const source = offlineAudio.createBufferSource();
    source.buffer = decoded;
    const gain = offlineAudio.createGain();
    gain.gain.value = Math.max(0, Math.min(2, Number(track.volume) || 0));
    source.connect(gain);
    gain.connect(offlineAudio.destination);
    source.start(Math.max(0, Number(track.startAt) || 0));
  }
  const renderedAudio = await offlineAudio.startRendering();
  const mixedPcm = renderedAudio.getChannelData(0);

  onProgress(10, 'Menyiapkan kanvas dan encoder...');
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Gagal membuat konteks OffscreenCanvas 2D.');
  const designWidth = isPortrait ? 1080 : 1920;
  const designHeight = isPortrait ? 1920 : 1080;
  const scaleFactor = width / designWidth;
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height },
    audio: { codec: 'aac', numberOfChannels: 1, sampleRate },
    fastStart: 'in-memory'
  });

  let encoderFailure: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => { encoderFailure = error; }
  });
  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (error) => { encoderFailure = error; }
  });

  try {
    videoEncoder.configure(videoConfig);
    audioEncoder.configure(audioConfig);

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (encoderFailure) throw encoderFailure;
      await waitForEncoderQueue(videoEncoder);
      const timeSec = frameIdx / fps;
      ctx.save();
      ctx.scale(scaleFactor, scaleFactor);
      renderFrameAtTime(ctx, project, timeSec, designWidth, designHeight);
      ctx.restore();
      const frame = new VideoFrame(canvas, { timestamp: Math.round(timeSec * 1_000_000) });
      try {
        videoEncoder.encode(frame, { keyFrame: frameIdx === 0 || frameIdx % (fps * 2) === 0 });
      } finally {
        frame.close();
      }
      if (frameIdx % 5 === 0) {
        onProgress(12 + Math.round((frameIdx / totalFrames) * 70), `Merender frame ${frameIdx + 1}/${totalFrames}...`);
        await yieldToBrowser();
      }
    }

    onProgress(84, 'Meng-encode audio AAC...');
    const chunkSize = 1024;
    for (let offset = 0; offset < totalAudioSamples; offset += chunkSize) {
      if (encoderFailure) throw encoderFailure;
      await waitForEncoderQueue(audioEncoder);
      const slice = mixedPcm.subarray(offset, Math.min(offset + chunkSize, totalAudioSamples));
      const data = new AudioData({
        format: 'f32', sampleRate, numberOfFrames: slice.length, numberOfChannels: 1,
        timestamp: Math.round((offset / sampleRate) * 1_000_000), data: slice
      });
      try { audioEncoder.encode(data); } finally { data.close(); }
      if (offset % (chunkSize * 64) === 0) await yieldToBrowser();
    }

    onProgress(93, 'Menyelesaikan encoder dan kontainer MP4...');
    await Promise.all([videoEncoder.flush(), audioEncoder.flush()]);
    if (encoderFailure) throw encoderFailure;
    muxer.finalize();
    const buffer = muxer.target.buffer;
    onProgress(100, 'Render MP4 selesai.');
    return new Blob([buffer], { type: 'video/mp4' });
  } catch (error) {
    try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch { /* already closed */ }
    try { if (audioEncoder.state !== 'closed') audioEncoder.close(); } catch { /* already closed */ }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Render gagal: ${message}`);
  } finally {
    try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch { /* noop */ }
    try { if (audioEncoder.state !== 'closed') audioEncoder.close(); } catch { /* noop */ }
  }
}
