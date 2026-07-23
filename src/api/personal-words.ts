import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env } from '../index';
import { generateId, now } from '../utils';
import { getUserSettings } from '../services/user-settings';
import {
    extractSentenceWordCandidates,
} from '../shared/word-forms';
import {
    getOrderedRelationWordIds,
    parseWordRelationType,
    relationTypeLabels,
    sanitizeRelationNote,
    type WordRelationType,
} from '../shared/word-relations';

type WordStatus = 'new' | 'learning' | 'familiar' | 'mastered';
type PronunciationStatus = 'unread' | 'not_fluent' | 'fluent';
type ReviewResult = 'forgot' | 'vague' | 'known';

interface PersonalWordRow {
    id: string;
    user_id: string;
    word: string;
    phonetic: string | null;
    meaning: string | null;
    source_sentence: string | null;
    my_sentence: string | null;
    source: string | null;
    status: WordStatus;
    pronunciation_status: PronunciationStatus;
    known_streak: number;
    next_review_at: number | null;
    last_reviewed_at: number | null;
    review_count: number;
    created_at: number;
    updated_at: number;
}

interface TagRow {
    id: string;
    name: string;
}

interface TagJoinRow extends TagRow {
    word_id: string;
}

interface ExistingWordRow {
    id: string;
    word: string;
}

interface WordRelationRow {
    id: string;
    user_id: string;
    word_id_a: string;
    word_id_b: string;
    relation_type: WordRelationType;
    note: string | null;
    created_at: number;
    updated_at: number;
}

interface WordRelationJoinRow extends WordRelationRow {
    related_word_id: string;
    related_word: string;
    related_meaning: string | null;
    related_status: WordStatus;
}

const STATUS_VALUES = new Set<WordStatus>(['new', 'learning', 'familiar', 'mastered']);
const PRONUNCIATION_VALUES = new Set<PronunciationStatus>(['unread', 'not_fluent', 'fluent']);
const REVIEW_VALUES = new Set<ReviewResult>(['forgot', 'vague', 'known']);

export const personalWordsRoutes = new Hono<{ Bindings: Env }>();
type AppContext = Context<{ Bindings: Env }>;

function cleanString(value: unknown, maxLength: number): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    const cleaned = value.trim();
    return cleaned ? cleaned.slice(0, maxLength) : null;
}

function normalizeTags(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }

    const seen = new Set<string>();
    const tags: string[] = [];
    for (const item of value) {
        if (typeof item !== 'string') {
            continue;
        }
        const tag = item.trim().slice(0, 40);
        const key = tag.toLocaleLowerCase();
        if (tag && !seen.has(key)) {
            seen.add(key);
            tags.push(tag);
        }
    }
    return tags.slice(0, 12);
}

function parseStatus(value: unknown): WordStatus | null {
    return STATUS_VALUES.has(value as WordStatus) ? value as WordStatus : null;
}

function parsePronunciationStatus(value: unknown): PronunciationStatus | null {
    return PRONUNCIATION_VALUES.has(value as PronunciationStatus) ? value as PronunciationStatus : null;
}

function parseReviewResult(value: unknown): ReviewResult | null {
    return REVIEW_VALUES.has(value as ReviewResult) ? value as ReviewResult : null;
}

function parsePage(value: string | undefined, fallback: number, max: number): number {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
        return fallback;
    }
    return Math.min(parsed, max);
}

function wordToClient(row: PersonalWordRow, tags: TagRow[] = []) {
    return {
        id: row.id,
        word: row.word,
        phonetic: row.phonetic || '',
        meaning: row.meaning || '',
        sourceSentence: row.source_sentence || '',
        mySentence: row.my_sentence || '',
        source: row.source || '',
        status: row.status,
        pronunciationStatus: row.pronunciation_status,
        knownStreak: row.known_streak,
        nextReviewAt: row.next_review_at,
        lastReviewedAt: row.last_reviewed_at,
        reviewCount: row.review_count,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        tags,
    };
}

