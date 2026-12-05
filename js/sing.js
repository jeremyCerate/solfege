// Chanter : une note, un intervalle, une lecture chantée en rythme. Le micro juge la justesse.
import { NAMES, noteName, mod, midi, MEASURE, generate } from './music.js';
import { ensureAudio, playSequence, playStep, stopAll, perfTimeOf } from './audio.js';
import { Score } from './staff.js';
import { startMic, stopMic, micOn, detect, centsOff, chromaName } from './pitch.js';

let env = null; // { app, store, save, record, bar, resultCard }
let sg = null; // exercice en cours
let score = null;
let raf = 0;
let timer = 0;

const COUNT = 10; // questions par série
const TOL = 35; // cents : juste
const LAT = 70; // ms : délai du micro, pour la lecture chantée
const IV_NAMES = ['', 'seconde', 'tierce', 'quarte', 'quinte'];
const S2_5 = [1, 2, 3, 4];
const rnd = (n) => Math.floor(Math.random() * n);

// Lectures mélorythmiques de la leçon 3 (do majeur, 4/4, 8 mesures). dur : 12 = noire.
const e = (step, dur) => ({ step, dur });
const r = (dur) => ({ step: null, dur });
const L3_CLASS = [
  e(0, 24), e(1, 12), e(2, 6), e(3, 6),
  e(4, 12), e(7, 12), e(6, 12), e(5, 12),
  e(4, 12), e(3, 4), e(2, 4), e(1, 4), e(2, 24),
  e(3, 24), r(24),
  e(3, 12), e(2, 6), e(1, 6), e(0, 12), e(4, 12),
  e(5, 24), e(4, 12), e(3, 12),
  e(2, 12), e(3, 4), e(2, 4), e(1, 4), e(0, 12), e(1, 12),
  e(0, 48),
];
const L3_HOMEWORK = [
  e(0, 12), e(1, 6), e(2, 6), e(3, 12), e(4, 12),
  e(7, 24), e(6, 12), e(5, 12),
  e(4, 12), e(5, 4), e(4, 4), e(3, 4), e(2, 12), r(12),
  e(1, 48),
  e(1, 12), e(4, 12), e(3, 6), e(2, 6), e(1, 12),
  e(0, 24), e(1, 12), e(2, 12),
  e(3, 12), e(2, 4), e(1, 4), e(0, 4), e(1, 24),
  e(0, 48),
];

const NOTE = 'Une note';
const IV = 'Un intervalle';
const READ = 'Lecture chantée';
export const SING_LEVELS = [
  { id: 'sg1', group: NOTE, kind: 'note', title: 'De do à sol', desc: 'Le piano donne la note, tu la chantes', range: [0, 4] },
  { id: 'sg2', group: NOTE, kind: 'note', title: 'De do à do aigu', desc: 'Toute la gamme', range: [0, 7] },
  { id: 'sg3', group: IV, kind: 'iv', title: 'Depuis do, en montant', desc: 'De la seconde à la quinte', from: 'do', dir: 'up' },
  { id: 'sg4', group: IV, kind: 'iv', title: 'Depuis toute note, en montant', desc: 'De la seconde à la quinte', from: 'all', dir: 'up' },
  { id: 'sg5', group: IV, kind: 'iv', title: 'Depuis toute note, en descendant', desc: 'De la seconde à la quinte', from: 'all', dir: 'down' },
  { id: 'sg6', group: IV, kind: 'iv', title: 'Montants et descendants', desc: 'De la seconde à la quinte', from: 'all', dir: 'both' },
  { id: 'sg7', group: READ, kind: 'read', title: 'Leçon 3 : lecture en cours', desc: 'Do majeur, 4/4, 8 mesures', melody: L3_CLASS },
  { id: 'sg8', group: READ, kind: 'read', title: 'Leçon 3 : devoirs', desc: 'Do majeur, 4/4, 8 mesures', melody: L3_HOMEWORK },
  { id: 'sg9', group: READ, kind: 'read', title: 'Mélodies : noires et blanches', desc: 'Une nouvelle mélodie de 4 mesures à chaque fois', gen: { mode: 'rhythm', measures: 4, leaps: [2], figs: {}, range: [0, 7] } },
  { id: 'sg10', group: READ, kind: 'read', title: 'Mélodies : avec les croches', desc: 'Une nouvelle mélodie de 4 mesures à chaque fois', gen: { mode: 'rhythm', measures: 4, leaps: [2, 3], figs: { croches: true }, range: [0, 7] } },
  { id: 'sg11', group: READ, kind: 'read', title: 'Mélodies : triolets et silences', desc: 'Une nouvelle mélodie de 4 mesures à chaque fois', gen: { mode: 'rhythm', measures: 4, leaps: [2, 3, 4], figs: { croches: true, triolets: true, silences: true }, range: [0, 7] } },
];
export const SING_CAT = {
  id: 'sing', title: 'Chanter', desc: 'Chanter juste, le micro écoute', unit: 'série',
  intro: "Le micro écoute ta voix et te dit si tu chantes juste, dans ton registre (une octave plus bas, c'est juste aussi). Rien n'est enregistré.",
  levels: SING_LEVELS,
};

