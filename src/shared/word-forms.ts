export interface ClozePrompt {
  prompt: string;
  answer: string;
}

export interface ReviewSpellingPrompt extends ClozePrompt {
  mode: 'cloze' | 'word';
  placeholder: string;
  hint: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildExactWordMatcher(word: string): RegExp | null {
  const normalized = word.trim();
  if (!normalized) {
    return null;
  }
  return new RegExp(`(^|[^A-Za-z])(${escapeRegExp(normalized)})(?=$|[^A-Za-z])`, 'gi');
}

export function sentenceContainsWord(sentence: string | null | undefined, word: string): boolean {
  const matcher = buildExactWordMatcher(word);
  if (!sentence || !matcher) {
    return false;
  }
  return matcher.test(sentence);
}

export function extractSentenceWordCandidates(sentence: string | null | undefined): string[] {
  if (!sentence) {
    return [];
  }

  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const match of sentence.matchAll(/[A-Za-z]+/g)) {
    const word = match[0].toLowerCase();
    if (!seen.has(word)) {
      seen.add(word);
      candidates.push(word);
    }
  }
  return candidates;
}

export function normalizeSpellingAnswer(input: string | null | undefined): string {
  return (input || '').trim().toLowerCase();
}

export function getClozePrompt(sentence: string | null | undefined, word: string): ClozePrompt {
  if (!sentence) {
    return {
      prompt: '这个词条还没有来源句。',
      answer: '',
    };
  }

  const matcher = buildExactWordMatcher(word);
  if (!matcher) {
    return {
      prompt: sentence,
      answer: '',
    };
  }

  let answer = '';
  const prompt = sentence.replace(matcher, (_match, prefix, matchedWord: string) => {
    if (!answer) {
      answer = normalizeSpellingAnswer(matchedWord);
    }
    return `${prefix}_____`;
  });

  return {
    prompt,
    answer,
  };
}

export function getReviewSpellingPrompt(sentence: string | null | undefined, word: string): ReviewSpellingPrompt {
  const cloze = getClozePrompt(sentence, word);
  if (cloze.answer && cloze.prompt.includes('_____')) {
    return {
      ...cloze,
      mode: 'cloze',
      placeholder: '输入被遮住的单词',
      hint: '根据来源句填空，答案是句子里实际出现的词条单词。',
    };
  }

  const hasSourceSentence = Boolean(sentence?.trim());
  return {
    mode: 'word',
    prompt: hasSourceSentence
      ? '来源句没有匹配到这个词，听发音后输入词条单词。'
      : '听发音，输入这个单词。',
    answer: normalizeSpellingAnswer(word),
    placeholder: '听发音后输入单词',
    hint: hasSourceSentence
      ? '来源句暂不能填空，但仍可做单词听写。'
      : '暂无来源句，已切换为单词听写。',
  };
}

export function clozeSentence(sentence: string, word: string): string {
  return getClozePrompt(sentence, word).prompt;
}
