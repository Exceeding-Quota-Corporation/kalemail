use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::Connection;
use tracing::info;

use crate::StoreError;

pub struct Store {
    conn: Mutex<Connection>,
}

impl Store {
    pub fn new_in_memory() -> Result<Self, StoreError> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;",
        )?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.run_migrations()?;
        Ok(store)
    }

    pub fn new(db_path: &PathBuf) -> Result<Self, StoreError> {
        let conn = Connection::open(db_path)?;

        // Performance pragmas
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA cache_size = -8000;",
        )?;

        let store = Self {
            conn: Mutex::new(conn),
        };
        store.run_migrations()?;

        info!("Store initialized at {}", db_path.display());
        Ok(store)
    }

    pub fn new_default() -> Result<Self, anyhow::Error> {
        let data_dir = dirs_next::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("kalemail");
        std::fs::create_dir_all(&data_dir)?;
        let db_path = data_dir.join("kalemail.db");
        Ok(Self::new(&db_path)?)
    }

    fn run_migrations(&self) -> Result<(), StoreError> {
        let conn = self.conn.lock().unwrap();

        // 001: Initial schema
        let migration_001 = include_str!("migrations/001_initial.sql");
        conn.execute_batch(migration_001)
            .map_err(|e| StoreError::Migration(e.to_string()))?;

        // 002: Threading columns (ALTER TABLE may fail if columns already exist)
        let threading_sql = include_str!("migrations/002_threading.sql");
        for line in threading_sql.lines() {
            let line = line.trim();
            if line.is_empty() { continue; }
            if let Err(e) = conn.execute_batch(line) {
                let msg = e.to_string();
                if msg.contains("duplicate column name") {
                    // Column already exists, safe to skip
                } else {
                    return Err(StoreError::Migration(msg));
                }
            }
        }

        info!("Migrations applied successfully");
        Ok(())
    }

    pub(crate) fn with_conn<F, T>(&self, f: F) -> Result<T, StoreError>
    where
        F: FnOnce(&Connection) -> Result<T, StoreError>,
    {
        let conn = self.conn.lock().unwrap();
        f(&conn)
    }
}
