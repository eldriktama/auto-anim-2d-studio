export interface KeyframeProp {
  time: number; // detik relatif dari awal adegan
  x: number;    // 0 - 1080 (koordinat kanvas 1080x1920 atau 1920x1080)
  y: number;
  scale: number;
  rotation: number; // derajat
  opacity: number;
}

export interface SceneActor {
  id: string;
  name: string;
  role: 'character' | 'prop' | 'text';
  shapeType: 'robot' | 'hero' | 'orb' | 'badge' | 'caption';
  primaryColor: string;
  secondaryColor: string;
  label?: string;
  talking?: boolean; // Aktifkan animasi lip-sync otomatis
  keyframes: KeyframeProp[];
}

export interface AnimationScene {
  id: string;
  title: string;
  duration: number; // dalam detik
  bgGradient: [string, string];
  cameraZoom: [number, number]; // [startZoom, endZoom]
  narration: string;
  audioAssetKey?: string; // Referensi ke IndexedDB
  actors: SceneActor[];
}

export interface AnimationProject {
  id: string;
  title: string;
  aspectRatio: '16:9' | '9:16';
  fps: number;
  createdAt: number;
  assetsReadyOffline: boolean;
  scenes: AnimationScene[];
}
