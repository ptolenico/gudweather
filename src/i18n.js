// i18n.js
// Tiny dependency-free translation layer. Strings live here keyed by short ids;
// `t(key)` returns the current language's string (falling back to English).
// The active language is detected from the browser, overridable by the user,
// and persisted in localStorage.

const LIVE = '<a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>';

export const LANGS = ['en', 'es', 'fr', 'de', 'ru', 'zh'];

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
    loader: 'Sniffing the planet’s vibes…',
    'src.live': `live data · ${LIVE}`,
    'src.cached': ' (cached)',
    'src.demo': '⚠️ rate-limited — showing a synthetic demo planet, try Refresh in a minute',
    'src.error': 'Could not load weather 😬',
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
    'verdict.kiss': 'Chef’s kiss. Go outside!',
    'verdict.toasty': 'Pleasantly toasty.',
    'verdict.sweaty': 'Sweaty business out there.',
    'verdict.sun': 'Surface of the sun. Stay in.',
  },

  es: {
    'lang.name': 'Español',
    title: '🌍 GudWeather — ¿qué tal se está ahí fuera?',
    tag: '¿qué tan <em>a gusto</em> se está ahí fuera?',
    'panel.h': 'Tu personalidad climática',
    'panel.sub': 'Elige un bicho o ajusta abajo 👇',
    'cold.label': '🥶 Tolerancia al frío',
    'cold.lo': 'me congelo',
    'cold.hi': 'oso polar',
    'heat.label': '🔥 Tolerancia al calor',
    'heat.lo': 'me derrito',
    'heat.hi': 'lagarto del desierto',
    'toggle.emojis': '😎 Emojis',
    'toggle.heatmap': '🌡️ Mapa de calor',
    'toggle.spin': '🔄 Giro',
    'btn.locate': '📍 Ir a mí',
    'btn.refresh': '🔁 Actualizar',
    'legend.cold': '🥶 mucho frío',
    'legend.hot': 'mucho calor 🥵',
    'legend.mid': '😎 perfecto',
    loader: 'Olfateando el ambiente del planeta…',
    'src.live': `datos en vivo · ${LIVE}`,
    'src.cached': ' (en caché)',
    'src.demo': '⚠️ límite alcanzado — mostrando un planeta de demostración, prueba Actualizar en un minuto',
    'src.error': 'No se pudo cargar el clima 😬',
    'tt.feels': '🌡️ sensación',
    'tt.actual': '🌡️ real',
    'tt.humidity': '💧 humedad',
    'tt.wind': '💨 viento',
    'tt.pressure': '📊 presión',
    'tol.tiny': 'mínima',
    'tol.low': 'baja',
    'tol.medium': 'media',
    'tol.high': 'alta',
    'tol.epic': 'épica',
    'preset.penguin.label': '🐧 Pingüino',
    'preset.penguin.blurb': '¿Frío? Ni lo conozco.',
    'preset.bear.label': '🐻 Oso',
    'preset.bear.blurb': 'Cómodo en plena tormenta de nieve.',
    'preset.goldilocks.label': '😎 Ricitos',
    'preset.goldilocks.blurb': 'Todo en su punto justo.',
    'preset.lizard.label': '🦎 Lagarto',
    'preset.lizard.blurb': 'Que venga el calor.',
    'verdict.glacial': 'Glacial total. Trae un yeti.',
    'verdict.coat': 'Brrr — clima de buen abrigo.',
    'verdict.nippy': 'Algo fresco, ponte un jersey.',
    'verdict.kiss': 'De maravilla. ¡Sal a la calle!',
    'verdict.toasty': 'Agradablemente calentito.',
    'verdict.sweaty': 'Cosa sudorosa ahí fuera.',
    'verdict.sun': 'La superficie del sol. Quédate dentro.',
  },

  fr: {
    'lang.name': 'Français',
    title: '🌍 GudWeather — fait-il bon dehors ?',
    tag: 'à quel point fait-il <em>bon</em> dehors ?',
    'panel.h': 'Ta personnalité météo',
    'panel.sub': 'Choisis une bestiole ou règle en dessous 👇',
    'cold.label': '🥶 Tolérance au froid',
    'cold.lo': 'gèle vite',
    'cold.hi': 'ours polaire',
    'heat.label': '🔥 Tolérance à la chaleur',
    'heat.lo': 'fond vite',
    'heat.hi': 'lézard du désert',
    'toggle.emojis': '😎 Émojis',
    'toggle.heatmap': '🌡️ Carte de chaleur',
    'toggle.spin': '🔄 Rotation',
    'btn.locate': '📍 Aller à moi',
    'btn.refresh': '🔁 Actualiser',
    'legend.cold': '🥶 trop froid',
    'legend.hot': 'trop chaud 🥵',
    'legend.mid': '😎 parfait',
    loader: 'On renifle l’ambiance de la planète…',
    'src.live': `données en direct · ${LIVE}`,
    'src.cached': ' (en cache)',
    'src.demo': '⚠️ limite atteinte — planète de démo affichée, réessaie Actualiser dans une minute',
    'src.error': 'Impossible de charger la météo 😬',
    'tt.feels': '🌡️ ressenti',
    'tt.actual': '🌡️ réel',
    'tt.humidity': '💧 humidité',
    'tt.wind': '💨 vent',
    'tt.pressure': '📊 pression',
    'tol.tiny': 'minime',
    'tol.low': 'faible',
    'tol.medium': 'moyenne',
    'tol.high': 'élevée',
    'tol.epic': 'épique',
    'preset.penguin.label': '🐧 Manchot',
    'preset.penguin.blurb': 'Le froid ? Connais pas.',
    'preset.bear.label': '🐻 Ours',
    'preset.bear.blurb': 'À l’aise dans une tempête de neige.',
    'preset.goldilocks.label': '😎 Boucle d’or',
    'preset.goldilocks.blurb': 'Tout doit être parfait.',
    'preset.lizard.label': '🦎 Lézard',
    'preset.lizard.blurb': 'Vivement la chaleur.',
    'verdict.glacial': 'Totalement glacial. Apporte un yéti.',
    'verdict.coat': 'Brrr — un vrai temps à manteau.',
    'verdict.nippy': 'Un peu frais, prends un pull.',
    'verdict.kiss': 'Parfait. Sors dehors !',
    'verdict.toasty': 'Agréablement chaud.',
    'verdict.sweaty': 'Ça transpire dehors.',
    'verdict.sun': 'La surface du soleil. Reste à l’intérieur.',
  },

  de: {
    'lang.name': 'Deutsch',
    title: '🌍 GudWeather — wie angenehm ist es draußen?',
    tag: 'wie <em>angenehm</em> ist es da draußen?',
    'panel.h': 'Deine Wetter-Persönlichkeit',
    'panel.sub': 'Wähle ein Tierchen oder stell unten fein ein 👇',
    'cold.label': '🥶 Kältetoleranz',
    'cold.lo': 'friere schnell',
    'cold.hi': 'Eisbär',
    'heat.label': '🔥 Hitzetoleranz',
    'heat.lo': 'schmelze schnell',
    'heat.hi': 'Wüstenechse',
    'toggle.emojis': '😎 Emojis',
    'toggle.heatmap': '🌡️ Heatmap',
    'toggle.spin': '🔄 Drehung',
    'btn.locate': '📍 Zu mir',
    'btn.refresh': '🔁 Aktualisieren',
    'legend.cold': '🥶 zu kalt',
    'legend.hot': 'zu heiß 🥵',
    'legend.mid': '😎 genau richtig',
    loader: 'Wir erschnüffeln die Stimmung des Planeten…',
    'src.live': `Live-Daten · ${LIVE}`,
    'src.cached': ' (zwischengespeichert)',
    'src.demo': '⚠️ Limit erreicht — zeige einen Demo-Planeten, versuch es in einer Minute mit Aktualisieren',
    'src.error': 'Wetter konnte nicht geladen werden 😬',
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
    'preset.penguin.blurb': 'Kälte? Nie gehört.',
    'preset.bear.label': '🐻 Bär',
    'preset.bear.blurb': 'Gemütlich im Schneesturm.',
    'preset.goldilocks.label': '😎 Goldlöckchen',
    'preset.goldilocks.blurb': 'Alles muss genau richtig sein.',
    'preset.lizard.label': '🦎 Echse',
    'preset.lizard.blurb': 'Her mit der Hitze.',
    'verdict.glacial': 'Absolut eisig. Bring einen Yeti mit.',
    'verdict.coat': 'Brrr — echtes Mantelwetter.',
    'verdict.nippy': 'Etwas frisch, schnapp dir einen Pulli.',
    'verdict.kiss': 'Perfekt. Geh raus!',
    'verdict.toasty': 'Angenehm warm.',
    'verdict.sweaty': 'Da kommt man ins Schwitzen.',
    'verdict.sun': 'Sonnenoberfläche. Bleib drin.',
  },

  ru: {
    'lang.name': 'Русский',
    title: '🌍 GudWeather — как там, комфортно?',
    tag: 'насколько <em>комфортно</em> там снаружи?',
    'panel.h': 'Ваш погодный характер',
    'panel.sub': 'Выберите зверька или настройте ниже 👇',
    'cold.label': '🥶 Стойкость к холоду',
    'cold.lo': 'быстро мёрзну',
    'cold.hi': 'белый медведь',
    'heat.label': '🔥 Стойкость к жаре',
    'heat.lo': 'быстро таю',
    'heat.hi': 'пустынная ящерица',
    'toggle.emojis': '😎 Эмодзи',
    'toggle.heatmap': '🌡️ Тепловая карта',
    'toggle.spin': '🔄 Вращение',
    'btn.locate': '📍 Найти меня',
    'btn.refresh': '🔁 Обновить',
    'legend.cold': '🥶 слишком холодно',
    'legend.hot': 'слишком жарко 🥵',
    'legend.mid': '😎 в самый раз',
    loader: 'Принюхиваемся к настроению планеты…',
    'src.live': `данные в реальном времени · ${LIVE}`,
    'src.cached': ' (из кэша)',
    'src.demo': '⚠️ превышен лимит — показываем демо-планету, попробуйте Обновить через минуту',
    'src.error': 'Не удалось загрузить погоду 😬',
    'tt.feels': '🌡️ ощущается',
    'tt.actual': '🌡️ фактически',
    'tt.humidity': '💧 влажность',
    'tt.wind': '💨 ветер',
    'tt.pressure': '📊 давление',
    'tol.tiny': 'крошечная',
    'tol.low': 'низкая',
    'tol.medium': 'средняя',
    'tol.high': 'высокая',
    'tol.epic': 'эпичная',
    'preset.penguin.label': '🐧 Пингвин',
    'preset.penguin.blurb': 'Холод? Не знаю такого.',
    'preset.bear.label': '🐻 Медведь',
    'preset.bear.blurb': 'Уютно даже в метель.',
    'preset.goldilocks.label': '😎 Златовласка',
    'preset.goldilocks.blurb': 'Всё должно быть идеально.',
    'preset.lizard.label': '🦎 Ящерица',
    'preset.lizard.blurb': 'Давайте жару.',
    'verdict.glacial': 'Абсолютно ледяно. Зовите йети.',
    'verdict.coat': 'Бррр — погода для тёплого пальто.',
    'verdict.nippy': 'Слегка прохладно, накиньте свитер.',
    'verdict.kiss': 'Идеально. Выходите на улицу!',
    'verdict.toasty': 'Приятно тепло.',
    'verdict.sweaty': 'Жарковато, можно вспотеть.',
    'verdict.sun': 'Поверхность солнца. Сидите дома.',
  },

  zh: {
    'lang.name': '中文',
    title: '🌍 GudWeather — 外面舒服吗？',
    tag: '外面到底有多<em>舒服</em>？',
    'panel.h': '你的天气性格',
    'panel.sub': '选个小动物，或在下方微调 👇',
    'cold.label': '🥶 抗寒能力',
    'cold.lo': '怕冷',
    'cold.hi': '北极熊',
    'heat.label': '🔥 抗热能力',
    'heat.lo': '怕热',
    'heat.hi': '沙漠蜥蜴',
    'toggle.emojis': '😎 表情',
    'toggle.heatmap': '🌡️ 热力图',
    'toggle.spin': '🔄 旋转',
    'btn.locate': '📍 定位到我',
    'btn.refresh': '🔁 刷新',
    'legend.cold': '🥶 太冷',
    'legend.hot': '太热 🥵',
    'legend.mid': '😎 刚刚好',
    loader: '正在感受地球的氛围…',
    'src.live': `实时数据 · ${LIVE}`,
    'src.cached': '（缓存）',
    'src.demo': '⚠️ 请求过于频繁 — 正在显示演示星球，请一分钟后点击刷新',
    'src.error': '无法加载天气 😬',
    'tt.feels': '🌡️ 体感',
    'tt.actual': '🌡️ 实际',
    'tt.humidity': '💧 湿度',
    'tt.wind': '💨 风速',
    'tt.pressure': '📊 气压',
    'tol.tiny': '极低',
    'tol.low': '低',
    'tol.medium': '中',
    'tol.high': '高',
    'tol.epic': '超强',
    'preset.penguin.label': '🐧 企鹅',
    'preset.penguin.blurb': '冷？没听说过。',
    'preset.bear.label': '🐻 熊',
    'preset.bear.blurb': '暴风雪里也舒服。',
    'preset.goldilocks.label': '😎 金发姑娘',
    'preset.goldilocks.blurb': '一切都要刚刚好。',
    'preset.lizard.label': '🦎 蜥蜴',
    'preset.lizard.blurb': '热浪尽管来。',
    'verdict.glacial': '冷到冰川级。带上雪人吧。',
    'verdict.coat': '冷飕飕——该穿厚外套了。',
    'verdict.nippy': '有点凉，加件毛衣。',
    'verdict.kiss': '完美。快出门吧！',
    'verdict.toasty': '暖洋洋的，很舒服。',
    'verdict.sweaty': '外面热得直冒汗。',
    'verdict.sun': '太阳表面级别。待在家吧。',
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
