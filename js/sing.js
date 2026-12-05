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
const HOLD = 700; // ms de justesse à tenir
const GIVE_UP = 12000; // ms avant de passer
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
  window.addEventListener('audio-interrupted', () => {
    if (!sg) return;
    stopListening();
    stopMic();
    if (sg.kind === 'read' && sg.phase !== 'done') { sg.phase = 'ready'; drawRead(); setFb('Interrompu. Relance quand tu veux.', ''); }
    else if (sg.kind !== 'read' && sg.phase === 'listen') { sg.phase = 'paused'; drawPad(); setFb('Interrompu : touche « Réécouter » pour reprendre.', ''); }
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

// ---------- ouverture ----------
export function openSing(level) {
  stopSing();
  stopAll();
  ensureAudio();
  if (level.kind === 'read') return openRead(level);
  sg = { kind: level.kind, level, i: 0, ok: 0, cur: null, a: null, phase: 'idle', miss: [] };
  env.app.innerHTML = `
    ${env.bar(level.title, 'sing')}
    <main class="ex learn">
      <p class="progress" id="progress"></p>
      <div class="sheet"><div class="sheet-label" id="sheet-label"></div><div id="score"></div></div>
      ${GAUGE}
      <p class="feedback" id="feedback" role="status"></p>
      <div id="result"></div>
    </main>
    <footer class="pad" id="pad"></footer>`;
  score = new Score(document.getElementById('score'), { mode: 'pitch', slots: level.kind === 'iv' ? 2 : 1, size: 15, dots: false });
  drawPad();
  setFb('Mets-toi au calme. Le micro écoute après que le piano a joué.', '');
  document.getElementById('progress').textContent = `${level.kind === 'iv' ? 'Intervalle' : 'Note'} 1 sur ${COUNT}`;
  document.getElementById('sheet-label').textContent = level.kind === 'iv' ? 'Le piano donne la première note.' : 'Le piano donne la note.';
}

function drawPad() {
  const pad = document.getElementById('pad');
  if (!pad || !sg) return;
  if (sg.phase === 'idle') {
    pad.innerHTML = '<div class="row actions"><button class="primary" data-sing="begin">Commencer</button></div>';
  } else if (sg.phase === 'listen' || sg.phase === 'play' || sg.phase === 'paused') {
    const name = noteName(sg.kind === 'iv' ? sg.a : sg.cur);
    pad.innerHTML = `<div class="row actions">
      <button class="secondary" data-sing="replay">Réécouter ${name}</button>
      ${sg.kind === 'iv' ? '<button class="secondary" data-sing="hint">Entendre la réponse</button>' : ''}
      <button class="secondary" data-sing="skip">Passer</button></div>`;
  } else pad.innerHTML = '';
}

// ---------- une note / un intervalle ----------
function nextQuestion() {
  const lv = sg.level;
  sg.helped = false;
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
  document.getElementById('progress').textContent = `${sg.kind === 'iv' ? 'Intervalle' : 'Note'} ${sg.i + 1} sur ${COUNT} · ${sg.ok} juste${sg.ok > 1 ? 's' : ''}`;
  giveNote();
}

// Le piano joue, puis le micro écoute (pour ne pas s'entendre lui-même)
function giveNote() {
  stopListening();
  ensureAudio();
  sg.phase = 'play';
  playStep(sg.kind === 'iv' ? sg.a : sg.cur, 1.1);
  setFb('Écoute…', '');
  drawPad();
  clearTimeout(timer);
  timer = setTimeout(listen, 1500);
}

function listen() {
  if (!sg) return;
  sg.phase = 'listen';
  sg.acc = 0;
  sg.since = performance.now();
  setFb(sg.kind === 'iv' ? 'À toi : chante la note demandée.' : 'À toi : chante.', '');
  drawPad();
  let last = performance.now();
  const loop = () => {
    if (!sg || sg.phase !== 'listen') return;
    const now = performance.now();
    const dt = Math.min(100, now - last);
    last = now;
    const p = detect();
    if (p.midi == null) { showGauge(null); sg.acc = Math.max(0, sg.acc - dt * 0.3); }
    else {
      const c = centsOff(p.midi, midi(sg.target));
      showGauge(p.midi, c);
      sg.acc = Math.abs(c) <= TOL ? sg.acc + dt : Math.max(0, sg.acc - dt * 0.5);
    }
    if (sg.acc >= HOLD) return answer(true);
    if (now - sg.since > GIVE_UP) return answer(false);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}

function answer(good) {
  stopListening();
  sg.phase = 'shown';
  const right = good && !sg.helped;
  if (right) sg.ok++;
  else sg.miss.push(noteName(sg.target));
  const name = noteName(sg.target);
  if (sg.kind === 'iv') {
    score.setData({ events: [{ step: sg.a, dur: 12 }, { step: sg.target, dur: 12, state: good ? 'ok' : 'ghost' }], cursor: false });
    setFb(good ? `Juste : ${name}.${sg.helped ? ' (avec l’aide)' : ''}` : `C'était ${name}. Écoute-la.`, good ? 'ok' : 'bad');
  } else {
    score.setData({ events: [{ step: sg.target, dur: 12, state: good ? 'ok' : 'ghost' }], cursor: false });
    setFb(good ? `Juste : ${name}.` : `Pas encore. C'était ${name}, écoute-la.`, good ? 'ok' : 'bad');
  }
  drawPad();
  if (!good) playStep(sg.target, 1.1);
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!sg) return;
    sg.i++;
    if (sg.i >= COUNT) finishSeries();
    else nextQuestion();
  }, good ? 1100 : 2200);
}

function finishSeries() {
  stopMic();
  const ratio = sg.ok / COUNT;
  env.record(sg.level.id, ratio);
  document.getElementById('progress').textContent = 'Série terminée';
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
  if (a === 'replay') {
    if (!(await needMic())) return;
    return giveNote();
  }
  if (a === 'hint') {
    // le micro se tait pendant que le piano donne la réponse
    sg.helped = true;
    stopListening();
    sg.phase = 'play';
    playStep(sg.target, 1.1);
    setFb('Écoute la réponse, puis chante-la.', '');
    clearTimeout(timer);
    timer = setTimeout(listen, 1500);
    return;
  }
  if (a === 'skip') return answer(false);
  if (a === 'first') return playStep(sg.events.find((x) => x.step != null).step, 1.0);
  if (a === 'model') return readModel();
  if (a === 'sing') return readSing();
  if (a === 'stop') return readStop();
}
