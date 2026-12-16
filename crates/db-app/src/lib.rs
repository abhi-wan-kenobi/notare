#![forbid(unsafe_code)]

mod calendar_ops;
mod calendar_types;
mod event_ops;
mod event_types;
mod id_backfill;
mod legacy_import;
mod session_ops;
mod session_types;
mod sync_tables;
mod template_ops;
mod template_types;
mod voice_profile_ops;

pub use calendar_ops::*;
pub use calendar_types::*;
pub use event_ops::*;
pub use event_types::*;
pub use id_backfill::{
    backfill_deterministic_ids, human_id_for_email, normalize_email, organization_id_for_name,
    participant_id,
};

pub use legacy_import::*;
pub use session_ops::*;
pub use session_types::*;
pub use sync_tables::*;
pub use template_ops::*;
pub use template_types::*;
pub use voice_profile_ops::*;

pub const APP_MIGRATION_STEPS: &[hypr_db_migrate::MigrationStep] = &[
    hypr_db_migrate::MigrationStep {
        id: "20260413020000_templates",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260413020000_templates.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260414120000_calendars_events",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260414120000_calendars_events.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260524000000_default_templates",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260524000000_default_templates.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260624000000_repair_templates",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260624000000_repair_templates.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260710223922_canonical_data_model",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260710223922_canonical_data_model.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260710231809_import_target_audit",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260710231809_import_target_audit.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260711000000_calendar_event_tombstones",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260711000000_calendar_event_tombstones.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260712170000_template_icons",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260712170000_template_icons.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260713164500_repair_empty_session_titles",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260713164500_repair_empty_session_titles.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260716120000_dictation_history",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260716120000_dictation_history.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260720151807_voice_profiles",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260720151807_voice_profiles.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260723120000_embedding_chunks",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260723120000_embedding_chunks.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260723130000_action_items_v2",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260723130000_action_items_v2.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20260731000000_dictation_history_snippets",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20260731000000_dictation_history_snippets.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20261102000000_recipes",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20261102000000_recipes.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20261102010000_session_briefs",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20261102010000_session_briefs.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20261103000000_sync_peer_cursors",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20261103000000_sync_peer_cursors.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20261105010000_session_decisions",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20261105010000_session_decisions.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20261105090000_series_backfill",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20261105090000_series_backfill.sql"),
    },
    hypr_db_migrate::MigrationStep {
        id: "20261117000000_scoped_series",
        scope: hypr_db_migrate::MigrationScope::Plain,
        sql: include_str!("../migrations/20261117000000_scoped_series.sql"),
    },
];

pub fn schema() -> hypr_db_migrate::DbSchema {
    hypr_db_migrate::DbSchema {
        steps: APP_MIGRATION_STEPS,
        validate_crr_table: crr_alter_guard_required,
    }
}

#[derive(Debug)]
pub enum AppSchemaError {
    Migrate(hypr_db_migrate::MigrateError),
    Sqlx(sqlx::Error),
}

impl std::fmt::Display for AppSchemaError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Migrate(error) => write!(f, "{error}"),
            Self::Sqlx(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for AppSchemaError {}

impl From<hypr_db_migrate::MigrateError> for AppSchemaError {
    fn from(error: hypr_db_migrate::MigrateError) -> Self {
        Self::Migrate(error)
    }
}

impl From<sqlx::Error> for AppSchemaError {
    fn from(error: sqlx::Error) -> Self {
        Self::Sqlx(error)
    }
}

pub async fn prepare_schema(db: &hypr_db_core::Db) -> Result<(), AppSchemaError> {
    let templates_missing_before_migration = !templates_table_exists(db.pool()).await?;
    hypr_db_migrate::migrate(db, schema()).await?;
    repair_missing_core_tables(db.pool(), templates_missing_before_migration).await?;
    id_backfill::backfill_deterministic_ids(db.pool()).await?;
    Ok(())
}

async fn templates_table_exists(pool: &sqlx::SqlitePool) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT EXISTS(
            SELECT 1
            FROM sqlite_master
            WHERE type = 'table' AND name = 'templates'
        )",
    )
    .fetch_one(pool)
    .await
}

