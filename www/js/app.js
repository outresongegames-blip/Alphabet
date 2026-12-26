/* L'Alphabet Magique — application complète (FR / AR)
   Tout tourne hors ligne. Aucune donnée ne quitte l'appareil. */
(() => {
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const rand = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rand(a.length)];
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const MEDIA = window.MEDIA || { audio: {}, music: [], img: {} };

/* ---------------- état et sauvegarde ---------------- */
const SAVE_KEY = 'alphabet_magique_v2';
const DEFAULT = { lang: null, seenIntro: false, settings: { voice: 1, music: 0.5, sfx: 0.8, upper: true, muted: false }, prog: { fr: {}, ar: {} }, drawings: [] };
let S;
try { S = Object.assign({}, DEFAULT, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); S.settings = Object.assign({}, DEFAULT.settings, S.settings); S.prog = Object.assign({ fr: {}, ar: {} }, S.prog); }
catch (e) { S = JSON.parse(JSON.stringify(DEFAULT)); }
const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* stockage plein : on continue sans sauver */ } };

let C, T, LANG; // contenu, textes, langue
function setLang(l) {
  LANG = l; S.lang = l; save();
  C = window.CONTENT[l]; T = window.I18N[l];
  document.documentElement.lang = l; document.documentElement.dir = C.dir;
  document.body.classList.toggle('ar', l === 'ar');
  document.title = T.appTitle;
  $('#rotate-text').textContent = T.rotate;
  $('#btn-case').style.display = l === 'fr' ? '' : 'none';
}
const glyph = (L) => LANG === 'fr' ? (S.settings.upper ? L.g : L.lo) : L.g;
function star(letterId, kind) {
  const p = S.prog[LANG][letterId] || (S.prog[LANG][letterId] = {});
  const isNew = !p[kind]; p[kind] = 1; save();
  return isNew;
}
const starsOf = (id) => { const p = S.prog[LANG][id] || {}; return (p.seen ? 1 : 0) + (p.trace ? 1 : 0) + (p.found ? 1 : 0); };

/* ---------------- audio ---------------- */
const Audio_ = {
  ctx: null, voice: null, voiceQueue: [], music: null, musicKey: null, timers: new Set(),
  init() {
    if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) this.ctx = new AC(); }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  vol(kind) { return S.settings.muted ? 0 : S.settings[kind]; },
  path(key) { return `assets/audio/${LANG}/${key}.mp3`; },
  has(key) { return !!(MEDIA.audio[LANG] && MEDIA.audio[LANG][key]); },
  /* Règle : la voix passe toujours en premier.
     - un bruitage court se joue, puis la voix démarre quand il n'est plus audible ;
     - un bruitage lancé pendant que quelqu'un parle est joué très bas ;
     - dès que la voix démarre, tout ce qui sonne encore (bruitage, jingle, musique) est baissé. */
  fx: new Set(), jing: null, sfxUntil: 0, SFX_MAX: 900,
  sfx(name) {
    const v = this.vol('sfx'); if (!v) return;
    const list = MEDIA.audio.sfx && MEDIA.audio.sfx[name];
    if (!list) return;
    const f = pick(list), talking = this.speaking();
    const a = new Audio(`assets/audio/sfx/${f}.mp3`); a.base = v; a.volume = v * (talking ? 0.2 : 1);
    this.fx.add(a); a.onended = a.onerror = () => this.fx.delete(a);
    a.play().catch(() => this.fx.delete(a));
    const d = Math.min(this.SFX_MAX, (MEDIA.dur && MEDIA.dur[f]) || 300);
    this.sfxUntil = Math.max(this.sfxUntil, performance.now() + d + 80);
  },
  speaking() { return !!this.voice || !!this.ttsOn; },
  mix() { // niveaux de tout ce qui accompagne la voix
    const talk = this.speaking();
    this.fx.forEach((a) => { if (talk) a.volume = a.base * 0.2; });
    if (this.jing) this.jing.volume = this.jing.base * (talk ? 0.2 : 1);
    if (this.music) this.music.volume = this.vol('music') * (talk || this.jing ? 0.12 : 0.45);
  },
  /* Une seule voix à la fois. keys : liste de clés de fichiers ; fallback : texte lu par la voix de l'appareil si un fichier manque.
     La promesse rend true si tout a été dit, false si une autre voix a pris la place. */
  say(keys, fallback) {
    this.stopVoice();
    if (!Array.isArray(keys)) keys = [keys];
    this.voiceQueue = keys.filter(Boolean).map((k, i) => ({ k, t: i === keys.length - 1 ? fallback : null }));
    const t = this._vt;
    const start = () => { if (t !== this._vt) return; const w = this.sfxUntil - performance.now(); if (w > 10) setTimeout(start, w); else this._next(); };
    return new Promise((res) => { this._onDone = res; setTimeout(start, 0); });
  },
  /* consigne d'accueil d'un écran : ne coupe jamais l'enfant s'il a déjà commencé */
  hint(name, fb, ms = 300) { const t = this._vt; this.later(() => { if (t === this._vt) plume(name, fb); }, ms); },
  _next() {
    const it = this.voiceQueue.shift();
    if (!it) { this.voice = null; this.mix(); const r = this._onDone; this._onDone = null; r && r(true); return; }
    const v = this.vol('voice');
    if (!v) { this.voiceQueue = []; this._next(); return; }
    if (!this.has(it.k)) { const t = this._vt; this.tts(it.t, () => { if (t === this._vt) this._next(); }); return; }
    const a = new Audio(this.path(it.k)); a.volume = v; this.voice = a; this.mix();
    const t = this._vt; let once = false;
    const step = (f) => () => { if (once || t !== this._vt) return; once = true; f(); };
    a.onended = step(() => this._next());
    a.onerror = step(() => { this.voice = null; this.tts(it.t, () => { if (t === this._vt) this._next(); }); });
    a.play().catch(step(() => this._next()));
  },
  tts(text, done) {
    if (!text || !('speechSynthesis' in window) || !this.vol('voice')) { done(); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LANG === 'ar' ? 'ar-SA' : 'fr-FR'; u.rate = 0.9; u.volume = this.vol('voice');
    const v = speechSynthesis.getVoices().find((x) => x.lang.startsWith(LANG));
    if (v) u.voice = v;
    this.ttsOn = true; this.mix(); u.onend = u.onerror = () => { this.ttsOn = false; this.mix(); done(); };
    speechSynthesis.speak(u);
  },
  stopVoice(leaving) {
    this._vt = (this._vt || 0) + 1; this.voiceQueue = [];
    if (this.voice) { this.voice.onended = null; this.voice.onerror = null; this.voice.pause(); this.voice = null; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.ttsOn = false; this.mix();
    const r = this._onDone; this._onDone = null;
    if (r && !leaving) r(false); // en quittant l'écran, la suite prévue est abandonnée
  },
  playMusic(key, loop = true) {
    if (this.musicKey === key && this.music) return;
    this.stopMusic();
    if (!MEDIA.music.includes(key)) return;
    const a = new Audio(`assets/music/${key}.mp3`); a.loop = loop;
    this.music = a; this.musicKey = key; this.mix(); a.play().catch(() => {});
  },
  jingle(key) {
    if (!MEDIA.music.includes(key) || !this.vol('music')) return false;
    this.stopJingle();
    const a = new Audio(`assets/music/${key}.mp3`); a.base = Math.min(1, this.vol('music') * 1.4 + 0.1); a.key = key;
    this.jing = a; this.mix();
    const end = () => { if (this.jing === a) { this.jing = null; this.mix(); } };
    a.onended = end; a.onerror = end; a.play().catch(end);
    if (key !== 'intro') this.sfxUntil = performance.now() + 1600; // on laisse éclater la victoire, puis Plume parle par-dessus la musique baissée
    return true;
  },
  stopJingle() { if (this.jing) { const a = this.jing; this.jing = null; a.pause(); this.mix(); } },
  stopMusic() { if (this.music) { this.music.pause(); this.music = null; } this.musicKey = null; },
  later(fn, ms) { const gen = SCREEN_GEN; const id = setTimeout(() => { this.timers.delete(id); if (gen === SCREEN_GEN) fn(); }, ms); this.timers.add(id); return id; },
  clearTimers() { this.timers.forEach(clearTimeout); this.timers.clear(); }
};
const A = Audio_;
let SCREEN_GEN = 0;
const plume = (name, fb) => A.say((LANG === 'ar' ? 'ar_plume_' : 'voix_plume_') + name, fb);
const keyLettre = (L) => LANG === 'ar' ? 'ar_lettre_' + L.id : 'voix_lettre_' + L.id;
const keySon = (L) => LANG === 'ar' ? 'ar_son_' + L.id : 'voix_son_' + L.id;
const keyQuiz = (L) => LANG === 'ar' ? 'ar_quiz_' + L.id : 'voix_quiz_' + L.id;
const keyBulles = (L) => LANG === 'ar' ? 'ar_bulles_' + L.id : 'voix_bulles_' + L.id;
const sayLetter = (L) => A.say(keyLettre(L), L.name);
const sayWord = (w) => A.say(w.a, w.w);
const imgSrc = (k) => `assets/img/mots/${k}.webp`;
const hasImg = (k) => !MEDIA.img.mots || MEDIA.img.mots.includes(k);
const wordsWithImg = (L) => L.words.filter((w) => hasImg(w.img));

/* ---------------- Plume (mascotte) ---------------- */
function plumePose(pose, ms = 1800) {
  const b = $('#plume-bubble'); $('#plume-img').src = `assets/img/plume/${pose}.webp`;
  b.classList.remove('hidden'); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  clearTimeout(plumePose.t); plumePose.t = setTimeout(() => b.classList.add('hidden'), ms);
}

/* ---------------- confettis ---------------- */
const Confetti = {
  c: null, x: null, p: [], run: false,
  init() { this.c = $('#confetti'); this.x = this.c.getContext('2d'); const r = () => { this.c.width = innerWidth; this.c.height = innerHeight; }; r(); addEventListener('resize', r); },
  fire(n = 70) {
    const cols = ['#ff4757', '#2ed573', '#1e90ff', '#ffa502', '#9b59b6', '#fed330'];
    for (let i = 0; i < n; i++) this.p.push({ x: innerWidth / 2 + (Math.random() - 0.5) * 300, y: innerHeight * 0.45, vx: (Math.random() - 0.5) * 15, vy: -Math.random() * 13 - 5, s: Math.random() * 10 + 6, c: pick(cols), r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, o: 1 });
    if (!this.run) { this.run = true; this.loop(); }
  },
  loop() {
    const x = this.x; x.clearRect(0, 0, this.c.width, this.c.height);
    this.p = this.p.filter((p) => p.o > 0 && p.y < this.c.height + 20);
    for (const p of this.p) { p.x += p.vx; p.y += p.vy; p.vy += 0.38; p.r += p.vr; p.o -= 0.01; x.save(); x.globalAlpha = p.o; x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.6); x.restore(); }
    if (this.p.length) requestAnimationFrame(() => this.loop()); else { this.run = false; x.clearRect(0, 0, this.c.width, this.c.height); }
  }
};
function celebrate(n, big) { if (!big || !A.jingle('victoire')) A.sfx(big ? 'fanfare' : 'reussite'); Confetti.fire(n); plumePose('cheering'); }

