// Micro et détection de la hauteur chantée (algorithme YIN), entièrement sur l'appareil :
// le son n'est ni enregistré ni envoyé.
import { ensureAudio } from './audio.js';

let mic = null; // { stream, src, an, buf, sr, ctx }

export const micOn = () => !!mic;

export async function startMic() {
  if (mic) return;
  // iPhone : une session « lecture et enregistrement » permet d'écouter et de jouer en même temps
  try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch { /* non pris en charge */ }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nomic');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = ensureAudio();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 2048;
  src.connect(an);
  mic = { stream, src, an, buf: new Float32Array(an.fftSize), sr: ctx.sampleRate, ctx };
}

export function stopMic() {
  if (!mic) return;
  for (const t of mic.stream.getTracks()) t.stop();
  try { mic.src.disconnect(); } catch { /* déjà fait */ }
  mic = null;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* non pris en charge */ }
}

// Une mesure : { rms, f (Hz, 0 si rien d'entendu), midi (décimal) }
export function detect() {
  if (!mic) return { rms: 0, f: 0, midi: null };
  const b = mic.buf;
  mic.an.getFloatTimeDomainData(b);
  let sum = 0;
  for (let i = 0; i < b.length; i++) sum += b[i] * b[i];
  const rms = Math.sqrt(sum / b.length);
  if (rms < 0.008) return { rms, f: 0, midi: null };
  const W = 1024;
  const sr = mic.sr;
  const tauMin = Math.floor(sr / 1000); // voix : de 65 Hz à 1000 Hz
  const tauMax = Math.min(Math.floor(sr / 65), b.length - W - 1);
  const d = new Float32Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = b[i] - b[i + tau]; s += x * x; }
    d[tau] = s;
  }
  // différence normalisée par la moyenne cumulée
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tauMax + 1; tau++) { run += d[tau]; d[tau] = run ? (d[tau] * tau) / run : 1; }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < 0.15) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return { rms, f: 0, midi: null };
  // interpolation parabolique autour du minimum
  const a = d[tau - 1], c = d[tau + 1], m = d[tau];
  const den = a + c - 2 * m;
  const t = den ? tau + (a - c) / (2 * den) : tau;
  const f = sr / t;
  return { rms, f, midi: 69 + 12 * Math.log2(f / 440) };
}

// Écart en cents avec la note visée, à l'octave près (chacun chante dans sa tessiture)
export function centsOff(m, target) {
  let x = (((m - target) * 100) % 1200 + 1200) % 1200;
  if (x > 600) x -= 1200;
  return x;
}

const CHROMA = ['do', 'do♯', 'ré', 'mi♭', 'mi', 'fa', 'fa♯', 'sol', 'sol♯', 'la', 'si♭', 'si'];
export const chromaName = (m) => CHROMA[((Math.round(m) % 12) + 12) % 12];
