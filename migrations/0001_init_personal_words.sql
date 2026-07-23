-- LearnEnglish D1 migration 0001
-- New personal context vocabulary model.

-- Drop legacy test-business tables. Keep users so existing accounts survive.
DROP TABLE IF EXISTS learning_details;
DROP TABLE IF EXISTS learning_sessions;
DROP TABLE IF EXISTS user_words;
DROP TABLE IF EXISTS words;
DROP TABLE IF EXISTS vocabularies;

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'user' CHECK(role IN ('user', 'admin')),
    avatar_url TEXT,
    email_verified INTEGER DEFAULT 0,
    email_verify_token TEXT,
    email_verify_expires INTEGER,
    password_reset_token TEXT,
    password_reset_expires INTEGER,
    login_attempts INTEGER DEFAULT 0,
    locked_until INTEGER,
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    updated_at INTEGER DEFAULT (strftime('%s', 'now')),
    last_login_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

CREATE TABLE IF NOT EXISTS personal_words (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    word TEXT NOT NULL,
    phonetic TEXT,
    meaning TEXT,
    source_sentence TEXT,
    my_sentence TEXT,
    source TEXT,
    status TEXT DEFAULT 'new' CHECK(status IN ('new', 'learning', 'familiar', 'mastered')),
    pronunciation_status TEXT DEFAULT 'unread' CHECK(pronunciation_status IN ('unread', 'not_fluent', 'fluent')),
    known_streak INTEGER DEFAULT 0,
    next_review_at INTEGER,
    last_reviewed_at INTEGER,
    review_count INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    updated_at INTEGER DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_personal_words_user ON personal_words(user_id);
CREATE INDEX IF NOT EXISTS idx_personal_words_word ON personal_words(user_id, word);
CREATE INDEX IF NOT EXISTS idx_personal_words_status ON personal_words(user_id, status);
CREATE INDEX IF NOT EXISTS idx_personal_words_next_review ON personal_words(user_id, next_review_at);
CREATE INDEX IF NOT EXISTS idx_personal_words_created ON personal_words(user_id, created_at);

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE(user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_tags_user ON tags(user_id);

CREATE TABLE IF NOT EXISTS word_tags (
    word_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    PRIMARY KEY (word_id, tag_id),
    FOREIGN KEY (word_id) REFERENCES personal_words(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_word_tags_tag ON word_tags(tag_id);

CREATE TABLE IF NOT EXISTS review_logs (
    id TEXT PRIMARY KEY,
    word_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    result TEXT NOT NULL CHECK(result IN ('forgot', 'vague', 'known')),
    reviewed_at INTEGER DEFAULT (strftime('%s', 'now')),
    next_review_at INTEGER,
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY (word_id) REFERENCES personal_words(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_review_logs_word ON review_logs(word_id, reviewed_at);
CREATE INDEX IF NOT EXISTS idx_review_logs_user ON review_logs(user_id, reviewed_at);

CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT PRIMARY KEY,
    tts_voice TEXT DEFAULT 'en-US-JennyNeural',
    review_interval_forgot INTEGER DEFAULT 1,
    review_interval_vague INTEGER DEFAULT 3,
    review_interval_known INTEGER DEFAULT 7,
    review_interval_mastered INTEGER DEFAULT 30,
    export_format TEXT DEFAULT 'markdown' CHECK(export_format IN ('markdown', 'csv', 'json')),
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    updated_at INTEGER DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
