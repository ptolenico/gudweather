// i18n.js
// Tiny dependency-free translation layer. Strings live here keyed by short ids;
// `t(key)` returns the current language's string (falling back to English).
// The active language is detected from the browser, overridable by the user,
// and persisted in localStorage.

const LIVE = '<a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>';

export const LANGS = ['en', 'es', 'de'];

const STRINGS = {
  en: {
    'lang.name': 'English',
    title: '🌍 GudWeather — is it comf out there?',
    tag: 'how <em>comf</em> is it out there?',
    'panel.h': 'Your weather personality',
    'panel.sub': 'Pick a critter, or fine-tune below 👇',
    'cold.label': '🥶 Cold tolerance',
    'cold.lo': 'freeze easy',
    'cold.hi': 'polar bear',
    'heat.label': '🔥 Heat tolerance',
    'heat.lo': 'melt easy',
    'heat.hi': 'desert lizard',
    'toggle.emojis': '😎 Emojis',
    'toggle.heatmap': '🌡️ Heatmap',
    'toggle.spin': '🔄 Spin',
    'btn.locate': '📍 Fly to me',
    'btn.refresh': '🔁 Refresh',
    'legend.cold': '🥶 too cold',
    'legend.hot': 'too hot 🥵',
    'legend.mid': '😎 just right',
    loader: "Sniffing the planet's vibes…",
    'src.live': `live data · ${LIVE}`,
    'src.loading': '⏳ fetching live weather…',
    'src.updated': 'updated {when}',
    'src.stale': "⚠️ couldn't refresh — still showing data from {when}",
    'src.demo': "⚠️ can't get live weather — these are made-up demo numbers. We'll keep trying",
    'src.fcLoading': '⏳ fetching the forecast…',
    'src.fcError': '⚠️ no forecast right now — still showing today',
    'tt.demo': 'demo data',
    'tt.feels': '🌡️ feels',
    'tt.actual': '🌡️ actual',
    'tt.humidity': '💧 humidity',
    'tt.wind': '💨 wind',
    'tt.pressure': '📊 pressure',
    'tol.tiny': 'tiny',
    'tol.low': 'low',
    'tol.medium': 'medium',
    'tol.high': 'high',
    'tol.epic': 'epic',
    'preset.penguin.label': '🐧 Penguin',
    'preset.penguin.blurb': 'Cold? Never heard of her.',
    'preset.bear.label': '🐻 Bear',
    'preset.bear.blurb': 'Cosy in a snowstorm.',
    'preset.goldilocks.label': '😎 Goldilocks',
    'preset.goldilocks.blurb': 'Everything must be just right.',
    'preset.lizard.label': '🦎 Lizard',
    'preset.lizard.blurb': 'Bring on the heat.',
    'verdict.glacial': 'Absolutely glacial. Bring a yeti.',
    'verdict.coat': 'Brrr — proper coat weather.',
    'verdict.nippy': 'A touch nippy, grab a jumper.',
    'verdict.kiss': "Chef's kiss. Go outside!",
    'verdict.toasty': 'Pleasantly toasty.',
    'verdict.sweaty': 'Sweaty business out there.',
    'verdict.sun': 'Surface of the sun. Stay in.',
    'forecast.h': '📅 Forecast',
    'day.today': 'Today',
    'day.tomorrow': 'Tomorrow',
    'day.after': 'Day after',
    'spin.pause': 'Pause spin',
    'spin.play': 'Spin',
    'btn.emojis': 'Emojis',
  },

  es: {
    'lang.name': 'Español',
    title: '🌍 GudWeather — ¿cómo está la cosa allá afuera?',
    tag: '¿qué tan <em>chévere</em> está allá afuera?',
    'panel.h': 'Tu personalidad climática',
    'panel.sub': 'Escoge tu animalito, o dale tú mismo abajo 👇',
    'cold.label': '🥶 Aguante al frío',
    'cold.lo': 'muerto de frío',
    'cold.hi': 'oso polar',
    'heat.label': '🔥 Aguante al calor',
    'heat.lo': 'me derrito',
    'heat.hi': 'lagartija del desierto',
    'toggle.emojis': '😎 Emojis',
    'toggle.heatmap': '🌡️ Mapa de calor',
    'toggle.spin': '🔄 Giro',
    'btn.locate': '📍 Llévame allá',
    'btn.refresh': '🔁 Recargar',
    'legend.cold': '🥶 mucho frío',
    'legend.hot': 'mucho calor 🥵',
    'legend.mid': '😎 en su punto',
    loader: 'Captando la buena onda del planeta…',
    'src.live': `datos en vivo · ${LIVE}`,
    'src.loading': '⏳ buscando el clima en vivo…',
    'src.updated': 'actualizado {when}',
    'src.stale': '⚠️ no se pudo actualizar — estás viendo datos de {when}',
    'src.demo': '⚠️ no hay clima en vivo por ahora — estos números son inventados, de demo. Seguimos intentando',
    'src.fcLoading': '⏳ buscando el pronóstico…',
    'src.fcError': '⚠️ no hay pronóstico por ahora — sigues viendo el de hoy',
    'tt.demo': 'datos de demo',
    'tt.feels': '🌡️ se siente',
    'tt.actual': '🌡️ real',
    'tt.humidity': '💧 humedad',
    'tt.wind': '💨 viento',
    'tt.pressure': '📊 presión',
    'tol.tiny': 'poquito',
    'tol.low': 'bajito',
    'tol.medium': 'normal',
    'tol.high': 'alto',
    'tol.epic': 'crack',
    'preset.penguin.label': '🐧 Pingüino',
    'preset.penguin.blurb': '¿Frío? Ni en sueños.',
    'preset.bear.label': '🐻 Oso',
    'preset.bear.blurb': 'Calientito hasta en plena nevada.',
    'preset.goldilocks.label': '😎 Ricitos',
    'preset.goldilocks.blurb': 'Ni frío ni calor, en su punto.',
    'preset.lizard.label': '🦎 Lagartija',
    'preset.lizard.blurb': 'Que suba ese calorón.',
    'verdict.glacial': 'Un frío de locos. Saca la chamarra más gruesa. 🥶',
    'verdict.coat': 'Uy, qué frío, ¡abrígate bien!',
    'verdict.nippy': 'Está fresquito, ponte una chamarra.',
    'verdict.kiss': '¡Qué chévere! Sal ya a la calle. 😎',
    'verdict.toasty': 'Un calorcito sabroso, buena onda.',
    'verdict.sweaty': 'Uy, se suda como loco allá afuera.',
    'verdict.sun': 'Hace un calor de locos. Mejor quédate adentro.',
    'forecast.h': '📅 Pronóstico',
    'day.today': 'Hoy',
    'day.tomorrow': 'Mañana',
    'day.after': 'Pasado',
    'spin.pause': 'Parar el giro',
    'spin.play': 'Girar',
    'btn.emojis': 'Emojis',
  },

  de: {
    'lang.name': 'Deutsch',
    title: '🌍 GudWeather — wie angenehm ist es draußen?',
    tag: "wie <em>chillig</em> ist's da draußen?",
    'panel.h': 'Deine Wetter-Persönlichkeit',
    'panel.sub': 'Schnapp dir ein Tierchen oder dreh selbst dran 👇',
    'cold.label': '🥶 Kältetoleranz',
    'cold.lo': 'Frostbeule',
    'cold.hi': 'Eisbär',
    'heat.label': '🔥 Hitzetoleranz',
    'heat.lo': 'schnell am Schwitzen',
    'heat.hi': 'Wüstenechse',
    'toggle.emojis': '😎 Emojis',
    'toggle.heatmap': '🌡️ Heatmap',
    'toggle.spin': '🔄 Drehung',
    'btn.locate': '📍 Zu mir',
    'btn.refresh': '🔁 Aktualisieren',
    'legend.cold': '🥶 zu kalt',
    'legend.hot': 'zu heiß 🥵',
    'legend.mid': '😎 genau richtig',
    loader: 'Wir schnuppern die Vibes des Planeten…',
    'src.live': `Live-Daten · ${LIVE}`,
    'src.loading': '⏳ lade Live-Wetter…',
    'src.updated': 'aktualisiert {when}',
    'src.stale': '⚠️ Aktualisierung fehlgeschlagen — du siehst Daten von {when}',
    'src.demo': '⚠️ gerade kein Live-Wetter — das sind erfundene Demo-Werte. Wir versuchen es weiter',
    'src.fcLoading': '⏳ lade Vorhersage…',
    'src.fcError': '⚠️ gerade keine Vorhersage — du siehst weiterhin heute',
    'tt.demo': 'Demo-Daten',
    'tt.feels': '🌡️ gefühlt',
    'tt.actual': '🌡️ tatsächlich',
    'tt.humidity': '💧 Luftfeuchte',
    'tt.wind': '💨 Wind',
    'tt.pressure': '📊 Druck',
    'tol.tiny': 'winzig',
    'tol.low': 'gering',
    'tol.medium': 'mittel',
    'tol.high': 'hoch',
    'tol.epic': 'episch',
    'preset.penguin.label': '🐧 Pinguin',
    'preset.penguin.blurb': 'Kälte? Kenn ich nicht.',
    'preset.bear.label': '🐻 Bär',
    'preset.bear.blurb': 'Gemütlich selbst im Schneesturm.',
    'preset.goldilocks.label': '😎 Goldlöckchen',
    'preset.goldilocks.blurb': 'Muss alles tip-top passen.',
    'preset.lizard.label': '🦎 Echse',
    'preset.lizard.blurb': 'Her mit der Affenhitze.',
    'verdict.glacial': 'Eiskalt. Hol den Yeti. 🥶',
    'verdict.coat': 'Brrr — dicke Jacke raus.',
    'verdict.nippy': "Bisschen frisch, zieh 'nen Pulli über.",
    'verdict.kiss': 'Mega. Ab nach draußen!',
    'verdict.toasty': 'Angenehm warm, passt.',
    'verdict.sweaty': 'Da kommt man schön ins Schwitzen.',
    'verdict.sun': 'Affenhitze pur. Bleib drin.',
    'forecast.h': '📅 Vorhersage',
    'day.today': 'Heute',
    'day.tomorrow': 'Morgen',
    'day.after': 'Übermorgen',
    'spin.pause': 'Pause',
    'spin.play': 'Drehen',
    'btn.emojis': 'Emojis',
  },
};

