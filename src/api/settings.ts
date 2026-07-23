import { Hono } from 'hono';
import type { Env } from '../index';
import {
    getUserSettings,
    normalizeSettingsInput,
    saveUserSettings,
    toClientSettings,
} from '../services/user-settings';

export const settingsRoutes = new Hono<{ Bindings: Env }>();

settingsRoutes.get('/', async (c) => {
    const user = c.get('user');
    const settings = await getUserSettings(c.env.DB, user.id);
    return c.json({ settings: toClientSettings(settings) });
});

settingsRoutes.patch('/', async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const input = normalizeSettingsInput(body);
    const settings = await saveUserSettings(c.env.DB, user.id, input);
    return c.json({ settings: toClientSettings(settings) });
});
