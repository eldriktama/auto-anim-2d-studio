export interface KeyframeProp {
  time: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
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
  talking?: boolean;
  expression?: 'neutral' | 'happy' | 'sad' | 'surprised' | 'angry' | 'thinking';
  assetUrl?: string;
  assetKey?: string;
  assetFrames?: string[];
  assetFrameKeys?: string[];
  assetFps?: number;
  keyframes: KeyframeProp[];
}

export interface AnimationScene {
  id: string;
  title: string;
  duration: number;
  bgGradient: [string, string];
  cameraZoom: [number, number];
  narration: string;
  visualDescription?: string;
  soundCues?: string[];
  actors: SceneActor[];
}

export interface AudioTrack {
  id: string;
  label: string;
  kind: 'voiceover' | 'music' | 'sfx';
  assetKey: string;
  startAt: number;
  volume: number;
  duration?: number;
}

export interface AnimationProject {
  id: string;
  title: string;
  aspectRatio: '16:9' | '9:16';
  fps: number;
  createdAt: number;
  assetsReadyOffline: boolean;
  scenes: AnimationScene[];
  targetDuration?: number;
  script?: string;
  audioTracks?: AudioTrack[];
}