async function loadTagsForWords(db: D1Database, userId: string, wordIds: string[]): Promise<Map<string, TagRow[]>> {
    const result = new Map<string, TagRow[]>();
    if (wordIds.length === 0) {
        return result;
    }

    const placeholders = wordIds.map(() => '?').join(', ');
    const rows = await db.prepare(`
        SELECT wt.word_id, t.id, t.name
        FROM word_tags wt
        JOIN tags t ON t.id = wt.tag_id
        WHERE t.user_id = ? AND wt.word_id IN (${placeholders})
        ORDER BY t.name ASC
    `).bind(userId, ...wordIds).all<TagJoinRow>();

    for (const row of rows.results || []) {
        const list = result.get(row.word_id) || [];
        list.push({ id: row.id, name: row.name });
        result.set(row.word_id, list);
    }

    return result;
}

async function loadWord(db: D1Database, userId: string, wordId: string): Promise<PersonalWordRow | null> {
    return db.prepare(`
        SELECT *
        FROM personal_words
        WHERE id = ? AND user_id = ?
    `).bind(wordId, userId).first<PersonalWordRow>();
}

async function loadExistingWordsByLower(db: D1Database, userId: string, words: string[]): Promise<Map<string, ExistingWordRow>> {
    const result = new Map<string, ExistingWordRow>();
    if (words.length === 0) {
        return result;
    }

    const normalized = Array.from(new Set(words.map(word => word.trim().toLowerCase()).filter(Boolean)));
    if (normalized.length === 0) {
        return result;
    }

    const placeholders = normalized.map(() => '?').join(', ');
    const rows = await db.prepare(`
        SELECT id, word
        FROM personal_words
        WHERE user_id = ? AND LOWER(word) IN (${placeholders})
    `).bind(userId, ...normalized).all<ExistingWordRow>();

    for (const row of rows.results || []) {
        result.set(row.word.toLowerCase(), row);
    }

    return result;
}

async function syncTags(db: D1Database, userId: string, wordId: string, tags: string[]): Promise<void> {
    await db.prepare('DELETE FROM word_tags WHERE word_id = ?').bind(wordId).run();

    for (const name of tags) {
        const existing = await db.prepare(`
            SELECT id
            FROM tags
            WHERE user_id = ? AND name = ?
        `).bind(userId, name).first<{ id: string }>();

        const tagId = existing?.id || generateId();
        if (!existing) {
            await db.prepare(`
                INSERT INTO tags (id, user_id, name)
                VALUES (?, ?, ?)
            `).bind(tagId, userId, name).run();
        }

        await db.prepare(`
            INSERT OR IGNORE INTO word_tags (word_id, tag_id)
            VALUES (?, ?)
        `).bind(wordId, tagId).run();
    }
}

async function respondWithWord(c: AppContext, userId: string, wordId: string) {
    const word = await loadWord(c.env.DB, userId, wordId);
    if (!word) {
        return c.json({ error: 'Word not found' }, 404);
    }
    const tagsByWord = await loadTagsForWords(c.env.DB, userId, [wordId]);
    return c.json({ word: wordToClient(word, tagsByWord.get(wordId) || []) });
}

