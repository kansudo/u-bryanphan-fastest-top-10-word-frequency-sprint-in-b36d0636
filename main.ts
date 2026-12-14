// Fastest Top-10 Word Frequency Sprint in Node (Node 22, standard library only).
//
// Reads the one file in /input, counts lowercase ASCII words, writes the
// ten most frequent to /output/<id>.out as "<word> <count>", count
// descending then word ascending. Locally, MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /input and /output.
//
// Design, from benchmarking against the kit's reference shape (latin1
// text cut into words, counted in a Map):
//  - The file is read straight into a buffer with one sentinel zero byte
//    past the end, so scan loops stop on the byte itself instead of
//    checking the index on every letter, and nothing is copied. The
//    input alphabet is a-z plus whitespace, so "byte > 96" is "letter".
//  - A sample (head, middle and tail chunks) picks one of two exact
//    counters and sizes its table.
//  - Ordinary text: words of up to 12 letters are packed base-32 into
//    two integers (first six letters, then the rest). The packed pair
//    plus the length is the exact key in a custom open-addressing table
//    over one Int32Array, so a hit needs no byte comparison and no
//    string is allocated per occurrence. Words of up to three letters
//    go straight into a direct-indexed count array. Longer words (rare
//    here) are counted in a Map by their sliced string, also exact.
//  - Long-word text (sample average over 16 letters per word): a byte
//    table keyed by offset and length, hashed as it scans, with exact
//    byte comparison on every hash hit (native compare for long words),
//    so hash collisions can never merge two different words.
//  - The top ten is selected over distinct words only. For packed words
//    the two left-aligned halves order exactly like the word itself, so
//    tie-breaking needs no string materialisation except for the final
//    ten lines.

import {
  closeSync, fstatSync, openSync, readdirSync, readSync, writeFileSync,
} from 'node:fs';

const POW32 = [1, 32, 1024, 32768, 1048576, 33554432, 1073741824];

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const files = readdirSync(inputDir);
const name = files.find((f) => f.endsWith('.in')) ?? files[0];

const fd = openSync(inputDir + '/' + name, 'r');
const n = fstatSync(fd).size;
const buf = Buffer.allocUnsafe(n + 1);
let filled = 0;
while (filled < n) filled += readSync(fd, buf, filled, n - filled, filled);
closeSync(fd);
buf[n] = 0;
const b = new Uint8Array(buf.buffer, buf.byteOffset, n + 1);

// Sample head, middle and tail to choose the counter and size its table.
let longText = false;
let avgLen = 6;
if (n > 65536) {
  let letters = 0, words = 0;
  for (const base of [0, (n >> 1) - 2048, n - 4096]) {
    let inWord = false;
    for (let i = base; i < base + 4096; i++) {
      if (b[i] > 96) { letters++; if (!inWord) { words++; inWord = true; } }
      else inWord = false;
    }
  }
  if (words >= 20) {
    avgLen = letters / words;
    longText = avgLen > 16;
  }
}

function finish(cand) {
  cand.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  if (cand.length > 10) cand.length = 10;
  return cand.map(([w, c]) => w + ' ' + c).join('\n') + (cand.length ? '\n' : '');
}

function decodePart(code, len, chars, at) {
  let x = code;
  for (let k = len - 1; k >= 0; k--) {
    const v = x % 32;
    chars[at + k] = String.fromCharCode(96 + v);
    x = (x - v) / 32;
  }
}

