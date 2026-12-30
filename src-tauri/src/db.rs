use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct DbState(pub Mutex<Option<Connection>>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub page_id: String,
    pub section_id: String,
    pub notebook_id: String,
    pub title: String,
    pub snippet: String,
    pub updated_at: String,
    pub tags: Vec<String>,
}

pub fn init_connection_at(path: &PathBuf) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Failed to create db dir: {e}"))?;
    }
    let conn = Connection::open(path).map_err(|e| format!("Failed to open sqlite: {e}"))?;
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = 5000;
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS items (
            collection TEXT NOT NULL,
            id TEXT NOT NULL,
            json_data TEXT NOT NULL,
            PRIMARY KEY (collection, id)
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
            page_id UNINDEXED,
            section_id UNINDEXED,
            notebook_id UNINDEXED,
            title_norm,
            body_norm,
            tags_json UNINDEXED,
            updated_at UNINDEXED,
            deleted UNINDEXED
        );
        ",
    )
    .map_err(|e| format!("Failed to migrate sqlite schema: {e}"))?;
    Ok(conn)
}

fn with_db<F, T>(state: &State<'_, DbState>, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    let guard = state.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let conn = guard.as_ref().ok_or_else(|| "DB not initialized".to_string())?;
    f(conn)
}

#[tauri::command]
pub fn db_init(app: AppHandle, state: State<'_, DbState>) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    if guard.is_some() {
        return Ok(());
    }
    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app_data_dir: {e}"))?;
    let db_path = app_dir.join("yadnameh.db");
    let conn = init_connection_at(&db_path)?;
    *guard = Some(conn);
    Ok(())
}

#[tauri::command]
pub fn db_get_meta(state: State<'_, DbState>, key: String) -> Result<Option<String>, String> {
    with_db(&state, |conn| {
        let mut stmt = conn
            .prepare("SELECT value FROM meta WHERE key = ?1")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query(params![key]).map_err(|e| e.to_string())?;
        if let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let val: String = row.get(0).map_err(|e| e.to_string())?;
            Ok(Some(val))
        } else {
            Ok(None)
        }
    })
}

