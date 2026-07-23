export interface UserSettings {
    user_id: string;
    tts_voice: string;
    review_interval_forgot: number;
    review_interval_vague: number;
    review_interval_known: number;
    review_interval_mastered: number;
    export_format: 'markdown' | 'csv' | 'json';
}

export interface UserSettingsInput {
    tts_voice?: string;
    review_interval_forgot?: number;
    review_interval_vague?: number;
    review_interval_known?: number;
    review_interval_mastered?: number;
    export_format?: 'markdown' | 'csv' | 'json';
}

const DEFAULT_SETTINGS: Omit<UserSettings, 'user_id'> = {
    tts_voice: 'en-US-JennyNeural',
    review_interval_forgot: 1,
    review_interval_vague: 3,
    review_interval_known: 7,
    review_interval_mastered: 30,
    export_format: 'markdown',
};

export async function getUserSettings(db: D1Database, userId: string): Promise<UserSettings> {
    const row = await db.prepare(`
        SELECT user_id, tts_voice, review_interval_forgot, review_interval_vague,
               review_interval_known, review_interval_mastered, export_format
        FROM user_settings
        WHERE user_id = ?
    `).bind(userId).first<Partial<UserSettings>>();

    return {
        user_id: userId,
        ...DEFAULT_SETTINGS,
        ...(row || {}),
    } as UserSettings;
}

export function normalizeSettingsInput(input: Record<string, unknown>): UserSettingsInput {
    const next: UserSettingsInput = {};

    if (typeof input.ttsVoice === 'string' && input.ttsVoice.trim()) {
        next.tts_voice = input.ttsVoice.trim().slice(0, 120);
    }

    for (const [clientKey, dbKey] of [
        ['reviewIntervalForgot', 'review_interval_forgot'],
        ['reviewIntervalVague', 'review_interval_vague'],
        ['reviewIntervalKnown', 'review_interval_known'],
        ['reviewIntervalMastered', 'review_interval_mastered'],
    ] as const) {
        const value = Number(input[clientKey]);
        if (Number.isInteger(value) && value >= 1 && value <= 365) {
            next[dbKey] = value;
        }
    }

    if (input.exportFormat === 'markdown' || input.exportFormat === 'csv' || input.exportFormat === 'json') {
        next.export_format = input.exportFormat;
    }

    return next;
}

export async function saveUserSettings(
    db: D1Database,
    userId: string,
    input: UserSettingsInput
): Promise<UserSettings> {
    const current = await getUserSettings(db, userId);
    const next: UserSettings = {
        ...current,
        ...input,
        user_id: userId,
    };
    const updatedAt = Math.floor(Date.now() / 1000);

    await db.prepare(`
        INSERT INTO user_settings (
            user_id, tts_voice, review_interval_forgot, review_interval_vague,
            review_interval_known, review_interval_mastered, export_format, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            tts_voice = excluded.tts_voice,
            review_interval_forgot = excluded.review_interval_forgot,
            review_interval_vague = excluded.review_interval_vague,
            review_interval_known = excluded.review_interval_known,
            review_interval_mastered = excluded.review_interval_mastered,
            export_format = excluded.export_format,
            updated_at = excluded.updated_at
    `).bind(
        userId,
        next.tts_voice,
        next.review_interval_forgot,
        next.review_interval_vague,
        next.review_interval_known,
        next.review_interval_mastered,
        next.export_format,
        updatedAt
    ).run();

    return next;
}

export function toClientSettings(settings: UserSettings) {
    return {
        ttsVoice: settings.tts_voice,
        reviewIntervalForgot: settings.review_interval_forgot,
        reviewIntervalVague: settings.review_interval_vague,
        reviewIntervalKnown: settings.review_interval_known,
        reviewIntervalMastered: settings.review_interval_mastered,
        exportFormat: settings.export_format,
    };
}
