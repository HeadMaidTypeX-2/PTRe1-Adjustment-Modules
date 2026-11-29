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
 * Script: !voice [Name =] <off | reset | beep | file[,file…]> [pitch] [blip | babble]
 *
 * Plays through its own Web Audio context at DGA's Interact volume (as !sound does)
 * times each player's own "Dialogue voice volume" (0–200%).
 */

import { MODULE_ID, featureEnabled } from "./feature-toggles.js";
import { DGA } from "./dylan-modules.js";

export const VOICE_FEATURE = "dialogueVoices";
const VOLUME_SETTING = "dialogueVoiceVolume";
const STYLES = ["blip", "babble"];
/** Least time between two sounds, in seconds: about every other letter at the typing speed. */
const GAP = { blip: 0.06, babble: 0.075 };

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
    else return { error: `"${o}" isn't a pitch (0.25–4) or a style (blip, babble)` };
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

function load(src) {
  if (buffers.has(src)) return Promise.resolve(buffers.get(src));
  if (!loading.has(src)) {
    loading.set(src, fetch(src)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((data) => audio().decodeAudioData(data))
      .catch((err) => {
        console.warn(`PTRe1-Adjustment-Modules | Dialogue voice: can't load "${src}"`, err);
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

/** Load a voice's files ahead of its first page. */
export function loadVoice(voice) {
  return Promise.all((voice?.srcs ?? []).filter((s) => s !== "beep").map(load));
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
}

function onAnimationEnd(ev) {
  if (ev.animationName !== "ptre1-type") return;
  const el = ev.target;
  if (!el?.classList?.contains("ptre1-ch") || !featureEnabled(VOICE_FEATURE)) return;
  const voice = byId.get(el.closest("[data-ptre1-voice]")?.dataset.ptre1Voice);
  if (!voice || !/[\p{L}\p{N}]/u.test(el.textContent)) return; // punctuation is silent
  try {
    play(voice, el.textContent);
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
