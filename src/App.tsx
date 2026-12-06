import React, { useEffect, useRef, useState } from 'react';
import {
  Wifi,
  WifiOff,
  Sparkles,
  Play,
  Pause,
  Download,
  Film,
  CheckCircle2,
  Sliders,
  HardDrive,
  AlertTriangle
} from 'lucide-react';
import { AnimationProject } from './types/animation';
import { generateOnlineAnimationPackage } from './api/onlineGenerator';
import {
  db,
  saveProjectWithAssets,
  verifyProjectOfflineReadiness
} from './store/offlineDb';
import { getTotalDuration, renderFrameAtTime } from './engine/canvas2dEngine';
import { renderProjectOfflineToMp4 } from './renderer/offlineVideoRenderer';

export default function App() {
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [prompt, setPrompt] = useState<string>(
    'Robot penjelajah masa depan membangun kota ramah lingkungan'
  );
  const [aspectRatio, setAspectRatio] = useState<'9:16' | '16:9'>('9:16');
  const [apiKey, setApiKey] = useState<string>('');
  const [showApiConfig, setShowApiConfig] = useState<boolean>(false);

  const [isGeneratingOnline, setIsGeneratingOnline] = useState<boolean>(false);
  const [onlineStatus, setOnlineStatus] = useState<string>('');
  const [onlineProgress, setOnlineProgress] = useState<number>(0);

  const [project, setProject] = useState<AnimationProject | null>(null);
  const [offlineVerified, setOfflineVerified] = useState<boolean>(false);

  // Preview player state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);

  // Offline Render state
  const [isRenderingOffline, setIsRenderingOffline] = useState<boolean>(false);
  const [renderProgress, setRenderProgress] = useState<number>(0);
  const [renderStatus, setRenderStatus] = useState<string>('');
  const [outputVideoUrl, setOutputVideoUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (outputVideoUrl) URL.revokeObjectURL(outputVideoUrl);
    };
  }, [outputVideoUrl]);

  // Pantau status koneksi internet secara real-time
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Muat proyek terakhir dari IndexedDB saat aplikasi dibuka (bahkan saat offline)
  useEffect(() => {
    db.projects
      .orderBy('createdAt')
      .reverse()
      .first()
      .then(async (saved) => {
        if (saved) {
          setProject(saved);
          const ok = await verifyProjectOfflineReadiness(saved);
          setOfflineVerified(ok);
        }
      });
  }, []);

  // Render preview ke elemen <canvas>
  useEffect(() => {
    if (!project || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isPortrait = project.aspectRatio === '9:16';
    const designW = isPortrait ? 1080 : 1920;
    const designH = isPortrait ? 1920 : 1080;

    renderFrameAtTime(ctx, project, currentTime, designW, designH);
  }, [project, currentTime]);

  // Loop pemutaran preview
  useEffect(() => {
    if (!isPlaying || !project) return;
    const total = getTotalDuration(project);
    let lastTimestamp = performance.now();
    let animId = 0;

    const tick = (now: number) => {
      const dt = (now - lastTimestamp) / 1000;
      lastTimestamp = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= total) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, project]);

  // FASE 1: PROSES ONLINE (AI Storyboard + Unduh Aset ke IndexedDB)
  const handleOnlineGenerate = async () => {
    setErrorMsg(null);
    setOutputVideoUrl(null);
    setIsPlaying(false);

    if (!isOnline) {
      setErrorMsg('Anda sedang Offline. Nyalakan internet untuk membuat proyek & mengunduh aset AI.');
      return;
    }

    try {
      setIsGeneratingOnline(true);
      setOnlineProgress(5);

      const { project: newProj, assets } = await generateOnlineAnimationPackage({
        prompt,
        aspectRatio,
        apiKey,
        onProgress: (step, pct) => {
          setOnlineStatus(step);
          setOnlineProgress(pct);
        }
      });

      await saveProjectWithAssets(newProj, assets);
      const verified = await verifyProjectOfflineReadiness(newProj);

      setProject(newProj);
      setOfflineVerified(verified);
      setCurrentTime(0);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kesalahan saat memproses fase online.');
    } finally {
      setIsGeneratingOnline(false);
    }
  };

  // FASE 2: PROSES RENDER OFFLINE (100% Client-Side MP4)
  const handleOfflineRender = async () => {
    if (!project) return;
    setErrorMsg(null);
    setIsPlaying(false);

    // Wajib dalam kondisi OFFLINE sesuai aturan arsitektur studio
    if (isOnline) {
      setErrorMsg(
        'Koneksi internet masih aktif! Matikan Wi-Fi / Data Seluler (atau aktifkan Mode Pesawat) di Android Anda untuk memulai proses Render Offline.'
      );
      return;
    }

    try {
      setIsRenderingOffline(true);
      setRenderProgress(0);

      const mp4Blob = await renderProjectOfflineToMp4({
        project,
        onProgress: (pct, status) => {
          setRenderProgress(pct);
          setRenderStatus(status);
        }
      });

      const url = URL.createObjectURL(mp4Blob);
      setOutputVideoUrl(url);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal merender video secara offline.');
    } finally {
      setIsRenderingOffline(false);
    }
  };

  const totalDuration = project ? getTotalDuration(project) : 0;
  const isPortrait = (project?.aspectRatio || aspectRatio) === '9:16';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-16">
      {/* Top Header & Network Status Bar */}
      <header className="sticky top-0 z-30 bg-slate-900/90 backdrop-blur border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-500/30">
            <Film className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-sm tracking-tight text-white">AutoAnim 2D Studio</h1>
            <p className="text-[11px] text-slate-400">Hybrid Online AI • Offline Render</p>
          </div>
        </div>

        <div
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
            isOnline
              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
              : 'bg-amber-950/80 text-amber-300 border-amber-600/60'
          }`}
        >
          {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
          <span>{isOnline ? 'ONLINE (Fase AI)' : 'OFFLINE (Siap Render)'}</span>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-5 space-y-5">
        {/* Error Banner */}
        {errorMsg && (
          <div className="bg-rose-950/70 border border-rose-700/70 text-rose-200 px-4 py-3 rounded-2xl text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* FASE 1: PRA-PRODUKSI ONLINE */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-indigo-600/30 text-indigo-300 text-xs font-bold flex items-center justify-center border border-indigo-500/40">
                1
              </span>
              <h2 className="font-semibold text-sm text-white">Storyboard & Aset (Proses Online)</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowApiConfig(!showApiConfig)}
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>API Key</span>
            </button>
          </div>

          {showApiConfig && (
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-2">
              <label className="block text-[11px] text-slate-400">
                Opsional: OpenAI / LLM API Key (Kosongkan untuk memakai Procedural AI Director bawaan)
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Ide Cerita / Prompt Animasi 2D</label>
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Contoh: Penjelajah luar angkasa menemukan planet kristal..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => setAspectRatio('9:16')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  aspectRatio === '9:16'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                9:16 (Shorts/Reels)
              </button>
              <button
                type="button"
                onClick={() => setAspectRatio('16:9')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  aspectRatio === '16:9'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                16:9 (YouTube)
              </button>
            </div>

            <button
              type="button"
              disabled={isGeneratingOnline || !isOnline}
              onClick={handleOnlineGenerate}
              className="flex-1 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold text-xs py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition shadow-lg shadow-indigo-600/20"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isGeneratingOnline ? 'Memproses...' : 'Buat Storyboard & Simpan'}</span>
            </button>
          </div>

          {isGeneratingOnline && (
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-[11px] text-indigo-300">
                <span>{onlineStatus}</span>
                <span>{onlineProgress}%</span>
              </div>
              <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-indigo-500 h-full transition-all duration-300"
                  style={{ width: `${onlineProgress}%` }}
                />
              </div>
            </div>
          )}

          {offlineVerified && project && (
            <div className="bg-emerald-950/40 border border-emerald-800/50 rounded-xl px-3 py-2.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Aset audio sintetis tersimpan di IndexedDB (bukan voice-over manusia).</span>
              </div>
              <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
                <HardDrive className="w-3 h-3" /> READY
              </span>
            </div>
          )}
        </section>

        {/* KANVAS PREVIEW REAL-TIME */}
        {project && (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Preview Kanvas ({project.scenes.length} Adegan • {totalDuration.toFixed(1)}d)
              </h3>
              <span className="text-xs font-mono text-slate-400">
                {currentTime.toFixed(1)}s / {totalDuration.toFixed(1)}s
              </span>
            </div>

            <div className="relative w-full bg-black rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
              <canvas
                ref={canvasRef}
                width={isPortrait ? 1080 : 1920}
                height={isPortrait ? 1920 : 1080}
                className={`${
                  isPortrait ? 'max-h-[420px] aspect-[9/16]' : 'w-full aspect-video'
                } object-contain`}
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsPlaying(!isPlaying)}
                className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white transition"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={totalDuration}
                step={0.05}
                value={currentTime}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCurrentTime(parseFloat(e.target.value));
                }}
                className="flex-1 accent-indigo-500"
              />
            </div>
          </section>
        )}

        {/* FASE 2: RENDER VIDEO MP4 (WAJIB OFFLINE) */}
        {project && (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-300 text-xs font-bold flex items-center justify-center border border-amber-500/40">
                  2
                </span>
                <h2 className="font-semibold text-sm text-white">
                  Render Video MP4 (Wajib Offline)
                </h2>
              </div>
              <span className="text-[11px] text-slate-400">WebCodecs H.264 + AAC</span>
            </div>

            {isOnline ? (
              <div className="bg-amber-950/40 border border-amber-700/50 rounded-xl p-3 text-xs text-amber-200 space-y-1">
                <p className="font-semibold">Langkah Selanjutnya: Matikan Internet Anda</p>
                <p className="text-amber-300/80">
                  Aktifkan Mode Pesawat atau matikan Wi-Fi/Data Seluler di Android Anda. Tombol
                  render offline akan otomatis terbuka begitu koneksi terputus.
                </p>
              </div>
            ) : (
              <div className="bg-emerald-950/40 border border-emerald-700/50 rounded-xl p-3 text-xs text-emerald-200">
                Perangkat sedang offline. Render berjalan di browser; dukungan codec dan kapasitas perangkat tetap harus tersedia.
              </div>
            )}

            <button
              type="button"
              disabled={isRenderingOffline || isOnline || !offlineVerified}
              onClick={handleOfflineRender}
              className="w-full bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-xs py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition shadow-lg shadow-amber-500/20"
            >
              <Film className="w-4 h-4" />
              <span>
                {isRenderingOffline
                  ? `Merender Offline (${renderProgress}%)...`
                  : isOnline
                  ? 'Matikan Internet untuk Membuka Render Offline'
                  : 'Mulai Render Video MP4 Offline'}
              </span>
            </button>

            {isRenderingOffline && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-amber-300">
                  <span>{renderStatus}</span>
                  <span>{renderProgress}%</span>
                </div>
                <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-amber-400 h-full transition-all duration-200"
                    style={{ width: `${renderProgress}%` }}
                  />
                </div>
              </div>
            )}

            {outputVideoUrl && (
              <div className="pt-2 space-y-3 border-t border-slate-800">
                <video
                  src={outputVideoUrl}
                  controls
                  playsInline
                  className="w-full max-h-[380px] rounded-xl bg-black border border-slate-700"
                />
                <a
                  href={outputVideoUrl}
                  download={`autoanim-2d-${Date.now()}.mp4`}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition"
                >
                  <Download className="w-4 h-4" />
                  <span>Simpan Video MP4 ke Galeri Android</span>
                </a>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
