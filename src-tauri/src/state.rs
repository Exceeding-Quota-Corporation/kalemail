use kalemail_store::Store;

pub struct AppState {
    pub store: Store,
}

impl AppState {
    pub fn new() -> anyhow::Result<Self> {
        let store = Store::new_default()?;
        Ok(Self { store })
    }
}
