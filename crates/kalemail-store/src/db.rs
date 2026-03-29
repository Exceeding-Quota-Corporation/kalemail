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
        let migration_sql = include_str!("migrations/001_initial.sql");
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(migration_sql)
            .map_err(|e| StoreError::Migration(e.to_string()))?;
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
