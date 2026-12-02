use super::*;

#[test]
fn recognizes_only_the_requested_commands() {
    assert_eq!(command(" /群 "), Command::Groups);
    assert_eq!(command("/群\u{3000}研发 群"), Command::Switch("研发 群"));
    assert_eq!(command("/状态"), Command::Status);
    for text in ["/群聊", "/状态 now", "/批准", "hello"] {
        assert_eq!(command(text), Command::Send);
    }
}

#[test]
fn pairing_code_expires_and_other_senders_are_ignored() {
    let mut pairing = Pairing::new().unwrap();
    let mut event = Incoming {
        message_id: "om_1".into(),
        sender: "ou_owner".into(),
        name: None,
        text: Some(pairing.code.clone()),
    };
    let mut settings = Settings::default();
    assert_eq!(event.access(&settings, Some(&pairing)), Access::Pair);
    pairing.deadline = std::time::Instant::now();
    assert_eq!(event.access(&settings, Some(&pairing)), Access::Ignore);
    settings.paired_open_id = Some(event.sender.clone());
    assert_eq!(event.access(&settings, None), Access::Paired);
    event.sender = "ou_other".into();
    assert_eq!(event.access(&settings, Some(&pairing)), Access::Ignore);
}

#[test]
fn parses_only_private_user_message_events() {
    let mut payload = serde_json::json!({
        "header": {"event_type": "im.message.receive_v1"},
        "event": {
            "sender": {"sender_type": "user", "sender_id": {"open_id": "ou_1"}},
            "message": {"message_id": "om_1", "chat_type": "p2p", "message_type": "text", "content": "{\"text\":\"hi\"}"}
        }
    });
    assert_eq!(
        Incoming::parse(&serde_json::to_vec(&payload).unwrap())
            .unwrap()
            .text
            .as_deref(),
        Some("hi")
    );
    payload["event"]["message"]["chat_type"] = "group".into();
    assert!(Incoming::parse(&serde_json::to_vec(&payload).unwrap()).is_none());
    payload["event"]["message"]["chat_type"] = "p2p".into();
    payload["event"]["sender"]["sender_type"] = "app".into();
    assert!(Incoming::parse(&serde_json::to_vec(&payload).unwrap()).is_none());
}