const prefs = () => (env.store.learn ||= {});

export function initSing(e2) {
  env = e2;
  env.app.addEventListener('click', onClick);
  env.app.addEventListener('input', (ev) => {
    const el = ev.target.closest('[data-sing-tempo]');
    if (!el || !sg) return;
    sg.tempo = Number(el.value);
    prefs().singTempo = sg.tempo;
    env.save();
    document.getElementById('tempo-val').textContent = `${sg.tempo} à la noire`;
  });
  window.addEventListener('resize', () => { if (sg && sg.kind !== 'read') drawWave(); });
  window.addEventListener('audio-interrupted', () => {
    if (!sg) return;
    stopListening();
    stopMic();
    if (sg.kind === 'read' && sg.phase !== 'done') { sg.phase = 'ready'; drawRead(); setFb('Interrompu. Relance quand tu veux.', ''); }
    else if (sg.kind !== 'read' && sg.phase === 'rec') { sg.phase = 'ready'; sg.bars = []; drawPad(); drawWave(); setFb('Interrompu. Touche « Chanter » pour reprendre.', ''); }
  });
}

export function stopSing() {
  stopListening();
  clearTimeout(timer);
  if (sg && sg.playing) sg.playing.stop();
  sg = null;
  stopMic();
  if (score) { score.destroy(); score = null; }
}

function stopListening() {
  cancelAnimationFrame(raf);
  raf = 0;
}

const setFb = (txt, cls) => {
  const fb = document.getElementById('feedback');
  if (fb) { fb.textContent = txt; fb.className = 'feedback ' + (cls || ''); }
};

// ---------- jauge de justesse ----------
const GAUGE = `<div class="gauge" aria-hidden="true">
    <div class="gauge-scale"><span class="g-lo">trop bas</span><span class="g-mid">juste</span><span class="g-hi">trop haut</span><i class="gauge-ok"></i><i class="needle" id="needle"></i></div>
    <p class="heard" id="heard">&nbsp;</p>
  </div>`;

function showGauge(m, cents) {
  const nd = document.getElementById('needle');
  const hd = document.getElementById('heard');
  if (!nd) return;
  if (m == null) {
    nd.className = 'needle off';
    hd.innerHTML = 'J’écoute…';
    return;
  }
  const c = Math.max(-100, Math.min(100, cents));
  nd.style.left = `${50 + c / 2}%`;
  nd.className = 'needle ' + (Math.abs(cents) <= TOL ? 'ok' : Math.abs(cents) <= 70 ? 'near' : 'far');
  const sign = cents > 0 ? '+' : '';
  const how = Math.abs(cents) <= TOL ? 'juste' : Math.abs(cents) <= 100 ? `${sign}${Math.round(cents)} cents` : cents > 0 ? 'trop haut' : 'trop bas';
  hd.innerHTML = `Tu chantes <strong>${chromaName(m)}</strong> <small>(${how})</small>`;
}