/* ---------------- navigation ---------------- */
const stage = () => $('#stage');
let current = null;
const GAMES = ['cards', 'trace', 'bubbles', 'puzzle', 'memory', 'syllables', 'voice', 'stickers', 'quiz', 'songs'];
const ICONS = { cards: '🔤', trace: '✏️', bubbles: '🫧', puzzle: '🧩', memory: '🎴', syllables: '🎹', voice: '🎙️', stickers: '🏷️', quiz: '🎯', songs: '🎵', album: '📒' };
const SCREENS = {};

const MUSIC = { home: 'accueil', lang: 'accueil', cards: 'cartes', trace: 'trace', bubbles: 'bulles', puzzle: 'puzzle', memory: 'memory', syllables: 'syllabes', stickers: 'atelier', quiz: 'quiz', album: 'album' };
function musicFor(name) {
  let k = MUSIC[name]; if (!k) return null;
  if (LANG === 'ar' && (name === 'home' || name === 'lang')) k = 'accueil_ar';
  if (LANG === 'ar' && name === 'cards') k = 'jeu_ar';
  if (!MEDIA.music.includes(k)) k = name === 'home' || name === 'album' ? 'accueil' : (LANG === 'ar' && MEDIA.music.includes('jeu_ar') ? 'jeu_ar' : 'jeu');
  return k;
}
function go(name, arg) {
  SCREEN_GEN++;
  if (current && current.stop) current.stop();
  A.stopVoice(true); A.clearTimers(); if (!(A.jing && A.jing.key === 'intro' && name === 'home')) A.stopJingle();
  stage().innerHTML = ''; stage().className = 'screen-' + name;
  const isHome = name === 'home' || name === 'lang';
  $('#topbar').classList.toggle('hidden', isHome);
  $('#screen-title').textContent = isHome ? '' : (T.games[name] || T[name] || '');
  if (!isHome) A.sfx('glisse');
  current = SCREENS[name](arg) || {};
  A.playMusic(musicFor(name));
  if (name === 'songs') A.stopMusic();
}

/* ---------------- écran langue ---------------- */
SCREENS.lang = () => {
  const s = stage();
  const box = el('div', 'lang-box');
  box.append(el('img', 'lang-plume'));
  box.firstChild.src = 'assets/img/plume/welcome.webp';
  box.append(el('h2', '', 'Choisis ta langue · اِخْتَرْ لُغَتَكَ'));
  const row = el('div', 'lang-row');
  for (const [l, lab, sub] of [['fr', 'Français', 'A B C'], ['ar', 'العربية', 'أ ب ت']]) {
    const b = el('button', 'lang-btn', `<span class="big">${sub}</span><span>${lab}</span>`);
    b.onclick = () => { A.init(); setLang(l); go('home'); };
    row.append(b);
  }
  box.append(row); s.append(box);
};

/* ---------------- accueil ---------------- */
SCREENS.home = () => {
  const s = stage();
  const head = el('div', 'home-head');
  const logo = el('div', 'home-logo');
  const pl = el('img', 'home-plume'); pl.src = 'assets/img/plume/welcome.webp'; pl.alt = 'Plume';
  pl.onclick = () => { A.sfx('hibou'); plume(S.seenIntro ? 'accueil_retour' : 'accueil_bienvenue'); };
  logo.append(pl, el('h1', '', T.appTitle)); head.append(logo);
  const tools = el('div', 'home-tools');
  const snd = el('button', 'round-btn', `<img src="assets/img/ui/${S.settings.muted ? 'son_coupe' : 'son_actif'}.webp" alt="">`);
  snd.onclick = () => { toggleMute(); snd.firstChild.src = `assets/img/ui/${S.settings.muted ? 'son_coupe' : 'son_actif'}.webp`; };
  const par = el('button', 'round-btn parents-btn', '⚙️'); par.setAttribute('aria-label', T.parents);
  holdToOpen(par, () => openParents());
  tools.append(snd, par); head.append(tools); s.append(head);

  const grid = el('div', 'home-grid');
  for (const g of [...GAMES, 'album']) {
    const t = el('button', 'tile tile-' + g);
    const ic = MEDIA.img.tiles && MEDIA.img.tiles.includes(g) ? `<img src="assets/img/tiles/${g}.webp" alt="">` : `<span class="emo">${ICONS[g]}</span>`;
    t.innerHTML = `${ic}<span class="lab">${T.games[g]}</span>`;
    t.onclick = () => { A.init(); A.sfx('clic'); go(g); };
    grid.append(t);
  }
  s.append(grid);
  A.later(() => { plume(S.seenIntro ? 'accueil_retour' : 'accueil_bienvenue'); S.seenIntro = true; save(); }, 400);
};

