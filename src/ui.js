// ui.js
// Playful UI bits: weather-personality presets and a few DOM helpers.
// Display text lives in i18n.js (keyed by preset id); this file only knows the
// tuning numbers, so presets stay identical across languages.

import { t } from './i18n.js';

export const PRESETS = [
  { id: 'penguin', cold: 92, heat: 22 },
  { id: 'bear', cold: 74, heat: 46 },
  { id: 'goldilocks', cold: 45, heat: 45 },
  { id: 'lizard', cold: 16, heat: 92 },
];

/** Build the preset buttons and call onPick(preset) when one is clicked. */
export function renderPresets(container, onPick) {
  container.innerHTML = '';
  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'preset';
    btn.dataset.id = p.id;
    btn.title = t(`preset.${p.id}.blurb`);
    btn.textContent = t(`preset.${p.id}.label`);
    btn.addEventListener('click', () => onPick(p));
    container.appendChild(btn);
  }
}

export function highlightPreset(container, id) {
  for (const btn of container.querySelectorAll('.preset')) {
    btn.classList.toggle('preset--on', btn.dataset.id === id);
  }
}

/** Which preset (if any) matches the current slider values exactly. */
export function matchPreset(cold, heat) {
  const m = PRESETS.find((p) => p.cold === cold && p.heat === heat);
  return m ? m.id : null;
}

export function toleranceWord(v) {
  if (v < 20) return t('tol.tiny');
  if (v < 40) return t('tol.low');
  if (v < 60) return t('tol.medium');
  if (v < 80) return t('tol.high');
  return t('tol.epic');
}
