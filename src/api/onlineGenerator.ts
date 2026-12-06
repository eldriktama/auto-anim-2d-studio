import { AnimationProject, AnimationScene } from '../types/animation';
import { CachedAsset } from '../store/offlineDb';

/**
 * GENERATOR AUDIO SINTETIS (WAV)
 * Membuat buffer suara narasi/efek prosodi secara online/lokal dan menyimpannya ke Blob WAV
 * agar bisa digabungkan secara offline ke dalam trek audio MP4 nantinya.
 */
function generateProsodyWavBlob(text: string, durationSec: number, baseFreq = 190): Blob {
  const sampleRate = 44100;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Simulasi ritme suku kata dari panjang teks
  const syllableRate = Math.max(3, Math.min(7, text.split(' ').length / durationSec * 2.2));
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const envelope = Math.max(0, Math.sin(Math.PI * syllableRate * t)) * Math.exp(-0.15 * t);
    const pitchMod = baseFreq + 35 * Math.sin(2 * Math.PI * 1.8 * t);
    const wave =
      0.5 * Math.sin(2 * Math.PI * pitchMod * t) +
      0.25 * Math.sin(2 * Math.PI * pitchMod * 2 * t);
    const sample = Math.max(-1, Math.min(1, wave * envelope * 0.35));
    view.setInt16(44 + i * 2, sample * 0x7fff, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * GENERATOR STORYBOARD & ASET ONLINE
 * Mendukung mode LLM API (OpenAI-compatible endpoint) atau Smart Procedural Director
 * jika pengguna belum memasukkan API Key.
 */
export async function generateOnlineAnimationPackage(params: {
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  apiKey?: string;
  apiEndpoint?: string;
  onProgress: (step: string, pct: number) => void;
}): Promise<{ project: AnimationProject; assets: CachedAsset[] }> {
  const { prompt, aspectRatio, apiKey, apiEndpoint, onProgress } = params;

  if (!navigator.onLine) {
    throw new Error('Koneksi internet diperlukan untuk tahap AI Storyboard & Unduh Aset.');
  }

  onProgress(apiKey?.trim() ? 'Menghubungi layanan LLM untuk menyusun storyboard...' : 'Menyusun storyboard dengan generator prosedural lokal...', 20);

  const isPortrait = aspectRatio === '9:16';
  const width = isPortrait ? 1080 : 1920;
  const height = isPortrait ? 1920 : 1080;
  const projectId = `proj_${Date.now()}`;

  let scenes: AnimationScene[] | null = null;

  // Jika pengguna mengisi API Key OpenAI / OpenRouter / Groq, panggil LLM secara langsung
  if (apiKey && apiKey.trim().length > 10) {
    try {
      const endpoint = apiEndpoint?.trim() || 'https://api.openai.com/v1/chat/completions';
      const systemPrompt = `Anda adalah Sutradara Animasi 2D profesional. Kembalikan HANYA JSON valid dengan array "scenes" (3 adegan).
Setiap scene memiliki: id, title, duration (3 sampai 5 detik), bgGradient ([hex1, hex2]), cameraZoom ([1.0, 1.12]), narration (bahasa Indonesia singkat), dan actors (array berisi objek dengan id, name, role: "character"|"prop"|"text", shapeType: "robot"|"hero"|"orb"|"badge"|"caption", primaryColor, secondaryColor, label, talking: boolean, keyframes: [{time, x, y, scale, rotation, opacity}]). Ukuran kanvas: ${width}x${height}.`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `Buat storyboard animasi 2D tentang: ${prompt}` }
          ],
          temperature: 0.7
        })
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`LLM API ${res.status}: ${detail.slice(0, 500) || res.statusText}`);
      }
      const data = await res.json();
      const raw = data.choices?.[0]?.message?.content || '';
      if (!raw) throw new Error('Respons API kosong. Pastikan model dan format endpoint kompatibel dengan OpenAI Chat Completions.');
      const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      const parsed = JSON.parse(cleaned);
      if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
        throw new Error('Respons AI tidak berisi array scenes yang valid.');
      }
      const parsedScenes = parsed.scenes as AnimationScene[];
      scenes = parsedScenes;
      for (const [index, scene] of parsedScenes.entries()) {
        if (!scene || !Number.isFinite(scene.duration) || scene.duration <= 0 ||
            !Array.isArray(scene.bgGradient) || scene.bgGradient.length !== 2 ||
            !Array.isArray(scene.cameraZoom) || scene.cameraZoom.length !== 2 ||
            !Array.isArray(scene.actors) || typeof scene.narration !== 'string') {
          throw new Error(`Struktur adegan ke-${index + 1} tidak valid.`);
        }
        for (const actor of scene.actors) {
          if (!Array.isArray(actor.keyframes) || actor.keyframes.length === 0) {
            throw new Error(`Keyframe aktor pada adegan ke-${index + 1} kosong atau tidak valid.`);
          }
          actor.keyframes.sort((a, b) => a.time - b.time);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`AI Director gagal: ${message}. Periksa API key, endpoint, model, kuota, dan format respons. Generator lokal hanya digunakan jika API key dikosongkan.`);
    }
  }

  // Mode generator prosedural lokal (bukan panggilan AI/cloud).
  if (!apiKey || apiKey.trim().length <= 10) await new Promise((r) => setTimeout(r, 150));

  if (!scenes) {
    const cleanTopic = prompt.trim() || 'Petualangan Masa Depan';
    const shortTitle = cleanTopic.slice(0, 34);

    scenes = [
      {
        id: 'scene_1',
        title: 'Pembuka & Pengenalan',
        duration: 3.5,
        bgGradient: ['#0f172a', '#1e1b4b'],
        cameraZoom: [1.0, 1.08],
        narration: `Selamat datang di kisah ${shortTitle}.`,
        actors: [
          {
            id: 'orb_bg',
            name: 'Energi Latar',
            role: 'prop',
            shapeType: 'orb',
            primaryColor: '#6366f1',
            secondaryColor: '#38bdf8',
            keyframes: [
              { time: 0, x: width * 0.25, y: height * 0.3, scale: 0.8, rotation: 0, opacity: 0.4 },
              { time: 3.5, x: width * 0.75, y: height * 0.28, scale: 1.3, rotation: 90, opacity: 0.75 }
            ]
          },
          {
            id: 'char_main',
            name: 'Aktor Utama',
            role: 'character',
            shapeType: 'robot',
            primaryColor: '#38bdf8',
            secondaryColor: '#f43f5e',
            talking: true,
            keyframes: [
              { time: 0, x: -180, y: height * 0.56, scale: 0.95, rotation: -8, opacity: 0 },
              { time: 0.8, x: width * 0.5, y: height * 0.54, scale: 1.05, rotation: 0, opacity: 1 },
              { time: 3.5, x: width * 0.5, y: height * 0.52, scale: 1.08, rotation: 2, opacity: 1 }
            ]
          },
          {
            id: 'title_card',
            name: 'Judul Utama',
            role: 'text',
            shapeType: 'caption',
            primaryColor: '#ffffff',
            secondaryColor: '#4f46e5',
            label: shortTitle.toUpperCase(),
            keyframes: [
              { time: 0.3, x: width * 0.5, y: height * 0.18, scale: 0.7, rotation: 0, opacity: 0 },
              { time: 1.0, x: width * 0.5, y: height * 0.2, scale: 1.0, rotation: 0, opacity: 1 },
              { time: 3.5, x: width * 0.5, y: height * 0.2, scale: 1.0, rotation: 0, opacity: 1 }
            ]
          }
        ]
      },
      {
        id: 'scene_2',
        title: 'Aksi & Dinamika',
        duration: 4.0,
        bgGradient: ['#1e1b4b', '#311042'],
        cameraZoom: [1.05, 1.15],
        narration: 'Setiap gerakan dikalkulasi otomatis dengan keyframe presisi tinggi.',
        actors: [
          {
            id: 'char_hero',
            name: 'Karakter Aksi',
            role: 'character',
            shapeType: 'hero',
            primaryColor: '#f59e0b',
            secondaryColor: '#ec4899',
            talking: true,
            keyframes: [
              { time: 0, x: width * 0.25, y: height * 0.58, scale: 1.0, rotation: -5, opacity: 1 },
              { time: 2.0, x: width * 0.72, y: height * 0.48, scale: 1.18, rotation: 8, opacity: 1 },
              { time: 4.0, x: width * 0.5, y: height * 0.54, scale: 1.05, rotation: 0, opacity: 1 }
            ]
          },
          {
            id: 'badge_info',
            name: 'Lencana Studio',
            role: 'prop',
            shapeType: 'badge',
            primaryColor: '#10b981',
            secondaryColor: '#064e3b',
            label: '60 FPS VECTOR ENGINE',
            keyframes: [
              { time: 0.4, x: width * 0.5, y: height * 0.82, scale: 0.6, rotation: -4, opacity: 0 },
              { time: 1.2, x: width * 0.5, y: height * 0.8, scale: 1.0, rotation: 0, opacity: 1 },
              { time: 4.0, x: width * 0.5, y: height * 0.8, scale: 1.0, rotation: 0, opacity: 1 }
            ]
          }
        ]
      },
      {
        id: 'scene_3',
        title: 'Penutup Sinematik',
        duration: 3.0,
        bgGradient: ['#090d16', '#0f172a'],
        cameraZoom: [1.1, 1.0],
        narration: 'Siap dirender 100% offline langsung di perangkat Android Anda.',
        actors: [
          {
            id: 'char_outro',
            name: 'Aktor Penutup',
            role: 'character',
            shapeType: 'robot',
            primaryColor: '#a855f7',
            secondaryColor: '#38bdf8',
            talking: true,
            keyframes: [
              { time: 0, x: width * 0.5, y: height * 0.52, scale: 1.1, rotation: 0, opacity: 1 },
              { time: 3.0, x: width * 0.5, y: height * 0.55, scale: 0.95, rotation: 0, opacity: 1 }
            ]
          },
          {
            id: 'outro_text',
            name: 'Teks Akhir',
            role: 'text',
            shapeType: 'caption',
            primaryColor: '#f8fafc',
            secondaryColor: '#0ea5e9',
            label: 'AUTOANIM 2D STUDIO',
            keyframes: [
              { time: 0.2, x: width * 0.5, y: height * 0.22, scale: 0.9, rotation: 0, opacity: 0 },
              { time: 1.0, x: width * 0.5, y: height * 0.22, scale: 1.05, rotation: 0, opacity: 1 },
              { time: 3.0, x: width * 0.5, y: height * 0.22, scale: 1.05, rotation: 0, opacity: 1 }
            ]
          }
        ]
      }
    ];
  }

  onProgress('Membuat trek audio sintetis placeholder untuk pengujian dan menyimpannya secara lokal...', 65);

  const assets: CachedAsset[] = [];
  scenes.forEach((scene, idx) => {
    const audioKey = `${projectId}_audio_${idx}`;
    const wavBlob = generateProsodyWavBlob(scene.narration, scene.duration, 180 + idx * 25);
    scene.audioAssetKey = audioKey;
    assets.push({
      key: audioKey,
      projectId,
      type: 'audio',
      mimeType: 'audio/wav',
      blob: wavBlob,
      createdAt: Date.now()
    });
  });

  onProgress('Mengunci paket aset offline...', 95);

  const project: AnimationProject = {
    id: projectId,
    title: prompt.trim() || 'Animasi 2D Otomatis',
    aspectRatio,
    fps: 30,
    createdAt: Date.now(),
    assetsReadyOffline: true,
    scenes
  };

  return { project, assets };
}