function holdToOpen(btn, fn) {
  let t; const start = (e) => { e.preventDefault(); btn.classList.add('holding'); t = setTimeout(() => { btn.classList.remove('holding'); fn(); }, 2500); };
  const end = () => { clearTimeout(t); btn.classList.remove('holding'); };
  btn.addEventListener('pointerdown', start); btn.addEventListener('pointerup', end); btn.addEventListener('pointerleave', end);
  btn.addEventListener('click', () => { if (!btn.classList.contains('holding')) toast(T.parentsHold); });
}
function toast(msg) { const t = el('div', 'toast', msg); document.body.append(t); setTimeout(() => t.remove(), 2200); }
function toggleMute() { S.settings.muted = !S.settings.muted; save(); if (S.settings.muted) { A.stopVoice(); A.stopJingle(); A.fx.forEach((a) => a.pause()); A.fx.clear(); A.stopMusic(); } $('#sound-img').src = `assets/img/ui/${S.settings.muted ? 'son_coupe' : 'son_actif'}.webp`; }

/* ---------------- 1. Abécédaire ---------------- */
SCREENS.cards = () => {
  const s = stage();
  const grid = el('div', 'letters-grid');
  C.letters.forEach((L) => {
    const w = wordsWithImg(L)[0] || L.words[0];
    const c = el('button', 'letter-card');
    c.style.setProperty('--c', L.color);
    c.innerHTML = `<span class="lc-glyph">${glyph(L)}</span><img src="${imgSrc(w.img)}" alt="" loading="lazy"><span class="lc-stars">${'★'.repeat(starsOf(L.id))}</span>`;
    c.onclick = () => { A.sfx('clic'); openLetter(L); };
    grid.append(c);
  });
  s.append(grid);
  A.hint('abecedaire_consigne', '');
};

function openLetter(L) {
  star(L.id, 'seen');
  const words = wordsWithImg(L).length ? wordsWithImg(L) : L.words;
  let i = 0;
  const m = el('div', 'modal');
  const card = el('div', 'modal-card');
  card.style.setProperty('--c', L.color);
  card.innerHTML = `
    <button class="close-x" aria-label="${T.close}">✕</button>
    <div class="mc-top"><span class="mc-glyph">${glyph(L)}</span>${LANG === 'fr' ? `<span class="mc-lo">${S.settings.upper ? L.lo : L.g}</span>` : ''}</div>
    <div class="mc-word-row">
      <button class="round-btn mc-prev"><img src="assets/img/ui/${LANG === 'ar' ? 'suivant' : 'precedent'}.webp" alt=""></button>
      <figure class="mc-fig"><img alt=""><figcaption></figcaption></figure>
      <button class="round-btn mc-next"><img src="assets/img/ui/${LANG === 'ar' ? 'precedent' : 'suivant'}.webp" alt=""></button>
    </div>
    <div class="mc-actions">
      <button class="pill p-blue b-name">🔊 ${T.name}</button>
      <button class="pill p-pink b-son">🎵 ${T.sound}</button>
      <button class="pill p-green b-word">🗣️ ${T.word}</button>
      <button class="pill p-orange b-trace">✏️ ${T.traceIt}</button>
    </div>`;
  const show = () => { const w = words[i]; card.querySelector('.mc-fig img').src = imgSrc(w.img); card.querySelector('figcaption').innerHTML = highlightFirst(w.w); };
  card.querySelector('.mc-prev').onclick = () => { i = (i - 1 + words.length) % words.length; show(); A.sfx('carte'); sayWord(words[i]); };
  card.querySelector('.mc-next').onclick = () => { i = (i + 1) % words.length; show(); A.sfx('carte'); sayWord(words[i]); };
  card.querySelector('.b-name').onclick = () => sayLetter(L);
  card.querySelector('.b-son').onclick = () => A.say(keySon(L), L.name);
  card.querySelector('.b-word').onclick = () => sayWord(words[i]);
  card.querySelector('.b-trace').onclick = () => { close(); go('trace', C.letters.indexOf(L)); };
  const close = () => { A.stopVoice(); m.remove(); };
  card.querySelector('.close-x').onclick = close;
  m.onclick = (e) => { if (e.target === m) close(); };
  m.append(card); document.body.append(m); show();
  A.say([keyLettre(L), words[0].a], words[0].w);
}
function highlightFirst(w) { // met en couleur la première lettre du mot
  if (LANG === 'ar') { const m = w.match(/^.[\u064B-\u0652]*/); return `<b>${m[0]}</b>${w.slice(m[0].length)}`; }
  return `<b>${w[0]}</b>${w.slice(1)}`;
}

