import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { authRoutes } from './api/auth';
import { ttsRoutes } from './api/tts';
import { personalWordsRoutes } from './api/personal-words';
import { tagsRoutes } from './api/tags';
import { settingsRoutes } from './api/settings';
import { exportRoutes } from './api/export';
import { authMiddleware } from './middleware/auth';

export interface Env {
    ASSETS: Fetcher;
    DB: D1Database;
    R2: R2Bucket;
    JWT_SECRET: string;
    RESEND_API_KEY: string;
    EMAIL_FROM: string;
    AZURE_TTS_KEY: string;
    AZURE_TTS_REGION: string;
    TURNSTILE_SECRET_KEY: string;
    ADMIN_EMAIL: string;
    ADMIN_PASSWORD_HASH: string;
    APP_URL: string;
    GEMINI_API_KEY: string;
}

const app = new Hono<{ Bindings: Env }>();

app.use('*', cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
}));

const api = new Hono<{ Bindings: Env }>();

api.get('/health', (c) => c.json({ ok: true }));
api.route('/auth', authRoutes);
api.route('/tts', ttsRoutes);

for (const path of [
    '/personal-words',
    '/personal-words/*',
    '/tags',
    '/tags/*',
    '/settings',
    '/settings/*',
    '/export',
    '/export/*',
] as const) {
    api.use(path, authMiddleware);
}

api.route('/personal-words', personalWordsRoutes);
api.route('/tags', tagsRoutes);
api.route('/settings', settingsRoutes);
api.route('/export', exportRoutes);

app.route('/api', api);

app.notFound((c) => {
    const path = new URL(c.req.url).pathname;
    if (path.startsWith('/api/')) {
        return c.json({ error: 'Not found' }, 404);
    }
    return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
