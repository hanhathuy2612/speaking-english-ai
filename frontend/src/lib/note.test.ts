import { describe, expect, it } from 'vitest';
import { markNew } from './note';

const marked = (said: string, note: string) =>
  markNew(said, note)
    .filter((p) => p.isNew)
    .map((p) => p.text);

describe('markNew', () => {
  it('marks only the words that changed', () => {
    expect(marked('I am work here since five year.', "I've been working here for five years.")).toEqual([
      "I've been working",
      'for',
      'years.',
    ]);
  });

  it('ignores case, punctuation and curly apostrophes', () => {
    expect(marked('yesterday i didn’t finish it', "Yesterday, I didn't finish it.")).toEqual([]);
  });

  it('marks nothing when the sentence is a new one', () => {
    expect(marked('yes', 'I usually start with the tests.')).toEqual([]);
    expect(marked('', 'Hello there.')).toEqual([]);
  });

  it('keeps every word of the note, in order', () => {
    const note = 'So we moved the job to a queue, and it got much faster.';
    const text = markNew('we move job to queue and it faster', note).map((p) => p.text);
    expect(text.join(' ')).toBe(note);
  });
});
