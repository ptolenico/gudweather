// ui.js
// Playful UI bits: weather-personality presets and a few DOM helpers.

export const PRESETS = [
  { id: 'penguin', label: '🐧 Penguin', cold: 92, heat: 22, blurb: 'Cold? Never heard of her.' },
  { id: 'bear', label: '🐻 Bear', cold: 74, heat: 46, blurb: 'Cosy in a snowstorm.' },
  { id: 'goldilocks', label: '😎 Goldilocks', cold: 45, heat: 45, blurb: 'Everything must be just right.' },
  { id: 'lizard', label: '🦎 Lizard', cold: 16, heat: 92, blurb: 'Bring on the heat.' },
];

/** Build the preset buttons and call onPick(preset) when one is clicked. */
export function renderPresets(container, onPick) {
  container.innerHTML = '';
  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'preset';
    btn.dataset.id = p.id;
    btn.title = p.blurb;
    btn.textContent = p.label;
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
  if (v < 20) return 'tiny';
  if (v < 40) return 'low';
  if (v < 60) return 'medium';
  if (v < 80) return 'high';
  return 'epic';
}
