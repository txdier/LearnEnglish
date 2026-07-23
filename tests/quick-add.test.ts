import { describe, expect, it } from 'vitest';
import { filterSentenceWordsForBatch } from '../frontend/src/quick-add';

describe('quick add helpers', () => {
  it('keeps selected source-sentence words while excluding the manual word duplicate', () => {
    expect(filterSentenceWordsForBatch('expect', ['the', 'expect', 'browser', 'expect'], [
      'the',
      'browser',
      'expect',
    ])).toEqual(['the', 'browser']);
  });

  it('drops words that are no longer present in source-sentence candidates', () => {
    expect(filterSentenceWordsForBatch('', ['the', 'ghost', 'browser'], [
      'the',
      'browser',
    ])).toEqual(['the', 'browser']);
  });
});