async function needMic() {
  if (micOn()) return true;
  try {
    await startMic();
    return true;
  } catch (err) {
    setFb(err && err.name === 'NotAllowedError'
      ? "Le micro est refusé. Autorise-le pour ce site dans les réglages du navigateur, puis réessaie."
      : "Impossible d'ouvrir le micro sur cet appareil.", 'bad');
    return false;
  }
}

// ---------- forme d'onde (une note, un intervalle) ----------
const WAVE = `<div class="wave" id="wave">
    <canvas id="wave-cv" aria-hidden="true"></canvas>
    <span class="wave-rec" aria-hidden="true">J’écoute</span>
    <p class="wave-hint" id="wave-hint"></p>
  </div>`;
const MIC = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11.5" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const MAX_REC = 10000; // ms : au-delà, on juge ce qui a été chanté
const BAR_MS = 45; // une barre de la forme d'onde

const level01 = (rms) => Math.max(0, Math.min(1, (Math.log10(rms || 1e-6) + 2.4) / 1.9));

function drawWave() {
  const cv = document.getElementById('wave-cv');
  const box = document.getElementById('wave');
  if (!cv || !sg) return;
  const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const css = getComputedStyle(document.documentElement);
  const C = { ink: css.getPropertyValue('--ink').trim(), line: css.getPropertyValue('--line').trim(), ok: css.getPropertyValue('--ok').trim(), warn: css.getPropertyValue('--accent-text').trim(), bad: css.getPropertyValue('--bad').trim(), gold: css.getPropertyValue('--accent').trim() };
  const STEP = 6, BW = 4;
  const n = Math.floor((w - 12) / STEP);
  const judged = sg.phase === 'shown' && sg.judged;
  const all = sg.bars || [];
  // pendant le chant, la forme d'onde défile ; une fois jugée, on montre toute la prise
  const bars = !judged || all.length <= n ? all.slice(-n) : Array.from({ length: n }, (_, i) => all[Math.floor((i * all.length) / n)]);
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    const x = 6 + i * STEP;
    const bh = b ? Math.max(4, level01(b.amp) * (h - 14)) : 4;
    let col = C.line;
    if (b) {
      if (!judged) col = sg.phase === 'rec' && i === bars.length - 1 ? C.gold : C.ink;
      else if (b.c == null) col = C.line;
      else col = Math.abs(b.c) <= 50 ? C.ok : Math.abs(b.c) <= 100 ? C.warn : C.bad;
    }
    g.fillStyle = col;
    const y = (h - bh) / 2;
    if (g.roundRect) { g.beginPath(); g.roundRect(x, y, BW, bh, 2); g.fill(); } else g.fillRect(x, y, BW, bh);
  }
  box.classList.toggle('rec', sg.phase === 'rec');
  const hint = document.getElementById('wave-hint');
  const empty = !(sg.bars && sg.bars.length);
  hint.hidden = !(empty && sg.phase !== 'rec');
  hint.textContent = sg.phase === 'idle' ? 'Ta voix s’affichera ici.' : 'Touche « Chanter », chante la note, puis « OK ».';
}

// ---------- ouverture ----------
export function openSing(level) {
  stopSing();
  stopAll();
  ensureAudio();
  if (level.kind === 'read') return openRead(level);
  sg = { kind: level.kind, level, i: 0, ok: 0, cur: null, a: null, phase: 'idle', miss: [], bars: [] };
  env.app.innerHTML = `
    ${env.bar(level.title, 'sing')}
    <main class="ex learn">
      <div class="pbar" aria-hidden="true"><i id="pbar"></i></div>
      <p class="progress" id="progress"></p>
      <div class="sheet"><div class="sheet-label" id="sheet-label"></div><div id="score"></div></div>
      ${WAVE}
      <p class="feedback" id="feedback" role="status"></p>
      <div id="result"></div>
    </main>
    <footer class="pad" id="pad"></footer>`;
  score = new Score(document.getElementById('score'), { mode: 'pitch', slots: level.kind === 'iv' ? 2 : 1, size: 15, dots: false });
  drawPad();
  setFb('', '');
  document.getElementById('progress').textContent = `${level.kind === 'iv' ? 'Intervalle' : 'Note'} 1 sur ${COUNT}`;
  document.getElementById('sheet-label').textContent = level.kind === 'iv' ? 'Le piano donne la première note.' : 'Le piano donne la note.';
  requestAnimationFrame(drawWave);
}