const STORE_KEY = 'gudweather:lang';
let current = detectLang();
const listeners = new Set();

function detectLang() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved && LANGS.includes(saved)) return saved;
  } catch {
    /* ignore */
  }
  const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
  return LANGS.includes(nav) ? nav : 'en';
}

/** Translate a key for the current language (English fallback, key as last resort). */
export function t(key) {
  return STRINGS[current][key] ?? STRINGS.en[key] ?? key;
}

/** "3 minutes ago" in the current language. */
export function timeAgo(ts) {
  const minutes = Math.max(0, Math.round((Date.now() - ts) / 60000));
  const rtf = new Intl.RelativeTimeFormat(current, { numeric: 'auto' });
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  if (minutes < 48 * 60) return rtf.format(-Math.round(minutes / 60), 'hour');
  return rtf.format(-Math.round(minutes / 1440), 'day');
}

export function getLang() {
  return current;
}

export function langName(code) {
  return STRINGS[code]?.['lang.name'] ?? code;
}

export function setLang(code) {
  if (!LANGS.includes(code) || code === current) return;
  current = code;
  try {
    localStorage.setItem(STORE_KEY, code);
  } catch {
    /* ignore */
  }
  applyStaticTranslations();
  listeners.forEach((fn) => fn(code));
}

/** Register a callback fired whenever the language changes. */
export function onLangChange(fn) {
  listeners.add(fn);
}

/** Fill every [data-i18n] / [data-i18n-html] element + document title/lang. */
export function applyStaticTranslations(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.title = t('title');
  document.documentElement.lang = current;
}