/* ---------------- 2. Tracé ---------------- */
SCREENS.trace = (startIdx) => {
  const s = stage();
  let idx = typeof startIdx === 'number' ? startIdx : 0;
  let size = 30, color = '#ff4757', brush = 'classic', hue = 0;
  s.innerHTML = `
  <div class="trace-layout">
    <aside class="trace-side">
      <div class="trace-nav"><button class="round-btn t-prev"><img alt=""></button><div class="t-badge"><span class="t-glyph"></span><img class="t-img" alt=""></div><button class="round-btn t-next"><img alt=""></button></div>
      <div class="meter"><div class="meter-fill"></div></div>
      <div class="palette">${['#ff4757', '#2ed573', '#1e90ff', '#ffa502', '#9b59b6'].map((c) => `<button class="dot" data-c="${c}" style="background:${c}"></button>`).join('')}</div>
      <div class="brushes">${[['classic', '🖌️'], ['rainbow', '🌈'], ['sparkles', '✨'], ['neon', '🌟'], ['bubbles', '🫧'], ['paws', '🐾']].map(([b, e]) => `<button class="brush" data-b="${b}">${e}</button>`).join('')}</div>
      <div class="t-row"><button class="pill p-blue t-listen">🔊 ${T.listen}</button><button class="pill p-grey t-clear">🧽 ${T.clear}</button></div>
    </aside>
    <div class="trace-board"><canvas class="t-guide"></canvas><canvas class="t-ink"></canvas><p class="t-msg"></p></div>
  </div>`;
  const [prevI, nextI] = LANG === 'ar' ? ['suivant', 'precedent'] : ['precedent', 'suivant'];
  s.querySelector('.t-prev img').src = `assets/img/ui/${prevI}.webp`; s.querySelector('.t-next img').src = `assets/img/ui/${nextI}.webp`;
  const board = s.querySelector('.trace-board'), guide = s.querySelector('.t-guide'), ink = s.querySelector('.t-ink');
  const g = guide.getContext('2d'), x = ink.getContext('2d', { willReadFrequently: false });
  let mask = null, pts = [], hit = 0, inside = 0, outside = 0, done = false, drawing = false, last = null, W = 0, H = 0, dpr = 1, startPt = null, halfW = 20;
  const font = () => LANG === 'ar' ? `700 ${Math.round(H * 0.62)}px "Noto Naskh Arabic", serif` : `600 ${Math.round(H * 0.78)}px Fredoka, sans-serif`;

  function setup() {
    const r = board.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1);
    W = Math.max(10, r.width); H = Math.max(10, r.height);
    for (const c of [guide, ink]) { c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'; c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0); }
    build();
  }
  function build() {
    const L = C.letters[idx], ch = glyph(L);
    s.querySelector('.t-glyph').textContent = ch; s.querySelector('.t-glyph').style.color = L.color;
    const w = wordsWithImg(L)[0] || L.words[0]; s.querySelector('.t-img').src = imgSrc(w.img);
    // masque de la lettre
    const off = document.createElement('canvas'); off.width = Math.round(W); off.height = Math.round(H);
    const o = off.getContext('2d'); o.font = font(); o.textAlign = 'center'; o.textBaseline = 'middle'; o.fillStyle = '#000';
    o.fillText(ch, W / 2, H * (LANG === 'ar' ? 0.5 : 0.53));
    const d = o.getImageData(0, 0, off.width, off.height).data;
    mask = { w: off.width, h: off.height, d };
    pts = []; const step = Math.max(5, Math.round(Math.min(W, H) / 60));
    for (let y = 0; y < off.height; y += step) for (let xx = 0; xx < off.width; xx += step) if (d[(y * off.width + xx) * 4 + 3] > 100) pts.push({ x: xx, y, h: 0 });
    // point de départ : en haut, à gauche (FR) ou à droite (AR)
    // demi-épaisseur du trait de la lettre : médiane de la plus courte traversée (horizontale ou verticale)
    const inM = (X, Y) => X >= 0 && Y >= 0 && X < off.width && Y < off.height && d[(Y * off.width + X) * 4 + 3] > 100;
    const runs = pts.map((p) => { let a = 0, b = 0, c = 0, e = 0; while (inM(p.x + a + 1, p.y)) a++; while (inM(p.x - b - 1, p.y)) b++; while (inM(p.x, p.y + c + 1)) c++; while (inM(p.x, p.y - e - 1)) e++; return Math.min(a + b, c + e) + 1; }).sort((u, v) => u - v);
    halfW = (runs[Math.floor(runs.length / 2)] || 20) / 2;
    startPt = pts.reduce((b, p) => { if (!b) return p; const kp = p.y * 4 + (LANG === 'ar' ? -p.x : p.x), kb = b.y * 4 + (LANG === 'ar' ? -b.x : b.x); return kp < kb ? p : b; }, null);
    // dessin du modèle
    g.clearRect(0, 0, W, H);
    g.font = font(); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(148,163,184,0.28)'; g.fillText(ch, W / 2, H * (LANG === 'ar' ? 0.5 : 0.53));
    g.setLineDash([6, 9]); g.lineWidth = 2.5; g.strokeStyle = 'rgba(100,116,139,0.75)'; g.strokeText(ch, W / 2, H * (LANG === 'ar' ? 0.5 : 0.53)); g.setLineDash([]);
    if (startPt) { g.fillStyle = '#22c55e'; g.beginPath(); g.arc(startPt.x, startPt.y, 13, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(startPt.x, startPt.y, 5, 0, 7); g.fill(); }
    clear();
  }
  function clear() { x.clearRect(0, 0, W, H); pts.forEach((p) => (p.h = 0)); hit = 0; inside = 0; outside = 0; done = false; meter(0); msg(T.traceStart); }
  const meter = (v) => { const f = s.querySelector('.meter-fill'); f.style.width = Math.round(v * 100) + '%'; f.classList.toggle('ok', v >= 0.7); };
  const msg = (t) => { s.querySelector('.t-msg').textContent = t; };
  const onLetter = (px, py) => { const xi = Math.round(px), yi = Math.round(py); const r = Math.max(6, size * 0.45);
    for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) { const X = xi + dx, Y = yi + dy; if (X >= 0 && Y >= 0 && X < mask.w && Y < mask.h && mask.d[(Y * mask.w + X) * 4 + 3] > 60) return true; } return false; };
  function stroke(a, b) {
    x.save(); x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = size;
    if (brush === 'rainbow') { x.strokeStyle = `hsl(${hue = (hue + 6) % 360},90%,55%)`; }
    else if (brush === 'neon') { x.shadowBlur = 16; x.shadowColor = color; x.strokeStyle = color; }
    else if (brush === 'sparkles') { x.strokeStyle = '#facc15'; }
    else x.strokeStyle = color;
    if (brush === 'bubbles') { x.lineWidth = 2; x.fillStyle = 'rgba(56,189,248,.45)'; x.strokeStyle = '#fff'; x.beginPath(); x.arc(b.x, b.y, size / 2, 0, 7); x.fill(); x.stroke(); }
    else if (brush === 'paws') { x.fillStyle = color; const r = size * 0.35; x.beginPath(); x.arc(b.x, b.y, r, 0, 7); x.fill(); for (let k = -1; k <= 1; k++) { x.beginPath(); x.arc(b.x + k * r * 0.9, b.y - r * 1.3, r * 0.35, 0, 7); x.fill(); } }
    else { x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke(); }
    if (brush === 'sparkles') for (let k = 0; k < 3; k++) { x.fillStyle = pick(['#fff', '#fef08a', '#f59e0b']); x.beginPath(); x.arc(b.x + (Math.random() - 0.5) * 24, b.y + (Math.random() - 0.5) * 24, Math.random() * 3 + 1.5, 0, 7); x.fill(); }
    x.restore();
  }
  function score(a, b) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4));
    for (let k = 0; k <= n; k++) { const px = a.x + (b.x - a.x) * k / n, py = a.y + (b.y - a.y) * k / n; if (onLetter(px, py)) inside++; else outside++; }
    const r2 = (Math.max(size / 2, halfW) + 6) ** 2;
    for (const p of pts) if (!p.h) { const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy; let t = l2 ? ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2 : 0; t = Math.max(0, Math.min(1, t)); const dx = p.x - (a.x + t * vx), dy = p.y - (a.y + t * vy); if (dx * dx + dy * dy <= r2) { p.h = 1; hit++; } }
    const cov = hit / Math.max(1, pts.length); meter(cov);
  }
  function check() {
    if (done) return;
    const cov = hit / Math.max(1, pts.length), prec = inside / Math.max(1, inside + outside);
    if (cov >= 0.72 && prec >= 0.7) {
      done = true; msg(T.traceDone); celebrate(90);
      const L = C.letters[idx]; const isNew = star(L.id, 'trace');
      A.say([pick(['trace_bravo_1', 'trace_bravo_2']).replace(/^/, LANG === 'ar' ? 'ar_plume_' : 'voix_plume_')].concat(isNew ? [(LANG === 'ar' ? 'ar_plume_' : 'voix_plume_') + 'album_nouveau'] : []), T.traceDone);
      A.later(() => showNext(), 1200);
    } else if (cov >= 0.72) { msg(T.traceAlmost); A.sfx('erreur_douce'); plume('trace_encore', T.traceAlmost); A.later(clear, 1500); }
  }
  function showNext() {
    const b = el('div', 'overlay-win', `<img src="assets/img/plume/cheering.webp" alt=""><div><button class="pill p-green big o-next">${T.next} ▶</button><button class="pill p-grey big o-again">↻ ${T.again}</button></div>`);
    board.append(b); b.querySelector('.o-next').onclick = () => { b.remove(); move(1); }; b.querySelector('.o-again').onclick = () => { b.remove(); clear(); };
  }
  const pos = (e) => { const r = ink.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  ink.addEventListener('pointerdown', (e) => { if (done) return; e.preventDefault(); ink.setPointerCapture(e.pointerId); A.init(); drawing = true; last = pos(e); stroke(last, last); score(last, last); });
  ink.addEventListener('pointermove', (e) => { if (!drawing) return; const p = pos(e); stroke(last, p); score(last, p); last = p; });
  const up = () => { if (drawing) { drawing = false; check(); } };
  ink.addEventListener('pointerup', up); ink.addEventListener('pointercancel', up);
  function move(d) { idx = (idx + d + C.letters.length) % C.letters.length; build(); sayLetter(C.letters[idx]); }
  s.querySelector('.t-prev').onclick = () => { A.sfx('clic'); move(-1); };
  s.querySelector('.t-next').onclick = () => { A.sfx('clic'); move(1); };
  s.querySelector('.t-clear').onclick = () => { A.sfx('clic'); clear(); };
  s.querySelector('.t-listen').onclick = () => { const L = C.letters[idx]; A.say([keyLettre(L), keySon(L)], L.name); };
  s.querySelectorAll('.dot').forEach((b, i) => { if (!i) b.classList.add('on'); b.onclick = () => { s.querySelectorAll('.dot').forEach((z) => z.classList.remove('on')); b.classList.add('on'); color = b.dataset.c; if (brush === 'rainbow' || brush === 'bubbles') brush = 'classic'; A.sfx('clic'); }; });
  s.querySelectorAll('.brush').forEach((b, i) => { if (!i) b.classList.add('on'); b.onclick = () => { s.querySelectorAll('.brush').forEach((z) => z.classList.remove('on')); b.classList.add('on'); brush = b.dataset.b; if (brush === 'sparkles') { A.sfx('etincelles'); plume('trace_etoiles'); } else if (brush === 'bubbles') { A.sfx('bulle'); plume('trace_bulles'); } else A.sfx('clic'); }; });
  const ro = new ResizeObserver(() => setup()); ro.observe(board);
  document.fonts.ready.then(() => setup());
  A.hint('trace_consigne', T.traceStart);
  return { stop() { ro.disconnect(); }, rebuild: () => build() };
};

