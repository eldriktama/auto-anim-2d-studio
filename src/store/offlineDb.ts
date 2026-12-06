import Dexie, { Table } from 'dexie';
import { AnimationProject } from '../types/animation';

export interface CachedAsset {
  key: string;
  projectId: string;
  type: 'audio' | 'image';
  mimeType: string;
  blob: Blob;
  createdAt: number;
}

export class StudioDatabase extends Dexie {
  projects!: Table<AnimationProject, string>;
  assets!: Table<CachedAsset, string>;

  constructor() {
    super('AutoAnim2DStudioDB');
    this.version(1).stores({
      projects: 'id, createdAt',
      assets: 'key, projectId, type'
    });
  }
}

export const db = new StudioDatabase();

export async function saveProjectWithAssets(
  project: AnimationProject,
  assets: CachedAsset[]
): Promise<void> {
  await db.transaction('rw', db.projects, db.assets, async () => {
    await db.assets.where('projectId').equals(project.id).delete();
    if (assets.length > 0) {
      await db.assets.bulkPut(assets);
    }
    await db.projects.put({
      ...project,
      assetsReadyOffline: true
    });
  });
}

export async function getAssetBlob(key: string): Promise<Blob | null> {
  const item = await db.assets.get(key);
  return item ? item.blob : null;
}

export async function verifyProjectOfflineReadiness(project: AnimationProject): Promise<boolean> {
  if (!project || !Array.isArray(project.scenes) || project.scenes.length === 0) return false;
  for (const scene of project.scenes) {
    if (!Number.isFinite(scene.duration) || scene.duration <= 0) return false;
    if (!scene.audioAssetKey) return false;
    const asset = await db.assets.get(scene.audioAssetKey);
    if (!asset || !(asset.blob instanceof Blob) || asset.blob.size === 0) return false;
  }
  return true;
}
