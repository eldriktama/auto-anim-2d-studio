import React, { useEffect, useRef, useState } from 'react';
import {
  Wifi, WifiOff, Sparkles, Play, Pause, Download, Film, CheckCircle2,
  Sliders, AlertTriangle, Copy, FileText, Music, Mic, Trash2, Volume2, Clock3
} from 'lucide-react';
import { AnimationProject, AudioTrack } from './types/animation';
import { generateOnlineAnimationPackage } from './api/onlineGenerator';
import { db, saveProjectWithAssets, verifyProjectOfflineReadiness } from './store/offlineDb';
import { getTotalDuration, preloadProjectAssets, renderFrameAtTime } from './engine/canvas2dEngine';
import { renderProjectOfflineToMp4 } from './renderer/offlineVideoRenderer';

const DEFAULT_MODEL = 'openrouter/free';
const safeText = (value: unknown) => value == null ? '' : String(value).trim();
const DURATION_PRESETS = [15, 30, 60, 90, 120];

export default function App() {
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [prompt, setPrompt] = useState('A short, engaging 2D animated explainer with a strong opening hook');
  const [aspectRatio, setAspectRatio] = useState<'9:16' | '16:9'>('9:16');
  const [durationPreset, setDurationPreset] = useState('60');
  const [customDuration, setCustomDuration] = useState('45');
  const duration = durationPreset === 'custom' ? Math.max(5, Math.min(300, Number(customDuration) || 45)) : Number(durationPreset);
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('autoanim_openrouter_api_key') || '');
  const [geminiApiKey, setGeminiApiKey] = useState(() => localStorage.getItem('autoanim_gemini_api_key') || '');
  const [model, setModel] = useState(() => localStorage.getItem('autoanim_openrouter_model') || DEFAULT_MODEL);
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [activeTab, setActiveTab] = useState<'brief' | 'storyboard' | 'script' | 'audio' | 'export'>('brief');
  const [isGeneratingOnline, setIsGeneratingOnline] = useState(false);
  const [onlineStatus, setOnlineStatus] = useState('');
  const [onlineProgress, setOnlineProgress] = useState(0);
  const [project, setProject] = useState<AnimationProject | null>(null);
  const [offlineVerified, setOfflineVerified] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const currentTimeRef = useRef(0);
  const [assetRevision, setAssetRevision] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isRenderingOffline, setIsRenderingOffline] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderStatus, setRenderStatus] = useState('');
  const [outputVideoUrl, setOutputVideoUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expandedScript, setExpandedScript] = useState(true);

  useEffect(() => {
    const online = () => setIsOnline(true);
    const offline = () => setIsOnline(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);

  useEffect(() => {
    db.projects.orderBy('createdAt').reverse().first().then(async saved => {
      if (saved) { setProject(saved); setOfflineVerified(await verifyProjectOfflineReadiness(saved)); setActiveTab('storyboard'); currentTimeRef.current = 0; setCurrentTime(0); }
    }).catch(() => setErrorMsg('Gagal membuka proyek tersimpan dari penyimpanan lokal.'));
  }, []);

  useEffect(() => {
    if (!project) return;
    let cancelled = false;
    preloadProjectAssets(project).then(() => { if (!cancelled) setAssetRevision(value => value + 1); });
    return () => { cancelled = true; };
  }, [project]);

  useEffect(() => {
    if (!project || !canvasRef.current || isPlaying) return;
    const ctx = canvasRef.current.getContext('2d');
    if (ctx) {
      const portrait = project.aspectRatio === '9:16';
      renderFrameAtTime(ctx, project, currentTime, portrait ? 540 : 960, portrait ? 960 : 540);
    }
  }, [project, currentTime, assetRevision, isPlaying]);

  useEffect(() => {
    if (!isPlaying || !project) return;
    const total = getTotalDuration(project);
    let last = performance.now();
    let lastCanvasFrame = 0;
    let lastUiUpdate = 0;
    let elapsed = currentTimeRef.current;
    let raf = 0;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const portrait = project.aspectRatio === '9:16';
    const tick = (now: number) => {
      const delta = Math.min(0.1, (now - last) / 1000);
      last = now;
      elapsed += delta;
      if (elapsed >= total) {
        currentTimeRef.current = 0;
        setCurrentTime(0);
        setIsPlaying(false);
        return;
      }
      // Draw directly to canvas at a capped 30 fps; do not rerender the entire React UI every frame.
      if (ctx && now - lastCanvasFrame >= 1000 / 30) {
        renderFrameAtTime(ctx, project, elapsed, portrait ? 540 : 960, portrait ? 960 : 540);
        lastCanvasFrame = now;
      }
      // The slider/time label only needs a lightweight 10 fps state refresh.
      if (now - lastUiUpdate >= 100) {
        currentTimeRef.current = elapsed;
        setCurrentTime(elapsed);
        lastUiUpdate = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, project]);

  // Preview audio tracks alongside the canvas. The final MP4 is mixed independently by the renderer.
  useEffect(() => {
    if (!isPlaying || !project?.audioTracks?.length) return;
    let cancelled = false;
    const players: HTMLAudioElement[] = [];
    const urls: string[] = [];
    (async () => {
      for (const track of project.audioTracks || []) {
        const item = await db.assets.get(track.assetKey);
        if (cancelled || !item?.blob) continue;
        const url = URL.createObjectURL(item.blob); urls.push(url);
        const audio = new Audio(url); players.push(audio);
        audio.volume = Math.max(0, Math.min(1, track.volume));
        const offset = Math.max(0, currentTime - track.startAt);
        if (offset > 0 && offset < (track.duration || 99999)) audio.currentTime = offset;
        if (currentTime < track.startAt) {
          const wait = window.setTimeout(() => { if (!cancelled) audio.play().catch(() => {}); }, (track.startAt - currentTime) * 1000);
          audio.addEventListener('ended', () => window.clearTimeout(wait), { once: true });
        } else if (!track.duration || offset < track.duration) audio.play().catch(() => {});
      }
    })();
    return () => { cancelled = true; players.forEach(p => { p.pause(); p.src = ''; }); urls.forEach(URL.revokeObjectURL); };
  }, [isPlaying, project]);

  useEffect(() => () => { if (outputVideoUrl) URL.revokeObjectURL(outputVideoUrl); }, [outputVideoUrl]);

  const totalDuration = project ? getTotalDuration(project) : 0;
  const fullScript = project?.scenes.map(s => s.narration).filter(Boolean).join('\n\n') || '';
  const audioTracks = project?.audioTracks || [];

  const persistProject = async (next: AnimationProject, assets: any[] = []) => {
    await saveProjectWithAssets(next, assets);
    setProject(next);
    setOfflineVerified(await verifyProjectOfflineReadiness(next));
  };

  const handleGenerate = async (sourceScript?: string) => {
    setErrorMsg(null); setNotice(null); setOutputVideoUrl(null); setIsPlaying(false);
    if (!isOnline) { setErrorMsg('Koneksi internet diperlukan untuk membuat storyboard AI. Sambungkan internet lalu coba lagi.'); return; }
    if (!safeText(apiKey) && !safeText(geminiApiKey)) { setErrorMsg('Masukkan minimal satu API key: OpenRouter utama atau Gemini cadangan.'); setShowApiConfig(true); return; }
    try {
      setIsGeneratingOnline(true); setOnlineProgress(4);
      localStorage.setItem('autoanim_openrouter_api_key', safeText(apiKey));
      localStorage.setItem('autoanim_openrouter_model', safeText(model) || DEFAULT_MODEL);
      localStorage.setItem('autoanim_gemini_api_key', safeText(geminiApiKey));
      const result = await generateOnlineAnimationPackage({ prompt, aspectRatio, apiKey, model, geminiApiKey, duration, sourceScript, onProgress: (s, p) => { setOnlineStatus(s); setOnlineProgress(p); } });
      await persistProject(result.project, result.assets);
      setActiveTab('storyboard');
      currentTimeRef.current = 0;
      setCurrentTime(0); setNotice('Storyboard selesai. Periksa visual dan naskah, lalu lanjutkan ke tahap Audio jika sudah siap.');
    } catch (e: any) {
      const message = safeText(e?.message) || 'Gagal membuat storyboard.';
      setErrorMsg(message);
    }
    finally { setIsGeneratingOnline(false); }
  };

  const updateSceneNarration = async (sceneId: string, value: string) => {
    if (!project) return;
    const scenes = project.scenes.map(s => s.id === sceneId ? { ...s, narration: value } : s);
    await persistProject({ ...project, scenes, script: scenes.map(s => s.narration).filter(Boolean).join('\n\n') });
  };

  const updateWholeScript = async (value: string) => {
    if (!project) return;
    const paragraphs = value.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
    let chunks = paragraphs;
    if (paragraphs.length < project.scenes.length) {
      const sentences = value.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(x => x.trim()).filter(Boolean) || [value];
      const perScene = Math.max(1, Math.ceil(sentences.length / project.scenes.length));
      chunks = project.scenes.map((_, i) => sentences.slice(i * perScene, (i + 1) * perScene).join(' ')).filter(Boolean);
    }
    const scenes = project.scenes.map((s, i) => ({ ...s, narration: chunks[i] ?? '' }));
    await persistProject({ ...project, scenes, script: value });
  };

  const copyText = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setNotice('Teks berhasil disalin.'); }
    catch { setErrorMsg('Clipboard tidak diizinkan browser. Tekan lama teks lalu pilih Salin.'); }
  };

  const downloadText = (name: string, content: string, mime = 'text/plain') => {
    const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
    const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
  };

  const makeSrt = () => {
    if (!project) return '';
    let elapsed = 0;
    return project.scenes.map((s, i) => {
      const start = elapsed; elapsed += s.duration;
      const fmt = (n: number) => { const ms = Math.round(n * 1000); const h = Math.floor(ms / 3600000); const m = Math.floor(ms % 3600000 / 60000); const sec = Math.floor(ms % 60000 / 1000); const milli = ms % 1000; return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')},${String(milli).padStart(3,'0')}`; };
      return `${i + 1}\n${fmt(start)} --> ${fmt(elapsed)}\n${s.narration}\n`;
    }).join('\n');
  };

  const handleAudioUpload = async (file: File | undefined, kind: AudioTrack['kind']) => {
    if (!file || !project) return;
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.name)) { setErrorMsg('File harus berupa audio MP3, WAV, M4A, AAC, OGG, atau format audio yang didukung browser.'); return; }
    const key = `${project.id}_${kind}_${Date.now()}`;
    const label = file.name;
    const track: AudioTrack = { id: key, label, kind, assetKey: key, startAt: 0, volume: kind === 'music' ? 0.25 : 1 };
    const asset = { key, projectId: project.id, type: 'audio' as const, mimeType: file.type || 'audio/mpeg', blob: file, createdAt: Date.now() };
    const next = { ...project, audioTracks: [...(project.audioTracks || []), track] };
    await persistProject(next, [asset]);
    setNotice(`${kind === 'voiceover' ? 'Voice-over' : kind === 'music' ? 'Musik latar' : 'Efek suara'} berhasil ditambahkan ke timeline.`);
  };

  const updateTrack = async (id: string, patch: Partial<AudioTrack>) => {
    if (!project) return;
    const tracks = (project.audioTracks || []).map(t => t.id === id ? { ...t, ...patch } : t);
    await persistProject({ ...project, audioTracks: tracks });
  };

  const removeTrack = async (id: string) => {
    if (!project) return;
    const track = (project.audioTracks || []).find(t => t.id === id);
    const tracks = (project.audioTracks || []).filter(t => t.id !== id);
    await db.assets.delete(id);
    await persistProject({ ...project, audioTracks: tracks });
    if (track) setNotice(`Trek ${track.label} dihapus.`);
  };

  const handleRender = async () => {
    if (!project) return;
    setErrorMsg(null); setIsPlaying(false);
    if (!audioTracks.some(t => t.kind === 'voiceover')) { setErrorMsg('Belum ada voice-over. Unggah file VO Anda terlebih dahulu agar hasil video memiliki narasi suara.'); return; }
    try {
      setIsRenderingOffline(true); setRenderProgress(0);
      const blob = await renderProjectOfflineToMp4({ project, onProgress: (p, s) => { setRenderProgress(p); setRenderStatus(s); } });
      setOutputVideoUrl(URL.createObjectURL(blob));
    } catch (e: any) { setErrorMsg(e?.message || 'Gagal merender MP4.'); }
    finally { setIsRenderingOffline(false); }
  };

  const portrait = (project?.aspectRatio || aspectRatio) === '9:16';

  return <div className="min-h-screen bg-slate-950 text-slate-100 pb-16">
    <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur-xl border-b border-slate-800/80 px-4 sm:px-6 py-3 flex items-center justify-between shadow-lg shadow-black/20">
      <div className="flex items-center gap-2.5"><div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-700 flex items-center justify-center shadow-lg shadow-indigo-950/50"><Film className="w-5 h-5" /></div><div><h1 className="font-bold text-sm">AutoAnim 2D Studio</h1><p className="text-[11px] text-slate-400">OpenRouter utama + Gemini cadangan • Script • Audio • MP4</p></div></div>
      <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border ${isOnline ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : 'bg-amber-950 text-amber-300 border-amber-800'}`}>{isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}{isOnline ? 'ONLINE' : 'OFFLINE'}</div>
    </header>
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {project && <nav aria-label="Tahapan produksi" className="lg:col-span-12 sticky top-[64px] z-20 -mx-4 sm:mx-0 px-4 sm:px-0 py-2 bg-slate-950/95 backdrop-blur-xl">
        <div className="grid grid-cols-5 gap-1.5">
          {([{id:'brief',label:'Brief',num:'01'},{id:'storyboard',label:'Visual',num:'02'},{id:'script',label:'Naskah',num:'03'},{id:'audio',label:'Audio',num:'04'},{id:'export',label:'Export',num:'05'}] as const).map(step => <button key={step.id} onClick={() => setActiveTab(step.id)} className={`min-h-[52px] rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-colors ${activeTab === step.id ? 'bg-indigo-600/20 border-indigo-400 text-indigo-200' : 'bg-slate-900 border-slate-800 text-slate-400 hover:bg-slate-800'}`}>
            <span className="text-[9px] tracking-widest opacity-70">{step.num}</span><span className="text-[10px] font-semibold">{step.label}</span>
          </button>)}
        </div>
      </nav>}
      {errorMsg && <div className="bg-rose-950/70 border border-rose-700 text-rose-200 px-4 py-3 rounded-xl text-xs flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0"/><span>{errorMsg}</span></div>}
      {notice && <div className="bg-emerald-950/60 border border-emerald-800 text-emerald-200 px-4 py-3 rounded-xl text-xs">{notice}</div>}

      {activeTab === 'brief' && (<section className="lg:col-span-12 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4 shadow-xl shadow-black/10">
        <div className="flex justify-between items-center"><h2 className="font-semibold text-sm">1. Brief & AI Director</h2><button onClick={() => setShowApiConfig(v => !v)} className="text-xs text-slate-300 flex items-center gap-1"><Sliders className="w-4 h-4"/> API OpenRouter</button></div>
        {showApiConfig && <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
          <label className="text-xs text-slate-400">OpenRouter API Key</label><input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder="Tempel API Key dari OpenRouter" className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs"/>
          <label className="text-xs text-slate-400">Gemini API Key (cadangan otomatis)</label><input type="password" value={geminiApiKey} onChange={e => setGeminiApiKey(e.target.value)} placeholder="Tempel Gemini API Key dari Google AI Studio" className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs"/><label className="text-xs text-slate-400">Model OpenRouter</label><input value={model} onChange={e => setModel(e.target.value)} placeholder={DEFAULT_MODEL} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-xs"/>
          <p className="text-[10px] text-amber-300">Key disimpan di browser pada perangkat ini. Jangan bagikan API key. Karena aplikasi berjalan di browser, pemilik perangkat dapat mengakses key tersebut.</p>
          <button onClick={() => { localStorage.setItem('autoanim_openrouter_api_key', safeText(apiKey)); localStorage.setItem('autoanim_openrouter_model', safeText(model) || DEFAULT_MODEL); localStorage.setItem('autoanim_gemini_api_key', safeText(geminiApiKey)); setNotice('Pengaturan OpenRouter disimpan di perangkat ini.'); }} className="bg-indigo-600 rounded-lg px-3 py-2 text-xs">Simpan konfigurasi</button>
        </div>}
        <div><label className="block text-xs text-slate-400 mb-1.5">Ide / topik animasi</label><textarea rows={3} value={prompt} onChange={e => setPrompt(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm" placeholder="Jelaskan topik, tujuan, gaya visual, audiens, dan pesan utama..."/></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className="block text-xs text-slate-400 mb-1.5">Rasio video</label><select value={aspectRatio} onChange={e => setAspectRatio(e.target.value as any)} className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs"><option value="9:16">9:16 — Shorts / Reels / TikTok</option><option value="16:9">16:9 — YouTube / Landscape</option></select></div>
          <div><label className="block text-xs text-slate-400 mb-1.5">Durasi target</label><select value={durationPreset} onChange={e => setDurationPreset(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs">{DURATION_PRESETS.map(v => <option key={v} value={String(v)}>{v} detik</option>)}<option value="custom">Custom (5–300 detik)</option></select>{durationPreset === 'custom' && <input type="number" min="5" max="300" value={customDuration} onChange={e => setCustomDuration(e.target.value)} className="mt-2 w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs"/>}</div>
        </div>
        <button disabled={isGeneratingOnline || !isOnline} onClick={() => handleGenerate()} className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 rounded-xl py-3 font-semibold text-sm flex justify-center items-center gap-2"><Sparkles className="w-4 h-4"/>{isGeneratingOnline ? 'AI sedang menyusun storyboard...' : 'Generate Storyboard + Script dengan AI'}</button>
        {isGeneratingOnline && <div><div className="flex justify-between text-[11px] text-indigo-300 mb-1"><span>{onlineStatus}</span><span>{onlineProgress}%</span></div><div className="h-2 bg-slate-800 rounded-full overflow-hidden"><div className="h-full bg-indigo-500" style={{width:`${onlineProgress}%`}}/></div></div>}
      </section>)}

      {project && <>
        {activeTab === 'storyboard' && (<section className="lg:col-span-7 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg shadow-black/10">
          <div className="flex items-center justify-between"><h2 className="font-semibold text-sm">2. Storyboard & Preview</h2><span className="text-xs text-slate-400">{project.scenes.length} scene • {totalDuration.toFixed(1)}s</span></div>
          <div className="bg-[#080b14] rounded-2xl border border-slate-700/70 overflow-hidden flex justify-center p-2"><canvas ref={canvasRef} width={portrait ? 540 : 960} height={portrait ? 960 : 540} className={portrait ? 'max-h-[620px] aspect-[9/16] object-contain rounded-xl' : 'w-full aspect-video object-contain rounded-xl'}/></div>
          <div className="flex items-center gap-3"><button onClick={() => { if (isPlaying) { setCurrentTime(currentTimeRef.current); setIsPlaying(false); } else { currentTimeRef.current = currentTime; setIsPlaying(true); } }} className="p-2.5 bg-slate-800 rounded-lg">{isPlaying ? <Pause className="w-4 h-4"/> : <Play className="w-4 h-4"/>}</button><input type="range" min="0" max={totalDuration || 1} step="0.05" value={Math.min(currentTime,totalDuration)} onChange={e => {setIsPlaying(false);currentTimeRef.current=Number(e.target.value);setCurrentTime(Number(e.target.value));}} className="flex-1 accent-indigo-500"/><span className="text-[10px] text-slate-400">{currentTime.toFixed(1)}s</span></div>
          <div className="space-y-2">{project.scenes.map((s,i) => <div key={s.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3"><div className="flex justify-between gap-2"><b className="text-xs">{i+1}. {s.title}</b><span className="text-[10px] text-slate-500">{s.duration.toFixed(1)}s</span></div><p className="text-xs text-slate-400 mt-1">{s.visualDescription}</p><p className="text-[11px] text-indigo-200 mt-2">SFX cue: {(s.soundCues || []).join(', ') || '—'}</p></div>)}</div>
        </section>)}

        {activeTab === 'script' && (<section className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg shadow-black/10">
          <button onClick={() => setExpandedScript(v => !v)} className="w-full flex justify-between items-center"><h2 className="font-semibold text-sm">3. Full Script / Subtitle (bisa diedit & disalin)</h2><FileText className="w-4 h-4"/></button>
          {expandedScript && <>
            <p className="text-xs text-slate-400">Naskah tersusun mengikuti urutan adegan dan durasi. CTA follow dan komentar dibuat kontekstual oleh AI di bagian penutup.</p>
            <textarea value={project.script ?? fullScript} onChange={e => setProject({ ...project, script: e.target.value })} onBlur={e => updateWholeScript(e.target.value)} rows={10} className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm leading-relaxed"/>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2"><button onClick={() => copyText(project.script || fullScript)} className="bg-indigo-600 rounded-lg p-2.5 text-xs flex justify-center gap-1"><Copy className="w-3.5 h-3.5"/> Salin full script</button><button onClick={() => downloadText('autoanim-script.txt', project.script || fullScript)} className="bg-slate-800 rounded-lg p-2.5 text-xs">Unduh TXT</button><button onClick={() => downloadText('autoanim-subtitle.srt', makeSrt(), 'text/srt')} className="bg-slate-800 rounded-lg p-2.5 text-xs">Unduh SRT</button><label className="bg-slate-800 rounded-lg p-2.5 text-xs text-center cursor-pointer">Import TXT<input type="file" accept=".txt,text/plain" className="hidden" onChange={async e => { const f=e.target.files?.[0]; if(f){ const text=await f.text(); setProject(p=>p?{...p,script:text}:p); await updateWholeScript(text); setNotice('Naskah TXT diimpor.'); } e.currentTarget.value=''; }}/></label></div>
            <button onClick={() => handleGenerate(project.script || fullScript)} disabled={isGeneratingOnline || !isOnline} className="w-full bg-violet-700 hover:bg-violet-600 disabled:opacity-40 rounded-lg p-2.5 text-xs font-semibold">Regenerate Storyboard dari Script Ini</button>
            <div className="border-t border-slate-800 pt-3 space-y-2"><h3 className="text-xs font-semibold">Edit VO per adegan</h3>{project.scenes.map((s,i) => <div key={s.id}><div className="flex items-center justify-between"><label className="text-[11px] text-slate-400">Scene {i+1} — {s.title}</label><button onClick={() => copyText(s.narration)} className="text-[10px] text-indigo-300">Salin scene</button></div><textarea rows={2} value={s.narration} onChange={e => setProject(p => p ? {...p, scenes:p.scenes.map(x => x.id===s.id ? {...x,narration:e.target.value}:x), script:p.scenes.map(x => x.id===s.id ? e.target.value : x.narration).join('\n\n')} : p)} onBlur={e => updateSceneNarration(s.id,e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs"/></div>)}</div>
          </>}
        </section>)}

        {activeTab === 'audio' && (<section className="lg:col-span-7 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg shadow-black/10">
          <h2 className="font-semibold text-sm">4. Audio Studio — Upload & Timeline</h2>
          <p className="text-xs text-slate-400">Buat voice-over dari script memakai perekam atau layanan pilihan Anda, lalu unggah MP3/WAV di sini. Tidak ada TTS otomatis. Audio akan digabung ke MP4 saat ekspor.</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="cursor-pointer bg-indigo-600 rounded-xl p-3 text-center"><Mic className="w-5 h-5 mx-auto mb-1"/><span className="text-xs font-semibold">Upload Voice-over</span><input type="file" accept="audio/*,.mp3,.wav,.m4a" className="hidden" onChange={e => handleAudioUpload(e.target.files?.[0], 'voiceover')}/></label>
            <label className="cursor-pointer bg-slate-800 rounded-xl p-3 text-center"><Music className="w-5 h-5 mx-auto mb-1"/><span className="text-xs font-semibold">Upload Musik</span><input type="file" accept="audio/*,.mp3,.wav,.m4a" className="hidden" onChange={e => handleAudioUpload(e.target.files?.[0], 'music')}/></label>
            <label className="cursor-pointer bg-slate-800 rounded-xl p-3 text-center"><Volume2 className="w-5 h-5 mx-auto mb-1"/><span className="text-xs font-semibold">Upload SFX</span><input type="file" accept="audio/*,.mp3,.wav,.m4a" className="hidden" onChange={e => handleAudioUpload(e.target.files?.[0], 'sfx')}/></label>
          </div>
          {!audioTracks.length && <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-900 rounded-lg p-3">Belum ada audio. MP4 tidak akan memiliki suara sampai Anda menambahkan VO. Musik dan efek suara dapat ditambahkan sebagai trek terpisah.</div>}
          <div className="space-y-3">{audioTracks.map(track => <div key={track.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="flex justify-between items-center gap-2"><div className="flex items-center gap-2"><span className="text-indigo-300">{track.kind === 'voiceover' ? <Mic className="w-4 h-4"/> : track.kind === 'music' ? <Music className="w-4 h-4"/> : <Volume2 className="w-4 h-4"/>}</span><div><p className="text-xs font-semibold">{track.kind === 'voiceover' ? 'VOICE-OVER' : track.kind === 'music' ? 'BACKGROUND MUSIC' : 'SOUND EFFECT'}</p><p className="text-[10px] text-slate-500 truncate max-w-[220px]">{track.label}</p></div></div><button onClick={() => removeTrack(track.id)} className="text-rose-300 p-1"><Trash2 className="w-4 h-4"/></button></div>
            <div className="grid grid-cols-2 gap-3"><label className="text-[10px] text-slate-400">Mulai pada (detik)<input type="number" min="0" step="0.1" value={track.startAt} onChange={e => updateTrack(track.id,{startAt:Math.max(0,Number(e.target.value)||0)})} className="mt-1 w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-white"/></label><label className="text-[10px] text-slate-400">Volume: {Math.round(track.volume*100)}%<input type="range" min="0" max="1" step="0.05" value={track.volume} onChange={e => updateTrack(track.id,{volume:Number(e.target.value)})} className="mt-2 w-full accent-indigo-500"/></label></div>
          </div>)}</div>
          <div className="bg-slate-950 rounded-lg p-3"><div className="flex items-center gap-2 text-xs text-slate-300 mb-2"><Clock3 className="w-4 h-4"/> Timeline ({totalDuration.toFixed(1)} detik)</div><div className="space-y-1">{['voiceover','music','sfx'].map(kind => <div key={kind} className="flex items-center gap-2"><span className="w-16 text-[9px] uppercase text-slate-500">{kind === 'voiceover' ? 'VO' : kind === 'music' ? 'MUSIC' : 'SFX'}</span><div className="relative flex-1 h-5 bg-slate-800 rounded overflow-hidden">{audioTracks.filter(t=>t.kind===kind).map(t=><div key={t.id} className={`absolute top-1 bottom-1 rounded ${kind==='voiceover'?'bg-indigo-500':kind==='music'?'bg-emerald-600':'bg-amber-500'}`} style={{left:`${Math.min(100,t.startAt/Math.max(1,totalDuration)*100)}%`,width:`${Math.max(4,Math.min(100,(t.duration||Math.max(2,totalDuration-t.startAt))/Math.max(1,totalDuration)*100))}%`}}/>)}</div></div>)}</div></div>
        </section>)}

        {activeTab === 'export' && (<section className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg shadow-black/10">
          <div className="flex justify-between items-center"><h2 className="font-semibold text-sm">5. Export MP4</h2><span className="text-[10px] text-slate-400">H.264 + AAC</span></div>
          <p className="text-xs text-emerald-200 bg-emerald-950/50 border border-emerald-900 rounded-lg p-3">Render dilakukan langsung di perangkat. Koneksi internet boleh tetap aktif; pastikan tab aplikasi tetap terbuka sampai proses selesai. Audio VO, musik, dan SFX akan di-mix ke MP4.</p>
          <p className="text-[10px] text-slate-500">Status penyimpanan lokal: {offlineVerified ? 'ASET OFFLINE SIAP' : 'Sebagian aset belum tersimpan offline'}</p>
          <button disabled={isRenderingOffline || !audioTracks.some(t=>t.kind==='voiceover')} onClick={handleRender} className="w-full bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-bold rounded-xl py-3 text-sm"><Film className="w-4 h-4 inline mr-2"/>{isRenderingOffline ? `Merender ${renderProgress}%...` : 'Render Video MP4 dengan Audio'}</button>
          {isRenderingOffline && <div><p className="text-xs text-amber-300 mb-1">{renderStatus}</p><div className="h-2 bg-slate-800 rounded-full overflow-hidden"><div className="h-full bg-amber-400" style={{width:`${renderProgress}%`}}/></div></div>}
          {outputVideoUrl && <div className="space-y-2 border-t border-slate-800 pt-3"><video src={outputVideoUrl} controls playsInline className="w-full rounded-xl bg-black"/><a href={outputVideoUrl} download="autoanim-2d-studio.mp4" className="block text-center bg-emerald-600 rounded-xl p-3 text-xs font-semibold"><Download className="w-4 h-4 inline mr-2"/>Download MP4</a></div>}
        </section>)}
      </>}
      <p className="text-[10px] text-slate-600 text-center">AutoAnim 2D Studio • OpenRouter API dipakai hanya untuk generasi storyboard. Rendering dan mixing audio dilakukan di perangkat.</p>
    </main>
  </div>;
}