/* ---------------- 3. Bulles ---------------- */
SCREENS.bubbles = () => {
  const s = stage();
  s.innerHTML = `<div class="bub-head"><div class="chip">⭐ <b class="b-score">0</b></div><button class="chip mission">${T.bubblesMission} <b class="b-target"></b> 🔊</button><div class="b-progress"></div></div><div class="bub-arena"></div>`;
  const arena = s.querySelector('.bub-arena');
  let target, list = [], score = 0, found = 0, raf, spawnT, running = true;
  const GOAL = 6;
  function round() {
    target = pick(C.letters); found = 0; list.forEach((b) => b.el.remove()); list = [];
    s.querySelector('.b-target').textContent = glyph(target);
    s.querySelector('.b-progress').innerHTML = Array.from({ length: GOAL }, () => '<i></i>').join('');
    A.say(keyBulles(target), target.name);
    for (let i = 0; i < 7; i++) spawn(true);
  }
  function spawn(anyY) {
    const r = arena.getBoundingClientRect(); const size = Math.round(Math.min(r.width, r.height) * (0.16 + Math.random() * 0.06));
    const isT = Math.random() < 0.45 || !list.some((b) => b.L === target && !b.popped);
    const L = isT ? target : pick(C.letters.filter((x) => x !== target));
    const e = el('button', 'bubble', glyph(L)); e.style.width = e.style.height = size + 'px'; e.style.fontSize = size * 0.45 + 'px';
    const b = { el: e, L, x: Math.random() * Math.max(1, r.width - size), y: anyY ? Math.random() * (r.height - size) : r.height + 10, vy: -(0.5 + Math.random() * 0.7), a: Math.random() * 6, w: 0.02 + Math.random() * 0.03, amp: 8 + Math.random() * 16, size, popped: false };
    e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); pop(b); });
    arena.append(e); list.push(b);
  }
  function pop(b) {
    if (b.popped || !running) return;
    if (b.L === target) {
      b.popped = true; A.sfx('bulle'); b.el.classList.add('popping'); score += 10; found++;
      s.querySelector('.b-score').textContent = score; s.querySelectorAll('.b-progress i')[found - 1].classList.add('on');
      setTimeout(() => { b.el.remove(); list = list.filter((z) => z !== b); }, 260);
      if (found >= GOAL) { star(target.id, 'found'); running = false; celebrate(80, true); plume('bulles_fin').then(() => A.later(() => { running = true; round(); }, 700)); }
      else if (found === 2) plume('bulles_super');
    } else { A.sfx('erreur_douce'); b.el.classList.remove('wobble'); void b.el.offsetWidth; b.el.classList.add('wobble'); sayLetter(b.L); }
  }
  function loop() {
    const r = arena.getBoundingClientRect();
    for (const b of list) { if (b.popped) continue; b.y += b.vy; b.a += b.w; b.el.style.transform = `translate(${b.x + Math.sin(b.a) * b.amp}px,${b.y}px)`; }
    for (const b of list.filter((z) => z.y < -z.size)) { b.el.remove(); }
    list = list.filter((z) => z.y >= -z.size);
    raf = requestAnimationFrame(loop);
  }
  s.querySelector('.mission').onclick = () => A.say(keyBulles(target), target.name);
  spawnT = setInterval(() => { if (running && list.length < 11) spawn(false); }, 1100);
  requestAnimationFrame(() => { round(); loop(); });
  return { stop() { cancelAnimationFrame(raf); clearInterval(spawnT); } };
};

/* ---------------- 4. Puzzle des mots ---------------- */
const baseLetters = (w) => LANG === 'ar' ? [...w.replace(/[\u064B-\u0652\u0670]/g, '')] : [...w.toUpperCase()];
SCREENS.puzzle = () => {
  const s = stage();
  const pool = C.letters.flatMap((L) => wordsWithImg(L)).filter((w) => { const n = baseLetters(w.w).length; return n >= 2 && n <= 6 && !/\s/.test(w.w); });
  let order = shuffle(pool), i = 0, w, letters, filled;
  s.innerHTML = `<div class="pz"><div class="pz-top"><button class="round-btn pz-prev"><img alt=""></button><figure class="pz-fig"><img alt=""><button class="pill p-blue pz-listen">🔊</button></figure><button class="round-btn pz-next"><img alt=""></button></div><div class="pz-slots"></div><p class="hint">${T.puzzleHint}</p><div class="pz-tiles"></div></div>`;
  const [pi, ni] = LANG === 'ar' ? ['suivant', 'precedent'] : ['precedent', 'suivant'];
  s.querySelector('.pz-prev img').src = `assets/img/ui/${pi}.webp`; s.querySelector('.pz-next img').src = `assets/img/ui/${ni}.webp`;
  function load() {
    w = order[i % order.length]; letters = baseLetters(w.w); filled = 0;
    s.querySelector('.pz-fig img').src = imgSrc(w.img);
    const slots = s.querySelector('.pz-slots'); slots.innerHTML = ''; slots.classList.remove('won');
    letters.forEach(() => slots.append(el('div', 'slot')));
    const tiles = s.querySelector('.pz-tiles'); tiles.innerHTML = '';
    let sh; do { sh = shuffle(letters.map((c, k) => ({ c, k }))); } while (letters.length > 1 && sh.every((t, k) => t.k === k));
    sh.forEach((t) => { const b = el('button', 'tile-l', t.c); b.onclick = () => place(b, t.c); tiles.append(b); });
    sayWord(w);
  }
  function place(b, c) {
    if (c === letters[filled]) {
      const slot = s.querySelectorAll('.slot')[filled]; slot.textContent = c; slot.classList.add('on'); b.remove(); filled++; A.sfx('aimant');
      if (filled === letters.length) {
        const slots = s.querySelector('.pz-slots'); slots.classList.add('won');
        if (LANG === 'ar') slots.innerHTML = `<div class="ar-word">${w.w}</div>`;
        const won = w; celebrate(60); A.say([(LANG === 'ar' ? 'ar_plume_' : 'voix_plume_') + 'puzzle_bravo', w.a], w.w).then(() => A.later(() => { if (w === won) { i++; load(); } }, 900));
      }
    } else { A.sfx('erreur_douce'); b.classList.remove('wobble'); void b.offsetWidth; b.classList.add('wobble'); }
  }
  s.querySelector('.pz-listen').onclick = () => sayWord(w);
  s.querySelector('.pz-prev').onclick = () => { i = (i - 1 + order.length) % order.length; A.sfx('clic'); load(); };
  s.querySelector('.pz-next').onclick = () => { i++; A.sfx('clic'); load(); };
  load();
};

