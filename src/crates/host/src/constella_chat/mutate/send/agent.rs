use super::*;

pub(in crate::constella_chat) fn send_agent_message(
    home: &std::path::Path,
    directory: &std::path::Path,
    id: &str,
    expected_name: &str,
    (sender, target): (&str, &str),
    body: &str,
    allowed: impl FnOnce() -> bool,
) -> Result<Option<String>, String> {
    if body.trim().is_empty() || body.len() > 64 * 1024 || body.contains('\0') {
        return Err(FAILED.into());
    }
    let target_kind = if target == HUMAN { "agmsg-app" } else { target };
    let _access = super::super::ACCESS
        .lock()
        .map_err(|_| state::STATE_ERROR)?;
    let store = Storage {
        home: home.into(),
        directory: directory.into(),
        agmsg: super::super::Agmsg::open(home)?,
        state: state::read(&directory.join("chat.json"))?,
    };
    let name = store.active_name(id)?;
    if name != expected_name
        || !store.state.groups[id]
            .group
            .members
            .iter()
            .any(|member| member == sender)
        || (target != HUMAN
            && !store.state.groups[id]
                .group
                .members
                .iter()
                .any(|member| member == target))
    {
        return Err("群名称或成员已变更，请重新发送消息。".into());
    }
    if directory
        .join("disable-chat-send")
        .try_exists()
        .map_err(|_| state::STATE_ERROR)?
    {
        return Err("星汇发送已停用。".into());
    }
    store.check_store(&name)?;
    let before = store.rows(&name, target);
    store.agmsg.check_builtin_hook(target_kind, "_message.sh")?;
    store.check_recipient(&name, id, sender, sender, target, target_kind)?;
    if !allowed() {
        return Err("已全部暂停，本次发送已取消。".into());
    }
    let receipt = store.agmsg.run(
        "send.sh",
        &[&name, sender, target, "--body", "-"],
        Some(body),
    );
    let row = || store.new_row(&name, sender, target, body, before);
    match receipt {
        Outcome::Success => Ok(row()),
        Outcome::Failed => Err(FAILED.into()),
        Outcome::SandboxUnavailable => Err(SANDBOX_ERROR.into()),
        Outcome::Uncertain => row()
            .map(Some)
            .ok_or_else(|| super::super::UNCERTAIN.into()),
    }
}
