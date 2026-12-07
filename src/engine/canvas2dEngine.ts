import { AnimationProject, AnimationScene, KeyframeProp, SceneActor } from '../types/animation';
import { getAssetBlob } from '../store/offlineDb';

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const characterImageCache = new Map<string, HTMLImageElement | null>();

export async function preloadProjectAssets(project: AnimationProject): Promise<void> {
  const actors = (project.scenes || []).flatMap(scene => scene.actors || []).filter(actor => actor && (actor.assetKey || actor.assetUrl || actor.assetFrameKeys?.length));
  const entries = Array.from(new Map(actors.flatMap(actor => {
    const urls = actor.assetFrames || (actor.assetUrl ? [actor.assetUrl] : []);
    const keys = actor.assetFrameKeys || (actor.assetKey ? [actor.assetKey] : urls);
    return urls.map((url, index) => [keys[index] || url, { ...actor, assetUrl: url, assetKey: keys[index] || url }] as const);
  })).entries());
  await Promise.all(entries.map(async ([cacheKey, actor]) => {
    if (!cacheKey || characterImageCache.has(cacheKey)) return;
    let sourceUrl = actor.assetUrl || '';
    try {
      if (actor.assetKey) {
        const blob = await getAssetBlob(actor.assetKey);
        if (blob && blob.size > 0) sourceUrl = URL.createObjectURL(blob);
      }
    } catch { /* Fall back to the pinned public asset URL. */ }
    if (!sourceUrl) { characterImageCache.set(cacheKey, null); return; }
    await new Promise<void>(resolve => {
      const image = new Image();
      const timeout = window.setTimeout(() => { characterImageCache.set(cacheKey, null); if (sourceUrl.startsWith('blob:')) URL.revokeObjectURL(sourceUrl); resolve(); }, 5000);
      image.crossOrigin = 'anonymous';
      image.onload = () => { window.clearTimeout(timeout); characterImageCache.set(cacheKey, image); if (sourceUrl.startsWith('blob:')) URL.revokeObjectURL(sourceUrl); resolve(); };
      image.onerror = () => { window.clearTimeout(timeout); characterImageCache.set(cacheKey, null); if (sourceUrl.startsWith('blob:')) URL.revokeObjectURL(sourceUrl); resolve(); };
      image.src = sourceUrl;
    });
  }));
}

