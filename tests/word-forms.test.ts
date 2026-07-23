import { describe, expect, it } from 'vitest';
import {
  clozeSentence,
  extractSentenceWordCandidates,
  getClozePrompt,
  getReviewSpellingPrompt,
  normalizeSpellingAnswer,
  sentenceContainsWord,
} from '../src/shared/word-forms';

describe('word matching', () => {
  it('only clozes the exact stored word, not derived forms', () => {
    expect(clozeSentence('The browser expects a CSS file.', 'expect')).toBe('The browser expects a CSS file.');
    expect(getClozePrompt('The browser expects a CSS file.', 'expect')).toEqual({
      prompt: 'The browser expects a CSS file.',
      answer: '',
    });
  });

  it('clozes an inflected word only when that exact form is stored as the word', () => {
    expect(getClozePrompt('The browser expects a CSS file.', 'expects')).toEqual({
      prompt: 'The browser _____ a CSS file.',
      answer: 'expects',
    });

    expect(normalizeSpellingAnswer(' Expects ')).toBe('expects');
    expect(normalizeSpellingAnswer('expect')).not.toBe('expects');
  });

  it('does not hide unrelated longer words', () => {
    expect(clozeSentence('The expectation was clear.', 'expect')).toBe('The expectation was clear.');
    expect(getClozePrompt('The expectation was clear.', 'expect')).toEqual({
      prompt: 'The expectation was clear.',
      answer: '',
    });
  });

  it('detects whether a sentence contains the exact word itself', () => {
    expect(sentenceContainsWord('The browser expects a CSS file.', 'expects')).toBe(true);
    expect(sentenceContainsWord('I expect a CSS file.', 'expects')).toBe(false);
    expect(sentenceContainsWord('The expectation was clear.', 'expect')).toBe(false);
  });

  it('extracts unique English word candidates from a source sentence', () => {
    expect(extractSentenceWordCandidates('The browser expects a CSS file, but the browser sends an HTML page.')).toEqual([
      'the',
      'browser',
      'expects',
      'a',
      'css',
      'file',
      'but',
      'sends',
      'an',
      'html',
      'page',
    ]);
    expect(extractSentenceWordCandidates('中文 123 CSS-2 expects.')).toEqual(['css', 'expects']);
  });

  it('does not provide a cloze answer when no source sentence can be clozed', () => {
    expect(getClozePrompt('', 'expect')).toEqual({
      prompt: '这个词条还没有来源句。',
      answer: '',
    });
  });

  it('falls back to word spelling when a cloze prompt is not available', () => {
    expect(getReviewSpellingPrompt('', 'expect')).toEqual({
      mode: 'word',
      prompt: '听发音，输入这个单词。',
      answer: 'expect',
      placeholder: '听发音后输入单词',
      hint: '暂无来源句，已切换为单词听写。',
    });

    expect(getReviewSpellingPrompt('The expectation was clear.', 'expect')).toEqual({
      mode: 'word',
      prompt: '来源句没有匹配到这个词，听发音后输入词条单词。',
      answer: 'expect',
      placeholder: '听发音后输入单词',
      hint: '来源句暂不能填空，但仍可做单词听写。',
    });
  });
});
