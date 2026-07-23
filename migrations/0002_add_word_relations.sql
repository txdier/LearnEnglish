-- LearnEnglish D1 migration 0002
-- Manual, user-confirmed relationships between personal words.

CREATE TABLE IF NOT EXISTS word_relations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    word_id_a TEXT NOT NULL,
    word_id_b TEXT NOT NULL,
    relation_type TEXT NOT NULL CHECK(relation_type IN ('family', 'derivative', 'synonym', 'antonym', 'confusable', 'other')),
    note TEXT,
    created_at INTEGER DEFAULT (strftime('%s', 'now')),
    updated_at INTEGER DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (word_id_a) REFERENCES personal_words(id) ON DELETE CASCADE,
    FOREIGN KEY (word_id_b) REFERENCES personal_words(id) ON DELETE CASCADE,
    CHECK(word_id_a <> word_id_b),
    CHECK(word_id_a < word_id_b),
    UNIQUE(user_id, word_id_a, word_id_b)
);

CREATE INDEX IF NOT EXISTS idx_word_relations_user_a ON word_relations(user_id, word_id_a);
CREATE INDEX IF NOT EXISTS idx_word_relations_user_b ON word_relations(user_id, word_id_b);
