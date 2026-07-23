export function filterSentenceWordsForBatch(
  manualWord: string,
  selectedWords: string[],
  sentenceCandidates: string[]
): string[] {
  const manual = manualWord.trim().toLowerCase();
  const allowed = new Set(sentenceCandidates);
  const seen = new Set<string>();
  const words: string[] = [];

  for (const item of selectedWords) {
    const word = item.trim().toLowerCase();
    if (!word || word === manual || !allowed.has(word) || seen.has(word)) {
      continue;
    }
    seen.add(word);
    words.push(word);
  }

  return words;
}
