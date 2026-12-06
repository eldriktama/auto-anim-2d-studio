import { AnimationProject, AnimationScene, KeyframeProp, SceneActor } from '../types/animation';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function interpolateKeyframes(keyframes: KeyframeProp[], localTime: number): KeyframeProp {
  if (keyframes.length === 0) {
    return { time: 0, x: 540, y: 540, scale: 1, rotation: 0, opacity: 1 };
  }
  const ordered = [...keyframes].sort((a, b) => a.time - b.time);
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

  // Efek melayang halus (idle breathing)
  const bob = Math.sin(globalTime * 4.5) * 6;

  if (actor.shapeType === 'orb') {
    const grad = ctx.createRadialGradient(0, 0, 10, 0, 0, 180);
    grad.addColorStop(0, actor.primaryColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 180, 0, Math.PI * 2);
    ctx.fill();
  } else if (actor.shapeType === 'robot' || actor.shapeType === 'hero') {
    ctx.translate(0, bob);

    // Bayangan lantai
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 165 - bob, 95, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Badan karakter vektor berlapis
    ctx.fillStyle = actor.primaryColor;
    ctx.beginPath();
    ctx.roundRect(-85, -30, 170, 165, 42);
    ctx.fill();

    // Aksen dada
    ctx.fillStyle = actor.secondaryColor;
    ctx.beginPath();
    ctx.roundRect(-45, 10, 90, 65, 18);
    ctx.fill();

    // Kepala
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.roundRect(-95, -175, 190, 135, 48);
    ctx.fill();

    // Visor / Wajah
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-75, -152, 150, 88, 30);
    ctx.fill();

    // Mata ekspresif (berkedip otomatis tiap ~3 detik)
    const isBlinking = Math.sin(globalTime * 2.1) > 0.97;
    const eyeHeight = isBlinking ? 3 : 22;
    ctx.fillStyle = actor.primaryColor;
    ctx.beginPath();
    ctx.ellipse(-34, -116, 16, eyeHeight, 0, 0, Math.PI * 2);
    ctx.ellipse(34, -116, 16, eyeHeight, 0, 0, Math.PI * 2);
    ctx.fill();

    // Mulut Lip-Sync otomatis
    const mouthOpen = actor.talking
      ? 4 + Math.abs(Math.sin(globalTime * 16)) * 14
      : 4;
    ctx.fillStyle = actor.secondaryColor;
    ctx.beginPath();
    ctx.roundRect(-24, -88, 48, mouthOpen, 8);
    ctx.fill();

    // Antena / Mahkota
    ctx.strokeStyle = actor.secondaryColor;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, -175);
    ctx.lineTo(0, -215);
    ctx.stroke();

    ctx.fillStyle = actor.primaryColor;
    ctx.beginPath();
    ctx.arc(0, -222, 14, 0, Math.PI * 2);
    ctx.fill();
  } else if (actor.shapeType === 'badge' || actor.shapeType === 'caption') {
    const text = actor.label || actor.name;
    ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
    const metrics = ctx.measureText(text);
    const padX = 44;
    const boxW = Math.max(260, metrics.width + padX * 2);
    const boxH = 84;

    ctx.fillStyle = actor.secondaryColor;
    ctx.beginPath();
    ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 24);
    ctx.fill();

    ctx.strokeStyle = actor.primaryColor;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 2);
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

  // 1. Background Gradient
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, activeScene.bgGradient[0]);
  bgGrad.addColorStop(1, activeScene.bgGradient[1]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Grid studio halus di latar belakang
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 2;
  const gridStep = 120;
  for (let x = 0; x < width; x += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // 2. Transformasi Kamera Otomatis (Zoom & Pan Sinematik)
  const camZoom = lerp(activeScene.cameraZoom[0], activeScene.cameraZoom[1], sceneProgress);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(camZoom, camZoom);
  ctx.translate(-width / 2, -height / 2);

  // 3. Gambar seluruh aktor dalam adegan
  for (const actor of activeScene.actors) {
    const state = interpolateKeyframes(actor.keyframes, localTime);
    drawActor(ctx, actor, state, globalTime);
  }

  ctx.restore();

  // 4. Subtitle multi-line agar kalimat panjang tidak terpotong di layar.
  if (activeScene.narration) {
    ctx.save();
    const maxW = width * 0.86;
    const textW = maxW - 48;
    let fontSize = 32;
    let lines: string[] = [];
    const wrap = (size: number) => {
      ctx.font = `700 ${size}px system-ui, -apple-system, sans-serif`;
      const output: string[] = [];
      let line = '';
      for (const word of activeScene.narration.split(/\s+/)) {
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
    ctx.beginPath();
    ctx.roundRect((width - maxW) / 2, boxY, maxW, boxH, 18);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, index) => ctx.fillText(line, width / 2, boxY + 14 + lineHeight * (index + 0.5), textW));
    ctx.restore();
  }
}

export function getTotalDuration(project: AnimationProject): number {
  return project.scenes.reduce((acc, s) => acc + s.duration, 0);
}
