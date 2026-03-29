#[cfg(test)]
mod tests {
    use kalemail_core::{Account, Address, SpecialUse};

    use crate::Store;

    fn test_store() -> Store {
        Store::new_in_memory().expect("failed to create in-memory store")
    }

    fn test_account() -> Account {
        Account {
            id: "acc-1".to_string(),
            display_name: "Test User".to_string(),
            email: "test@protonmail.com".to_string(),
            provider: "imap_smtp".to_string(),
            imap_host: Some("127.0.0.1".to_string()),
            imap_port: Some(1143),
            smtp_host: Some("127.0.0.1".to_string()),
            smtp_port: Some(1025),
            username: Some("test@protonmail.com".to_string()),
        }
    }

    fn seed_store(store: &Store) -> (String, i64) {
        let account = test_account();
        store.insert_account(&account).unwrap();
        let folder_id = store
            .upsert_folder(&account.id, "INBOX", "INBOX", Some(&SpecialUse::Inbox), Some(1))
            .unwrap();
        (account.id, folder_id)
    }

    #[test]
    fn insert_and_list_folders() {
        let store = test_store();
        let account = test_account();
        store.insert_account(&account).unwrap();

        store.upsert_folder(&account.id, "INBOX", "INBOX", Some(&SpecialUse::Inbox), Some(1)).unwrap();
        store.upsert_folder(&account.id, "Sent", "Sent", Some(&SpecialUse::Sent), None).unwrap();
        store.upsert_folder(&account.id, "Drafts", "Drafts", Some(&SpecialUse::Drafts), None).unwrap();

        let folders = store.list_folders().unwrap();
        assert_eq!(folders.len(), 3);
        assert_eq!(folders[0].name, "Drafts");
        assert_eq!(folders[1].name, "INBOX");
        assert_eq!(folders[2].name, "Sent");
    }

    #[test]
    fn upsert_folder_updates_existing() {
        let store = test_store();
        let account = test_account();
        store.insert_account(&account).unwrap();

        store.upsert_folder(&account.id, "INBOX", "INBOX", Some(&SpecialUse::Inbox), Some(1)).unwrap();
        store.upsert_folder(&account.id, "Inbox Renamed", "INBOX", Some(&SpecialUse::Inbox), Some(2)).unwrap();

        let folders = store.list_folders().unwrap();
        assert_eq!(folders.len(), 1);
        assert_eq!(folders[0].name, "Inbox Renamed");
    }

    #[test]
    fn insert_and_list_envelopes() {
        let store = test_store();
        let (account_id, folder_id) = seed_store(&store);

        let from = Address { name: Some("Alice".to_string()), addr: "alice@example.com".to_string() };
        let to = vec![Address { name: None, addr: "test@protonmail.com".to_string() }];

        store.upsert_envelope(
            &account_id, folder_id, 1, Some("<msg1@example.com>"),
            Some("Hello"), Some(&from), &to, &[], "2026-03-29T10:00:00Z",
            false, false, false, false, Some("Hey there..."), Some(1024),
        ).unwrap();

        store.upsert_envelope(
            &account_id, folder_id, 2, Some("<msg2@example.com>"),
            Some("Meeting tomorrow"), Some(&from), &to, &[], "2026-03-29T11:00:00Z",
            false, false, false, false, Some("Let's meet at..."), Some(2048),
        ).unwrap();

        let envelopes = store.list_envelopes(folder_id, 0, 50).unwrap();
        assert_eq!(envelopes.len(), 2);
        // Ordered by date DESC
        assert_eq!(envelopes[0].subject.as_deref(), Some("Meeting tomorrow"));
        assert_eq!(envelopes[1].subject.as_deref(), Some("Hello"));
    }

    #[test]
    fn pagination() {
        let store = test_store();
        let (account_id, folder_id) = seed_store(&store);

        let from = Address { name: Some("Alice".to_string()), addr: "alice@example.com".to_string() };

        for i in 1..=10 {
            store.upsert_envelope(
                &account_id, folder_id, i, None,
                Some(&format!("Message {}", i)), Some(&from), &[], &[],
                &format!("2026-03-29T{:02}:00:00Z", i),
                false, false, false, false, None, None,
            ).unwrap();
        }

        let page0 = store.list_envelopes(folder_id, 0, 3).unwrap();
        assert_eq!(page0.len(), 3);
        assert_eq!(page0[0].subject.as_deref(), Some("Message 10"));

        let page1 = store.list_envelopes(folder_id, 1, 3).unwrap();
        assert_eq!(page1.len(), 3);
        assert_eq!(page1[0].subject.as_deref(), Some("Message 7"));
    }

