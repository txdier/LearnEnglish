import { Hono } from 'hono';
import type { Env } from '../index';
import { generateId } from '../utils';

export const tagsRoutes = new Hono<{ Bindings: Env }>();

function cleanName(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    const name = value.trim().slice(0, 40);
    return name || null;
}

tagsRoutes.get('/', async (c) => {
    const user = c.get('user');
    const rows = await c.env.DB.prepare(`
        SELECT t.id, t.name, COUNT(wt.word_id) AS word_count
        FROM tags t
        LEFT JOIN word_tags wt ON wt.tag_id = t.id
        WHERE t.user_id = ?
        GROUP BY t.id, t.name
        ORDER BY LOWER(t.name) ASC
    `).bind(user.id).all<{ id: string; name: string; word_count: number }>();

    return c.json({
        tags: (rows.results || []).map(row => ({
            id: row.id,
            name: row.name,
            wordCount: row.word_count || 0,
        })),
    });
});

tagsRoutes.post('/', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const name = cleanName(body.name);

    if (!name) {
        return c.json({ error: 'Tag name is required' }, 400);
    }

    const existing = await c.env.DB.prepare(`
        SELECT id, name
        FROM tags
        WHERE user_id = ? AND name = ?
    `).bind(user.id, name).first<{ id: string; name: string }>();

    if (existing) {
        return c.json({ tag: { ...existing, wordCount: 0 } });
    }

    const id = generateId();
    await c.env.DB.prepare(`
        INSERT INTO tags (id, user_id, name)
        VALUES (?, ?, ?)
    `).bind(id, user.id, name).run();

    return c.json({ tag: { id, name, wordCount: 0 } }, 201);
});

tagsRoutes.patch('/:id', async (c) => {
    const user = c.get('user');
    const tagId = c.req.param('id');
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const name = cleanName(body.name);

    if (!name) {
        return c.json({ error: 'Tag name is required' }, 400);
    }

    const result = await c.env.DB.prepare(`
        UPDATE tags
        SET name = ?
        WHERE id = ? AND user_id = ?
    `).bind(name, tagId, user.id).run();

    if (!result.meta.changes) {
        return c.json({ error: 'Tag not found' }, 404);
    }

    return c.json({ tag: { id: tagId, name } });
});

tagsRoutes.delete('/:id', async (c) => {
    const user = c.get('user');
    const tagId = c.req.param('id');

    const result = await c.env.DB.prepare(`
        DELETE FROM tags
        WHERE id = ? AND user_id = ?
    `).bind(tagId, user.id).run();

    if (!result.meta.changes) {
        return c.json({ error: 'Tag not found' }, 404);
    }

    return c.json({ success: true });
});