function drawPad() {
  const pad = document.getElementById('pad');
  if (!pad || !sg) return;
  pad.className = 'pad';
  if (sg.phase === 'idle') {
    pad.innerHTML = '<div class="row actions"><button class="primary" data-sing="begin">Commencer</button></div>';
  } else if (sg.phase === 'ready') {
    const name = noteName(sg.kind === 'iv' ? sg.a : sg.cur);
    pad.innerHTML = `<div class="row actions">
        <button class="secondary" data-sing="replay">Réécouter ${name}</button>
        ${sg.kind === 'iv' ? '<button class="secondary" data-sing="hint">Entendre la réponse</button>' : ''}
        <button class="secondary" data-sing="skip">Passer</button></div>
      <div class="row actions"><button class="primary big" data-sing="rec">${MIC}<span>Chanter</span></button></div>`;
  } else if (sg.phase === 'rec') {
    pad.innerHTML = `<div class="row actions">
        <button class="secondary" data-sing="cancel">Annuler</button>
        <button class="primary big" data-sing="ok">OK</button></div>`;
  } else if (sg.phase === 'shown') {
    const v = sg.verdict;
    pad.className = `pad vdpad ${v.good ? 'is-ok' : 'is-bad'}`;
    pad.innerHTML = `<div class="row vd">
        <span class="vd-icon" aria-hidden="true">${v.good ? '✓' : '✕'}</span>
        <div class="vd-body" role="status"><p class="vd-title">${v.title}</p><p class="vd-text">${v.text}</p></div></div>
      <div class="row actions">
        ${v.good ? '<button class="secondary" data-sing="listen">Réécouter</button>' : '<button class="secondary" data-sing="retry">Réessayer</button>'}
        <button class="primary" data-sing="next">Continuer</button></div>`;
  } else pad.innerHTML = '';
}

// ---------- une note / un intervalle ----------
function nextQuestion() {
  const lv = sg.level;
  sg.helped = false;
  sg.answered = false;
  if (sg.kind === 'note') {
    let s;
    do { s = lv.range[0] + rnd(lv.range[1] - lv.range[0] + 1); } while (s === sg.cur);
    sg.cur = s;
    sg.target = s;
    score.setData({ events: [{ step: s, dur: 12 }], cursor: false });
    document.getElementById('sheet-label').textContent = 'Chante cette note.';
  } else {
    let a, b, size;
    for (let tries = 0; ; tries++) {
      size = S2_5[rnd(4)];
      const up = lv.dir === 'up' || (lv.dir === 'both' && Math.random() < 0.5);
      a = lv.from === 'do' ? 0 : up ? rnd(7) : 1 + rnd(7);
      b = up ? a + size : a - size;
      if (Math.abs(midi(b) - midi(a)) === 6) continue; // pas de triton
      if (a === sg.a && b === sg.target && tries < 30) continue;
      break;
    }
    sg.a = a;
    sg.target = b;
    sg.size = size;
    score.setData({ events: [{ step: a, dur: 12 }], cursor: true });
    document.getElementById('sheet-label').textContent = `Chante la ${IV_NAMES[size]} ${b > a ? 'au-dessus' : 'en dessous'} de ${noteName(a)}.`;
  }
  document.getElementById('progress').textContent = `${sg.kind === 'iv' ? 'Intervalle' : 'Note'} ${sg.i + 1} sur ${COUNT}`;
  document.getElementById('pbar').style.width = `${(sg.i / COUNT) * 100}%`;
  sg.bars = [];
  giveNote();
}

