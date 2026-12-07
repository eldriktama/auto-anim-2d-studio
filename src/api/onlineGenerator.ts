import { AnimationProject, AnimationScene, SceneActor, AudioTrack } from '../types/animation';
import { CachedAsset } from '../store/offlineDb';
import { CharacterGender, getKenneyCharacterAssetUrls } from '../assets/kenneyAssets';

const DEFAULT_MODEL = 'openrouter/free';

// Never call .trim() on values received from browser storage or remote AI payloads.
function safeText(value: unknown): string {
  return value == null ? '' : String(value).trim();
}


function createSfxWav(cue: string, durationSec = 0.42): Blob {
  const sampleRate = 22050;
  const count = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + count * 2);
  const view = new DataView(buffer);
  const write = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  write(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); write(8, 'WAVE'); write(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, count * 2, true);
  const type = cue.toLowerCase();
  let seed = 9371;
  for (let i = 0; i < count; i++) {
    const t = i / sampleRate;
    seed = (seed * 16807) % 2147483647;
    const noise = (seed / 1073741823.5) - 1;
    let sample = 0;
    if (type.includes('whoosh') || type.includes('riser')) {
      const env = Math.sin(Math.PI * t / durationSec) ** 1.5;
      sample = (noise * 0.55 + Math.sin(2 * Math.PI * (180 + 700 * t) * t) * 0.25) * env;
    } else if (type.includes('impact') || type.includes('hit')) {
      sample = (Math.sin(2 * Math.PI * (95 - 55 * t) * t) * 0.8 + noise * 0.18) * Math.exp(-11 * t);
    } else if (type.includes('click')) {
      sample = Math.sin(2 * Math.PI * 1250 * t) * Math.exp(-35 * t) * 0.6;
    } else {
      sample = (Math.sin(2 * Math.PI * (780 - 420 * t) * t) * 0.65 + noise * 0.12) * Math.exp(-9 * t);
    }
    const fade = Math.min(1, t * 45, (durationSec - t) * 30);
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample * fade * 0.75)) * 32767, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function safeJson(text: string): any {
  const cleaned = String(text ?? '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI tidak mengembalikan objek JSON. Coba ulangi dengan prompt yang lebih spesifik.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

function extractOutputText(data: any, provider: 'openrouter' | 'gemini'): string {
  if (provider === 'gemini') {
    const parts = Array.isArray(data?.candidates?.[0]?.content?.parts) ? data.candidates[0].content.parts : [];
    return parts.filter((part: any) => typeof part?.text === 'string').map((part: any) => part.text).join('\n').trim();
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) return content.filter((part: any) => typeof part?.text === 'string').map((part: any) => part.text).join('\n').trim();
  return '';
}

async function readJsonResponse(response: Response): Promise<any> {
  const raw = await response.text();
  let data: any;
  try { data = JSON.parse(raw); }
  catch { throw new Error(`Respons server bukan JSON valid (HTTP ${response.status}): ${raw.slice(0, 400)}`); }
  if (!response.ok) {
    const message = safeText(data?.error?.message || data?.message || raw);
    throw new Error(`HTTP ${response.status}: ${message.slice(0, 600)}`);
  }
  return data;
}

async function fetchJsonWithTimeout(url: string, options: RequestInit, timeoutMs: number, provider: string): Promise<any> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    // Keep timeout active until the complete model response body has streamed.
    const raw = await response.text();
    let data: any;
    try { data = JSON.parse(raw); }
    catch { throw new Error(provider + ' mengirim respons bukan JSON valid (HTTP ' + response.status + '): ' + raw.slice(0, 260)); }
    if (!response.ok) {
      const message = safeText(data?.error?.message || data?.message || raw);
      throw new Error(provider + ' HTTP ' + response.status + ': ' + message.slice(0, 420));
    }
    return data;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(provider + ' melewati batas ' + Math.round(timeoutMs / 1000) + ' detik. Permintaan dihentikan agar tidak menggantung.');
    throw error;
  } finally { window.clearTimeout(timeoutId); }
}

