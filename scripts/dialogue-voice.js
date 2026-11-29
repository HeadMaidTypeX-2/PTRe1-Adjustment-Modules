/**
 * Dialogue voices: a sound as typed text appears
 * ---------------------------------------------
 * Text inside {type} appears one letter at a time. Each letter's reveal is a CSS
 * animation (ptre1-type) that ends the moment the letter shows, so one document-wide
 * `animationend` listener plays the voice in step with the text, with no timer of its
 * own: closing or skipping the box stops it, and players with reduced motion (no
 * typewriter) hear nothing.
 *
 * The page's <p> carries data-ptre1-voice="<id>"; ids map to voices kept here.
 * A voice is { srcs, pitch, style }:
 *   srcs   sound files, or "beep" (a synthesised tone, no file needed)
 *   style  "blip"   (Undertale / Deltarune: the same sound at the same pitch)
 *          "babble" (Animal Crossing: pitch set by each letter, plus a little
 *                    randomness, and a random clip when there are several)
 *          "kana"   (Animal Crossing, properly: a set of syllable recordings; each word
 *                    is split into syllables (dialogue-kana.js) and each one plays as its
 *                    first letter appears). srcs[0] is a file pattern with {} for the
 *                    syllable; a bare prefix gets "_Kana_{}.wav" added.
 * Script: !voice [Name =] <off | reset | beep | file[,file…] | prefix> [pitch] [blip | babble | kana]
 *
 * Plays through its own Web Audio context at DGA's Interact volume (as !sound does)
 * times each player's own "Dialogue voice volume" (0–200%).
 */

import { MODULE_ID, featureEnabled } from "./feature-toggles.js";
import { DGA } from "./dylan-modules.js";
import { KANA, kanaSyllables } from "./dialogue-kana.js";

export const VOICE_FEATURE = "dialogueVoices";
const VOLUME_SETTING = "dialogueVoiceVolume";
const STYLES = ["blip", "babble", "kana"];
/** Least time between two sounds, in seconds: about every other letter at the typing speed. */
const GAP = { blip: 0.06, babble: 0.075, kana: 0.04 };

export const DEFAULT_VOICE = Object.freeze({ srcs: ["beep"], pitch: 1, style: "blip" });

/**
 * "!voice" arguments -> { speaker, voice } (voice null = silent), { speaker, reset: true }, or { error }.
 * speaker is lowercased, or null for the voice of everyone without their own.
 * "reset" without a speaker: the default voice, and every speaker's own voice cleared;
 * with one: that speaker goes back to the shared voice.
 */
export function parseVoice(args) {
  let rest = args.flatMap((a) => String(a).split(/(=)/)).filter(Boolean); // "Oak=beep" too
  let speaker = null;
  const eq = rest.indexOf("=");
  if (eq >= 0) {
    speaker = rest.slice(0, eq).join(" ").trim().toLowerCase();
    rest = rest.slice(eq + 1);
    if (!speaker) return { error: "needs a speaker name before =" };
  }
  const [what, ...opts] = rest;
  if (!what) return { error: "needs off, reset, beep or a sound file" };
  if (what.toLowerCase() === "off") return opts.length ? { error: "off takes nothing after it" } : { speaker, voice: null };
  if (what.toLowerCase() === "reset") return opts.length ? { error: "reset takes nothing after it" } : { speaker, reset: true };
  const srcs = what.split(",").map((s) => s.trim()).filter(Boolean).map((s) => (s.toLowerCase() === "beep" ? "beep" : s));
  let pitch = 1;
  let style = "blip";
  for (const o of opts) {
    const n = Number(o);
    if (Number.isFinite(n) && n >= 0.25 && n <= 4) pitch = n;
    else if (STYLES.includes(o.toLowerCase())) style = o.toLowerCase();
    else return { error: `"${o}" isn't a pitch (0.25–4) or a style (blip, babble, kana)` };
  }
  if (style === "kana") {
    if (srcs.length !== 1 || srcs[0] === "beep") return { error: "kana needs one file pattern or prefix, e.g. assets/sfx/voices/ac/Voice_Futsu" };
    if (!srcs[0].includes("{}")) srcs[0] += "_Kana_{}.wav";
  }
  return { speaker, voice: { srcs, pitch, style } };
}

