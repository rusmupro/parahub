/** Tiny rule-based «director» for 10-second PARAHUB video intros. */
export const DIRECTOR_MODES = [
  {
    id: 'dating',
    label: 'Любовь',
    prompts: ['кто ты', 'что любишь', 'кого ищешь'],
  },
  {
    id: 'business',
    label: 'Дело',
    prompts: ['кто ты', 'что умеешь', 'что предлагаешь'],
  },
  {
    id: 'collab',
    label: 'Коллаборация',
    prompts: ['кто ты', 'что делаешь', 'кого ищешь в проект'],
  },
];

export function directorMode(id) {
  return DIRECTOR_MODES.find((mode) => mode.id === id) || DIRECTOR_MODES[0];
}

export function defaultDirectorMode(purpose) {
  if (purpose === 'business' || purpose === 'both') return 'business';
  return 'dating';
}

/** 0–3 sec: who; 3–7 sec: proof/skill; 7–10 sec: invitation. */
export function directorPromptIndex(seconds) {
  if (seconds >= 7) return 2;
  if (seconds >= 3) return 1;
  return 0;
}