function relationToClient(row: WordRelationJoinRow) {
    return {
        id: row.id,
        relationType: row.relation_type,
        relationTypeLabel: relationTypeLabels[row.relation_type],
        note: row.note || '',
        relatedWord: {
            id: row.related_word_id,
            word: row.related_word,
            meaning: row.related_meaning || '',
            status: row.related_status,
        },
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

async function loadRelationsForWord(db: D1Database, userId: string, wordId: string) {
    const rows = await db.prepare(`
        SELECT
            wr.*,
            related.id AS related_word_id,
            related.word AS related_word,
            related.meaning AS related_meaning,
            related.status AS related_status
        FROM word_relations wr
        JOIN personal_words related ON related.user_id = wr.user_id
            AND (
                (wr.word_id_a = ? AND related.id = wr.word_id_b)
                OR (wr.word_id_b = ? AND related.id = wr.word_id_a)
            )
        WHERE wr.user_id = ? AND (wr.word_id_a = ? OR wr.word_id_b = ?)
        ORDER BY LOWER(related.word) ASC
    `).bind(wordId, wordId, userId, wordId, wordId).all<WordRelationJoinRow>();

    return (rows.results || []).map(relationToClient);
}

async function loadRelationForWord(db: D1Database, userId: string, wordId: string, relationId: string) {
    const row = await db.prepare(`
        SELECT
            wr.*,
            related.id AS related_word_id,
            related.word AS related_word,
            related.meaning AS related_meaning,
            related.status AS related_status
        FROM word_relations wr
        JOIN personal_words related ON related.user_id = wr.user_id
            AND (
                (wr.word_id_a = ? AND related.id = wr.word_id_b)
                OR (wr.word_id_b = ? AND related.id = wr.word_id_a)
            )
        WHERE wr.id = ? AND wr.user_id = ? AND (wr.word_id_a = ? OR wr.word_id_b = ?)
    `).bind(wordId, wordId, relationId, userId, wordId, wordId).first<WordRelationJoinRow>();

    return row ? relationToClient(row) : null;
}

personalWordsRoutes.get('/', async (c) => {
    const user = c.get('user');
    const keyword = cleanString(c.req.query('keyword'), 100);
    const tag = cleanString(c.req.query('tag'), 40);
    const source = cleanString(c.req.query('source'), 80);
    const status = parseStatus(c.req.query('status'));
    const needsCompletion = c.req.query('needsCompletion') === 'true';
    const page = parsePage(c.req.query('page'), 1, 10000);
    const pageSize = parsePage(c.req.query('pageSize'), 20, 100);
    const offset = (page - 1) * pageSize;

    const where = ['pw.user_id = ?'];
    const params: Array<string | number> = [user.id];

    if (keyword) {
        where.push('(LOWER(pw.word) LIKE LOWER(?) OR LOWER(COALESCE(pw.meaning, \'\')) LIKE LOWER(?) OR LOWER(COALESCE(pw.source_sentence, \'\')) LIKE LOWER(?))');
        const like = `%${keyword}%`;
        params.push(like, like, like);
    }

    if (status) {
        where.push('pw.status = ?');
        params.push(status);
    }

    if (source) {
        where.push('LOWER(COALESCE(pw.source, \'\')) LIKE LOWER(?)');
        params.push(`%${source}%`);
    }

    if (needsCompletion) {
        where.push("(pw.meaning IS NULL OR TRIM(pw.meaning) = '' OR pw.source_sentence IS NULL OR TRIM(pw.source_sentence) = '')");
    }

    if (tag) {
        where.push(`EXISTS (
            SELECT 1
            FROM word_tags wt
            JOIN tags t ON t.id = wt.tag_id
            WHERE wt.word_id = pw.id AND t.user_id = pw.user_id AND t.name = ?
        )`);
        params.push(tag);
    }

    const sort = c.req.query('sort') || 'created_desc';
    const orderBy = {
        created_asc: 'pw.created_at ASC',
        word: 'LOWER(pw.word) ASC',
        due: 'CASE WHEN pw.next_review_at IS NULL THEN 0 ELSE 1 END ASC, pw.next_review_at ASC, pw.created_at DESC',
        created_desc: 'pw.created_at DESC',
    }[sort] || 'pw.created_at DESC';

    const countRow = await c.env.DB.prepare(`
        SELECT COUNT(*) AS total
        FROM personal_words pw
        WHERE ${where.join(' AND ')}
    `).bind(...params).first<{ total: number }>();

    const rows = await c.env.DB.prepare(`
        SELECT pw.*
        FROM personal_words pw
        WHERE ${where.join(' AND ')}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?
    `).bind(...params, pageSize, offset).all<PersonalWordRow>();

    const words = rows.results || [];
    const tagsByWord = await loadTagsForWords(c.env.DB, user.id, words.map(word => word.id));

    return c.json({
        words: words.map(word => wordToClient(word, tagsByWord.get(word.id) || [])),
        page,
        pageSize,
        total: countRow?.total || 0,
    });
});

personalWordsRoutes.get('/stats', async (c) => {
    const user = c.get('user');
    const current = now();

    const stats = await c.env.DB.prepare(`
        SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS new_count,
            SUM(CASE WHEN status = 'learning' THEN 1 ELSE 0 END) AS learning_count,
            SUM(CASE WHEN status = 'familiar' THEN 1 ELSE 0 END) AS familiar_count,
            SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered_count,
            SUM(CASE WHEN next_review_at IS NULL OR next_review_at <= ? THEN 1 ELSE 0 END) AS due_count,
            SUM(CASE WHEN meaning IS NULL OR TRIM(meaning) = '' OR source_sentence IS NULL OR TRIM(source_sentence) = '' THEN 1 ELSE 0 END) AS needs_completion_count
        FROM personal_words
        WHERE user_id = ?
    `).bind(current, user.id).first<Record<string, number | null>>();

    return c.json({
        stats: {
            total: stats?.total || 0,
            new: stats?.new_count || 0,
            learning: stats?.learning_count || 0,
            familiar: stats?.familiar_count || 0,
            mastered: stats?.mastered_count || 0,
            due: stats?.due_count || 0,
            needsCompletion: stats?.needs_completion_count || 0,
        },
    });
});

personalWordsRoutes.get('/due', async (c) => {
    const user = c.get('user');
    const limit = parsePage(c.req.query('limit'), 20, 100);
    const current = now();

    const rows = await c.env.DB.prepare(`
        SELECT *
        FROM personal_words
        WHERE user_id = ? AND (next_review_at IS NULL OR next_review_at <= ?)
        ORDER BY CASE WHEN next_review_at IS NULL THEN 0 ELSE 1 END ASC, next_review_at ASC, created_at DESC
        LIMIT ?
    `).bind(user.id, current, limit).all<PersonalWordRow>();

    const words = rows.results || [];
    const tagsByWord = await loadTagsForWords(c.env.DB, user.id, words.map(word => word.id));
    return c.json({ words: words.map(word => wordToClient(word, tagsByWord.get(word.id) || [])) });
});

personalWordsRoutes.post('/from-sentence', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const sourceSentence = cleanString(body.sourceSentence, 1500);
    const requestedWords = Array.isArray(body.words)
        ? body.words.filter((word): word is string => typeof word === 'string')
        : [];

    if (!sourceSentence) {
        return c.json({ error: 'Source sentence is required' }, 400);
    }

    if (requestedWords.length === 0) {
        return c.json({ error: 'Words are required' }, 400);
    }

    const allowed = new Set(extractSentenceWordCandidates(sourceSentence));
    const selected: string[] = [];
    const seen = new Set<string>();
    const skipped: Array<{ word: string; reason: string; wordId: string | null }> = [];

    for (const requestedWord of requestedWords) {
        const word = requestedWord.trim().toLowerCase();
        if (!word || seen.has(word)) {
            continue;
        }
        seen.add(word);
        if (!allowed.has(word)) {
            skipped.push({ word, reason: 'not_in_source_sentence', wordId: null });
            continue;
        }
        selected.push(word);
    }

    if (selected.length === 0) {
        return c.json({ error: 'No valid words selected', created: [], skipped }, 400);
    }

    const existing = await loadExistingWordsByLower(c.env.DB, user.id, selected);
    const tags = normalizeTags(body.tags);
    const created: Array<ReturnType<typeof wordToClient>> = [];
    const source = cleanString(body.source, 160);
    const timestamp = now();

    for (const word of selected) {
        const existingWord = existing.get(word);
        if (existingWord) {
            skipped.push({ word, reason: 'exists', wordId: existingWord.id });
            continue;
        }

        const id = generateId();
        await c.env.DB.prepare(`
            INSERT INTO personal_words (
                id, user_id, word, meaning, source_sentence, source,
                status, pronunciation_status, known_streak, next_review_at, created_at, updated_at
            )
            VALUES (?, ?, ?, NULL, ?, ?, 'new', 'unread', 0, ?, ?, ?)
        `).bind(
            id,
            user.id,
            word,
            sourceSentence,
            source,
            timestamp,
            timestamp,
            timestamp
        ).run();

        await syncTags(c.env.DB, user.id, id, tags);
        const createdWord = await loadWord(c.env.DB, user.id, id);
        if (createdWord) {
            const tagsByWord = await loadTagsForWords(c.env.DB, user.id, [id]);
            created.push(wordToClient(createdWord, tagsByWord.get(id) || []));
        }
    }

    return c.json({ created, skipped });
});

personalWordsRoutes.get('/:id/relations', async (c) => {
    const user = c.get('user');
    const wordId = c.req.param('id');
    const word = await loadWord(c.env.DB, user.id, wordId);
    if (!word) {
        return c.json({ error: 'Word not found' }, 404);
    }

    const relations = await loadRelationsForWord(c.env.DB, user.id, wordId);
    return c.json({ relations });
});

personalWordsRoutes.post('/:id/relations', async (c) => {
    const user = c.get('user');
    const wordId = c.req.param('id');
    const baseWord = await loadWord(c.env.DB, user.id, wordId);
    if (!baseWord) {
        return c.json({ error: 'Word not found' }, 404);
    }

    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const relationType = parseWordRelationType(body.relationType);
    if (!relationType) {
        return c.json({ error: 'Invalid relation type' }, 400);
    }

    const targetWordId = cleanString(body.targetWordId, 120);
    const targetWordText = cleanString(body.targetWord, 120);
    let targetWord: PersonalWordRow | null = null;

    if (targetWordId) {
        targetWord = await loadWord(c.env.DB, user.id, targetWordId);
        if (!targetWord) {
            return c.json({ error: 'Target word not found' }, 404);
        }
    } else if (targetWordText) {
        const existing = await loadExistingWordsByLower(c.env.DB, user.id, [targetWordText]);
        const existingTarget = existing.get(targetWordText.toLowerCase());
        if (existingTarget) {
            targetWord = await loadWord(c.env.DB, user.id, existingTarget.id);
        } else {
            const timestamp = now();
            const id = generateId();
            await c.env.DB.prepare(`
                INSERT INTO personal_words (
                    id, user_id, word, status, pronunciation_status,
                    known_streak, next_review_at, created_at, updated_at
                )
                VALUES (?, ?, ?, 'new', 'unread', 0, ?, ?, ?)
            `).bind(id, user.id, targetWordText, timestamp, timestamp, timestamp).run();
            targetWord = await loadWord(c.env.DB, user.id, id);
        }
    }

    if (!targetWord) {
        return c.json({ error: 'Target word is required' }, 400);
    }

    const orderedWordIds = getOrderedRelationWordIds(wordId, targetWord.id);
    if (!orderedWordIds) {
        return c.json({ error: 'Cannot relate a word to itself' }, 400);
    }

    const [wordIdA, wordIdB] = orderedWordIds;
    const note = sanitizeRelationNote(body.note);
    const timestamp = now();
    const existingRelation = await c.env.DB.prepare(`
        SELECT id
        FROM word_relations
        WHERE user_id = ? AND word_id_a = ? AND word_id_b = ?
    `).bind(user.id, wordIdA, wordIdB).first<{ id: string }>();

    const relationId = existingRelation?.id || generateId();
    if (existingRelation) {
        await c.env.DB.prepare(`
            UPDATE word_relations
            SET relation_type = ?, note = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
        `).bind(relationType, note, timestamp, relationId, user.id).run();
    } else {
        await c.env.DB.prepare(`
            INSERT INTO word_relations (
                id, user_id, word_id_a, word_id_b, relation_type, note, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(relationId, user.id, wordIdA, wordIdB, relationType, note, timestamp, timestamp).run();
    }

    const relation = await loadRelationForWord(c.env.DB, user.id, wordId, relationId);
    return c.json({ relation, created: !existingRelation });
});

personalWordsRoutes.patch('/:id/relations/:relationId', async (c) => {
    const user = c.get('user');
    const wordId = c.req.param('id');
    const relationId = c.req.param('relationId');
    const existing = await c.env.DB.prepare(`
        SELECT *
        FROM word_relations
        WHERE id = ? AND user_id = ? AND (word_id_a = ? OR word_id_b = ?)
    `).bind(relationId, user.id, wordId, wordId).first<WordRelationRow>();

    if (!existing) {
        return c.json({ error: 'Relation not found' }, 404);
    }

    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const relationType = 'relationType' in body
        ? parseWordRelationType(body.relationType)
        : existing.relation_type;
    if (!relationType) {
        return c.json({ error: 'Invalid relation type' }, 400);
    }

    const note = 'note' in body ? sanitizeRelationNote(body.note) : existing.note || '';
    await c.env.DB.prepare(`
        UPDATE word_relations
        SET relation_type = ?, note = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
    `).bind(relationType, note, now(), relationId, user.id).run();

    const relation = await loadRelationForWord(c.env.DB, user.id, wordId, relationId);
    return c.json({ relation });
});

personalWordsRoutes.delete('/:id/relations/:relationId', async (c) => {
    const user = c.get('user');
    const wordId = c.req.param('id');
    const relationId = c.req.param('relationId');
    const existing = await c.env.DB.prepare(`
        SELECT id
        FROM word_relations
        WHERE id = ? AND user_id = ? AND (word_id_a = ? OR word_id_b = ?)
    `).bind(relationId, user.id, wordId, wordId).first<{ id: string }>();

    if (!existing) {
        return c.json({ error: 'Relation not found' }, 404);
    }

    await c.env.DB.prepare(`
        DELETE FROM word_relations
        WHERE id = ? AND user_id = ?
    `).bind(relationId, user.id).run();

    return c.json({ success: true });
});

personalWordsRoutes.get('/:id', async (c) => {
    const user = c.get('user');
    return respondWithWord(c, user.id, c.req.param('id'));
});

personalWordsRoutes.post('/quick', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const word = cleanString(body.word, 120);

    if (!word) {
        return c.json({ error: 'Word is required' }, 400);
    }

    const id = generateId();
    const timestamp = now();
    const tags = normalizeTags(body.tags);

    await c.env.DB.prepare(`
        INSERT INTO personal_words (
            id, user_id, word, meaning, source_sentence, source,
            status, pronunciation_status, known_streak, next_review_at, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, 'new', 'unread', 0, ?, ?, ?)
    `).bind(
        id,
        user.id,
        word,
        cleanString(body.meaning, 500),
        cleanString(body.sourceSentence, 1200),
        cleanString(body.source, 160),
        timestamp,
        timestamp,
        timestamp
    ).run();

    await syncTags(c.env.DB, user.id, id, tags);
    return respondWithWord(c, user.id, id);
});

personalWordsRoutes.post('/', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const word = cleanString(body.word, 120);

    if (!word) {
        return c.json({ error: 'Word is required' }, 400);
    }

    const id = generateId();
    const timestamp = now();
    const status = parseStatus(body.status) || 'new';
    const pronunciationStatus = parsePronunciationStatus(body.pronunciationStatus) || 'unread';
    const nextReviewAt = typeof body.nextReviewAt === 'number' ? Math.max(0, Math.floor(body.nextReviewAt)) : timestamp;

    await c.env.DB.prepare(`
        INSERT INTO personal_words (
            id, user_id, word, phonetic, meaning, source_sentence, my_sentence, source,
            status, pronunciation_status, known_streak, next_review_at, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).bind(
        id,
        user.id,
        word,
        cleanString(body.phonetic, 120),
        cleanString(body.meaning, 1000),
        cleanString(body.sourceSentence, 1500),
        cleanString(body.mySentence, 1500),
        cleanString(body.source, 160),
        status,
        pronunciationStatus,
        nextReviewAt,
        timestamp,
        timestamp
    ).run();

    await syncTags(c.env.DB, user.id, id, normalizeTags(body.tags));
    return respondWithWord(c, user.id, id);
});

personalWordsRoutes.patch('/:id', async (c) => {
    const user = c.get('user');
    const wordId = c.req.param('id');
    const existing = await loadWord(c.env.DB, user.id, wordId);
    if (!existing) {
        return c.json({ error: 'Word not found' }, 404);
    }

    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const updates: string[] = [];
    const params: Array<string | number | null> = [];

    const assignText = (key: string, column: string, maxLength: number, required = false) => {
        if (!(key in body)) {
            return;
        }
        const value = cleanString(body[key], maxLength);
        if (required && !value) {
            throw new Error(`${key} is required`);
        }
        updates.push(`${column} = ?`);
        params.push(value);
    };

    try {
        assignText('word', 'word', 120, true);
        assignText('phonetic', 'phonetic', 120);
        assignText('meaning', 'meaning', 1000);
        assignText('sourceSentence', 'source_sentence', 1500);
        assignText('mySentence', 'my_sentence', 1500);
        assignText('source', 'source', 160);
    } catch {
        return c.json({ error: 'Word is required' }, 400);
    }

    if ('status' in body) {
        const status = parseStatus(body.status);
        if (!status) {
            return c.json({ error: 'Invalid status' }, 400);
        }
        updates.push('status = ?');
        params.push(status);
    }

    if ('pronunciationStatus' in body) {
        const pronunciationStatus = parsePronunciationStatus(body.pronunciationStatus);
        if (!pronunciationStatus) {
            return c.json({ error: 'Invalid pronunciation status' }, 400);
        }
        updates.push('pronunciation_status = ?');
        params.push(pronunciationStatus);
    }

    if ('nextReviewAt' in body) {
        const nextReviewAt = typeof body.nextReviewAt === 'number' ? Math.max(0, Math.floor(body.nextReviewAt)) : null;
        updates.push('next_review_at = ?');
        params.push(nextReviewAt);
    }

    if (updates.length > 0) {
        updates.push('updated_at = ?');
        params.push(now(), wordId, user.id);

        await c.env.DB.prepare(`
            UPDATE personal_words
            SET ${updates.join(', ')}
            WHERE id = ? AND user_id = ?
        `).bind(...params).run();
    }

    if ('tags' in body) {
        await syncTags(c.env.DB, user.id, wordId, normalizeTags(body.tags));
    }

    return respondWithWord(c, user.id, wordId);
});

personalWordsRoutes.delete('/:id', async (c) => {
    const user = c.get('user');
    const wordId = c.req.param('id');
    const existing = await loadWord(c.env.DB, user.id, wordId);
    if (!existing) {
        return c.json({ error: 'Word not found' }, 404);
    }

    await c.env.DB.prepare(`
        DELETE FROM personal_words
        WHERE id = ? AND user_id = ?
    `).bind(wordId, user.id).run();

    return c.json({ success: true });
});

personalWordsRoutes.patch('/:id/pronunciation', async (c) => {
    const user = c.get('user');
    const wordId = c.req.param('id');
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const pronunciationStatus = parsePronunciationStatus(body.pronunciationStatus);

    if (!pronunciationStatus) {
        return c.json({ error: 'Invalid pronunciation status' }, 400);
    }

    const existing = await loadWord(c.env.DB, user.id, wordId);
    if (!existing) {
        return c.json({ error: 'Word not found' }, 404);
    }

    await c.env.DB.prepare(`
        UPDATE personal_words
        SET pronunciation_status = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
    `).bind(pronunciationStatus, now(), wordId, user.id).run();

    return respondWithWord(c, user.id, wordId);
});

personalWordsRoutes.post('/:id/reviews', async (c) => {
    const user = c.get('user');
    const wordId = c.req.param('id');
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const result = parseReviewResult(body.result);

    if (!result) {
        return c.json({ error: 'Invalid review result' }, 400);
    }

    const word = await loadWord(c.env.DB, user.id, wordId);
    if (!word) {
        return c.json({ error: 'Word not found' }, 404);
    }

    const settings = await getUserSettings(c.env.DB, user.id);
    const reviewedAt = now();
    const knownStreak = result === 'known' ? word.known_streak + 1 : 0;
    const intervalDays = result === 'forgot'
        ? settings.review_interval_forgot
        : result === 'vague'
            ? settings.review_interval_vague
            : knownStreak >= 3
                ? settings.review_interval_mastered
                : settings.review_interval_known;
    const nextReviewAt = reviewedAt + intervalDays * 24 * 60 * 60;
    const status: WordStatus = result === 'known'
        ? knownStreak >= 3 ? 'mastered' : 'familiar'
        : 'learning';

    await c.env.DB.prepare(`
        INSERT INTO review_logs (id, word_id, user_id, result, reviewed_at, next_review_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(generateId(), wordId, user.id, result, reviewedAt, nextReviewAt, reviewedAt).run();

    await c.env.DB.prepare(`
        UPDATE personal_words
        SET status = ?, known_streak = ?, next_review_at = ?, last_reviewed_at = ?,
            review_count = review_count + 1, updated_at = ?
        WHERE id = ? AND user_id = ?
    `).bind(status, knownStreak, nextReviewAt, reviewedAt, reviewedAt, wordId, user.id).run();

    return respondWithWord(c, user.id, wordId);
});