function giveNote() {
  stopListening();
  ensureAudio();
  sg.phase = 'ready';
  playStep(sg.kind === 'iv' ? sg.a : sg.cur, 1.1);
  setFb('', '');
  drawPad();
  drawWave();
}

// « Chanter » : on coupe le piano, on écoute jusqu'à « OK »
function startRec() {
  stopListening();
  stopAll();
  clearTimeout(timer);
  sg.phase = 'rec';
  sg.frames = [];
  sg.bars = [];
  sg.judged = false;
  setFb('Chante, puis touche « OK ».', '');
  drawPad();
  const target = midi(sg.target);
  const t0 = performance.now();
  let barT = t0;
  let acc = [];
  const loop = () => {
    if (!sg || sg.phase !== 'rec') return;
    const now = performance.now();
    const p = detect();
    if (now - t0 > 120) { // laisse passer le clic et la fin du piano
      const f = { t: now, rms: p.rms, c: p.midi == null ? null : centsOff(p.midi, target) };
      sg.frames.push(f);
      acc.push(f);
    }
    if (now - barT >= BAR_MS) {
      const cs = acc.filter((f) => f.c != null).map((f) => f.c).sort((x, y) => x - y);
      sg.bars.push({ amp: acc.reduce((m, f) => Math.max(m, f.rms), 0), c: cs.length * 2 >= acc.length && cs.length ? cs[cs.length >> 1] : null });
      acc = [];
      barT = now;
      drawWave();
    }
    if (now - t0 > MAX_REC) return judge();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}

const median = (v) => { const s = [...v].sort((x, y) => x - y); return s[s.length >> 1]; };

// Après « OK » : on retient la hauteur tenue (sans l'attaque), à l'octave près
function judge() {
  stopListening();
  const fr = sg.frames;
  let voicedMs = 0;
  for (let i = 1; i < fr.length; i++) if (fr[i].c != null) voicedMs += fr[i].t - fr[i - 1].t;
  if (voicedMs < 350) {
    sg.phase = 'ready';
    drawPad();
    drawWave();
    setFb('Je ne t’ai pas bien entendu. Chante un peu plus fort et plus longtemps, puis touche « OK ».', 'bad');
    return;
  }
  const v = fr.filter((f) => f.c != null).map((f) => f.c);
  const core = v.slice(Math.floor(v.length * 0.25));
  const m0 = median(core);
  const c = median(core.map((x) => x - 1200 * Math.round((x - m0) / 1200)));
  const good = Math.abs(c) <= 50;
  const name = noteName(sg.target);
  const sung = chromaName(midi(sg.target) + c / 100);
  let title, text;
  if (good) {
    title = 'Juste !';
    text = Math.abs(c) <= 25 ? `C’est bien ${name}.` : `C’est bien ${name}, un poil ${c > 0 ? 'haut' : 'bas'}.`;
  } else if (Math.abs(c) <= 100) {
    title = 'Presque';
    text = `Un peu trop ${c > 0 ? 'haut' : 'bas'} : ${c > 0 ? 'descends' : 'monte'} à peine. Il fallait ${name}, écoute-la.`;
  } else {
    title = 'Pas tout à fait';
    text = `Tu as chanté ${sung}${Math.abs(c) <= 300 ? ` (trop ${c > 0 ? 'haut' : 'bas'})` : ''}, il fallait ${name}. Écoute-la.`;
  }
  if (sg.answered && good) text += ' Compté au premier essai seulement.';
  showVerdict(good, title, text);
}

function showVerdict(good, title, text) {
  stopListening();
  if (!sg.answered) {
    sg.answered = true;
    if (good && !sg.helped) sg.ok++;
    else sg.miss.push(noteName(sg.target));
  }
  if (good && sg.helped && !text.includes('aide')) text += ' (avec l’aide)';
  sg.phase = 'shown';
  sg.judged = true;
  sg.verdict = { good, title, text };
  const st = good ? 'ok' : 'ghost';
  score.setData({ events: sg.kind === 'iv' ? [{ step: sg.a, dur: 12 }, { step: sg.target, dur: 12, state: st }] : [{ step: sg.target, dur: 12, state: st }], cursor: false });
  setFb('', '');
  drawPad();
  drawWave();
  document.getElementById('pbar').style.width = `${((sg.i + 1) / COUNT) * 100}%`;
  clearTimeout(timer);
  if (!good) timer = setTimeout(() => sg && sg.phase === 'shown' && playStep(sg.target, 1.1), 350);
}

function hearAnswer() {
  stopAll();
  if (sg.kind === 'iv') {
    playStep(sg.a, 0.9);
    clearTimeout(timer);
    timer = setTimeout(() => sg && playStep(sg.target, 1.1), 750);
  } else playStep(sg.target, 1.1);
}

function nextOrEnd() {
  clearTimeout(timer);
  stopAll();
  sg.i++;
  if (sg.i >= COUNT) finishSeries();
  else nextQuestion();
}

function finishSeries() {
  stopMic();
  const ratio = sg.ok / COUNT;
  env.record(sg.level.id, ratio);
  document.getElementById('progress').textContent = 'Série terminée';
  document.getElementById('wave')?.remove();
  setFb('', '');
  const counts = {};
  for (const n of sg.miss) counts[n] = (counts[n] || 0) + 1;
  const miss = Object.entries(counts).map(([n, k]) => `${n} (${k})`);
  document.getElementById('result').innerHTML = env.resultCard(sg.ok, COUNT,
    sg.kind === 'iv' ? 'intervalles chantés juste.' : 'notes chantées juste.', miss.length ? `À reprendre : ${miss.join(', ')}.` : '');
  endPad(ratio);
}

function endPad(ratio) {
  sg.phase = 'done';
  const next = SING_LEVELS[SING_LEVELS.indexOf(sg.level) + 1];
  const goNext = ratio >= 0.8 && next;
  document.getElementById('pad').innerHTML = `<div class="row actions">
      <button class="secondary" data-act="cat" data-id="sing">Niveaux</button>
      <button class="${goNext ? 'secondary' : 'primary'}" data-learn="open" data-id="${sg.level.id}">${sg.kind === 'read' ? 'Nouvel essai' : 'Recommencer'}</button>
      ${goNext ? `<button class="primary" data-learn="open" data-id="${next.id}">Suivant</button>` : ''}
    </div>`;
}

// ---------- lecture chantée ----------
function openRead(level) {
  const p = prefs();
  const events = level.melody ? level.melody.map((x) => ({ ...x })) : generate(level.gen);
  const measures = Math.ceil(events.reduce((a, x) => a + x.dur, 0) / MEASURE);
  sg = { kind: 'read', level, events, measures, tempo: Number(p.singTempo) || 75, phase: 'ready', states: null, cur: -1, playing: null };
  const first = events.find((x) => x.step != null).step;
  env.app.innerHTML = `
    ${env.bar(level.title, 'sing')}
    <main class="ex learn">
      <div class="field"><h3>Tempo <span class="val" id="tempo-val">${sg.tempo} à la noire</span></h3>
        <input type="range" min="40" max="120" step="1" value="${sg.tempo}" data-sing-tempo aria-label="Tempo"></div>
      <div class="rh-note"><span>Première note : <strong>${NAMES[mod(first, 7)]}</strong></span><button class="secondary small" data-sing="first">Entendre ${NAMES[mod(first, 7)]}</button></div>
      <div class="sheet"><div class="sheet-label">Chante le nom des notes, en rythme. Le piano donne la première note, puis quatre temps pour rien.</div><div id="score"></div></div>
      ${GAUGE}
      <p class="feedback" id="feedback" role="status"></p>
      <div id="result"></div>
    </main>
    <footer class="pad" id="pad"></footer>`;
  score = new Score(document.getElementById('score'), { mode: 'rhythm', measures, size: 11 });
  setFb('Écoute le modèle si tu veux, puis chante.', '');
  drawRead();
  window.scrollTo(0, 0);
}

function drawRead() {
  score.setData({
    events: sg.events.map((x, i) => ({ ...x, state: sg.states ? sg.states[i] || '' : i === sg.cur ? 'sel' : '' })),
    cursor: false,
  });
  const pad = document.getElementById('pad');
  if (sg.phase === 'model' || sg.phase === 'sing') {
    pad.innerHTML = '<div class="row actions"><button class="secondary" data-sing="stop">Arrêter</button></div>';
  } else if (sg.phase === 'done') {
    endPad(sg.ratio);
    pad.insertAdjacentHTML('afterbegin', '<div class="row actions"><button class="secondary" data-sing="model">Écouter le modèle</button><button class="secondary" data-sing="sing">Rechanter</button></div>');
  } else {
    pad.innerHTML = '<div class="row actions"><button class="secondary" data-sing="model">Écouter le modèle</button><button class="primary" data-sing="sing">Chanter</button></div>';
  }
}

function readModel() {
  stopListening();
  if (sg.playing) sg.playing.stop();
  ensureAudio();
  sg.phase = 'model';
  sg.states = null;
  setFb('Le modèle, après quatre temps pour rien.', '');
  const mine = sg;
  sg.playing = playSequence(sg.events, {
    tempo: sg.tempo, countIn: 4, metronome: true,
    onEnd: () => { if (sg === mine) { sg.playing = null; sg.phase = sg.ratio != null ? 'done' : 'ready'; sg.cur = -1; setFb('', ''); drawRead(); } },
  });
  follow(perfTimeOf(sg.playing.startTime), false);
  drawRead();
}

async function readSing() {
  stopListening();
  if (sg.playing) sg.playing.stop();
  if (!(await needMic())) return;
  ensureAudio();
  sg.phase = 'sing';
  sg.states = null;
  sg.frames = [];
  const first = sg.events.find((x) => x.step != null).step;
  playStep(first, 1.0);
  setFb(`Ta première note : ${noteName(first)}.`, '');
  drawRead();
  const mine = sg;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (sg !== mine || sg.phase !== 'sing') return;
    sg.playing = playSequence(sg.events.map((x) => ({ step: null, dur: x.dur })), {
      tempo: sg.tempo, countIn: 4, metronome: true,
      onEnd: () => { if (sg === mine && sg.phase === 'sing') { sg.playing = null; evaluate(); } },
    });
    follow(perfTimeOf(sg.playing.startTime), true);
  }, 1300);
}

