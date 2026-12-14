# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/kansudo/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/kansudo/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Entry for the [make.fun bounty](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636):
read the text in `/input/<id>.in`, write the ten most frequent lowercase
words to `/output/<id>.out` as `<word> <count>`, count descending then
word ascending. Node 22, standard library only, one file: `main.ts`.

## Method

The file is read straight into a buffer with one sentinel zero byte
past the end, so the scan loops stop on the byte itself with no index
bounds check per letter and nothing is copied. A sample of the head,
middle and tail picks one of two exact counters and sizes its table:

- **Ordinary text** — words of up to 12 letters are packed base-32 into
  two integers (first six letters, then the rest). The packed pair plus
  the length is the exact key in a custom open-addressing table over a
  single `Int32Array`, so a hit needs no byte comparison and no string
  is allocated per occurrence. Words of up to three letters go straight
  into a direct-indexed count array; longer words are counted in a
  `Map` by sliced string. The top ten is selected over distinct words
  only, and the left-aligned packed halves order exactly like the word,
  so tie-breaking materialises no strings until the final ten lines.
- **Long-word text** (sample average over 16 letters per word) — a byte
  table keyed by offset and length, hashed during the scan, with exact
  byte comparison on every hash hit (native compare for long words), so
  hash collisions can never merge two different words.

Locally benchmarked on the kit's practice test and synthetic tests
shaped like the hidden ones (short-word floods, 88k distinct words,
all-tie distinct words, long shared-prefix words), this runs roughly
3x faster than the reference shape described in the kit (latin1 text
cut into words and counted in a `Map`).