/* ---------------- 5. Memory ---------------- */
SCREENS.memory = () => {
  const s = stage();
  const modes = LANG === 'fr' ? [['case', T.memCase], ['image', T.memImage]] : [['same', T.memSame], ['image', T.memImage]];
  let mode = modes[0][0], first = null, lock = false, pairs = 0;
  const N = 6;
  s.innerHTML = `<div class="mem-head"><div class="chip">${T.pairs} <b class="m-n">0</b>/${N}</div><div class="seg">${modes.map(([k, l]) => `<button data-m="${k}">${l}</button>`).join('')}</div><button class="pill p-pink m-shuffle">↻</button></div><div class="mem-grid"></div>`;
  const grid = s.querySelector('.mem-grid');
  function start() {
    first = null; lock = false; pairs = 0; s.querySelector('.m-n').textContent = 0; grid.innerHTML = '';
    s.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    const picks = shuffle(C.letters.filter((L) => wordsWithImg(L).length)).slice(0, N);
    const deck = [];
    for (const L of picks) {
      const a = { id: L.id, html: `<span class="mg">${glyph(L)}</span>`, say: () => sayLetter(L) };
      let b;
      if (mode === 'case') b = { id: L.id, html: `<span class="mg">${S.settings.upper ? L.lo : L.g}</span>`, say: () => sayLetter(L) };
      else if (mode === 'same') b = Object.assign({}, a);
      else { const w = pick(wordsWithImg(L)); b = { id: L.id, html: `<img src="${imgSrc(w.img)}" alt="">`, say: () => sayWord(w) }; }
      deck.push(a, b);
    }
    for (const d of shuffle(deck)) {
      const c = el('button', 'mcard', `<div class="mc-in"><div class="mc-back">?</div><div class="mc-face">${d.html}</div></div>`);
      c.onclick = () => flip(c, d); grid.append(c);
    }
  }
  function flip(c, d) {
    if (lock || c.classList.contains('up')) return;
    c.classList.add('up'); A.sfx('carte'); const said = d.say();
    if (!first) { first = { c, d }; return; }
    const f = first; first = null;
    if (f.d.id === d.id) {
      pairs++; s.querySelector('.m-n').textContent = pairs; f.c.classList.add('done'); c.classList.add('done');
      said.then((ok) => {
        if (!ok) return; // l'enfant a déjà retourné une autre carte
        if (pairs === N) { celebrate(100, true); plume('memory_bravo'); } else { A.sfx('reussite'); plume('memory_paire'); }
      });
    } else { lock = true; A.later(() => { f.c.classList.remove('up'); c.classList.remove('up'); lock = false; }, 1000); }
  }
  s.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => { mode = b.dataset.m; A.sfx('clic'); start(); }));
  s.querySelector('.m-shuffle').onclick = () => { A.sfx('clic'); start(); };
  start(); A.hint('memory_consigne');
};

/* ---------------- 6. Syllabes ---------------- */
SCREENS.syllables = () => {
  const s = stage();
  if (LANG === 'fr') {
    const cons = C.syl.cons, vows = C.syl.vow; let c = 'B', v = 'A';
    s.innerHTML = `<div class="syl"><div class="syl-col"><h3>${T.sylCons}</h3><div class="keys k-c">${cons.map((k) => `<button data-k="${k}">${k}</button>`).join('')}</div></div>
      <div class="syl-mid"><div class="syl-eq"><span class="sc"></span>+<span class="sv"></span>=<span class="sr"></span></div><button class="pill p-orange big s-play">🔊 ${T.sylPlay}</button></div>
      <div class="syl-col"><h3>${T.sylVow}</h3><div class="keys k-v">${vows.map((k) => `<button data-k="${k}">${k}</button>`).join('')}</div></div></div>`;
    const cs = (x) => S.settings.upper ? x : x.toLowerCase();
    const upd = () => { s.querySelector('.sc').textContent = cs(c); s.querySelector('.sv').textContent = cs(v); s.querySelector('.sr').textContent = cs(c + v);
      s.querySelectorAll('.k-c button').forEach((b) => b.classList.toggle('on', b.dataset.k === c)); s.querySelectorAll('.k-v button').forEach((b) => b.classList.toggle('on', b.dataset.k === v)); };
    const play = () => { A.say('voix_syllabe_' + (c + (v === 'Y' ? 'I' : v)).toLowerCase(), (c + v).toLowerCase()); };
    s.querySelectorAll('.k-c button').forEach((b) => (b.onclick = () => { c = b.dataset.k; upd(); A.say('voix_lettre_' + c.toLowerCase(), c); }));
    s.querySelectorAll('.k-v button').forEach((b) => (b.onclick = () => { v = b.dataset.k; upd(); play(); }));
    s.querySelector('.s-play').onclick = play;
    s.querySelectorAll('.keys button').forEach((b) => (b.textContent = cs(b.dataset.k)));
    upd();
  } else {
    let L = C.letters[1], h = C.syl.harakat[0];
    s.innerHTML = `<div class="syl ar-syl"><div class="syl-col wide"><h3>${T.sylCons}</h3><div class="keys k-c">${C.letters.map((x, i) => `<button data-i="${i}">${x.g}</button>`).join('')}</div></div>
      <div class="syl-mid"><div class="syl-big"></div><div class="keys k-h">${C.syl.harakat.map((x, i) => `<button data-i="${i}"><span class="hk">ـ${x[1]}</span><small>${x[2]}</small></button>`).join('')}</div><button class="pill p-orange big s-play">🔊 ${T.sylPlay}</button></div></div>`;
    const form = () => L.id === 'alif' ? { fatha: 'أَ', kasra: 'إِ', damma: 'أُ' }[h[0]] : L.g + h[1];
    const upd = () => { s.querySelector('.syl-big').textContent = form(); s.querySelectorAll('.k-c button').forEach((b) => b.classList.toggle('on', C.letters[b.dataset.i] === L)); s.querySelectorAll('.k-h button').forEach((b) => b.classList.toggle('on', C.syl.harakat[b.dataset.i] === h)); };
    const play = () => { A.say(`ar_syl_${L.id}_${h[0]}`, form()); };
    s.querySelectorAll('.k-c button').forEach((b) => (b.onclick = () => { L = C.letters[b.dataset.i]; upd(); play(); }));
    s.querySelectorAll('.k-h button').forEach((b) => (b.onclick = () => { h = C.syl.harakat[b.dataset.i]; upd(); play(); }));
    s.querySelector('.s-play').onclick = play; upd();
  }
  A.hint('syllabes_consigne');
};

/* ---------------- 7. Micro rigolo ---------------- */
SCREENS.voice = () => {
  const s = stage();
  const words = C.letters.flatMap((L) => wordsWithImg(L));
  let w = pick(words), buffer = null, rec = null, stream = null, src = null, stopT, busy = false, left = false;
  s.innerHTML = `<div class="mic"><div class="mic-word"><figure><img alt=""><figcaption></figcaption></figure><button class="round-btn mw-next"><img src="assets/img/ui/${LANG === 'ar' ? 'precedent' : 'suivant'}.webp" alt=""></button></div>
    <div class="mic-center"><button class="mic-btn">🎤</button><p class="mic-msg">${T.micTap}</p></div>
    <div class="mic-fx">${[['normal', '🙂', T.fxNormal], ['owl', '🦉', T.fxOwl], ['robot', '🤖', T.fxRobot], ['bear', '🐻', T.fxBear]].map(([k, e, l]) => `<button class="fx" data-fx="${k}" disabled>${e}<span>${l}</span></button>`).join('')}</div></div>`;
  const msg = (t) => (s.querySelector('.mic-msg').textContent = t);
  const showWord = () => { s.querySelector('figure img').src = imgSrc(w.img); s.querySelector('figcaption').textContent = w.w; return sayWord(w); };
  s.querySelector('.mw-next').onclick = () => { w = pick(words); A.sfx('clic'); showWord(); };
  const stopStream = () => { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } };
  async function record() {
    A.init(); A.stopVoice();
    if (rec && rec.state === 'recording') { rec.stop(); return; }
    if (busy) return; busy = true;
    try { await startRec(); } finally { busy = false; }
  }
  async function startRec() {
    stopSrc();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { msg(T.micNone); return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { msg(T.micDenied); return; }
    if (left) { stopStream(); return; }
    A.sfx('micro'); await new Promise((r) => setTimeout(r, 600)); // le signal sonne avant, pour ne pas être enregistré
    if (left) { stopStream(); return; }
    A.stopVoice();
    const chunks = []; rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      clearTimeout(stopT); stopStream(); if (left) return; s.querySelector('.mic-btn').classList.remove('rec');
      try { buffer = await A.ctx.decodeAudioData(await new Blob(chunks).arrayBuffer()); msg(T.micDone); s.querySelectorAll('.fx').forEach((b) => (b.disabled = false)); A.sfx('reussite'); }
      catch (e) { msg(T.micTap); }
    };
    rec.start(); s.querySelector('.mic-btn').classList.add('rec'); msg(T.micRec);
    stopT = setTimeout(() => rec && rec.state === 'recording' && rec.stop(), 3500);
  }
  const stopSrc = () => { if (src) { src.onended = null; try { src.stop(); } catch (e) {} src = null; } };
  function playFx(fx) {
    if (!buffer || busy || (rec && rec.state === 'recording')) return; stopSrc(); A.stopVoice(); A.fx.forEach((a) => a.pause()); A.fx.clear();
    const ctx = A.ctx; src = ctx.createBufferSource(); src.buffer = buffer;
    const out = ctx.createGain(); out.gain.value = Math.max(0.2, A.vol('voice')); out.connect(ctx.destination);
    if (fx === 'owl') src.playbackRate.value = 1.55;
    if (fx === 'bear') src.playbackRate.value = 0.68;
    if (fx === 'robot') { // modulation en anneau + léger écho métallique
      const ring = ctx.createGain(); ring.gain.value = 0; const osc = ctx.createOscillator(); osc.type = 'square'; osc.frequency.value = 55; osc.connect(ring.gain); osc.start(); osc.stop(ctx.currentTime + buffer.duration + 0.5);
      const d = ctx.createDelay(); d.delayTime.value = 0.012; const fb = ctx.createGain(); fb.gain.value = 0.5; d.connect(fb); fb.connect(d);
      src.connect(ring); ring.connect(out); ring.connect(d); d.connect(out);
    } else src.connect(out);
    src.start();
    const lines = { owl: 'micro_hibou', robot: 'micro_robot', bear: 'micro_ours' };
    if (lines[fx]) src.onended = () => plume(lines[fx]);
  }
  s.querySelector('.mic-btn').onclick = record;
  s.querySelectorAll('.fx').forEach((b) => (b.onclick = () => playFx(b.dataset.fx)));
  showWord().then((ok) => ok && A.hint('micro_consigne', undefined, 400));
  return { stop() { left = true; try { if (rec && rec.state === 'recording') rec.stop(); } catch (e) {} stopStream(); clearTimeout(stopT); stopSrc(); } };
};

