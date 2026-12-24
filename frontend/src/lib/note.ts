const words = (text: string) => text.split(/\s+/).filter(Boolean);
const norm = (word: string) =>
  word
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[^a-z0-9']+/g, '');

export type NotePart = { text: string; isNew: boolean };

const MIN_SHARED = 0.25; // less in common than this is a new sentence: marking most of it would show nothing

/**
 * The NOTE split into runs, the words that were not in the learner's own sentence marked as new, so the
 * eye goes to what changed. Longest common subsequence of the words, case and punctuation ignored.
 */
export function markNew(said: string, note: string): NotePart[] {
  const a = words(said).map(norm);
  const b = words(note);
  const bn = b.map(norm);
  // len[i][j]: longest common subsequence of a[i..] and b[j..]
  const len = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i][j] = a[i] === bn[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  if (!b.length || len[0][0] / b.length < MIN_SHARED) return [{ text: note, isNew: false }];
  const parts: NotePart[] = [];
  let i = 0;
  b.forEach((word, j) => {
    while (i < a.length && a[i] !== bn[j] && len[i + 1][j] >= len[i][j + 1]) i++;
    const isNew = !(i < a.length && a[i] === bn[j]);
    if (!isNew) i++;
    const last = parts.at(-1);
    if (last?.isNew === isNew) last.text += ` ${word}`;
    else parts.push({ text: word, isNew });
  });
  return parts;
}