/* ---- voices on the page ---- */

const ids = new Map(); // JSON -> id
const byId = new Map(); // id -> voice

/** The attribute that gives a page its voice ("" when silent). */
export function voiceAttr(voice) {
  if (!voice?.srcs?.length) return "";
  const key = JSON.stringify(voice);
  if (!ids.has(key)) {
    const id = String(ids.size + 1);
    ids.set(key, id);
    byId.set(id, voice);
  }
  return ` data-ptre1-voice="${ids.get(key)}"`;
}

/* ---- sound ---- */

let context = null;
function audio() {
  context ??= new AudioContext();
  if (context.state === "suspended") context.resume().catch(() => {});
  return context;
}

const buffers = new Map(); // src -> AudioBuffer | null (failed) ; pending loads in `loading`
const loading = new Map(); // src -> Promise

function load(src, quiet = false) {
  if (buffers.has(src)) return Promise.resolve(buffers.get(src));
  if (!loading.has(src)) {
    loading.set(src, fetch(src)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((data) => audio().decodeAudioData(data))
      .catch((err) => {
        if (!quiet) console.warn(`PTRe1-Adjustment-Modules | Dialogue voice: can't load "${src}"`, err);
        return null;
      })
      .then((buffer) => {
        buffers.set(src, buffer);
        loading.delete(src);
        return buffer;
      }));
  }
  return loading.get(src);
}

const kanaUrl = (voice, syllable) => voice.srcs[0].replaceAll("{}", syllable);
const warnedKana = new Set();

/**
 * Load a voice's files ahead of its first page. A kana voice loads its whole syllable set;
 * syllables the set lacks are skipped quietly (they fall back), and one warning says so if
 * none loaded at all (usually a wrong path).
 */
export async function loadVoice(voice) {
  if (voice?.style !== "kana") return Promise.all((voice?.srcs ?? []).filter((s) => s !== "beep").map((s) => load(s)));
  const loaded = await Promise.all([...KANA].map((k) => load(kanaUrl(voice, k), true)));
  if (!loaded.some(Boolean) && !warnedKana.has(voice.srcs[0])) {
    warnedKana.add(voice.srcs[0]);
    const msg = `Dialogue voice: no syllables found at "${kanaUrl(voice, "ka")}" (and the rest of its set). Check the path.`;
    console.warn(`PTRe1-Adjustment-Modules | ${msg}`);
    if (game.user?.isGM) ui.notifications?.warn(msg);
  }
}

/** DGA's Interact volume times this player's voice volume. */
function volume() {
  const dga = game.modules.get(DGA);
  const v = dga?.active ? dga.api?.VolumeSettings?.getVolume?.("interact") : undefined;
  let own = 1;
  try {
    own = Number(game.settings.get(MODULE_ID, VOLUME_SETTING));
  } catch {}
  return (Number.isFinite(v) ? v : 0.8) * (Number.isFinite(own) ? own : 1);
}

/** Babble pitch: each letter has its own (so a word always sounds the same), plus a little wobble. */
function babbleRate(ch) {
  const code = ch.toLowerCase().codePointAt(0) ?? 0;
  return (0.8 + (code % 7) * 0.07) * (0.96 + Math.random() * 0.08);
}

let lastAt = -Infinity;
let lastNode = null;
let lastGain = null;

/** The syllable that starts at this letter, if any (each word is split once and remembered). */
const wordSyllables = new WeakMap();
function syllableAt(el) {
  const word = el.closest(".ptre1-word") ?? el;
  let entry = wordSyllables.get(word);
  if (!entry) {
    const chars = word.classList.contains("ptre1-ch") ? [word] : [...word.querySelectorAll(".ptre1-ch")];
    entry = { chars, map: kanaSyllables(chars.map((c) => c.textContent)) };
    wordSyllables.set(word, entry);
  }
  return entry.map.get(entry.chars.indexOf(el));
}

