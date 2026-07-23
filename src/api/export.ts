import { Hono } from 'hono';
import type { Env } from '../index';
import { relationTypeLabels, type WordRelationType } from '../shared/word-relations';

type ExportFormat = 'markdown' | 'csv' | 'json';

interface ExportWordRow {
    id: string;
    word: string;
    phonetic: string | null;
    meaning: string | null;
    source_sentence: string | null;
    my_sentence: string | null;
    source: string | null;
    status: string;
    pronunciation_status: string;
    known_streak: number;
    review_count: number;
    created_at: number;
    updated_at: number;
    tag_names: string | null;
}

interface ExportRelationRow {
    word_id: string;
    related_word: string;
    relation_type: WordRelationType;
    note: string | null;
}

interface ExportWord extends ExportWordRow {
    related_words: ExportRelationRow[];
}

export const exportRoutes = new Hono<{ Bindings: Env }>();

function parseFormat(value: string | undefined): ExportFormat {
    return value === 'csv' || value === 'json' ? value : 'markdown';
}

function csvEscape(value: unknown): string {
    const text = String(value ?? '');
    return `"${text.replace(/"/g, '""')}"`;
}

function formatDate(seconds: number): string {
    return new Date(seconds * 1000).toISOString();
}

function formatRelation(relation: ExportRelationRow): string {
    const label = relationTypeLabels[relation.relation_type];
    return `${label}: ${relation.related_word}${relation.note ? ` (${relation.note})` : ''}`;
}

function toMarkdown(words: ExportWord[]): string {
    const lines = ['# LearnEnglish personal words', ''];
    for (const word of words) {
        lines.push(`## ${word.word}`);
        if (word.phonetic) lines.push(`- Phonetic: ${word.phonetic}`);
        if (word.meaning) lines.push(`- Meaning: ${word.meaning}`);
        if (word.source_sentence) lines.push(`- Source sentence: ${word.source_sentence}`);
        if (word.my_sentence) lines.push(`- My sentence: ${word.my_sentence}`);
        if (word.source) lines.push(`- Source: ${word.source}`);
        if (word.tag_names) lines.push(`- Tags: ${word.tag_names}`);
        if (word.related_words.length > 0) lines.push(`- Related words: ${word.related_words.map(formatRelation).join('; ')}`);
        lines.push(`- Status: ${word.status}`);
        lines.push(`- Pronunciation: ${word.pronunciation_status}`);
        lines.push(`- Reviews: ${word.review_count}`);
        lines.push('');
    }
    return lines.join('\n');
}

function toCsv(words: ExportWord[]): string {
    const header = [
        'word',
        'phonetic',
        'meaning',
        'source_sentence',
        'my_sentence',
        'source',
        'tags',
        'related_words',
        'status',
        'pronunciation_status',
        'known_streak',
        'review_count',
        'created_at',
        'updated_at',
    ];
    const rows = words.map(word => [
        word.word,
        word.phonetic,
        word.meaning,
        word.source_sentence,
        word.my_sentence,
        word.source,
        word.tag_names,
        word.related_words.map(formatRelation).join('; '),
        word.status,
        word.pronunciation_status,
        word.known_streak,
        word.review_count,
        formatDate(word.created_at),
        formatDate(word.updated_at),
    ].map(csvEscape).join(','));

    return [header.join(','), ...rows].join('\n');
}

exportRoutes.get('/', async (c) => {
    const user = c.get('user');
    const format = parseFormat(c.req.query('format'));
    const rows = await c.env.DB.prepare(`
        SELECT
            pw.id, pw.word, pw.phonetic, pw.meaning, pw.source_sentence, pw.my_sentence,
            pw.source, pw.status, pw.pronunciation_status, pw.known_streak,
            pw.review_count, pw.created_at, pw.updated_at,
            GROUP_CONCAT(t.name, ', ') AS tag_names
        FROM personal_words pw
        LEFT JOIN word_tags wt ON wt.word_id = pw.id
        LEFT JOIN tags t ON t.id = wt.tag_id
        WHERE pw.user_id = ?
        GROUP BY pw.id
        ORDER BY pw.created_at DESC
    `).bind(user.id).all<ExportWordRow>();

    const relationRows = await c.env.DB.prepare(`
        SELECT
            wr.word_id_a AS word_id,
            b.word AS related_word,
            wr.relation_type,
            wr.note
        FROM word_relations wr
        JOIN personal_words b ON b.id = wr.word_id_b AND b.user_id = wr.user_id
        WHERE wr.user_id = ?
        UNION ALL
        SELECT
            wr.word_id_b AS word_id,
            a.word AS related_word,
            wr.relation_type,
            wr.note
        FROM word_relations wr
        JOIN personal_words a ON a.id = wr.word_id_a AND a.user_id = wr.user_id
        WHERE wr.user_id = ?
        ORDER BY related_word ASC
    `).bind(user.id, user.id).all<ExportRelationRow>();

    const relationsByWord = new Map<string, ExportRelationRow[]>();
    for (const relation of relationRows.results || []) {
        const list = relationsByWord.get(relation.word_id) || [];
        list.push(relation);
        relationsByWord.set(relation.word_id, list);
    }

    const words: ExportWord[] = (rows.results || []).map(word => ({
        ...word,
        related_words: relationsByWord.get(word.id) || [],
    }));
    const filename = `learnenglish-words.${format === 'markdown' ? 'md' : format}`;
    const contentType = format === 'json'
        ? 'application/json; charset=utf-8'
        : format === 'csv'
            ? 'text/csv; charset=utf-8'
            : 'text/markdown; charset=utf-8';
    const body = format === 'json'
        ? JSON.stringify({ words }, null, 2)
        : format === 'csv'
            ? toCsv(words)
            : toMarkdown(words);

    return new Response(body, {
        headers: {
            'Content-Type': contentType,
            'Content-Disposition': `attachment; filename="${filename}"`,
        },
    });
});
