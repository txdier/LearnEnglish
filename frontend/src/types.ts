export type WordStatus = 'new' | 'learning' | 'familiar' | 'mastered';
export type PronunciationStatus = 'unread' | 'not_fluent' | 'fluent';
export type ReviewResult = 'forgot' | 'vague' | 'known';
export type ExportFormat = 'markdown' | 'csv' | 'json';
export type WordRelationType = 'family' | 'derivative' | 'synonym' | 'antonym' | 'confusable' | 'other';

export interface User {
  id: string;
  email: string;
  username: string;
  role: string;
}

export interface WordTag {
  id: string;
  name: string;
  wordCount?: number;
}

export interface PersonalWord {
  id: string;
  word: string;
  phonetic: string;
  meaning: string;
  sourceSentence: string;
  mySentence: string;
  source: string;
  status: WordStatus;
  pronunciationStatus: PronunciationStatus;
  knownStreak: number;
  nextReviewAt: number | null;
  lastReviewedAt: number | null;
  reviewCount: number;
  createdAt: number;
  updatedAt: number;
  tags: WordTag[];
}

export interface WordInput {
  word: string;
  phonetic?: string;
  meaning?: string;
  sourceSentence?: string;
  mySentence?: string;
  source?: string;
  status?: WordStatus;
  pronunciationStatus?: PronunciationStatus;
  nextReviewAt?: number | null;
  tags?: string[];
}

export interface SentenceWordsResult {
  created: PersonalWord[];
  skipped: Array<{ word: string; reason: string; wordId: string | null }>;
}

export interface RelatedWordSummary {
  id: string;
  word: string;
  meaning: string;
  status: WordStatus;
}

export interface WordRelation {
  id: string;
  relationType: WordRelationType;
  relationTypeLabel: string;
  note: string;
  relatedWord: RelatedWordSummary;
  createdAt: number;
  updatedAt: number;
}

export interface WordStats {
  total: number;
  new: number;
  learning: number;
  familiar: number;
  mastered: number;
  due: number;
  needsCompletion: number;
}

export interface UserSettings {
  ttsVoice: string;
  reviewIntervalForgot: number;
  reviewIntervalVague: number;
  reviewIntervalKnown: number;
  reviewIntervalMastered: number;
  exportFormat: ExportFormat;
}