/** Kana voice: the syllable's recording, or its near / vowel fallback when the set lacks it. */
function playKana(voice, syllable) {
  const ac = audio();
  const now = ac.currentTime;
  if (now - lastAt < GAP.kana) return;
  const gainValue = volume();
  if (gainValue <= 0) return;
  const vowel = syllable === "n" ? "n" : syllable.at(-1);
  let buffer = buffers.get(kanaUrl(voice, syllable));
  if (buffer === null) buffer = buffers.get(kanaUrl(voice, vowel)); // the set lacks it
  if (!buffer) {
    if (buffer === undefined) loadVoice(voice); // not loaded yet: this syllable stays silent
    return;
  }
  lastAt = now;
  // Let the previous syllable fade instead of cutting it, so speech runs together.
  try {
    lastGain?.gain.setTargetAtTime(0, now, 0.015);
    lastNode?.stop(now + 0.08);
  } catch {}
  const gain = ac.createGain();
  gain.gain.value = gainValue;
  gain.connect(ac.destination);
  const node = ac.createBufferSource();
  node.buffer = buffer;
  node.playbackRate.value = voice.pitch * (0.97 + Math.random() * 0.06);
  node.connect(gain);
  node.start(now);
  lastNode = node;
  lastGain = gain;
}

function play(voice, ch) {
  const ac = audio();
  const now = ac.currentTime;
  if (now - lastAt < GAP[voice.style]) return;
  const gainValue = volume();
  if (gainValue <= 0) return;
  lastAt = now;

  const babble = voice.style === "babble";
  const rate = voice.pitch * (babble ? babbleRate(ch) : 1);
  const src = voice.srcs[babble ? Math.floor(Math.random() * voice.srcs.length) : 0];
  const gain = ac.createGain();
  gain.connect(ac.destination);

  if (src === "beep") {
    // A short square (blip) or triangle (babble) tone with a fast decay; babble glides down
    // a little, which reads more like a syllable than a beep.
    const length = babble ? 0.06 : 0.045;
    const osc = ac.createOscillator();
    osc.type = babble ? "triangle" : "square";
    osc.frequency.setValueAtTime((babble ? 520 : 440) * rate, now);
    if (babble) osc.frequency.exponentialRampToValueAtTime(400 * rate, now + length);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime((babble ? 0.5 : 0.3) * gainValue, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + length + 0.01);
    return;
  }

  const buffer = buffers.get(src);
  if (!buffer) {
    if (!buffers.has(src)) load(src); // not loaded yet: this letter stays silent
    return;
  }
  try {
    lastNode?.stop();
  } catch {}
  const node = ac.createBufferSource();
  node.buffer = buffer;
  node.playbackRate.value = rate;
  gain.gain.value = gainValue;
  node.connect(gain);
  node.start(now);
  lastNode = node;
  lastGain = gain;
}

function onAnimationEnd(ev) {
  if (ev.animationName !== "ptre1-type") return;
  const el = ev.target;
  if (!el?.classList?.contains("ptre1-ch") || !featureEnabled(VOICE_FEATURE)) return;
  const voice = byId.get(el.closest("[data-ptre1-voice]")?.dataset.ptre1Voice);
  if (!voice || !/[\p{L}\p{N}]/u.test(el.textContent)) return; // punctuation is silent
  try {
    if (voice.style === "kana") {
      const syllable = syllableAt(el);
      if (syllable) playKana(voice, syllable);
    } else play(voice, el.textContent);
  } catch (err) {
    console.warn("PTRe1-Adjustment-Modules | Dialogue voice failed", err);
  }
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, VOLUME_SETTING, {
    name: "Dialogue voice volume",
    hint: "How loud the sounds of typed dialogue text are for you, on top of DGA's Interact volume. 100% is normal; above it boosts quiet sound files.",
    scope: "client",
    config: true,
    type: Number,
    range: { min: 0, max: 2, step: 0.05 },
    default: 1,
  });
  document.addEventListener("animationend", onAnimationEnd, true);
});