function roundedRectPath(ctx: Canvas2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  const nativeRoundRect = (ctx as any).roundRect;
  if (typeof nativeRoundRect === 'function') {
    nativeRoundRect.call(ctx, x, y, width, height, r);
    return;
  }
  // Fallback for older Android WebViews without CanvasRenderingContext2D.roundRect.
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function interpolateKeyframes(keyframes: KeyframeProp[], localTime: number): KeyframeProp {
  const validFrames = Array.isArray(keyframes) ? keyframes.filter((frame: any) =>
    frame && Number.isFinite(Number(frame.time)) && Number.isFinite(Number(frame.x)) &&
    Number.isFinite(Number(frame.y)) && Number.isFinite(Number(frame.scale))
  ) : [];
  if (validFrames.length === 0) {
    return { time: 0, x: 540, y: 960, scale: 1, rotation: 0, opacity: 1 };
  }
  const ordered = validFrames.map((frame: any) => ({
    ...frame,
    time: Number(frame.time),
    x: Number(frame.x),
    y: Number(frame.y),
    scale: Number(frame.scale),
    rotation: Number.isFinite(Number(frame.rotation)) ? Number(frame.rotation) : 0,
    opacity: Number.isFinite(Number(frame.opacity)) ? Math.max(0, Math.min(1, Number(frame.opacity))) : 1
  })).sort((a, b) => a.time - b.time);
  if (localTime <= ordered[0].time) return ordered[0];
  if (localTime >= ordered[ordered.length - 1].time) return ordered[ordered.length - 1];

  for (let i = 0; i < ordered.length - 1; i++) {
    const k1 = ordered[i];
    const k2 = ordered[i + 1];
    if (localTime >= k1.time && localTime <= k2.time) {
      const span = Math.max(0.0001, k2.time - k1.time);
      const rawT = (localTime - k1.time) / span;
      const t = easeInOutCubic(rawT);
      return {
        time: localTime,
        x: lerp(k1.x, k2.x, t),
        y: lerp(k1.y, k2.y, t),
        scale: lerp(k1.scale, k2.scale, t),
        rotation: lerp(k1.rotation, k2.rotation, t),
        opacity: lerp(k1.opacity, k2.opacity, t)
      };
    }
  }
  return ordered[ordered.length - 1];
}

function drawActor(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  actor: SceneActor,
  state: KeyframeProp,
  globalTime: number
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, state.opacity));
  ctx.translate(state.x, state.y);
  ctx.rotate((state.rotation * Math.PI) / 180);
  ctx.scale(state.scale, state.scale);
  const bob = Math.sin(globalTime * 4.2 + state.x * 0.01) * 5;
  const primary = typeof actor.primaryColor === 'string' && /^#[0-9a-f]{6}$/i.test(actor.primaryColor) ? actor.primaryColor : '#38bdf8';
  const secondary = typeof actor.secondaryColor === 'string' && /^#[0-9a-f]{6}$/i.test(actor.secondaryColor) ? actor.secondaryColor : '#f59e0b';

  const frameKeys = actor.assetFrameKeys?.length ? actor.assetFrameKeys : (actor.assetKey || actor.assetUrl ? [actor.assetKey || actor.assetUrl as string] : []);
  const frameIndex = frameKeys.length > 1 ? Math.floor(globalTime * Math.max(1, Number(actor.assetFps) || 10)) % frameKeys.length : 0;
  const assetCacheKey = frameKeys[frameIndex];
  const characterImage = actor.role === 'character' && assetCacheKey ? characterImageCache.get(assetCacheKey) : null;
  if (characterImage && characterImage.complete && characterImage.naturalWidth > 0) {
    const targetHeight = 440;
    const targetWidth = targetHeight * characterImage.naturalWidth / Math.max(1, characterImage.naturalHeight);
    ctx.shadowColor = 'rgba(0,0,0,.28)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 12;
    ctx.drawImage(characterImage, -targetWidth / 2, -targetHeight / 2, targetWidth, targetHeight);
    ctx.restore();
    return;
  }

  if (actor.role === 'text' || actor.shapeType === 'caption' || actor.shapeType === 'badge') {
    const text = String(actor.label || actor.name || '');
    ctx.font = '800 42px system-ui, -apple-system, sans-serif';
    const metrics = ctx.measureText(text);
    const boxW = Math.min(820, Math.max(250, metrics.width + 76));
    const boxH = 96;
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = actor.shapeType === 'badge' ? secondary : 'rgba(9,15,30,.88)';
    roundedRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 28); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = primary; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 2, boxW - 48);
  } else if (actor.shapeType === 'orb') {
    const pulse = 1 + Math.sin(globalTime * 2.4) * 0.06;
    const grad = ctx.createRadialGradient(-28, -35, 8, 0, 0, 190 * pulse);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.18, primary);
    grad.addColorStop(0.68, secondary); grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(0, 0, 190 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(0, 0, 220, 76, -0.35, 0, Math.PI * 2); ctx.stroke();
  } else if (actor.role === 'prop') {
    ctx.translate(0, bob);
    const meaning = `${actor.name || ''} ${actor.label || ''}`.toLowerCase();
    const propGlyph = /otak|brain|pikiran|mental/.test(meaning) ? '🧠'
      : /hp|ponsel|phone|smartphone|telepon/.test(meaning) ? '📱'
      : /uang|money|cash|kaya|dompet|coin/.test(meaning) ? '💰'
      : /hati|heart|cinta|love|emosi/.test(meaning) ? '❤️'
      : /buku|book|belajar|sekolah/.test(meaning) ? '📚'
      : /waktu|jam|clock|timer/.test(meaning) ? '⏰'
      : /rumah|house|home|gedung/.test(meaning) ? '🏠'
      : /orang|manusia|people|teman|keluarga/.test(meaning) ? '👥'
      : /ide|lampu|light|inspirasi/.test(meaning) ? '💡'
      : /api|fire|panas|terbakar/.test(meaning) ? '🔥'
      : /bahaya|warning|risiko|risk/.test(meaning) ? '⚠️'
      : /piala|trophy|menang|juara|award/.test(meaning) ? '🏆'
      : /makanan|food|makan|buah/.test(meaning) ? '🍎'
      : /kunci|key|rahasia|secret/.test(meaning) ? '🔑'
      : /pesawat|plane|terbang|travel/.test(meaning) ? '✈️' : '✦';
    const propGrad = ctx.createRadialGradient(-24, -28, 8, 0, 0, 118);
    propGrad.addColorStop(0, '#ffffff'); propGrad.addColorStop(0.28, primary); propGrad.addColorStop(1, secondary);
    ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 14;
    ctx.fillStyle = propGrad; ctx.beginPath(); ctx.arc(0, 0, 104, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 6; ctx.stroke();
    ctx.font = '112px "Apple Color Emoji", "Noto Color Emoji", system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(propGlyph, 0, 6);
    if (actor.label) { ctx.fillStyle = '#fff'; ctx.font = '700 24px system-ui'; ctx.textAlign = 'center'; ctx.fillText(String(actor.label).slice(0, 32), 0, 142, 240); }
  } else if (actor.shapeType === 'robot') {
    ctx.translate(0, bob);
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(0, 174, 100, 22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = secondary; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-62, 82); ctx.lineTo(-82, 145); ctx.moveTo(62, 82); ctx.lineTo(82, 145); ctx.stroke();
    ctx.fillStyle = primary; roundedRectPath(ctx, -88, -35, 176, 145, 38); ctx.fill();
    ctx.fillStyle = secondary; roundedRectPath(ctx, -48, 2, 96, 58, 16); ctx.fill();
    ctx.strokeStyle = primary; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(-84, -8); ctx.lineTo(-124, 44); ctx.moveTo(84, -8); ctx.lineTo(124, 44); ctx.stroke();
    ctx.fillStyle = '#e2e8f0'; roundedRectPath(ctx, -96, -180, 192, 142, 48); ctx.fill();
    ctx.fillStyle = '#0f172a'; roundedRectPath(ctx, -76, -157, 152, 92, 30); ctx.fill();
    const blink = Math.sin(globalTime * 2.1) > .97;
    ctx.fillStyle = '#fff'; ctx.beginPath();
    ctx.ellipse(-34, -116, 15, blink ? 3 : 21, 0, 0, Math.PI * 2);
    ctx.ellipse(34, -116, 15, blink ? 3 : 21, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = secondary; roundedRectPath(ctx, -24, -86, 48, actor.talking ? 5 + Math.abs(Math.sin(globalTime * 15)) * 20 : 5, 8); ctx.fill();
    ctx.strokeStyle = secondary; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(0, -180); ctx.lineTo(0, -218); ctx.stroke();
    ctx.fillStyle = primary; ctx.beginPath(); ctx.arc(0, -226, 14, 0, Math.PI * 2); ctx.fill();
  } else {
    // A readable, expressive mascot rather than the previous generic robot-shaped block.
    ctx.translate(0, bob);
    const walk = Math.sin(globalTime * 7 + state.x * .02) * 13;
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(0, 178, 92, 20, 0, 0, Math.PI * 2); ctx.fill();
    // Legs and shoes
    ctx.strokeStyle = '#263247'; ctx.lineWidth = 28; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-35, 90); ctx.lineTo(-43 + walk, 151); ctx.moveTo(35, 90); ctx.lineTo(43 - walk, 151); ctx.stroke();
    ctx.strokeStyle = secondary; ctx.lineWidth = 18;
    ctx.beginPath(); ctx.moveTo(-43 + walk, 151); ctx.lineTo(-73 + walk, 158); ctx.moveTo(43 - walk, 151); ctx.lineTo(73 - walk, 158); ctx.stroke();
    // Expressive arms with a readable gesture cycle, not a static mannequin pose.
    const gesture = Math.sin(globalTime * 3.1 + state.x * .008) * 22;
    ctx.strokeStyle = primary; ctx.lineWidth = 27;
    ctx.beginPath();
    ctx.moveTo(-68, -8); ctx.quadraticCurveTo(-102, 6 + gesture * .25, -112, 40 + walk * .45 - gesture * .35);
    ctx.moveTo(68, -8); ctx.quadraticCurveTo(102, 6 - gesture * .25, 112, 40 - walk * .45 + gesture * .35);
    ctx.stroke();
    ctx.fillStyle = '#f4c7a1';
    ctx.beginPath(); ctx.arc(-112, 40 + walk * .45 - gesture * .35, 15, 0, Math.PI * 2);
    ctx.arc(112, 40 - walk * .45 + gesture * .35, 15, 0, Math.PI * 2); ctx.fill();
    // Torso / jacket
    ctx.fillStyle = primary; roundedRectPath(ctx, -72, -34, 144, 142, 34); ctx.fill();
    ctx.fillStyle = secondary; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(27, 5); ctx.lineTo(0, 72); ctx.lineTo(-27, 5); ctx.closePath(); ctx.fill();
    // Neck and head
    ctx.fillStyle = '#f4c7a1'; roundedRectPath(ctx, -25, -68, 50, 48, 15); ctx.fill();
    ctx.fillStyle = '#f4c7a1'; ctx.beginPath(); ctx.ellipse(0, -126, 82, 91, 0, 0, Math.PI * 2); ctx.fill();
    // Hair silhouette
    ctx.fillStyle = '#263247'; ctx.beginPath(); ctx.moveTo(-82, -130); ctx.quadraticCurveTo(-95, -235, -8, -222); ctx.quadraticCurveTo(75, -240, 84, -145); ctx.quadraticCurveTo(45, -181, 5, -174); ctx.quadraticCurveTo(-35, -158, -82, -130); ctx.fill();
    // Eyes, brows, smile
    const blink = Math.sin(globalTime * 2.0 + state.y * .01) > .985;
    ctx.strokeStyle = '#263247'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-43, -151); ctx.lineTo(-20, -155); ctx.moveTo(20, -155); ctx.lineTo(43, -151); ctx.stroke();
    ctx.fillStyle = '#263247'; ctx.beginPath();
    ctx.ellipse(-30, -128, 7, blink ? 1 : 11, 0, 0, Math.PI * 2);
    ctx.ellipse(30, -128, 7, blink ? 1 : 11, 0, 0, Math.PI * 2); ctx.fill();
    const expression = actor.expression || 'neutral';
    ctx.strokeStyle = '#a84b45'; ctx.lineWidth = 6; ctx.beginPath();
    if (expression === 'sad') ctx.arc(0, -91, 18, Math.PI + .2, Math.PI * 2 - .2);
    else if (expression === 'angry') { ctx.moveTo(-15, -94); ctx.lineTo(15, -94); }
    else if (expression === 'surprised') ctx.ellipse(0, -99, 10, 15, 0, 0, Math.PI * 2);
    else if (expression === 'thinking') { ctx.moveTo(-12, -96); ctx.quadraticCurveTo(0, -88, 15, -99); }
    else ctx.arc(0, -112, 19, .15, Math.PI - .15);
    ctx.stroke();
    if (actor.talking) { ctx.fillStyle = '#7f1d1d'; ctx.beginPath(); ctx.ellipse(0, -99, 11, 4 + Math.abs(Math.sin(globalTime * 15)) * 8, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.restore();
}

export function renderFrameAtTime(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  project: AnimationProject,
  globalTime: number,
  width: number,
  height: number
): void {
  // Cari adegan aktif berdasarkan globalTime
  let elapsed = 0;
  if (!project.scenes.length) {
    ctx.clearRect(0, 0, width, height);
    return;
  }
  let activeScene: AnimationScene = project.scenes[project.scenes.length - 1];
  let localTime = activeScene.duration;

  for (const scene of project.scenes) {
    if (globalTime >= elapsed && globalTime <= elapsed + scene.duration) {
      activeScene = scene;
      localTime = globalTime - elapsed;
      break;
    }
    elapsed += scene.duration;
  }

  const sceneProgress = Math.min(1, Math.max(0, localTime / Math.max(0.01, activeScene.duration)));

  // 1. Background Gradient — guard older or partially saved projects.
  const sceneColors = Array.isArray(activeScene.bgGradient) && activeScene.bgGradient.length >= 2
    ? activeScene.bgGradient : ['#101827', '#263653'];
  const safeColorA = typeof sceneColors[0] === 'string' && /^#[0-9a-f]{6}$/i.test(sceneColors[0]) ? sceneColors[0] : '#101827';
  const safeColorB = typeof sceneColors[1] === 'string' && /^#[0-9a-f]{6}$/i.test(sceneColors[1]) ? sceneColors[1] : '#263653';
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, safeColorA);
  bgGrad.addColorStop(1, safeColorB);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Atmospheric lighting and layered motion-design shapes give every scene depth.
  const glow = ctx.createRadialGradient(width * 0.72, height * 0.22, 10, width * 0.72, height * 0.22, width * 0.72);
  glow.addColorStop(0, 'rgba(255,255,255,.13)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, width, height);
  const sceneId = typeof activeScene.id === 'string' ? activeScene.id : 'scene';
  const seed = sceneId.split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  ctx.save();
  ctx.globalAlpha = 0.12;
  for (let i = 0; i < 7; i++) {
    const x = ((seed * (i + 3) * 37) % width) + Math.sin(globalTime * (0.35 + i * .04) + i) * 24;
    const y = ((seed * (i + 5) * 19) % height);
    const radius = 34 + (i % 3) * 28;
    ctx.fillStyle = i % 2 ? '#ffffff' : safeColorB;
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // Restrained perspective grid, stronger near the lower stage.
  const gridFade = ctx.createLinearGradient(0, height * .35, 0, height);
  gridFade.addColorStop(0, 'rgba(255,255,255,0)');
  gridFade.addColorStop(1, 'rgba(255,255,255,.09)');
  ctx.strokeStyle = gridFade;
  ctx.lineWidth = 2;
  const gridStep = Math.max(80, Math.round(width / 9));
  for (let x = 0; x <= width; x += gridStep) {
    ctx.beginPath(); ctx.moveTo(x, height * .35); ctx.lineTo(x, height); ctx.stroke();
  }
  for (let y = height * .4; y < height; y += gridStep) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
  }

  // 2. Transformasi Kamera Otomatis (Zoom & Pan Sinematik)
  const zoomValues = Array.isArray(activeScene.cameraZoom) ? activeScene.cameraZoom : [1, 1.08];
  const zoomStart = Number.isFinite(Number(zoomValues[0])) ? Number(zoomValues[0]) : 1;
  const zoomEnd = Number.isFinite(Number(zoomValues[1])) ? Number(zoomValues[1]) : 1.08;
  const camZoom = Math.max(0.82, Math.min(1.28, lerp(zoomStart, zoomEnd, sceneProgress)));
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(camZoom, camZoom);
  ctx.translate(-width / 2, -height / 2);

  // 3. Gambar seluruh aktor dalam adegan
  const sceneActors = Array.isArray(activeScene.actors) ? activeScene.actors : [];
  for (const actor of sceneActors) {
    if (!actor || typeof actor !== 'object') continue;
    const state = interpolateKeyframes(Array.isArray(actor.keyframes) ? actor.keyframes : [], localTime);
    drawActor(ctx, actor, state, globalTime);
  }

  ctx.restore();

  // Soft scene entrance/exit to avoid abrupt hard cuts.
  const transition = Math.min(1, sceneProgress / 0.22, (1 - sceneProgress) / 0.16);
  if (transition < 1) {
    ctx.save(); ctx.globalAlpha = Math.max(0, transition);
    ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, width, height); ctx.restore();
  }

  // 4. Subtitle multi-line agar kalimat panjang tidak terpotong di layar.
  const narration = typeof activeScene.narration === 'string' ? activeScene.narration.trim() : '';
  if (narration) {
    ctx.save();
    const maxW = width * 0.86;
    const textW = maxW - 48;
    let fontSize = 32;
    let lines: string[] = [];
    const wrap = (size: number) => {
      ctx.font = `700 ${size}px system-ui, -apple-system, sans-serif`;
      const output: string[] = [];
      let line = '';
      for (const word of narration.split(/\s+/)) {
        const candidate = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(candidate).width > textW) { output.push(line); line = word; }
        else line = candidate;
      }
      if (line) output.push(line);
      return output;
    };
    lines = wrap(fontSize);
    while (lines.length > 5 && fontSize > 18) { fontSize -= 2; lines = wrap(fontSize); }
    const lineHeight = fontSize * 1.28;
    const boxH = lines.length * lineHeight + 28;
    const boxY = height - 72 - boxH;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    roundedRectPath(ctx, (width - maxW) / 2, boxY, maxW, boxH, 18);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, index) => ctx.fillText(line, width / 2, boxY + 14 + lineHeight * (index + 0.5), textW));
    ctx.restore();
  }
}

export function getTotalDuration(project: AnimationProject): number {
  if (!project || !Array.isArray(project.scenes)) return 0;
  return project.scenes.reduce((acc, scene) => {
    const duration = Number(scene?.duration);
    return acc + (Number.isFinite(duration) && duration > 0 ? duration : 0);
  }, 0);
}