async fn repair_missing_core_tables(
    pool: &sqlx::SqlitePool,
    templates_missing_before_migration: bool,
) -> Result<(), sqlx::Error> {
    if !templates_table_exists(pool).await? {
        sqlx::query(include_str!("../migrations/20260413020000_templates.sql"))
            .execute(pool)
            .await?;
    }

    let has_icon_json = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('templates') WHERE name = 'icon_json')",
    )
    .fetch_one(pool)
    .await?;
    if !has_icon_json {
        sqlx::query(include_str!(
            "../migrations/20260712170000_template_icons.sql"
        ))
        .execute(pool)
        .await?;
    }

    if templates_missing_before_migration {
        sqlx::query(include_str!(
            "../migrations/20260524000000_default_templates.sql"
        ))
        .execute(pool)
        .await?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use hypr_db_core::Db;
    use sqlx::Row;

    async fn test_db() -> Db {
        let db = Db::open(hypr_db_core::DbOpenOptions {
            storage: hypr_db_core::DbStorage::Memory,
            journal_mode_wal: true,
            foreign_keys: true,
            max_connections: Some(1),
        })
        .await
        .unwrap();
        prepare_schema(&db).await.unwrap();
        db
    }

    async fn test_db_without_default_templates() -> Db {
        let db = Db::open(hypr_db_core::DbOpenOptions {
            storage: hypr_db_core::DbStorage::Memory,
            journal_mode_wal: true,
            foreign_keys: true,
            max_connections: Some(1),
        })
        .await
        .unwrap();
        hypr_db_migrate::migrate(
            &db,
            hypr_db_migrate::DbSchema {
                steps: &APP_MIGRATION_STEPS[..2],
                validate_crr_table: crr_alter_guard_required,
            },
        )
        .await
        .unwrap();
        sqlx::query(include_str!(
            "../migrations/20260712170000_template_icons.sql"
        ))
        .execute(db.pool())
        .await
        .unwrap();
        db
    }

    #[tokio::test]
    async fn schema_declares_legacy_migrations() {
        let db = test_db().await;

        let tables: Vec<String> = sqlx::query_scalar(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .fetch_all(db.pool())
        .await
        .unwrap();

        assert!(tables.contains(&"_sqlx_migrations".to_string()));
        assert!(tables.contains(&"templates".to_string()));
        assert!(tables.contains(&"sessions".to_string()));
        assert!(tables.contains(&"migration_import_runs".to_string()));
    }

    #[tokio::test]
    async fn migrations_apply_cleanly() {
        let db = test_db().await;

        let tables: Vec<String> = sqlx::query_as::<_, (String,)>(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .fetch_all(db.pool())
        .await
        .unwrap()
        .into_iter()
        .map(|r| r.0)
        .collect();

        assert_eq!(
            tables,
            vec![
                "_sqlx_migrations",
                "action_items",
                "app_settings",
                "calendars",
                "chat_groups",
                "chat_messages",
                "daily_notes",
                "dictation_history",
                // dictation_history_fts + its fts5 shadow tables.
                "dictation_history_fts",
                "dictation_history_fts_config",
                "dictation_history_fts_content",
                "dictation_history_fts_data",
                "dictation_history_fts_docsize",
                "dictation_history_fts_idx",
                "embedding_chunks",
                "embedding_vector_map",
                // embedding_vectors + its vec0 shadow tables.
                "embedding_vectors",
                "embedding_vectors_chunks",
                "embedding_vectors_info",
                "embedding_vectors_rowids",
                "embedding_vectors_vector_chunks00",
                "entity_mentions",
                "events",
                "humans",
                "migration_import_items",
                "migration_import_runs",
                "migration_import_targets",
                "organizations",
                "recipes",
                "session_attachments",
                "session_briefs",
                "session_decisions",
                "session_documents",
                "session_participants",
                "session_tags",
                "sessions",
                "storage_migration_state",
                "sync_peer_cursors",
                "tags",
                "templates",
                "transcripts",
                "voice_profiles",
            ]
        );
    }

    #[tokio::test]
    async fn dictation_history_snippets_migration_backfills_and_indexes() {
        // Migrate up to (excluding) the snippets step, seed a legacy 0.5.0 row,
        // then apply the snippets migration and assert the row survives with the
        // new defaults and becomes full-text searchable.
        let snippets_index = APP_MIGRATION_STEPS
            .iter()
            .position(|step| step.id == "20260731000000_dictation_history_snippets")
            .unwrap();

        let db = Db::connect_memory_plain().await.unwrap();
        hypr_db_migrate::migrate(
            &db,
            hypr_db_migrate::DbSchema {
                steps: &APP_MIGRATION_STEPS[..snippets_index],
                validate_crr_table: crr_alter_guard_required,
            },
        )
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO dictation_history (id, text, mode, cleaned, created_at)
             VALUES ('legacy', 'quarterly revenue report', 'batch', 1,
                     '2026-07-01T00:00:00.000Z')",
        )
        .execute(db.pool())
        .await
        .unwrap();

        hypr_db_migrate::migrate(&db, schema()).await.unwrap();

        // Legacy row survived with the new column defaults, nothing lost.
        let row = sqlx::query(
            "SELECT text, raw_text, source, pinned, status FROM dictation_history WHERE id = 'legacy'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert_eq!(row.get::<String, _>("text"), "quarterly revenue report");
        assert!(row.get::<Option<String>, _>("raw_text").is_none());
        assert_eq!(row.get::<String, _>("source"), "dictation");
        assert_eq!(row.get::<i64, _>("pinned"), 0);
        assert_eq!(row.get::<String, _>("status"), "delivered");

        // Backfilled into FTS; searchable over the cleaned text.
        let hit: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM dictation_history h
             JOIN dictation_history_fts f ON f.id = h.id
             WHERE dictation_history_fts MATCH 'revenue'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert_eq!(hit, 1);

        // Insert trigger indexes raw_text too; delete trigger prunes the index.
        sqlx::query(
            "INSERT INTO dictation_history
               (id, text, raw_text, mode, cleaned, source, status, created_at)
             VALUES ('new', 'cleaned up', 'umm the raw mumble', 'type', 1,
                     'dictation', 'delivered', '2026-07-31T00:00:00.000Z')",
        )
        .execute(db.pool())
        .await
        .unwrap();
        let raw_hit: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM dictation_history h
             JOIN dictation_history_fts f ON f.id = h.id
             WHERE dictation_history_fts MATCH 'mumble'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert_eq!(raw_hit, 1);

        // Update trigger re-indexes in place (the Snippets inline-edit path
        // updates `text` and relies on this instead of a second FTS write).
        sqlx::query("UPDATE dictation_history SET text = 'polished result' WHERE id = 'new'")
            .execute(db.pool())
            .await
            .unwrap();
        let updated_hit: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM dictation_history_fts WHERE dictation_history_fts MATCH 'polished'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert_eq!(updated_hit, 1);
        let stale_hit: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM dictation_history_fts WHERE dictation_history_fts MATCH 'cleaned'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert_eq!(stale_hit, 0); // the pre-update text is fully de-indexed

        sqlx::query("DELETE FROM dictation_history WHERE id = 'new'")
            .execute(db.pool())
            .await
            .unwrap();
        let after_delete: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM dictation_history_fts WHERE dictation_history_fts MATCH 'mumble'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert_eq!(after_delete, 0);

        // The FTS join is keyed on the TEXT id, so it must survive VACUUM
        // renumbering the base table's implicit rowids (id TEXT PRIMARY KEY
        // means dictation_history has no stable rowid alias).
        sqlx::query("VACUUM").execute(db.pool()).await.unwrap();
        let after_vacuum: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM dictation_history h
             JOIN dictation_history_fts f ON f.id = h.id
             WHERE dictation_history_fts MATCH 'revenue'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert_eq!(after_vacuum, 1);
    }

    #[tokio::test]
    async fn migration_repairs_empty_titles_from_summary_headings() {
        // Migrate up to (excluding) the title-repair step, so the broken rows
        // inserted below exist before the repair runs.
        let repair_index = APP_MIGRATION_STEPS
            .iter()
            .position(|step| step.id == "20260713164500_repair_empty_session_titles")
            .unwrap();

        let db = Db::connect_memory_plain().await.unwrap();
        hypr_db_migrate::migrate(
            &db,
            hypr_db_migrate::DbSchema {
                steps: &APP_MIGRATION_STEPS[..repair_index],
                validate_crr_table: crr_alter_guard_required,
            },
        )
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO sessions (id, title)
             VALUES ('json', ''), ('markdown', '   '), ('generic', ''), ('existing', 'Keep Me')",
        )
        .execute(db.pool())
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO session_documents
             (id, session_id, kind, body_format, body, sort_order)
             VALUES
             ('json-summary', 'json', 'summary', 'prosemirror_json',
              '{\"type\":\"doc\",\"content\":[{\"type\":\"heading\",\"attrs\":{\"level\":1},\"content\":[{\"type\":\"text\",\"text\":\"Transcript Test \"},{\"type\":\"text\",\"text\":\"Utterances\"}]}]}', 0),
             ('markdown-summary', 'markdown', 'summary', 'markdown',
              char(10) || '# Markdown Title' || char(10) || char(10) || 'Details', 0),
             ('generic-summary', 'generic', 'summary', 'markdown', '# Summary' || char(10) || 'Details', 0),
             ('existing-summary', 'existing', 'summary', 'markdown', '# Replacement' || char(10) || 'Details', 0)",
        )
        .execute(db.pool())
        .await
        .unwrap();

        hypr_db_migrate::migrate(&db, schema()).await.unwrap();

        let titles =
            sqlx::query_as::<_, (String, String)>("SELECT id, title FROM sessions ORDER BY id")
                .fetch_all(db.pool())
                .await
                .unwrap()
                .into_iter()
                .collect::<std::collections::HashMap<_, _>>();

        assert_eq!(titles["json"], "Transcript Test Utterances");
        assert_eq!(titles["markdown"], "Markdown Title");
        assert_eq!(titles["generic"], "");
        assert_eq!(titles["existing"], "Keep Me");
    }

    #[tokio::test]
    async fn repair_migration_recreates_missing_templates_table() {
        let db = Db::connect_memory_plain().await.unwrap();
        hypr_db_migrate::migrate(
            &db,
            hypr_db_migrate::DbSchema {
                steps: &APP_MIGRATION_STEPS[..3],
                validate_crr_table: crr_alter_guard_required,
            },
        )
        .await
        .unwrap();

        sqlx::query("DROP TABLE templates")
            .execute(db.pool())
            .await
            .unwrap();

        hypr_db_migrate::migrate(&db, schema()).await.unwrap();

        let row_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM templates")
            .fetch_one(db.pool())
            .await
            .unwrap();
        assert_eq!(row_count, 0);
    }

    #[tokio::test]
    async fn prepare_schema_recreates_templates_after_repair_migration_was_already_applied() {
        let db = test_db().await;

        sqlx::query("DROP TABLE templates")
            .execute(db.pool())
            .await
            .unwrap();

        prepare_schema(&db).await.unwrap();

        let row_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM templates")
            .fetch_one(db.pool())
            .await
            .unwrap();
        assert!(row_count > 0);

        let icon_json: String =
            sqlx::query_scalar("SELECT icon_json FROM templates ORDER BY id LIMIT 1")
                .fetch_one(db.pool())
                .await
                .unwrap();
        assert_eq!(
            icon_json,
            r##"{"type":"icon","value":"notebook-tabs","color":"#9ca3af"}"##
        );
    }

    #[tokio::test]
    async fn prepare_schema_seeds_templates_when_repair_migration_creates_missing_table() {
        let db = Db::connect_memory_plain().await.unwrap();
        hypr_db_migrate::migrate(
            &db,
            hypr_db_migrate::DbSchema {
                steps: &APP_MIGRATION_STEPS[..3],
                validate_crr_table: crr_alter_guard_required,
            },
        )
        .await
        .unwrap();

        sqlx::query("DROP TABLE templates")
            .execute(db.pool())
            .await
            .unwrap();

        prepare_schema(&db).await.unwrap();

        let row_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM templates")
            .fetch_one(db.pool())
            .await
            .unwrap();
        assert!(row_count > 0);
    }

    #[test]
    fn sync_table_registry_enables_only_the_proven_tables() {
        let registry: std::collections::BTreeSet<&str> =
            SYNC_TABLE_REGISTRY.iter().copied().collect();
        assert_eq!(registry.len(), 17);

        let enabled: std::collections::BTreeSet<&str> = SYNCED_TABLES.iter().copied().collect();
        assert_eq!(
            enabled,
            std::collections::BTreeSet::from([
                "sessions",
                "session_documents",
                "transcripts",
                "action_items",
                "tags",
                "session_tags",
            ])
        );

        assert!(!registry.contains("migration_import_runs"));
        assert!(
            !registry.contains("voice_profiles"),
            "biometric data is device-local"
        );
        for table in SYNCED_TABLES {
            assert!(crr_alter_guard_required(table), "{table} is synced");
        }

        // §25/§26: proven unsafe (concurrent creation duplicates the
        // entity), not merely unproven. Pinned so a later batch cannot
        // enable them because "a proof example exists".
        assert_eq!(
            NO_GO_TABLES,
            ["humans", "session_participants", "calendars", "events"]
        );
        for table in NO_GO_TABLES {
            assert!(!crr_alter_guard_required(table), "{table} is NO-GO");
        }

        // Enabled, eligible-pending-proof and NO-GO are pairwise disjoint,
        // and every one of them is a registered table.
        let eligible: std::collections::BTreeSet<&str> =
            ELIGIBLE_PENDING_PROOF.iter().copied().collect();
        let no_go: std::collections::BTreeSet<&str> = NO_GO_TABLES.iter().copied().collect();
        assert!(enabled.is_disjoint(&eligible), "enabled before its proof");
        assert!(enabled.is_disjoint(&no_go), "a NO-GO table was enabled");
        assert!(
            eligible.is_disjoint(&no_go),
            "a NO-GO table was marked eligible"
        );
        for table in enabled.iter().chain(&eligible).chain(&no_go) {
            assert!(
                registry.contains(table),
                "{table} is not a registered table"
            );
        }
        assert!(!registry.contains("sync_peer_cursors"));
    }

    #[tokio::test]
    async fn registered_tables_match_crr_schema_requirements() {
        let db = test_db().await;

        for table in SYNC_TABLE_REGISTRY {
            let rows = sqlx::query(
                "SELECT name, type, \"notnull\", dflt_value, pk
                 FROM pragma_table_info(?)
                 ORDER BY cid",
            )
            .bind(table)
            .fetch_all(db.pool())
            .await
            .unwrap();

            let pk_columns: Vec<_> = rows
                .iter()
                .filter(|row| row.get::<i64, _>("pk") > 0)
                .collect();
            assert_eq!(pk_columns.len(), 1, "{table} must have one primary key");

            let pk = pk_columns[0];
            assert_eq!(pk.get::<String, _>("name"), "id", "{table}");
            assert_eq!(
                pk.get::<String, _>("type").to_uppercase(),
                "TEXT",
                "{table}"
            );
            assert_eq!(pk.get::<i64, _>("notnull"), 1, "{table}");

            for row in rows
                .iter()
                .filter(|row| row.get::<i64, _>("pk") == 0 && row.get::<i64, _>("notnull") == 1)
            {
                assert!(
                    row.get::<Option<String>, _>("dflt_value").is_some(),
                    "{table}.{} must define a DEFAULT value: crsql_as_crr rejects NOT NULL columns without one",
                    row.get::<String, _>("name")
                );
            }
        }
    }

    #[tokio::test]
    async fn calendar_roundtrip() {
        let db = test_db().await;

        upsert_calendar(
            db.pool(),
            UpsertCalendar {
                id: "cal1",
                tracking_id_calendar: "tracking-cal-1",
                name: "Work",
                enabled: true,
                provider: "google",
                source: "team",
                color: "#123456",
                connection_id: "conn-1",
            },
        )
        .await
        .unwrap();

        let row = get_calendar(db.pool(), "cal1").await.unwrap().unwrap();
        assert_eq!(row.name, "Work");
        assert!(row.enabled);

        let rows = list_calendars(db.pool()).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "cal1");
    }

    #[tokio::test]
    async fn event_roundtrip() {
        let db = test_db().await;

        upsert_event(
            db.pool(),
            UpsertEvent {
                id: "evt1",
                tracking_id_event: "tracking-evt-1",
                calendar_id: "cal1",
                title: "Standup",
                started_at: "2026-04-15T09:00:00Z",
                ended_at: "2026-04-15T09:30:00Z",
                location: "",
                meeting_link: "https://meet.example/1",
                description: "Daily sync",
                note: "",
                recurrence_series_id: "series-1",
                has_recurrence_rules: true,
                is_all_day: false,
                provider: "google",
                participants_json: Some("[{\"email\":\"a@example.com\"}]"),
            },
        )
        .await
        .unwrap();

        let row = get_event(db.pool(), "evt1").await.unwrap().unwrap();
        assert_eq!(row.title, "Standup");
        assert_eq!(row.calendar_id, "cal1");

        let rows = list_events(db.pool()).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "evt1");
    }

    #[tokio::test]
    async fn template_roundtrip() {
        let db = test_db().await;

        upsert_template(
            db.pool(),
            UpsertTemplate {
                id: "template-1",
                title: "Standup",
                description: "Daily sync",
                pinned: true,
                pin_order: Some(2),
                category: Some("meetings"),
                targets_json: Some("[\"engineering\"]"),
                sections_json: "[{\"title\":\"Notes\",\"description\":\"...\"}]",
            },
        )
        .await
        .unwrap();

        let row = get_template(db.pool(), "template-1")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(row.title, "Standup");
        assert_eq!(row.targets_json.as_deref(), Some("[\"engineering\"]"));
        assert_eq!(
            row.sections_json,
            "[{\"title\":\"Notes\",\"description\":\"...\"}]"
        );
    }

    #[tokio::test]
    async fn migrations_seed_default_templates_without_overwriting_existing_rows() {
        let db = Db::connect_memory_plain().await.unwrap();
        hypr_db_migrate::migrate(
            &db,
            hypr_db_migrate::DbSchema {
                steps: &APP_MIGRATION_STEPS[..1],
                validate_crr_table: crr_alter_guard_required,
            },
        )
        .await
        .unwrap();

        upsert_template(
            db.pool(),
            UpsertTemplate {
                id: "default-daily-standup",
                title: "Custom Standup",
                description: "Keep user edit",
                pinned: true,
                pin_order: Some(1),
                category: Some("Custom"),
                targets_json: Some("[\"Team\"]"),
                sections_json: "[{\"title\":\"Custom\",\"description\":\"Keep\"}]",
            },
        )
        .await
        .unwrap();

        hypr_db_migrate::migrate(&db, schema()).await.unwrap();

        let rows = list_templates(db.pool()).await.unwrap();
        assert_eq!(rows.len(), 17);
        assert_eq!(
            rows.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
            vec![
                "default-board-meeting",
                "default-brainstorming-session",
                "default-client-kickoff",
                "default-customer-discovery",
                "default-daily-standup",
                "default-executive-briefing",
                "default-incident-postmortem",
                "default-investor-pitch",
                "default-lecture-notes",
                "default-one-on-one-meeting",
                "default-performance-review",
                "default-product-roadmap-review",
                "default-project-kickoff",
                "default-sales-discovery-call",
                "default-sprint-planning",
                "default-sprint-retrospective",
                "default-technical-design-review",
            ]
        );

        let custom_row = get_template(db.pool(), "default-daily-standup")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(custom_row.title, "Custom Standup");
        assert_eq!(custom_row.description, "Keep user edit");

        let seeded_row = get_template(db.pool(), "default-sales-discovery-call")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(seeded_row.title, "Sales Discovery Call");
        assert_eq!(
            seeded_row.targets_json.as_deref(),
            Some("[\"Account Executive\",\"Sales Rep\",\"BDR\"]")
        );
    }

    #[tokio::test]
    async fn list_templates_returns_all_ordered_by_id() {
        let db = test_db_without_default_templates().await;

        upsert_template(
            db.pool(),
            UpsertTemplate {
                id: "template-2",
                title: "Two",
                description: "",
                pinned: false,
                pin_order: None,
                category: None,
                targets_json: None,
                sections_json: "[]",
            },
        )
        .await
        .unwrap();

        upsert_template(
            db.pool(),
            UpsertTemplate {
                id: "template-1",
                title: "One",
                description: "",
                pinned: false,
                pin_order: None,
                category: None,
                targets_json: None,
                sections_json: "[]",
            },
        )
        .await
        .unwrap();

        let rows = list_templates(db.pool()).await.unwrap();
        let ids: Vec<&str> = rows.iter().map(|row| row.id.as_str()).collect();

        assert_eq!(ids, vec!["template-1", "template-2"]);
    }

    #[tokio::test]
    async fn template_upsert_replaces_existing_row_by_id() {
        let db = test_db_without_default_templates().await;

        upsert_template(
            db.pool(),
            UpsertTemplate {
                id: "template-1",
                title: "First",
                description: "A",
                pinned: false,
                pin_order: None,
                category: None,
                targets_json: None,
                sections_json: "[]",
            },
        )
        .await
        .unwrap();

        upsert_template(
            db.pool(),
            UpsertTemplate {
                id: "template-1",
                title: "Second",
                description: "B",
                pinned: true,
                pin_order: Some(5),
                category: Some("sales"),
                targets_json: Some("[\"exec\"]"),
                sections_json: "[{\"title\":\"Summary\",\"description\":\"Updated\"}]",
            },
        )
        .await
        .unwrap();

        let row = get_template(db.pool(), "template-1")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(row.title, "Second");
        assert_eq!(row.description, "B");
        assert!(row.pinned);
        assert_eq!(row.pin_order, Some(5));
        assert_eq!(row.category.as_deref(), Some("sales"));
        assert_eq!(row.targets_json.as_deref(), Some("[\"exec\"]"));
        assert_eq!(
            row.sections_json,
            "[{\"title\":\"Summary\",\"description\":\"Updated\"}]"
        );
        assert_eq!(list_templates(db.pool()).await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn template_delete_removes_row() {
        let db = test_db().await;

        upsert_template(
            db.pool(),
            UpsertTemplate {
                id: "template-1",
                title: "Delete Me",
                description: "",
                pinned: false,
                pin_order: None,
                category: None,
                targets_json: None,
                sections_json: "[]",
            },
        )
        .await
        .unwrap();

        delete_template(db.pool(), "template-1").await.unwrap();

        assert!(
            get_template(db.pool(), "template-1")
                .await
                .unwrap()
                .is_none()
        );
    }

    #[tokio::test]
    async fn template_insert_if_missing_preserves_existing_row() {
        let db = test_db().await;

        upsert_template(
            db.pool(),
            UpsertTemplate {
                id: "template-1",
                title: "Original",
                description: "A",
                pinned: false,
                pin_order: None,
                category: None,
                targets_json: None,
                sections_json: "[]",
            },
        )
        .await
        .unwrap();

        let inserted = insert_template_if_missing(
            db.pool(),
            UpsertTemplate {
                id: "template-1",
                title: "Replacement",
                description: "B",
                pinned: true,
                pin_order: Some(4),
                category: Some("meetings"),
                targets_json: Some("[\"exec\"]"),
                sections_json: "[{\"title\":\"Summary\",\"description\":\"Updated\"}]",
            },
        )
        .await
        .unwrap();

        assert!(!inserted);

        let row = get_template(db.pool(), "template-1")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(row.title, "Original");
        assert_eq!(row.description, "A");
        assert!(!row.pinned);
        assert_eq!(row.pin_order, None);
        assert_eq!(row.category, None);
        assert_eq!(row.targets_json, None);
        assert_eq!(row.sections_json, "[]");
    }

    #[tokio::test]
    async fn series_backfill_migration_adds_column_and_populates_series_id() {
        let db = Db::connect_memory_plain().await.unwrap();
        let backfill_index = APP_MIGRATION_STEPS
            .iter()
            .position(|step| step.id == "20261105090000_series_backfill")
            .unwrap();

        // Migrate up to the step before series_backfill
        hypr_db_migrate::migrate(
            &db,
            hypr_db_migrate::DbSchema {
                steps: &APP_MIGRATION_STEPS[..backfill_index],
                validate_crr_table: crr_alter_guard_required,
            },
        )
        .await
        .unwrap();

        // Column does not exist yet
        let col_before: bool = sqlx::query_scalar(
            "SELECT COUNT(*) > 0 FROM pragma_table_info('action_items') WHERE name = 'carried_from_session_id'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert!(!col_before);

        // Insert an event with recurrence_series_id
        sqlx::query(
            "INSERT INTO events (id, calendar_id, title, started_at, ended_at, recurrence_series_id)
             VALUES ('ev-1', 'cal-1', 'Weekly 1:1', '2026-11-01T10:00:00Z', '2026-11-01T10:30:00Z', 'series-123')",
        )
        .execute(db.pool())
        .await
        .unwrap();

        // Insert a session referencing ev-1 with empty series_id and empty event_json
        sqlx::query(
            "INSERT INTO sessions (id, title, event_id, series_id, started_at, created_at, event_json)
             VALUES ('sess-1', 'Weekly 1:1', 'ev-1', '', '2026-11-01T10:00:00Z', '2026-11-01T10:00:00Z', '')",
        )
        .execute(db.pool())
        .await
        .unwrap();

        // Now run the full migration including series_backfill
        hypr_db_migrate::migrate(&db, schema()).await.unwrap();

        let col_after: bool = sqlx::query_scalar(
            "SELECT COUNT(*) > 0 FROM pragma_table_info('action_items') WHERE name = 'carried_from_session_id'",
        )
        .fetch_one(db.pool())
        .await
        .unwrap();
        assert!(col_after);

        let series_id: String =
            sqlx::query_scalar("SELECT series_id FROM sessions WHERE id = 'sess-1'")
                .fetch_one(db.pool())
                .await
                .unwrap();
        assert_eq!(series_id, r#"calendar-series:["","cal-1","series-123"]"#);
    }
}
