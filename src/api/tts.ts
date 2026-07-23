import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env } from '../index';
import { verifyToken } from '../utils';

type AudioType = 'word' | 'spell' | 'definition_cn' | 'definition_en' | 'example' | 'sentence';

export const ttsRoutes = new Hono<{ Bindings: Env }>();

function escapeSsml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function normalizeType(value: string): AudioType {
    return ['word', 'spell', 'definition_cn', 'definition_en', 'example', 'sentence'].includes(value)
        ? value as AudioType
        : 'word';
}

function resolveVoice(type: AudioType, requestedVoice: string | null): string {
    if (type === 'definition_cn') {
        return 'zh-CN-XiaoxiaoNeural';
    }
    if (type === 'definition_en' || type === 'example' || type === 'sentence') {
        return requestedVoice || 'en-US-JennyNeural';
    }
    return requestedVoice || 'en-US-JennyNeural';
}

function buildSsml(type: AudioType, text: string, voiceName: string): string {
    const xmlLang = voiceName.startsWith('zh-') ? 'zh-CN' : 'en-US';
    const ssmlText = type === 'spell'
        ? text.split('').map(escapeSsml).join(', ')
        : escapeSsml(text);

    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${xmlLang}"><voice name="${voiceName}"><prosody rate="0.9">${ssmlText}</prosody></voice></speak>`;
}

async function requireAdmin(c: Context<{ Bindings: Env }>): Promise<Response | null> {
    const authHeader = c.req.header('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
        return c.json({ error: 'Unauthorized' }, 401);
    }

    const result = await verifyToken(authHeader.substring(7), c.env.JWT_SECRET);
    if (!result.valid || !result.payload || result.payload.role !== 'admin') {
        return c.json({ error: 'Admin only' }, 403);
    }

    return null;
}

async function synthesizeAudio(
    c: Context<{ Bindings: Env }>,
    type: AudioType,
    text: string,
    voiceName: string
): Promise<ArrayBuffer | Response> {
    if (!c.env.AZURE_TTS_KEY) {
        return c.json({ error: 'TTS service is not configured' }, 503);
    }

    const ttsUrl = `https://${c.env.AZURE_TTS_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`;
    const response = await fetch(ttsUrl, {
        method: 'POST',
        headers: {
            'Ocp-Apim-Subscription-Key': c.env.AZURE_TTS_KEY,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'audio-16khz-128kbitrate-mono-mp3',
            'User-Agent': 'LearnEnglish/1.0',
        },
        body: buildSsml(type, text, voiceName),
    });

    if (!response.ok) {
        const errorText = await response.text();
        console.error('Azure TTS error:', response.status, errorText.slice(0, 500));
        return c.json({ error: `TTS generation failed: ${response.status}` }, 500);
    }

    return response.arrayBuffer();
}

ttsRoutes.get('/audio/:type/:text', async (c) => {
    const type = normalizeType(c.req.param('type'));
    const text = decodeURIComponent(c.req.param('text')).trim();
    const voiceName = resolveVoice(type, c.req.query('voice') || null);

    if (!text) {
        return c.json({ error: 'Text is required' }, 400);
    }

    if (text.length > 1500) {
        return c.json({ error: 'Text is too long' }, 400);
    }

    const cacheKey = `audio/${type}/${voiceName}/${encodeURIComponent(text)}.mp3`;
    const cached = await c.env.R2.get(cacheKey);
    if (cached) {
        return new Response(cached.body, {
            headers: {
                'Content-Type': 'audio/mpeg',
                'Cache-Control': 'public, max-age=31536000',
            },
        });
    }

    try {
        const audioData = await synthesizeAudio(c, type, text, voiceName);
        if (audioData instanceof Response) {
            return audioData;
        }

        await c.env.R2.put(cacheKey, audioData, {
            httpMetadata: { contentType: 'audio/mpeg' },
        });

        return new Response(audioData, {
            headers: {
                'Content-Type': 'audio/mpeg',
                'Cache-Control': 'public, max-age=31536000',
            },
        });
    } catch (error) {
        console.error('TTS error:', error);
        return c.json({ error: 'TTS generation failed' }, 500);
    }
});

ttsRoutes.post('/preheat', async (c) => {
    const authError = await requireAdmin(c);
    if (authError) {
        return authError;
    }

    const { words } = await c.req.json<{ words?: unknown[] }>().catch(() => ({ words: [] }));
    if (!Array.isArray(words) || words.length === 0) {
        return c.json({ error: 'Words are required' }, 400);
    }

    const results: Array<{ word: string; status: string }> = [];
    const voiceName = 'en-US-JennyNeural';

    for (const item of words.slice(0, 10)) {
        const word = typeof item === 'string' ? item.trim().slice(0, 120) : '';
        if (!word) {
            continue;
        }

        const cacheKey = `audio/word/${voiceName}/${encodeURIComponent(word)}.mp3`;
        const cached = await c.env.R2.get(cacheKey);
        if (cached) {
            results.push({ word, status: 'cached' });
            continue;
        }

        try {
            const audioData = await synthesizeAudio(c, 'word', word, voiceName);
            if (audioData instanceof Response) {
                results.push({ word, status: 'error' });
                continue;
            }

            await c.env.R2.put(cacheKey, audioData, {
                httpMetadata: { contentType: 'audio/mpeg' },
            });
            results.push({ word, status: 'generated' });
        } catch {
            results.push({ word, status: 'error' });
        }
    }

    return c.json({ success: true, results });
});