#[tauri::command]
pub fn db_set_meta(state: State<'_, DbState>, key: String, value: String) -> Result<(), String> {
    with_db(&state, |conn| {
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
pub fn db_get_all_items(state: State<'_, DbState>, collection: String) -> Result<Vec<String>, String> {
    with_db(&state, |conn| {
        let mut stmt = conn
            .prepare("SELECT json_data FROM items WHERE collection = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![collection], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    })
}

#[tauri::command]
pub fn db_get_item(
    state: State<'_, DbState>,
    collection: String,
    id: String,
) -> Result<Option<String>, String> {
    with_db(&state, |conn| {
        let mut stmt = conn
            .prepare("SELECT json_data FROM items WHERE collection = ?1 AND id = ?2")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query(params![collection, id]).map_err(|e| e.to_string())?;
        if let Some(row) = rows.next().map_err(|e| e.to_string())? {
            Ok(Some(row.get(0).map_err(|e| e.to_string())?))
        } else {
            Ok(None)
        }
    })
}

#[tauri::command]
pub fn db_upsert_item(
    state: State<'_, DbState>,
    collection: String,
    id: String,
    json_data: String,
) -> Result<(), String> {
    with_db(&state, |conn| {
        conn.execute(
            "INSERT INTO items (collection, id, json_data) VALUES (?1, ?2, ?3)
             ON CONFLICT(collection, id) DO UPDATE SET json_data = excluded.json_data",
            params![collection, id, json_data],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
pub fn db_delete_item(
    state: State<'_, DbState>,
    collection: String,
    id: String,
) -> Result<(), String> {
    with_db(&state, |conn| {
        conn.execute(
            "DELETE FROM items WHERE collection = ?1 AND id = ?2",
            params![collection, id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
pub fn db_replace_collection(
    state: State<'_, DbState>,
    collection: String,
    items: Vec<(String, String)>,
) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let conn = guard.as_mut().ok_or_else(|| "DB not initialized".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM items WHERE collection = ?1", params![collection])
        .map_err(|e| e.to_string())?;
    {
        let mut stmt = tx
            .prepare(
                "INSERT INTO items (collection, id, json_data) VALUES (?1, ?2, ?3)
                 ON CONFLICT(collection, id) DO UPDATE SET json_data = excluded.json_data",
            )
            .map_err(|e| e.to_string())?;
        for (id, json_data) in items {
            stmt.execute(params![collection, id, json_data])
                .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn db_checkpoint(state: State<'_, DbState>) -> Result<(), String> {
    with_db(&state, |conn| {
        conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn db_index_fts(
    state: State<'_, DbState>,
    page_id: String,
    section_id: String,
    notebook_id: String,
    title_norm: String,
    body_norm: String,
    tags_json: String,
    updated_at: String,
    deleted: bool,
) -> Result<(), String> {
    with_db(&state, |conn| {
        conn.execute("DELETE FROM pages_fts WHERE page_id = ?1", params![page_id])
            .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO pages_fts (page_id, section_id, notebook_id, title_norm, body_norm, tags_json, updated_at, deleted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                page_id,
                section_id,
                notebook_id,
                title_norm,
                body_norm,
                tags_json,
                updated_at,
                if deleted { "1" } else { "0" }
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
pub fn db_delete_fts(state: State<'_, DbState>, page_id: String) -> Result<(), String> {
    with_db(&state, |conn| {
        conn.execute("DELETE FROM pages_fts WHERE page_id = ?1", params![page_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

pub fn search_fts_in_conn(
    conn: &Connection,
    query_normalized: &str,
    tag: Option<&str>,
    from_iso: Option<&str>,
    to_iso: Option<&str>,
    limit: usize,
) -> Result<Vec<SearchHit>, String> {
    let trimmed = query_normalized.trim();
    let mut hits = Vec::new();

    let terms: Vec<String> = trimmed
        .split_whitespace()
        .map(|w| w.replace('"', ""))
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{w}\"*"))
        .collect();

    if terms.is_empty() {
        let mut stmt = conn
            .prepare(
                "SELECT page_id, section_id, notebook_id, title_norm, substr(body_norm, 1, 110), tags_json, updated_at
                 FROM pages_fts WHERE deleted = '0' ORDER BY updated_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let tags_str: String = row.get(5)?;
                let tags: Vec<String> = serde_json::from_str(&tags_str).unwrap_or_default();
                Ok(SearchHit {
                    page_id: row.get(0)?,
                    section_id: row.get(1)?,
                    notebook_id: row.get(2)?,
                    title: row.get(3)?,
                    snippet: row.get(4)?,
                    tags,
                    updated_at: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            let hit = r.map_err(|e| e.to_string())?;
            if let Some(t) = tag {
                if !hit.tags.iter().any(|x| x == t) {
                    continue;
                }
            }
            if let Some(f) = from_iso {
                if hit.updated_at.as_str() < f {
                    continue;
                }
            }
            if let Some(to) = to_iso {
                if hit.updated_at.as_str() > to {
                    continue;
                }
            }
            hits.push(hit);
            if hits.len() >= limit {
                break;
            }
        }
        return Ok(hits);
    }

    let match_expr = terms.join(" AND ");
    let mut stmt = conn
        .prepare(
            "SELECT page_id, section_id, notebook_id, title_norm, snippet(pages_fts, 4, '[', ']', '...', 18), tags_json, updated_at
             FROM pages_fts WHERE deleted = '0' AND pages_fts MATCH ?1 ORDER BY rank",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![match_expr], |row| {
            let tags_str: String = row.get(5)?;
            let tags: Vec<String> = serde_json::from_str(&tags_str).unwrap_or_default();
            Ok(SearchHit {
                page_id: row.get(0)?,
                section_id: row.get(1)?,
                notebook_id: row.get(2)?,
                title: row.get(3)?,
                snippet: row.get(4)?,
                tags,
                updated_at: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    for r in rows {
        let hit = r.map_err(|e| e.to_string())?;
        if let Some(t) = tag {
            if !hit.tags.iter().any(|x| x == t) {
                continue;
            }
        }
        if let Some(f) = from_iso {
            if hit.updated_at.as_str() < f {
                continue;
            }
        }
        if let Some(to) = to_iso {
            if hit.updated_at.as_str() > to {
                continue;
            }
        }
        hits.push(hit);
        if hits.len() >= limit {
            break;
        }
    }
    Ok(hits)
}

#[tauri::command]
pub fn db_search_fts(
    state: State<'_, DbState>,
    query_normalized: String,
    tag: Option<String>,
    from_iso: Option<String>,
    to_iso: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<SearchHit>, String> {
    with_db(&state, |conn| {
        search_fts_in_conn(
            conn,
            &query_normalized,
            tag.as_deref(),
            from_iso.as_deref(),
            to_iso.as_deref(),
            limit.unwrap_or(50),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sqlite_fts5_persian_search() {
        let tmp = std::env::temp_dir().join(format!("yadnameh_test_{}.db", uuid::Uuid::new_v4()));
        let conn = init_connection_at(&tmp).expect("init db");
        conn.execute(
            "INSERT INTO pages_fts (page_id, section_id, notebook_id, title_norm, body_norm, tags_json, updated_at, deleted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, '0')",
            params![
                "p1",
                "s1",
                "n1",
                "برنامه جلسه هفتگی",
                "مرور کارهای پروژه یادنامه و همگام سازی ابری",
                "[\"کار\"]",
                "2026-12-07T08:00:00Z"
            ],
        )
        .expect("insert fts");

        let hits = search_fts_in_conn(&conn, "یادنامه", Some("کار"), None, None, 10).expect("search");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].page_id, "p1");

        drop(conn);
        let _ = std::fs::remove_file(&tmp);
    }
}