// Suit la mélodie dans le temps : note en cours en doré, et mesures du micro pendant le chant
function follow(t0, listening) {
  sg.t0 = t0;
  const msTick = 60000 / sg.tempo / 12;
  const starts = [];
  let t = 0;
  for (const x of sg.events) { starts.push(t); t += x.dur; }
  const mine = sg;
  const loop = () => {
    if (sg !== mine || (sg.phase !== 'model' && sg.phase !== 'sing')) return;
    const now = performance.now();
    const tick = (now - t0) / msTick;
    let cur = -1;
    if (tick >= 0) for (let i = 0; i < starts.length; i++) if (tick >= starts[i]) cur = i;
    if (cur !== sg.cur) { sg.cur = cur; drawRead(); }
    if (tick < 0 && listening) setFb(`Pour rien : ${Math.min(4, Math.floor(4 + tick / 12) + 1)}`, '');
    else if (cur === 0 && listening) setFb('Chante !', '');
    if (listening) {
      const p = detect();
      sg.frames.push({ t: now - LAT, midi: p.midi });
      const ev = sg.events[cur];
      if (ev && ev.step != null && p.midi != null) showGauge(p.midi, centsOff(p.midi, midi(ev.step)));
      else showGauge(null);
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}

function evaluate() {
  stopListening();
  const msTick = 60000 / sg.tempo / 12;
  const states = [];
  const notes = [];
  let t = 0;
  sg.events.forEach((x, i) => {
    const start = sg.t0 + t * msTick;
    const dur = x.dur * msTick;
    t += x.dur;
    if (x.step == null) return;
    // on laisse le temps d'attaquer la note, et on ignore la toute fin (passage à la suivante)
    const a = start + Math.max(60, dur * 0.2);
    const b = start + dur - Math.min(80, dur * 0.1);
    const fr = sg.frames.filter((f) => f.t >= a && f.t <= Math.max(b, a + 60));
    const voiced = fr.filter((f) => f.midi != null).map((f) => centsOff(f.midi, midi(x.step))).sort((p, q) => p - q);
    let st, why;
    if (!fr.length || voiced.length < fr.length * 0.35) { st = 'bad'; why = 'pas entendue'; }
    else {
      const c = voiced[Math.floor(voiced.length / 2)];
      if (Math.abs(c) <= 50) st = 'ok';
      else if (Math.abs(c) <= 100) { st = 'warn'; why = c > 0 ? 'un peu haut' : 'un peu bas'; }
      else { st = 'bad'; why = c > 0 ? 'trop haut' : 'trop bas'; }
    }
    states[i] = st;
    notes.push({ i, st, why, measure: Math.floor((t - x.dur) / MEASURE) + 1, name: noteName(x.step) });
  });
  sg.states = states;
  const ok = notes.filter((n) => n.st === 'ok').length;
  sg.ratio = ok / notes.length;
  env.record(sg.level.id, sg.ratio);
  sg.phase = 'done';
  sg.cur = -1;
  showGauge(null);
  document.getElementById('heard').innerHTML = '&nbsp;';
  const errs = notes.filter((n) => n.st !== 'ok').slice(0, 8).map((n) => `<li>Mesure ${n.measure}, ${n.name} : ${n.why}</li>`).join('');
  document.getElementById('result').innerHTML = env.resultCard(ok, notes.length, 'notes chantées juste.', '')
    + (errs ? `<ul class="hints">${errs}</ul>` : '')
    + '<p class="legend"><span class="dot ok"></span>juste <span class="dot warn"></span>presque <span class="dot bad"></span>à reprendre</p>';
  setFb('', '');
  drawRead();
  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
}

function readStop() {
  stopListening();
  clearTimeout(timer);
  if (sg.playing) sg.playing.stop();
  sg.playing = null;
  sg.phase = sg.ratio != null ? 'done' : 'ready';
  sg.cur = -1;
  showGauge(null);
  setFb('', '');
  drawRead();
}

// ---------- clics ----------
async function onClick(ev) {
  const el = ev.target.closest('[data-sing]');
  if (!el || !sg) return;
  const a = el.dataset.sing;
  ensureAudio();
  if (a === 'begin') {
    if (!(await needMic())) return;
    return nextQuestion();
  }
  if (a === 'replay') return giveNote();
  if (a === 'hint') {
    sg.helped = true;
    hearAnswer();
    setFb('Écoute la réponse, puis chante-la.', '');
    return;
  }
  if (a === 'rec') {
    if (!(await needMic())) return;
    return startRec();
  }
  if (a === 'ok') return judge();
  if (a === 'cancel') { stopListening(); sg.bars = []; sg.phase = 'ready'; drawPad(); drawWave(); return setFb('', ''); }
  if (a === 'skip') return showVerdict(false, 'Passé', `C’était ${noteName(sg.target)}. Écoute-la.`);
  if (a === 'retry') { clearTimeout(timer); stopAll(); sg.bars = []; sg.judged = false; score.setData({ events: [{ step: sg.kind === 'iv' ? sg.a : sg.target, dur: 12 }], cursor: sg.kind === 'iv' }); return giveNote(); }
  if (a === 'listen') return hearAnswer();
  if (a === 'next') return nextOrEnd();
  if (a === 'first') return playStep(sg.events.find((x) => x.step != null).step, 1.0);
  if (a === 'model') return readModel();
  if (a === 'sing') return readSing();
  if (a === 'stop') return readStop();
}
