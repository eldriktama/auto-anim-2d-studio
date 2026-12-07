// Kenney Toon Characters: CC0 assets, pinned to a commit for reproducible builds.
// Source pack: https://kenney.nl/assets/toon-characters
// Mirror index: https://github.com/shorepine/kenney
const ROOT = 'https://raw.githubusercontent.com/shorepine/kenney/3694c6879e487c108f55677be7dd2ca75b07cc3b/2d/Toon%20Characters';

const POSES = ['idle', 'talk', 'think', 'show', 'cheer0', 'hurt', 'jump', 'run0', 'hold'] as const;
type Pose = typeof POSES[number];

function choosePose(text: string, sceneIndex: number): Pose {
  if (/sedih|kecewa|sakit|gagal|takut|khawatir|hurt|sad|cry/i.test(text)) return 'hurt';
  if (/berpikir|mikir|bingung|memahami|analisis|think|curious/i.test(text)) return 'think';
  if (/lari|kabur|cepat|mengejar|run|chase/i.test(text)) return 'run0';
  if (/lompat|terkejut|kaget|surprise|jump/i.test(text)) return 'jump';
  if (/menunjuk|menjelaskan|memperlihatkan|present|show|fakta/i.test(text)) return 'show';
  if (/menang|berhasil|senang|bahagia|hore|celebrate|happy|cheer/i.test(text)) return 'cheer0';
  if (/memegang|membawa|mengangkat|hold|carry/i.test(text)) return 'hold';
  if (/bicara|berkata|narasi|berdialog|talk/i.test(text)) return 'talk';
  return POSES[sceneIndex % POSES.length];
}

export function getKenneyCharacterAssetUrl(scene: unknown, actor: unknown, sceneIndex: number): string | undefined {
  if (!scene || typeof scene !== 'object' || !actor || typeof actor !== 'object') return undefined;
  const a = actor as Record<string, unknown>;
  if (String(a.role || 'character') !== 'character') return undefined;
  const s = scene as Record<string, unknown>;
  const text = [s.title, s.visualDescription, s.narration, a.name, a.label].map(value => typeof value === 'string' ? value : '').join(' ');
  const female = /perempuan|wanita|cewek|ibu|gadis|female|woman|girl/i.test(text);
  const character = female ? 'Female person' : 'Male person';
  const prefix = female ? 'femalePerson' : 'malePerson';
  const pose = choosePose(text, sceneIndex);
  return ROOT + '/' + encodeURIComponent(character) + '/Poses/character_' + prefix + '_' + pose + '.png';
}