/* ---------------- 8. Gommettes ---------------- */
SCREENS.stickers = () => {
  const s = stage();
  s.innerHTML = `<div class="stk"><div class="stk-head"><p>${T.stickersHint}</p><div><button class="pill p-grey st-empty">🧽 ${T.empty}</button><button class="pill p-green st-save">📸 ${T.save}</button></div></div><div class="stk-scene"><div class="stk-trash">🗑️</div></div><div class="stk-drawer"></div></div>`;
  const scene = s.querySelector('.stk-scene'), drawer = s.querySelector('.stk-drawer');
  const items = [{ src: 'assets/img/plume/cheering.webp' }, { src: 'assets/img/plume/welcome.webp' }];
  C.letters.forEach((L) => wordsWithImg(L).forEach((w) => items.push({ src: imgSrc(w.img), w })));
  for (const it of items) { const b = el('button', 'stk-item', `<img src="${it.src}" alt="" loading="lazy">`); b.onclick = () => { add(it); if (it.w) sayWord(it.w); }; drawer.append(b); }
  let dragging = null, ox = 0, oy = 0;
  function add(it) {
    const r = scene.getBoundingClientRect(); const size = Math.round(r.height * 0.28);
    const e = el('img', 'placed'); e.src = it.src; e.style.width = e.style.height = size + 'px';
    e.style.left = Math.random() * (r.width - size) + 'px'; e.style.top = Math.random() * (r.height - size) + 'px';
    e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); dragging = e; e.setPointerCapture(ev.pointerId); ox = ev.clientX - e.offsetLeft; oy = ev.clientY - e.offsetTop; scene.append(e); scene.classList.add('dragging'); });
    scene.append(e); A.sfx('autocollant');
  }
  scene.addEventListener('pointermove', (ev) => { if (!dragging) return; dragging.style.left = ev.clientX - ox + 'px'; dragging.style.top = ev.clientY - oy + 'px'; const t = s.querySelector('.stk-trash').getBoundingClientRect(); s.querySelector('.stk-trash').classList.toggle('hot', ev.clientX > t.left && ev.clientX < t.right && ev.clientY > t.top && ev.clientY < t.bottom); });
  const drop = (ev) => { if (!dragging) return; const tr = s.querySelector('.stk-trash'); if (tr.classList.contains('hot')) { dragging.remove(); A.sfx('bulle'); } tr.classList.remove('hot'); scene.classList.remove('dragging'); dragging = null; };
  scene.addEventListener('pointerup', drop); scene.addEventListener('pointercancel', drop);
  s.querySelector('.st-empty').onclick = () => { scene.querySelectorAll('.placed').forEach((p) => p.remove()); A.sfx('clic'); };
  s.querySelector('.st-save').onclick = async () => {
    const placed = [...scene.querySelectorAll('.placed')]; if (!placed.length) { A.sfx('erreur_douce'); return; }
    const r = scene.getBoundingClientRect(), k = 900 / r.width; const cv = document.createElement('canvas'); cv.width = 900; cv.height = Math.round(r.height * k);
    const x = cv.getContext('2d'); const bg = new Image(); bg.src = 'assets/img/deco/playroom.webp'; await bg.decode().catch(() => {});
    const sc = Math.max(cv.width / bg.width, cv.height / bg.height); x.drawImage(bg, (cv.width - bg.width * sc) / 2, (cv.height - bg.height * sc) / 2, bg.width * sc, bg.height * sc);
    for (const p of placed) x.drawImage(p, p.offsetLeft * k, p.offsetTop * k, p.offsetWidth * k, p.offsetHeight * k);
    S.drawings.unshift({ d: cv.toDataURL('image/jpeg', 0.72), t: Date.now() }); S.drawings = S.drawings.slice(0, 12); save();
    A.sfx('photo'); scene.classList.add('flash'); setTimeout(() => scene.classList.remove('flash'), 400); plume('gommettes_photo'); Confetti.fire(50);
  };
  A.hint('gommettes_consigne');
};

/* ---------------- 9. Quiz ---------------- */
SCREENS.quiz = () => {
  const s = stage();
  const TOTAL = 10; let q = 0, stars = 0, target, tries = 0;
  s.innerHTML = `<div class="quiz"><aside class="qz-side"><div class="chip">⭐ <b class="qz-s">0</b></div><div class="chip">${T.quizQ} <b class="qz-n">1</b>/${TOTAL}</div><img class="qz-plume" src="assets/img/plume/thinking.webp" alt=""><button class="pill p-blue big qz-ask">🔊 ${T.listen}</button></aside><div class="qz-grid"></div></div>`;
  const grid = s.querySelector('.qz-grid');
  function next() {
    q++; tries = 0; if (q > TOTAL) return end();
    s.querySelector('.qz-n').textContent = q; s.querySelector('.qz-plume').src = 'assets/img/plume/thinking.webp';
    const opts = shuffle(C.letters).slice(0, 4); target = pick(opts); grid.innerHTML = '';
    for (const L of opts) { const b = el('button', 'qz-opt', glyph(L)); b.style.setProperty('--c', L.color); b.onclick = () => answer(b, L); grid.append(b); }
    A.say(keyQuiz(target), target.name);
  }
  function answer(b, L) {
    if (b.disabled) return;
    if (L === target) {
      grid.querySelectorAll('button').forEach((x) => (x.disabled = true)); b.classList.add('ok');
      if (!tries) { stars++; s.querySelector('.qz-s').textContent = stars; }
      star(L.id, 'found'); celebrate(40); s.querySelector('.qz-plume').src = 'assets/img/plume/cheering.webp';
      A.say([(LANG === 'ar' ? 'ar_plume_' : 'voix_plume_') + pick(['quiz_bravo_1', 'quiz_bravo_2', 'quiz_bravo_3']), keyLettre(L)], L.name).then(() => A.later(next, 500));
    } else {
      tries++; b.classList.add('no'); b.disabled = true; A.sfx('erreur_douce'); s.querySelector('.qz-plume').src = 'assets/img/plume/encouraging.webp';
      if (tries >= 2) { const good = [...grid.children].find((x) => x.textContent === glyph(target)); good.classList.add('hint'); plume('quiz_solution'); }
      else A.say([keyLettre(L), (LANG === 'ar' ? 'ar_plume_' : 'voix_plume_') + 'quiz_encore'], L.name);
    }
  }
  function end() {
    grid.innerHTML = `<div class="qz-end"><img src="assets/img/ui/trophee.webp" alt=""><h2>${T.quizEnd} ${stars} ${T.stars} !</h2><button class="pill p-green big">↻ ${T.again}</button></div>`;
    grid.querySelector('button').onclick = () => { q = 0; stars = 0; s.querySelector('.qz-s').textContent = 0; next(); };
    celebrate(120, true); plume('quiz_fin');
  }
  s.querySelector('.qz-ask').onclick = () => A.say(keyQuiz(target), target.name);
  next();
};