    #[test]
    fn get_message_with_body_and_attachments() {
        let store = test_store();
        let (account_id, folder_id) = seed_store(&store);

        let from = Address { name: Some("Bob".to_string()), addr: "bob@example.com".to_string() };
        let env_id = store.upsert_envelope(
            &account_id, folder_id, 1, None,
            Some("Report"), Some(&from), &[], &[], "2026-03-29T12:00:00Z",
            false, false, false, true, None, None,
        ).unwrap();

        store.insert_body(env_id, Some("Plain text body"), Some("<p>HTML body</p>"), None).unwrap();
        store.insert_attachment(env_id, Some("report.pdf"), "application/pdf", Some(50000), None).unwrap();

        let msg = store.get_message(env_id).unwrap().expect("message should exist");
        assert_eq!(msg.text_body.as_deref(), Some("Plain text body"));
        assert_eq!(msg.html_body.as_deref(), Some("<p>HTML body</p>"));
        assert_eq!(msg.attachments.len(), 1);
        assert_eq!(msg.attachments[0].filename.as_deref(), Some("report.pdf"));
    }

    #[test]
    fn get_message_without_body() {
        let store = test_store();
        let (account_id, folder_id) = seed_store(&store);

        let env_id = store.upsert_envelope(
            &account_id, folder_id, 1, None,
            Some("No body yet"), None, &[], &[], "2026-03-29T12:00:00Z",
            false, false, false, false, None, None,
        ).unwrap();

        let msg = store.get_message(env_id).unwrap().expect("message should exist");
        assert!(msg.text_body.is_none());
        assert!(msg.html_body.is_none());
        assert!(msg.attachments.is_empty());
    }

    #[test]
    fn get_message_not_found() {
        let store = test_store();
        let msg = store.get_message(9999).unwrap();
        assert!(msg.is_none());
    }

    #[test]
    fn mark_read() {
        let store = test_store();
        let (account_id, folder_id) = seed_store(&store);

        let env_id = store.upsert_envelope(
            &account_id, folder_id, 1, None,
            Some("Unread"), None, &[], &[], "2026-03-29T12:00:00Z",
            false, false, false, false, None, None,
        ).unwrap();

        let envelopes = store.list_envelopes(folder_id, 0, 50).unwrap();
        assert!(!envelopes[0].is_read);

        store.mark_read(env_id, true).unwrap();

        let envelopes = store.list_envelopes(folder_id, 0, 50).unwrap();
        assert!(envelopes[0].is_read);
    }

    #[test]
    fn fts_search() {
        let store = test_store();
        let (account_id, folder_id) = seed_store(&store);

        let from = Address { name: Some("Alice".to_string()), addr: "alice@example.com".to_string() };

        store.upsert_envelope(
            &account_id, folder_id, 1, None,
            Some("Quarterly budget report"), Some(&from), &[], &[], "2026-03-29T10:00:00Z",
            false, false, false, false, Some("Here is the budget breakdown..."), None,
        ).unwrap();

        store.upsert_envelope(
            &account_id, folder_id, 2, None,
            Some("Lunch plans"), Some(&from), &[], &[], "2026-03-29T11:00:00Z",
            false, false, false, false, Some("Want to grab tacos?"), None,
        ).unwrap();

        let results = store.search_envelopes("budget").unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].subject.as_deref(), Some("Quarterly budget report"));

        let results = store.search_envelopes("alice").unwrap();
        assert_eq!(results.len(), 2);

        let results = store.search_envelopes("tacos").unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].subject.as_deref(), Some("Lunch plans"));
    }

    #[test]
    fn update_folder_counts() {
        let store = test_store();
        let (account_id, folder_id) = seed_store(&store);

        store.upsert_envelope(
            &account_id, folder_id, 1, None, Some("Msg 1"), None, &[], &[],
            "2026-03-29T10:00:00Z", false, false, false, false, None, None,
        ).unwrap();
        store.upsert_envelope(
            &account_id, folder_id, 2, None, Some("Msg 2"), None, &[], &[],
            "2026-03-29T11:00:00Z", true, false, false, false, None, None,
        ).unwrap();

        store.update_folder_counts(folder_id).unwrap();

        let folders = store.list_folders().unwrap();
        assert_eq!(folders[0].total_count, 2);
        assert_eq!(folders[0].unread_count, 1);
    }
}