function countPacked() {
  let cap = 1024;
  while (cap < n / 8) cap <<= 1;
  if (cap > 524288) cap = 524288;
  if (avgLen <= 4 && cap > 32768) cap = 32768; // most words hit the direct array
  let mask = cap - 1;
  let table = new Int32Array(cap * 4); // per slot: lo, hi, len, count
  let touched = new Int32Array(cap);
  let touchedN = 0;
  const direct = new Uint32Array(32768); // words of 1-3 letters, by packed code
  const directTouched = [];
  let longMap = null, text = null;
  let i = 0;
  while (i < n) {
    let c = b[i];
    if (c <= 96) { i++; continue; }
    const start = i;
    let lo = 0, hi = 0, len = 0;
    do {
      if (len < 6) lo = (lo << 5) + (c - 96);
      else if (len < 12) hi = (hi << 5) + (c - 96);
      len++;
      c = b[++i];
    } while (c > 96);
    if (len > 12) {
      if (!longMap) { longMap = new Map(); text = buf.toString('latin1', 0, n); }
      const w = text.slice(start, i);
      longMap.set(w, (longMap.get(w) || 0) + 1);
    } else if (len <= 3) {
      if (direct[lo] === 0) directTouched.push(lo);
      direct[lo]++;
    } else {
      let slot = Math.imul(lo ^ hi, 2654435761) & mask;
      for (;;) {
        const base = slot * 4;
        const ln = table[base + 2];
        if (ln === 0) {
          table[base] = lo; table[base + 1] = hi;
          table[base + 2] = len; table[base + 3] = 1;
          touched[touchedN++] = slot;
          if (touchedN > cap - (cap >> 2)) {
            // Distinct words outgrew the table: double and rehash.
            const oldTable = table, oldTouched = touched, oldN = touchedN;
            cap <<= 1; mask = cap - 1;
            table = new Int32Array(cap * 4);
            touched = new Int32Array(cap);
            touchedN = 0;
            for (let t = 0; t < oldN; t++) {
              const ob = oldTouched[t] * 4;
              const olo = oldTable[ob], ohi = oldTable[ob + 1];
              let s2 = Math.imul(olo ^ ohi, 2654435761) & mask;
              while (table[s2 * 4 + 2] !== 0) s2 = (s2 + 1) & mask;
              table[s2 * 4] = olo; table[s2 * 4 + 1] = ohi;
              table[s2 * 4 + 2] = oldTable[ob + 2];
              table[s2 * 4 + 3] = oldTable[ob + 3];
              touched[touchedN++] = s2;
            }
          }
          break;
        }
        if (ln === len && table[base] === lo && table[base + 1] === hi) {
          table[base + 3]++;
          break;
        }
        slot = (slot + 1) & mask;
      }
    }
  }
  // Top ten over distinct words. [lexHi, lexLo, count, lo, hi, len],
  // best first; the left-aligned halves order like the word itself.
  const top = [];
  const consider = (lexHi, lexLo, cnt, lo, hi, len) => {
    if (top.length === 10) {
      const last = top[9];
      if (cnt < last[2]) return;
      if (cnt === last[2] && (lexHi > last[0] || (lexHi === last[0] && lexLo > last[1]))) return;
    }
    let j = top.length;
    while (j > 0) {
      const prev = top[j - 1];
      if (prev[2] > cnt) break;
      if (prev[2] === cnt && (prev[0] < lexHi || (prev[0] === lexHi && prev[1] < lexLo))) break;
      j--;
    }
    top.splice(j, 0, [lexHi, lexLo, cnt, lo, hi, len]);
    if (top.length > 10) top.pop();
  };
  for (const code of directTouched) {
    const ln = code < 32 ? 1 : code < 1024 ? 2 : 3;
    consider(code * POW32[6 - ln], 0, direct[code], code, 0, ln);
  }
  for (let t = 0; t < touchedN; t++) {
    const base = touched[t] * 4;
    const cnt = table[base + 3];
    if (top.length === 10 && cnt < top[9][2]) continue;
    const lo = table[base], hi = table[base + 1], len = table[base + 2];
    const lexHi = len <= 6 ? lo * POW32[6 - len] : lo;
    const lexLo = len <= 6 ? 0 : hi * POW32[12 - len];
    consider(lexHi, lexLo, cnt, lo, hi, len);
  }
  const cand = top.map(([, , cnt, lo, hi, len]) => {
    const chars = new Array(len);
    decodePart(lo, Math.min(len, 6), chars, 0);
    if (len > 6) decodePart(hi, len - 6, chars, 6);
    return [chars.join(''), cnt];
  });
  if (longMap) {
    const lt = [];
    for (const [w, c] of longMap) {
      if (lt.length === 10) {
        const last = lt[9];
        if (c < last[1] || (c === last[1] && w > last[0])) continue;
      }
      let j = lt.length;
      while (j > 0 && (lt[j - 1][1] < c || (lt[j - 1][1] === c && lt[j - 1][0] > w))) j--;
      lt.splice(j, 0, [w, c]);
      if (lt.length > 10) lt.pop();
    }
    cand.push(...lt);
  }
  return finish(cand);
}

function countLong() {
  let cap = 16384;
  while (cap < n / 64) cap <<= 1;
  if (cap > 131072) cap = 131072;
  let mask = cap - 1;
  let table = new Int32Array(cap * 4); // per slot: offset+1, length, count, hash
  let touched = new Int32Array(cap);
  let touchedN = 0;
  let i = 0;
  while (i < n) {
    let c = b[i];
    if (c <= 96) { i++; continue; }
    const start = i;
    let h = 5381;
    do {
      h = ((h << 5) + h) ^ c;
      c = b[++i];
    } while (c > 96);
    const len = i - start;
    let slot = h & mask;
    for (;;) {
      const base = slot * 4;
      const o = table[base];
      if (o === 0) {
        table[base] = start + 1; table[base + 1] = len;
        table[base + 2] = 1; table[base + 3] = h;
        touched[touchedN++] = slot;
        if (touchedN > cap - (cap >> 2)) {
          const oldTable = table, oldTouched = touched, oldN = touchedN;
          cap <<= 1; mask = cap - 1;
          table = new Int32Array(cap * 4);
          touched = new Int32Array(cap);
          touchedN = 0;
          for (let t = 0; t < oldN; t++) {
            const ob = oldTouched[t] * 4;
            let s2 = oldTable[ob + 3] & mask;
            while (table[s2 * 4] !== 0) s2 = (s2 + 1) & mask;
            table[s2 * 4] = oldTable[ob]; table[s2 * 4 + 1] = oldTable[ob + 1];
            table[s2 * 4 + 2] = oldTable[ob + 2]; table[s2 * 4 + 3] = oldTable[ob + 3];
            touched[touchedN++] = s2;
          }
        }
        break;
      }
      if (table[base + 3] === h && table[base + 1] === len) {
        const off = o - 1;
        let eq;
        if (len >= 12) {
          eq = buf.compare(buf, start, i, off, off + len) === 0;
        } else {
          eq = true;
          for (let k = 0; k < len; k++) {
            if (b[off + k] !== b[start + k]) { eq = false; break; }
          }
        }
        if (eq) { table[base + 2]++; break; }
      }
      slot = (slot + 1) & mask;
    }
  }
  const top = [];
  for (let t = 0; t < touchedN; t++) {
    const base = touched[t] * 4;
    const cnt = table[base + 2];
    if (top.length === 10 && cnt < top[9][1]) continue;
    const off = table[base] - 1;
    const w = buf.toString('latin1', off, off + table[base + 1]);
    if (top.length === 10 && cnt === top[9][1] && w > top[9][0]) continue;
    let j = top.length;
    while (j > 0 && (top[j - 1][1] < cnt || (top[j - 1][1] === cnt && top[j - 1][0] > w))) j--;
    top.splice(j, 0, [w, cnt]);
    if (top.length > 10) top.pop();
  }
  return finish(top);
}

const answer = longText ? countLong() : countPacked();
writeFileSync(outputDir + '/' + name.replace(/\.in$/, '.out'), answer);
