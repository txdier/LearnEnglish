export const wordRelationTypes = ['family', 'derivative', 'synonym', 'antonym', 'confusable', 'other'] as const;

export type WordRelationType = typeof wordRelationTypes[number];

export const relationTypeLabels: Record<WordRelationType, string> = {
  family: '词族相关',
  derivative: '派生词',
  synonym: '近义',
  antonym: '反义',
  confusable: '易混',
  other: '其它',
};

export function parseWordRelationType(value: unknown): WordRelationType | null {
  return wordRelationTypes.includes(value as WordRelationType) ? value as WordRelationType : null;
}

export function getOrderedRelationWordIds(firstWordId: string, secondWordId: string): [string, string] | null {
  const first = firstWordId.trim();
  const second = secondWordId.trim();
  if (!first || !second || first === second) {
    return null;
  }
  return first < second ? [first, second] : [second, first];
}

export function sanitizeRelationNote(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, 240);
}