/* ---------------- 10. Comptines ---------------- */
SCREENS.songs = () => {
  const s = stage();
  const list = (window.SONGS && window.SONGS[LANG] || []).filter((x) => MEDIA.music.includes(x.file));
  if (!list.length) { s.innerHTML = `<div class="empty-msg"><img src="assets/img/plume/thinking.webp" alt=""><p>${T.songsNone}</p></div>`; return; }
  let audio = null, cur = -1;
  s.innerHTML = `<div class="songs"><img class="song-plume" src="assets/img/plume/welcome.webp" alt=""><div class="song-list"></div></div>`;
  const ls = s.querySelector('.song-list');
  list.forEach((x, i) => { const b = el('button', 'song', `<span class="sp">▶</span><span>${x.title}</span>`); b.onclick = () => play(i); ls.append(b); });
  function play(i) {
    A.stopVoice(); if (audio) audio.pause();
    ls.querySelectorAll('.song').forEach((b, k) => { b.classList.toggle('on', k === i && cur !== i); b.querySelector('.sp').textContent = k === i && cur !== i ? '⏸' : '▶'; });
    if (cur === i) { cur = -1; s.querySelector('.song-plume').classList.remove('dance'); return; }
    cur = i; audio = new Audio(`assets/music/${list[i].file}.mp3`); audio.volume = Math.max(0.3, A.vol('music')); audio.play().catch(() => {});
    s.querySelector('.song-plume').classList.add('dance');
    audio.onended = () => { cur = -1; s.querySelector('.song-plume').classList.remove('dance'); ls.querySelectorAll('.song').forEach((b) => { b.classList.remove('on'); b.querySelector('.sp').textContent = '▶'; }); };
  }
  A.hint('comptines_consigne');
  return { stop() { if (audio) audio.pause(); } };
};

/* ---------------- Album ---------------- */
SCREENS.album = () => {
  const s = stage();
  s.innerHTML = `<div class="album"><div class="seg"><button class="on" data-t="l">${T.albumLetters}</button><button data-t="d">${T.albumDrawings}</button></div><div class="al-body"></div></div>`;
  const body = s.querySelector('.al-body');
  const letters = () => { body.className = 'al-body al-letters'; body.innerHTML = '';
    C.letters.forEach((L) => { const n = starsOf(L.id); const w = wordsWithImg(L)[0] || L.words[0];
      const c = el('div', 'al-card' + (n ? '' : ' locked'), `<img src="${imgSrc(w.img)}" alt=""><span class="g">${glyph(L)}</span><span class="st">${'★'.repeat(n)}${'☆'.repeat(3 - n)}</span>`);
      c.style.setProperty('--c', L.color); c.onclick = () => { if (n) { A.sfx('clic'); sayLetter(L); } }; body.append(c); }); };
  const drawings = () => { body.className = 'al-body al-draw'; body.innerHTML = '';
    if (!S.drawings.length) { body.innerHTML = `<p class="empty-msg">${T.albumNone}</p>`; return; }
    S.drawings.forEach((d, i) => { const c = el('figure', 'al-dr', `<img src="${d.d}" alt=""><a class="pill p-blue" download="alphabet-magique-${i + 1}.jpg" href="${d.d}">⬇ ${T.download}</a>`); body.append(c); }); };
  s.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => { s.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b)); A.sfx('page'); b.dataset.t === 'l' ? letters() : drawings(); }));
  letters(); A.hint('album_consigne');
};

/* ---------------- Espace parents ---------------- */
function openParents() {
  A.stopVoice();
  const m = el('div', 'modal');
  const seen = Object.values(S.prog[LANG]).filter((p) => p.seen || p.trace || p.found).length;
  const traced = Object.values(S.prog[LANG]).filter((p) => p.trace).length;
  m.innerHTML = `<div class="modal-card parents">
    <button class="close-x">✕</button><h2>${T.parents}</h2>
    <label>${T.language}<select class="p-lang"><option value="fr">Français</option><option value="ar">العربية</option></select></label>
    <label>${T.volVoice}<input type="range" min="0" max="1" step="0.05" data-k="voice"></label>
    <label>${T.volMusic}<input type="range" min="0" max="1" step="0.05" data-k="music"></label>
    <label>${T.volSfx}<input type="range" min="0" max="1" step="0.05" data-k="sfx"></label>
    <p class="p-prog">${T.progress} : <b>${seen}</b> / ${C.letters.length} ${T.lettersSeen} · ✏️ ${traced}</p>
    <p class="p-priv">${T.privacy}</p>
    <button class="pill p-red p-reset">${T.reset}</button></div>`;
  const q = (x) => m.querySelector(x);
  q('.p-lang').value = LANG; q('.p-lang').onchange = (e) => { m.remove(); setLang(e.target.value); go('home'); };
  m.querySelectorAll('input[type=range]').forEach((r) => { r.value = S.settings[r.dataset.k]; r.oninput = () => { S.settings[r.dataset.k] = +r.value; save(); if (r.dataset.k === 'music') A.mix(); if (r.dataset.k === 'sfx') A.sfx('clic'); }; });
  q('.p-reset').onclick = () => { if (confirm(T.resetConfirm)) { S.prog = { fr: {}, ar: {} }; S.drawings = []; save(); m.remove(); go('home'); } };
  q('.close-x').onclick = () => m.remove();
  document.body.append(m);
}

/* ---------------- barre du haut ---------------- */
function initTop() {
  $('#btn-home').onclick = () => { A.sfx('clic'); go('home'); };
  $('#btn-sound').onclick = toggleMute;
  $('#btn-case').onclick = () => {
    S.settings.upper = !S.settings.upper; save(); A.sfx('clic');
    plume(S.settings.upper ? 'majuscules' : 'minuscules');
    const name = stage().className.replace('screen-', ''); go(name);
  };
  $('#sound-img').src = `assets/img/ui/${S.settings.muted ? 'son_coupe' : 'son_actif'}.webp`;
  document.addEventListener('visibilitychange', () => { if (document.hidden) { A.stopVoice(); A.stopJingle(); if (A.music) A.music.pause(); } else if (A.music) A.music.play().catch(() => {}); });
  addEventListener('keydown', (e) => { // clavier : une lettre ouvre sa carte dans l'abécédaire
    if (LANG !== 'fr' || !stage().classList.contains('screen-cards') || document.querySelector('.modal')) return;
    const L = C.letters.find((x) => x.g === e.key.toUpperCase()); if (L) openLetter(L);
  });
}

/* ---------------- démarrage ---------------- */
Confetti.init(); initTop();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
if (S.lang) { setLang(S.lang); go('home'); } else { setLang('fr'); go('lang'); }
// premier contact : petit générique magique, et relance de la musique bloquée par le navigateur
document.addEventListener('pointerdown', function first() {
  document.removeEventListener('pointerdown', first, true);
  A.init && A.init(); A.jingle('intro');
  if (A.music && A.music.paused) A.music.play().catch(() => {});
  else if (!A.music) { const k = musicFor((stage().className || '').replace('screen-', '')); if (k) { A.musicKey = null; A.playMusic(k); } }
}, true);
window.__app = { go, S, A };
})();
