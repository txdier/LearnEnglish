import type {
  ExportFormat,
  PersonalWord,
  ReviewResult,
  SentenceWordsResult,
  User,
  UserSettings,
  WordInput,
  WordRelation,
  WordRelationType,
  WordStats,
  WordStatus,
  WordTag,
} from './types';

const TOKEN_KEY = 'learnenglish_token';
const API_BASE = '/api';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('Content-Type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : await response.text();

  if (!response.ok) {
    const message = typeof payload === 'object' && payload && 'error' in payload
      ? String((payload as { error: unknown }).error)
      : `Request failed: ${response.status}`;
    throw new Error(message);
  }

  return payload as T;
}

function queryString(params: Record<string, string | number | boolean | undefined | null>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  }
  const value = query.toString();
  return value ? `?${value}` : '';
}

export const api = {
  auth: {
    async login(email: string, password: string, rememberMe: boolean) {
      return request<{ token: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, rememberMe }),
      });
    },
    async register(email: string, username: string, password: string) {
      return request<{ success: boolean; message: string; devVerifyUrl?: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, username, password }),
      });
    },
    async me() {
      return request<{ user: User }>('/auth/me');
    },
    async forgotPassword(email: string) {
      return request<{ success: boolean; message: string; devResetUrl?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
    },
    async resetPassword(token: string, password: string) {
      return request<{ success: boolean; message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
    },
    async verifyEmail(token: string) {
      return request<{ success: boolean; message: string }>(`/auth/verify-email${queryString({ token })}`);
    },
  },
  words: {
    async list(params: {
      keyword?: string;
      status?: WordStatus | 'all';
      tag?: string;
      source?: string;
      needsCompletion?: boolean;
      sort?: string;
      page?: number;
      pageSize?: number;
    }) {
      const query = {
        ...params,
        status: params.status === 'all' ? undefined : params.status,
      };
      return request<{ words: PersonalWord[]; total: number; page: number; pageSize: number }>(
        `/personal-words${queryString(query)}`
      );
    },
    async due(limit = 20) {
      return request<{ words: PersonalWord[] }>(`/personal-words/due${queryString({ limit })}`);
    },
    async stats() {
      return request<{ stats: WordStats }>('/personal-words/stats');
    },
    async get(id: string) {
      return request<{ word: PersonalWord }>(`/personal-words/${id}`);
    },
    async create(input: WordInput) {
      return request<{ word: PersonalWord }>('/personal-words', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },
    async quick(input: Pick<WordInput, 'word' | 'meaning' | 'sourceSentence' | 'source' | 'tags'>) {
      return request<{ word: PersonalWord }>('/personal-words/quick', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },
    async fromSentence(input: { sourceSentence: string; words: string[]; source?: string; tags?: string[] }) {
      return request<SentenceWordsResult>('/personal-words/from-sentence', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },
    async update(id: string, input: Partial<WordInput>) {
      return request<{ word: PersonalWord }>(`/personal-words/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    },
    async remove(id: string) {
      return request<{ success: boolean }>(`/personal-words/${id}`, {
        method: 'DELETE',
      });
    },
    async pronunciation(id: string, pronunciationStatus: string) {
      return request<{ word: PersonalWord }>(`/personal-words/${id}/pronunciation`, {
        method: 'PATCH',
        body: JSON.stringify({ pronunciationStatus }),
      });
    },
    async review(id: string, result: ReviewResult) {
      return request<{ word: PersonalWord }>(`/personal-words/${id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ result }),
      });
    },
    async relations(id: string) {
      return request<{ relations: WordRelation[] }>(`/personal-words/${id}/relations`);
    },
    async addRelation(id: string, input: { targetWordId?: string; targetWord?: string; relationType: WordRelationType; note?: string }) {
      return request<{ relation: WordRelation; created: boolean }>(`/personal-words/${id}/relations`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },
    async updateRelation(id: string, relationId: string, input: { relationType?: WordRelationType; note?: string }) {
      return request<{ relation: WordRelation }>(`/personal-words/${id}/relations/${relationId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    },
    async removeRelation(id: string, relationId: string) {
      return request<{ success: boolean }>(`/personal-words/${id}/relations/${relationId}`, {
        method: 'DELETE',
      });
    },
  },
  tags: {
    async list() {
      return request<{ tags: WordTag[] }>('/tags');
    },
    async create(name: string) {
      return request<{ tag: WordTag }>('/tags', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
    },
  },
  settings: {
    async get() {
      return request<{ settings: UserSettings }>('/settings');
    },
    async update(input: Partial<UserSettings>) {
      return request<{ settings: UserSettings }>('/settings', {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
    },
  },
};

export function audioUrl(type: 'word' | 'sentence' | 'spell' | 'definition_cn' | 'definition_en' | 'example', text: string, voice?: string): string {
  const query = voice ? `?voice=${encodeURIComponent(voice)}` : '';
  return `${API_BASE}/tts/audio/${type}/${encodeURIComponent(text)}${query}`;
}

export async function downloadExport(format: ExportFormat): Promise<void> {
  const token = getToken();
  const response = await fetch(`${API_BASE}/export?format=${encodeURIComponent(format)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });

  if (!response.ok) {
    throw new Error(`Export failed: ${response.status}`);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const extension = format === 'markdown' ? 'md' : format;
  anchor.href = url;
  anchor.download = `learnenglish-words.${extension}`;
  anchor.click();
  URL.revokeObjectURL(url);
}
