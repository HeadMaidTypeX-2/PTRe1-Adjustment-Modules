/**
 * Kana voices: English text -> Japanese-style syllables, Animal Crossing fashion
 * ---------------------------------------------------------------------------
 * A kana voice is a set of syllable recordings named by their romaji, e.g.
 * <prefix>_Kana_ka.wav. Each word is split into syllables (consonant + vowel, or a
 * lone vowel, plus a closing syllable for a final consonant), and each syllable
 * plays as its first letter appears. A syllable the set lacks falls back to a near
 * one, then to its bare vowel, so sparse sets (only vowels and "n") still talk.
 *
 * Pure functions only, so they can be tested outside Foundry.
 */

/** Syllables a full set has (Animal Crossing: New Horizons naming). */
export const KANA = new Set(`a i u e o n
ka ki ku ke ko ga gi gu ge go sa si su se so za zi zu ze zo ta ti tu te to da di du de do
na ni nu ne no ha hi hu he ho ba bi bu be bo pa pi pu pe po ma mi mu me mo ya yu yo ye
ra ri ru re ro wa wi we wo fa fi fe fo ja ju je jo sha shu sho sye cha chi chu che cho
tsa tsu tse tso kwa kwi kwe kwo gwa gwi gwe gwo swi tswi zwi
bya byu byo bye gya gyu gyo gye hya hyu hyo hye kya kyu kyo kye mya myu myo mye
nya nyu nyo nye pya pyu pyo pye rya ryu ryo rye dyu tyu fyu fyo`.split(/\s+/));

/** Near syllables for ones a set doesn't have, tried before the bare vowel. */
const NEAR = { shi: "si", she: "sye", ji: "zi", fu: "hu", yi: "i", wu: "u", tsi: "chi", kwu: "ku", gwu: "gu", swa: "sa", swu: "su", swe: "se", swo: "so" };

const VOWELS = { a: "a", e: "e", i: "i", o: "o", u: "u" };
/** Two letters that make one consonant sound. "" = silent. */
const DIGRAPHS = { sh: "sh", ch: "ch", th: "s", ph: "f", ck: "k", qu: "kw", wh: "w", ts: "ts", gh: "" };
const SINGLE = { b: "b", d: "d", f: "f", g: "g", h: "h", j: "j", k: "k", l: "r", m: "m", n: "n", p: "p", q: "k", r: "r", s: "s", t: "t", v: "b", w: "w", x: "k", z: "z" };

/** The syllable to play for an onset and a vowel, from what the set has. */
export function resolveKana(onset, vowel, has = (s) => KANA.has(s)) {
  const tries = [onset + vowel, NEAR[onset + vowel], onset.slice(0, 1) + vowel, vowel];
  return tries.find((s) => s && has(s)) ?? vowel;
}

/** A final consonant's syllable: n / m hum, t / d take o, the rest u (as in loanwords). */
function closing(onset) {
  if (onset === "n" || onset === "m") return "n";
  return resolveKana(onset, onset === "t" || onset === "d" ? "o" : "u");
}

/**
 * One word's letters (as shown, one entry per letter, punctuation included) ->
 * Map(letter index -> syllable) for the letters that start a syllable.
 */
export function kanaSyllables(letters) {
  // Plain lowercase a–z, keeping each letter's index; everything else is skipped.
  const chars = [];
  letters.forEach((l, i) => {
    const c = String(l).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (/^[a-z]$/.test(c)) chars.push({ c, i });
  });

  // Letters -> sound units: consonants (onset) and vowels.
  const units = [];
  for (let k = 0; k < chars.length; k++) {
    const { c, i } = chars[k];
    const next = chars[k + 1]?.c;
    const pair = DIGRAPHS[c + (next ?? "")];
    if (pair !== undefined) {
      if (pair) units.push({ onset: pair, start: i });
      k++;
      continue;
    }
    if (VOWELS[c]) units.push({ vowel: VOWELS[c], start: i });
    else if (c === "y") {
      // Consonant before a vowel ("yes"), otherwise a vowel ("my", "gym").
      if (next && VOWELS[next]) units.push({ onset: "y", start: i });
      else units.push({ vowel: "i", start: i });
    } else if (c === "c") units.push({ onset: next === "e" || next === "i" || next === "y" ? "s" : "k", start: i });
    else if (SINGLE[c]) units.push({ onset: SINGLE[c], start: i });
  }

  const out = new Map();
  let cluster = []; // consonants waiting for a vowel; only the last one is sounded
  let syllables = 0;
  for (let u = 0; u < units.length; u++) {
    const unit = units[u];
    if (unit.onset) {
      cluster.push(unit);
      continue;
    }
    // A run of vowels is one sound ("ee", "ai"): skip the rest of the run.
    while (units[u + 1]?.vowel) u++;
    // Silent final e ("make", "there"): the consonants before it close the word instead.
    const last = u === units.length - 1;
    if (last && unit.vowel === "e" && cluster.length && syllables) break;
    const onset = cluster.at(-1)?.onset ?? "";
    out.set((cluster[0] ?? unit).start, resolveKana(onset, unit.vowel));
    syllables++;
    cluster = [];
  }
  if (cluster.length) out.set(cluster[0].start, closing(cluster.at(-1).onset));
  return out;
}