async function requestOpenRouter(apiKey: string, model: string, userInput: string): Promise<string> {
  const data = await fetchJsonWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}`, 'HTTP-Referer': 'https://eldriktama.github.io/auto-anim-2d-studio/', 'X-Title': 'AutoAnim 2D Studio' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: 'Keluarkan hanya JSON valid. Jangan gunakan markdown atau code fence.' },
        { role: 'user', content: userInput }
      ],
      temperature: 0.55,
      max_tokens: 6000
    })
  }, 20000, 'OpenRouter');
  const text = extractOutputText(data, 'openrouter');
  if (!text) throw new Error('OpenRouter mengembalikan respons kosong.');
  return text;
}

async function requestGemini(apiKey: string, userInput: string): Promise<string> {
  const model = 'gemini-2.5-flash';
  const data = await fetchJsonWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: userInput }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.7, maxOutputTokens: 6000 }
    })
  }, 22000, 'Gemini');
  const text = extractOutputText(data, 'gemini');
  if (!text) throw new Error('Gemini mengembalikan respons kosong.');
  return text;
}

function normalizeScenes(rawScenes: unknown, duration: number, width: number, height: number): AnimationScene[] {
  if (!Array.isArray(rawScenes)) throw new Error('Format storyboard tidak valid: properti scenes harus berupa array.');
  const validScenes = rawScenes.filter((scene) => scene && typeof scene === 'object' && !Array.isArray(scene));
  if (validScenes.length < 2) throw new Error('Storyboard minimal harus memiliki 2 adegan yang valid.');

  const source = validScenes.slice(0, Math.max(4, Math.min(18, Math.ceil(duration / 6))));
  const rawDurations = source.map((scene: any) => {
    const value = Number(scene.duration);
    return Number.isFinite(value) && value > 0 ? value : duration / source.length;
  });
  const total = rawDurations.reduce((sum: number, value: number) => sum + value, 0);
  if (!Number.isFinite(total) || total <= 0) throw new Error('Durasi adegan dari AI tidak valid.');

  let elapsed = 0;
  const characterGenderByName = new Map<string, CharacterGender>();
  return source.map((scene: any, i: number) => {
    const sceneDuration = i === source.length - 1 ? Math.max(0.1, duration - elapsed) : duration * rawDurations[i] / total;
    elapsed += sceneDuration;
    const bg = Array.isArray(scene.bgGradient) && scene.bgGradient.length >= 2 ? scene.bgGradient : ['#101827', '#263653'];
    const zoom = Array.isArray(scene.cameraZoom) && scene.cameraZoom.length >= 2 ? scene.cameraZoom : [1, 1.08];
    const sourceSceneDuration = rawDurations[i];
    const keyframeTimeScale = sceneDuration / Math.max(0.001, sourceSceneDuration);
    const rawActors = Array.isArray(scene.actors) ? scene.actors : [];
    const actors: SceneActor[] = rawActors.filter((actor: unknown) => actor && typeof actor === 'object' && !Array.isArray(actor)).map((actor: any, ai: number) => {
      const rawFrames = Array.isArray(actor.keyframes) ? actor.keyframes : [];
      const frames = rawFrames.filter((frame: unknown) => frame && typeof frame === 'object' && !Array.isArray(frame));
      const safeFrames = frames.length ? frames : [
        { time: 0, x: width * (0.35 + (ai % 3) * 0.15), y: height * 0.55, scale: 0.88, rotation: -4, opacity: 0.15 },
        { time: sceneDuration * 0.42, x: width * (0.45 + (ai % 2) * 0.1), y: height * 0.52, scale: 1.08, rotation: 2, opacity: 1 },
        { time: sceneDuration, x: width * (0.5 + (ai % 2) * 0.08), y: height * 0.5, scale: 1, rotation: 0, opacity: 1 }
      ];
      const role = safeText(actor.role);
      const shapeType = safeText(actor.shapeType);
      const primaryColor = safeText(actor.primaryColor);
      const secondaryColor = safeText(actor.secondaryColor);
      const expression = safeText(actor.expression);
      const rawXValues = safeFrames.map((frame: any) => Number(frame.x)).filter(Number.isFinite);
      const rawYValues = safeFrames.map((frame: any) => Number(frame.y)).filter(Number.isFinite);
      const normalizedCoordinates = rawXValues.length > 0 && rawYValues.length > 0 &&
        Math.max(...rawXValues.map(Math.abs), ...rawYValues.map(Math.abs)) <= 2.5;
      let normalizedFrames = safeFrames.map((frame: any) => {
        const time = Number(frame.time);
        const rawX = Number(frame.x);
        const rawY = Number(frame.y);
        const scale = Number(frame.scale);
        const rotation = Number(frame.rotation);
        const opacity = Number(frame.opacity);
        const x = Number.isFinite(rawX) ? (normalizedCoordinates ? rawX * width : rawX) : width / 2;
        const y = Number.isFinite(rawY) ? (normalizedCoordinates ? rawY * height : rawY) : height / 2;
        return {
          // AI keyframe timestamps are relative to the AI's original scene duration.
          time: Math.max(0, Math.min(sceneDuration, (Number.isFinite(time) ? time : 0) * keyframeTimeScale)),
          x: Math.max(-width * 0.2, Math.min(width * 1.2, x)),
          y: Math.max(-height * 0.2, Math.min(height * 1.2, y)),
          scale: Math.max(0.12, Math.min(3, Number.isFinite(scale) && scale !== 0 ? scale : 1)),
          rotation: Math.max(-180, Math.min(180, Number.isFinite(rotation) ? rotation : 0)),
          opacity: Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 1))
        };
      }).sort((a: any, b: any) => a.time - b.time);
      if (normalizedFrames.length === 1) {
        const base = normalizedFrames[0];
        normalizedFrames = [
          { ...base, time: 0, x: base.x - width * 0.055, y: base.y + height * 0.018, scale: base.scale * 0.88, rotation: base.rotation - 5, opacity: 0.15 },
          { ...base, time: sceneDuration * 0.42, opacity: 1 },
          { ...base, time: sceneDuration, x: base.x + width * 0.035, y: base.y - height * 0.018, scale: base.scale * 1.04, rotation: base.rotation + 2, opacity: 1 }
        ];
      } else if (normalizedFrames.length === 2) {
        const first = normalizedFrames[0];
        const last = normalizedFrames[1];
        normalizedFrames.splice(1, 0, {
          time: (first.time + last.time) / 2,
          x: (first.x + last.x) / 2,
          y: (first.y + last.y) / 2,
          scale: (first.scale + last.scale) / 2,
          rotation: (first.rotation + last.rotation) / 2,
          opacity: (first.opacity + last.opacity) / 2
        });
      }
      if (normalizedFrames.length >= 3 && normalizedFrames.every((frame: any) =>
        Math.abs(frame.x - normalizedFrames[0].x) < 1 && Math.abs(frame.y - normalizedFrames[0].y) < 1 &&
        Math.abs(frame.scale - normalizedFrames[0].scale) < 0.001)) {
        normalizedFrames[0] = { ...normalizedFrames[0], x: normalizedFrames[0].x - width * 0.035, y: normalizedFrames[0].y + height * 0.012, scale: normalizedFrames[0].scale * 0.94, opacity: Math.min(normalizedFrames[0].opacity, 0.25) };
        const lastIndex = normalizedFrames.length - 1;
        normalizedFrames[lastIndex] = { ...normalizedFrames[lastIndex], x: normalizedFrames[lastIndex].x + width * 0.025, y: normalizedFrames[lastIndex].y - height * 0.01, scale: normalizedFrames[lastIndex].scale * 1.03, opacity: 1 };
      }
      return {
        id: safeText(actor.id) || `scene_${i + 1}_actor_${ai + 1}`,
        name: safeText(actor.name) || `Elemen ${ai + 1}`,
        role: ['character', 'prop', 'text'].includes(role) ? role as SceneActor['role'] : 'character',
        shapeType: ['robot', 'hero', 'orb', 'badge', 'caption'].includes(shapeType) ? shapeType as SceneActor['shapeType'] : 'hero',
        primaryColor: /^#[0-9a-f]{6}$/i.test(primaryColor) ? primaryColor : '#38bdf8',
        secondaryColor: /^#[0-9a-f]{6}$/i.test(secondaryColor) ? secondaryColor : '#f59e0b',
        label: typeof actor.label === 'string' ? actor.label.slice(0, 90) : undefined,
        talking: Boolean(actor.talking),
        expression: ['neutral', 'happy', 'sad', 'surprised', 'angry', 'thinking'].includes(expression) ? expression as SceneActor['expression'] : 'neutral',
        assetFrames: (() => {
          const characterName = safeText(actor.name) || 'main-character';
          let gender = characterGenderByName.get(characterName);
          if (!gender) {
            const identity = [actor.name, actor.label, scene.visualDescription].map(safeText).join(' ');
            gender = /perempuan|wanita|cewek|ibu|gadis|female|woman|girl/i.test(identity) ? 'female' : 'male';
            characterGenderByName.set(characterName, gender);
          }
          return getKenneyCharacterAssetUrls(scene, actor, i, gender);
        })(),
        assetFps: 10,
        keyframes: normalizedFrames
      };
    });
    if (!actors.length) throw new Error(`Adegan ${i + 1} tidak memiliki elemen visual yang valid. Coba buat ulang storyboard.`);

    const soundCues = Array.isArray(scene.soundCues)
      ? scene.soundCues.filter((cue: unknown) => typeof cue === 'string').map((cue: string) => cue.slice(0, 100))
      : [];
    return {
      id: safeText(scene.id) || `scene_${i + 1}`,
      title: safeText(scene.title) || `Adegan ${i + 1}`,
      duration: sceneDuration,
      bgGradient: [/^#[0-9a-f]{6}$/i.test(safeText(bg[0])) ? safeText(bg[0]) : '#101827', /^#[0-9a-f]{6}$/i.test(safeText(bg[1])) ? safeText(bg[1]) : '#263653'],
      cameraZoom: [Number(zoom[0]) || 1, Number(zoom[1]) || 1.08],
      narration: safeText(scene.narration),
      visualDescription: safeText(scene.visualDescription) || safeText(scene.visual),
      soundCues,
      actors
    };
  });
}

function makeLocalFallback(prompt: string, duration: number, width: number, height: number): AnimationScene[] {
  const count = Math.max(4, Math.min(16, Math.ceil(duration / 7)));
  const titles = ['HOOK — Bikin penasaran', 'Konteks utama', 'Masalah mulai muncul', 'Fakta yang mengejutkan', 'Puncak cerita', 'Jawaban dan penutup'];
  const lines = [
    `Pernah kepikiran tentang ${prompt}? Ada satu hal yang sering luput dari perhatian.`,
    `Kita mulai dari konteksnya. Ini bagian penting yang perlu dipahami sebelum semuanya masuk akal.`,
    `Tapi ternyata ada masalah yang membuat situasinya jauh lebih menarik.`,
    `Yang mengejutkan, detail kecil ini bisa mengubah cara kita melihat seluruh cerita.`,
    `Di sinilah semuanya mencapai titik paling penting. Perhatikan hubungan antara setiap petunjuk.`,
    `Sekarang kamu sudah tahu gambaran besarnya. Menurutmu, bagian mana yang paling menarik? Tulis di komentar dan ikuti akun ini untuk cerita berikutnya.`
  ];
  return Array.from({ length: count }, (_, i) => {
    const d = duration / count;
    const n = i % lines.length;
    return {
      id: `local_scene_${i + 1}`, title: titles[n] || `Adegan ${i + 1}`, duration: d,
      bgGradient: [['#101827', '#263653'], ['#1d1740', '#39204d'], ['#102b35', '#164e63']][i % 3] as [string, string],
      cameraZoom: [1, 1.1], narration: lines[n],
      visualDescription: `Animasi 2D dinamis untuk topik ${prompt}; komposisi berubah dan fokus visual jelas.`,
      soundCues: ['whoosh', 'pop'],
      actors: [{
        id: `hero_${i}`, name: 'Karakter utama', role: 'character', shapeType: i % 2 ? 'hero' : 'robot',
        primaryColor: '#38bdf8', secondaryColor: '#f59e0b', talking: true,
        keyframes: [
          { time: 0, x: width * 0.22, y: height * 0.56, scale: 0.9, rotation: -5, opacity: 0 },
          { time: d * 0.18, x: width * 0.5, y: height * 0.54, scale: 1.08, rotation: 0, opacity: 1 },
          { time: d, x: width * 0.56, y: height * 0.52, scale: 1.12, rotation: 3, opacity: 1 }
        ]
      }, {
        id: `caption_${i}`, name: 'Teks adegan', role: 'text', shapeType: 'caption',
        primaryColor: '#ffffff', secondaryColor: '#4f46e5', label: titles[n] || `ADEGAN ${i + 1}`,
        keyframes: [
          { time: 0.2, x: width * 0.5, y: height * 0.18, scale: 0.8, rotation: 0, opacity: 0 },
          { time: d * 0.25, x: width * 0.5, y: height * 0.18, scale: 1, rotation: 0, opacity: 1 },
          { time: d, x: width * 0.5, y: height * 0.18, scale: 1, rotation: 0, opacity: 1 }
        ]
      }]
    };
  });
}

export async function generateOnlineAnimationPackage(params: {
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  apiKey?: string;
  model?: string;
  geminiApiKey?: string;
  duration: number;
  sourceScript?: string;
  onProgress: (step: string, pct: number) => void;
}): Promise<{ project: AnimationProject; assets: CachedAsset[] }> {
  const promptText = safeText(params.prompt);
  const aspectRatio = params.aspectRatio;
  const apiKeyText = safeText(params.apiKey);
  const modelText = safeText(params.model) || DEFAULT_MODEL;
  const geminiApiKey = safeText(params.geminiApiKey);
  const duration = params.duration;
  const sourceScriptText = safeText(params.sourceScript);
  const onProgress = params.onProgress;
  if (!navigator.onLine) throw new Error('Internet diperlukan untuk menghubungi OpenRouter dan menyusun storyboard.');
  if (!promptText) throw new Error('Masukkan ide cerita terlebih dahulu.');
  if (!Number.isFinite(duration) || duration < 5 || duration > 300) throw new Error('Durasi harus antara 5 sampai 300 detik.');
  const portrait = aspectRatio === '9:16';
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const projectId = `proj_${Date.now()}`;
  let scenes: AnimationScene[];
  let title = promptText;

  if (apiKeyText || geminiApiKey) {
    const systemBrief = `Anda adalah sutradara film animasi 2D profesional, storyboard artist, character designer, dan penulis naskah retensi video pendek. Buat video animasi 2D yang terasa seperti kartun editorial berkualitas, bukan slide presentasi berisi kotak dan teks. Durasi total tepat ${duration} detik, rasio ${aspectRatio}, kanvas ${width}x${height}. Jawab HANYA JSON valid tanpa markdown dengan struktur {"title":"...","scenes":[...]}. Buat ${Math.max(4, Math.ceil(duration / 10))} sampai ${Math.min(12, Math.ceil(duration / 7))} adegan dengan tempo visual bervariasi. Setiap scene wajib punya id,title,duration,narration,visualDescription,soundCues,bgGradient [hex,hex],cameraZoom [angka,angka],actors. narration bahasa Indonesia natural, enak diucapkan, kalimat pendek, tidak mengulang ide, dan berkesinambungan. Struktur cerita: hook visual + verbal dalam 0-3 detik, curiosity gap, konteks ringkas, konflik/pertanyaan, eskalasi, fakta/kejutan, payoff memuaskan, CTA penutup yang kreatif dan spesifik topik untuk follow serta komentar. Jangan mengarang fakta; jika topik faktual, gunakan hanya fakta yang diberikan pengguna atau fakta umum yang sangat mapan dan beri bahasa hati-hati untuk hal yang tidak pasti. visualDescription harus menjelaskan blocking, aksi karakter, ekspresi, arah pandang, properti, komposisi foreground/background, gerak kamera dan transisi; jangan hanya menyebut suasana. Variasikan framing close-up, medium, wide, sudut rendah/tinggi, dan arah gerak antarscene. actors wajib tepat 2 elemen visual berbeda per scene: satu karakter utama yang konsisten identitas/warna/desainnya di semua scene dan minimal satu properti atau karakter pendukung yang spesifik terhadap topik; elemen teks opsional hanya bila membantu. Hindari posisi semua aktor selalu di tengah; susun kiri/kanan/depan/belakang dengan kedalaman dan skala berbeda. Karakter utama harus role:"character",shapeType:"hero" untuk figur kartun manusia ekspresif atau "robot" hanya bila topiknya memang robot. Gunakan role:"prop" untuk benda spesifik yang berinteraksi dengan karakter dan role:"text" hanya untuk judul singkat 2-6 kata, bukan subtitle narasi panjang. Setiap karakter bergerak nyata dengan tepat 3 keyframes yang berbeda: anticipation, aksi utama, dan settle/follow-through; jangan hanya zoom pelan. Berikan expression berbeda dan sesuai konteks untuk karakter di tiap adegan: happy, sad, surprised, angry, thinking, atau neutral. Ekspresi wajah harus berubah antaradegan mengikuti alur cerita. Actor: {id,name,role:"character"|"prop"|"text",shapeType:"robot"|"hero"|"orb"|"badge"|"caption",primaryColor,secondaryColor,label,talking,expression:"neutral"|"happy"|"sad"|"surprised"|"angry"|"thinking",keyframes:[{time,x,y,scale,rotation,opacity}]}. Keyframe time relatif awal scene dalam detik; x/y sesuai kanvas; warna #RRGGBB. Jaga konsistensi nama, kostum, warna dan proporsi karakter di seluruh scene. Pastikan tiap scene punya siluet dan komposisi yang berbeda. Total durasi semua scene harus tepat ${duration} detik.`;
    const userInput = `${systemBrief}\n\nTOPIK / BRIEF PENGGUNA:\n${promptText}${sourceScriptText ? `\n\nNASKAH SUMBER:\n${sourceScriptText}` : ''}`;
    let rawText = '';
    let primaryError = '';
    if (apiKeyText) {
      try {
        onProgress('Mencoba AI utama: OpenRouter...', 18);
        rawText = await requestOpenRouter(apiKeyText, modelText, userInput);
        // Validate before accepting provider output; invalid JSON also triggers fallback.
        const primaryParsed = safeJson(rawText);
        normalizeScenes(primaryParsed?.scenes, duration, width, height);
      } catch (error) {
        primaryError = error instanceof Error ? error.message : String(error);
        // Clear even a non-empty but invalid response so the Gemini fallback is actually attempted.
        rawText = '';
        if (!geminiApiKey) throw new Error(`OpenRouter gagal: ${primaryError}. Tambahkan Gemini API key agar cadangan otomatis dapat digunakan.`);
      }
    }
    if (!rawText && geminiApiKey) {
      try {
        onProgress('OpenRouter gagal. Beralih otomatis ke Gemini cadangan...', 38);
        rawText = await requestGemini(geminiApiKey, userInput);
        const backupParsed = safeJson(rawText);
        normalizeScenes(backupParsed?.scenes, duration, width, height);
      } catch (error) {
        const fallbackError = error instanceof Error ? error.message : String(error);
        throw new Error(`Kedua AI gagal. OpenRouter: ${primaryError || 'tidak digunakan'}. Gemini: ${fallbackError}`);
      }
    }
    onProgress('Memvalidasi storyboard, naskah, dan keyframe...', 68);
    const parsed = safeJson(rawText);
    title = safeText(parsed?.title) || title;
    scenes = normalizeScenes(parsed?.scenes, duration, width, height);
    const lastScene = scenes[scenes.length - 1];
    const hasFollow = /follow|ikuti|ikuti akun|ikuti kanal/i.test(lastScene.narration);
    const hasComment = /komentar|komen|tulis|ceritakan|pendapat/i.test(lastScene.narration);
    if (!hasFollow || !hasComment) lastScene.narration = `${safeText(lastScene.narration)}\n\nCeritakan pendapatmu di komentar dan ikuti akun ini untuk cerita berikutnya.`.trim();
  } else {
    onProgress('Mode lokal aktif — ini bukan hasil generasi AI.', 30);
    await new Promise((resolve) => setTimeout(resolve, 250));
    scenes = makeLocalFallback(promptText, duration, width, height);
  }

  const fullScript = scenes.map((scene) => scene.narration).filter(Boolean).join('\n\n');
  if (!safeText(fullScript)) throw new Error('Storyboard tidak menghasilkan naskah narasi.');
  onProgress('Menyiapkan naskah dan aset proyek...', 78);
  const assets: CachedAsset[] = [];
  const characterAssets = new Map<string, string>();
  const characterJobs: Array<{ url: string; key: string }> = [];
  for (const scene of scenes) {
    for (const actor of scene.actors) {
      const frames = Array.isArray(actor.assetFrames) && actor.assetFrames.length
        ? actor.assetFrames : (actor.assetUrl ? [actor.assetUrl] : []);
      if (!frames.length) continue;
      actor.assetFrameKeys = frames.map(url => {
        let key = characterAssets.get(url);
        if (!key) {
          key = projectId + '_character_' + (characterAssets.size + 1);
          characterAssets.set(url, key);
          characterJobs.push({ url, key });
        }
        return key;
      });
      actor.assetKey = actor.assetFrameKeys[0];
    }
  }
  if (characterJobs.length) {
    onProgress('Menyiapkan paket pose karakter...', 82);
    const imageAssets = await Promise.all(characterJobs.map(async job => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(job.url, { signal: controller.signal, mode: 'cors' });
        if (!response.ok) return null;
        const blob = await response.blob();
        if (!blob.type.startsWith('image/') || blob.size < 100) return null;
        return { key: job.key, projectId, type: 'image' as const, mimeType: blob.type || 'image/png', blob, createdAt: Date.now() };
      } catch {
        return null;
      } finally {
        window.clearTimeout(timeout);
      }
    }));
    assets.push(...imageAssets.filter((asset): asset is NonNullable<typeof asset> => asset !== null));
  }
  const audioTracks: AudioTrack[] = [];
  let sceneStart = 0;
  scenes.forEach((scene, index) => {
    const cue = scene.soundCues?.[0] || 'pop';
    const key = `${projectId}_sfx_${index}`;
    const blob = createSfxWav(cue);
    assets.push({ key, projectId, type: 'audio', mimeType: 'audio/wav', blob, createdAt: Date.now() });
    audioTracks.push({ id: key, label: `${cue} — ${scene.title}`, kind: 'sfx', assetKey: key, startAt: sceneStart + Math.min(0.25, scene.duration * 0.1), volume: 0.38, duration: 0.42 });
    sceneStart += scene.duration;
  });
  onProgress('Menyimpan proyek dan naskah...', 95);
  const project: AnimationProject = {
    id: projectId, title, aspectRatio, fps: 30, createdAt: Date.now(), assetsReadyOffline: true,
    scenes, targetDuration: duration, script: fullScript, audioTracks
  };
  return { project, assets };
}
