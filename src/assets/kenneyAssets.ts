// Kenney Toon Characters are CC0. Source is pinned for reproducible builds.
// https://kenney.nl/assets/toon-characters
// Source mirror: https://github.com/shorepine/kenney
const ROOT = 'https://raw.githubusercontent.com/shorepine/kenney/3694c6879e487c108f55677be7dd2ca75b07cc3b/2d/Toon%20Characters';

export type CharacterGender = 'female' | 'male';
type Action = 'walk' | 'run' | 'talk' | 'think' | 'show' | 'cheer0' | 'hurt' | 'jump' | 'hold';

function chooseAction(text: string, sceneIndex: number): Action {
  if (/sedih|kecewa|sakit|gagal|takut|khawatir|hurt|sad|cry/i.test(text)) return 'hurt';
  if (/berpikir|mikir|bingung|memahami|analisis|think|curious/i.test(text)) return 'think';
  if (/lari|kabur|cepat|mengejar|run|chase/i.test(text)) return 'run';
  if (/lompat|terkejut|kaget|surprise|jump/i.test(text)) return 'jump';
  if (/menunjuk|menjelaskan|memperlihatkan|present|show|fakta/i.test(text)) return 'show';
  if (/menang|berhasil|senang|bahagia|hore|celebrate|happy|cheer/i.test(text)) return 'cheer0';
  if (/memegang|membawa|mengangkat|hold|carry/i.test(text)) return 'hold';
  if (/bicara|berkata|narasi|berdialog|talk/i.test(text)) return 'talk';
  return sceneIndex % 4 === 3 ? 'talk' : 'walk';
}

function framesFor(action: Action): string[] {
  if (action === 'walk') return ['walk0','walk1','walk2','walk3','walk4','walk5','walk6','walk7'];
  if (action === 'run') return ['run0','run1','run2'];
  return [action];
}

export function getKenneyCharacterAssetUrls(scene: unknown, actor: unknown, sceneIndex: number, gender: CharacterGender): string[] {
  if (!scene || typeof scene !== 'object' || !actor || typeof actor !== 'object') return [];
  const a = actor as Record<string, unknown>;
  if (String(a.role || 'character') !== 'character') return [];
  const s = scene as Record<string, unknown>;
  const context = [s.title, s.visualDescription, s.narration].map(value => typeof value === 'string' ? value : '').join(' ');
  const character = gender === 'female' ? 'Female person' : 'Male person';
  const prefix = gender === 'female' ? 'femalePerson' : 'malePerson';
  return framesFor(chooseAction(context, sceneIndex)).map(frame =>
    ROOT + '/' + encodeURIComponent(character) + '/Poses/character_' + prefix + '_' + frame + '.png'
  );
}
