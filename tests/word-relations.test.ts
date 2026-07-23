import { describe, expect, it } from 'vitest';
import {
  getOrderedRelationWordIds,
  parseWordRelationType,
  relationTypeLabels,
  sanitizeRelationNote,
} from '../src/shared/word-relations';

describe('word relation helpers', () => {
  it('accepts only supported relation types', () => {
    expect(parseWordRelationType('derivative')).toBe('derivative');
    expect(parseWordRelationType('confusable')).toBe('confusable');
    expect(parseWordRelationType('unknown')).toBeNull();
    expect(parseWordRelationType(null)).toBeNull();
  });

  it('keeps stable labels for all relation types', () => {
    expect(relationTypeLabels).toEqual({
      family: '词族相关',
      derivative: '派生词',
      synonym: '近义',
      antonym: '反义',
      confusable: '易混',
      other: '其它',
    });
  });

  it('normalizes a pair so a relation is stored once for both directions', () => {
    expect(getOrderedRelationWordIds('word-b', 'word-a')).toEqual(['word-a', 'word-b']);
    expect(getOrderedRelationWordIds('word-a', 'word-b')).toEqual(['word-a', 'word-b']);
  });

  it('rejects self relations and blank ids', () => {
    expect(getOrderedRelationWordIds('word-a', 'word-a')).toBeNull();
    expect(getOrderedRelationWordIds('word-a', '')).toBeNull();
  });

  it('trims and limits relation notes', () => {
    expect(sanitizeRelationNote('  副词形式  ')).toBe('副词形式');
    expect(sanitizeRelationNote('x'.repeat(400))).toHaveLength(240);
    expect(sanitizeRelationNote(123)).toBe('');
  });
});
