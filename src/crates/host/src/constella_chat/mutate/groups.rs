use super::{verify_agent, Registry, Storage, FAILED, GROUP_ERROR, HUMAN};
use crate::constella_chat::{
    gate,
    projects::{new_root, Projects},
    state::{self, Managed, ManagedGroup},
    writer::{Outcome, SANDBOX_ERROR},
};
use std::{collections::BTreeSet, fs, path::PathBuf};

impl Storage {
    pub(super) fn save(&self) -> Result<(), String> {
        state::write(&self.directory.join("chat.json"), &self.state)
    }

    pub(super) fn projects(&self, id: &str) -> Result<Projects, String> {
        if !self.state.groups.contains_key(id) {
            return Err(GROUP_ERROR.into());
        }
        Projects::for_group(&self.home, id).map_err(|_| state::STATE_ERROR.into())
    }

    pub(super) fn managed_project(&self, id: &str) -> Result<PathBuf, String> {
        self.projects(id)?
            .root()
            .and_then(|path| path.canonicalize())
            .map_err(|_| state::STATE_ERROR.into())
    }

    fn metadata(&self, id: &str) -> Result<(), String> {
        state::write_group(
            &self.managed_project(id)?.join("group.json"),
            &self.state.groups[id].group,
        )
    }

    fn require_new_name(&self, name: &str) -> Result<(), String> {
        if !state::valid_name(name) {
            return Err(
                "群名不能为空，不能以短横线开头，也不能包含斜杠、控制字符或仅为 . 或 ..。".into(),
            );
        }
        if self.state.groups.values().any(|entry| {
            entry.group.name.eq_ignore_ascii_case(name)
                || entry
                    .pending_rename
                    .as_deref()
                    .is_some_and(|pending| pending.eq_ignore_ascii_case(name))
        }) || self
            .agmsg
            .teams
            .join(name)
            .join("config.json")
            .try_exists()
            .map_err(|_| FAILED)?
        {
            return Err("这个群名已被使用。".into());
        }
        self.agmsg.check_local_store(name)
    }

    pub(super) fn registry(&self, name: &str) -> Result<Registry, String> {
        let data = fs::read(self.agmsg.teams.join(name).join("config.json")).map_err(|_| FAILED)?;
        serde_json::from_slice(&data).map_err(|_| gate::UNKNOWN.into())
    }

    pub(super) fn change_member(
        &mut self,
        id: &str,
        name: &str,
        member: &str,
        add: bool,
    ) -> Result<(), String> {
        self.agmsg.check_local_store(name)?;
        let project = self.managed_project(id)?;
        let path = project.to_str().ok_or(FAILED)?;
        let projects = self.projects(id)?;
        if member != HUMAN {
            let registry = self.registry(name)?;
            let human = registry.agents.get(HUMAN).ok_or(GROUP_ERROR)?;
            if !matches!(human.registrations.as_slice(), [seat] if seat.kind == "agmsg-app"
                && projects.registration_matches(&seat.project, &project, id))
            {
                return Err(GROUP_ERROR.into());
            }
        }
        let outcome = if add {
            let kind = if member == HUMAN { "agmsg-app" } else { member };
            self.agmsg.check_builtin_hook(kind, "_join.sh")?;
            self.agmsg.run("join.sh", &[name, member, kind, path], None)
        } else if self.registry(name)?.agents.contains_key(member) {
            self.agmsg.run("leave.sh", &[name, member], None)
        } else {
            // A previous interrupted attempt can already have removed this seat.
            Outcome::Success
        };
        match outcome {
            Outcome::Success => {}
            Outcome::SandboxUnavailable => return Err(SANDBOX_ERROR.into()),
            _ => return Err(FAILED.into()),
        }
        let members = &mut self
            .state
            .groups
            .get_mut(id)
            .ok_or(GROUP_ERROR)?
            .group
            .members;
        members.retain(|existing| existing != member);
        if add {
            members.push(member.into());
            members.sort();
        }
        self.save()?;
        self.metadata(id)
    }

    pub(super) fn create(&mut self, name: String, members: Vec<String>) -> Result<String, String> {
        for member in &members {
            verify_agent(member)?;
            if !crate::constella_agents::installed(member) {
                return Err("所选 Agent 已无法在本机找到，请刷新成员页。".into());
            }
        }
        let existing = self
            .state
            .groups
            .values()
            .find(|entry| {
                entry.creating
                    && (entry.group.name == name || entry.pending_rename.as_ref() == Some(&name))
            })
            .map(|entry| entry.group.id.clone());
        let id = if let Some(id) = existing {
            id
        } else {
            self.require_new_name(&name)?;
            self.initialize_group(&name)?
        };
        if self.state.groups[&id].archived {
            return Err("请先恢复已归档的群。".into());
        }
        let initial = self.state.groups[&id].group.name.clone();
        self.metadata(&id)?;
        if !self.state.groups[&id].rename_confirmed
            && !self.state.groups[&id]
                .group
                .members
                .iter()
                .any(|member| member == HUMAN)
        {
            self.change_member(&id, &initial, HUMAN, true)?;
        }
        if initial != name {
            self.rename(&id, name.clone())?;
        }
        for member in members.into_iter().collect::<BTreeSet<_>>() {
            self.change_member(&id, &name, &member, true)?;
        }
        self.state.groups.get_mut(&id).unwrap().creating = false;
        self.save()?;
        Ok(id)
    }

    fn initialize_group(&mut self, name: &str) -> Result<String, String> {
        let mut id = format!("g-{}", uuid::Uuid::new_v4());
        let root = new_root(&self.home).map_err(|_| state::STATE_ERROR)?;
        fs::create_dir_all(&root).map_err(|_| state::STATE_ERROR)?;
        let mut existing: Vec<String> = fs::read_dir(&root)
            .map_err(|_| state::STATE_ERROR)?
            .map(|entry| entry.map(|entry| entry.file_name().to_string_lossy().into_owned()))
            .collect::<Result<_, _>>()
            .map_err(|_| state::STATE_ERROR)?;
        existing.extend(self.state.groups.keys().cloned());
        while !state::available_id(&id, existing.iter().map(String::as_str))
            || fs::symlink_metadata(self.home.join("星汇").join(&id)).is_ok()
        {
            id = format!("g-{}", uuid::Uuid::new_v4());
        }
        let folder = root.join(&id);
        fs::create_dir(&folder).map_err(|_| state::STATE_ERROR)?;
        for item in ["files", "log"] {
            fs::create_dir(folder.join(item)).map_err(|_| state::STATE_ERROR)?;
        }
        // The installed join.sh interpolates a new team's name into JSON.
        // For a name with quotes, register the first seat under a safe
        // temporary team name and use agmsg's escaping-aware rename.
        let (name, pending_rename) = if name.contains('"') {
            self.require_new_name(&id)?;
            (id.clone(), Some(name.to_owned()))
        } else {
            (name.to_owned(), None)
        };
        self.state.groups.insert(
            id.clone(),
            Managed {
                group: ManagedGroup {
                    id: id.clone(),
                    name,
                    members: vec![],
                    created_at: chrono::Utc::now().to_rfc3339(),
                },
                archived: false,
                pending_rename,
                rename_confirmed: false,
                creating: true,
            },
        );
        self.save()?;
        Ok(id)
    }

    pub(super) fn active_name(&self, id: &str) -> Result<String, String> {
        let managed = self.state.groups.get(id).ok_or(GROUP_ERROR)?;
        if managed.archived {
            return Err("请先恢复已归档的群。".into());
        }
        if managed.creating {
            return Err("建群尚未完成，请在新建群里用原群名重试。".into());
        }
        if managed.pending_rename.is_some() {
            return Err("上次改名未确认，请在群设置里重新提交原目标群名。".into());
        }
        Ok(managed.group.name.clone())
    }

    pub(super) fn rename(&mut self, id: &str, name: String) -> Result<(), String> {
        let managed = self.state.groups.get(id).ok_or(GROUP_ERROR)?;
        if managed.archived {
            return Err("请先恢复已归档的群。".into());
        }
        let old = managed.group.name.clone();
        self.agmsg.check_local_store(&old)?;
        self.agmsg.check_local_store(&name)?;
        self.managed_project(id)?;
        if managed.pending_rename.as_ref() != Some(&name) {
            if managed.pending_rename.is_some() {
                return Err("请重新提交上次使用的目标群名。".into());
            }
            self.require_new_name(&name)?;
            self.state.groups.get_mut(id).unwrap().pending_rename = Some(name.clone());
            self.save()?;
        }
        if !self.state.groups[id].rename_confirmed {
            let old_exists = self
                .agmsg
                .teams
                .join(&old)
                .join("config.json")
                .try_exists()
                .map_err(|_| FAILED)?;
            if !old_exists
                || self.agmsg.run("rename-team.sh", &[&old, &name], None) != Outcome::Success
            {
                // A partially completed upstream rename cannot be safely guessed.
                if old_exists
                    && !self.state.groups[id].creating
                    && !self
                        .agmsg
                        .teams
                        .join(&name)
                        .join("config.json")
                        .try_exists()
                        .map_err(|_| FAILED)?
                {
                    self.state.groups.get_mut(id).unwrap().pending_rename = None;
                    self.save()?;
                }
                return Err("agmsg 未确认改名完成，请检查本地群记录。".into());
            }
            self.state.groups.get_mut(id).unwrap().rename_confirmed = true;
            self.save()?;
        }
        crate::constella_settings::migrate_group(&old, &name, id)?;
        let managed = self.state.groups.get_mut(id).unwrap();
        managed.group.name = name;
        managed.pending_rename = None;
        managed.rename_confirmed = false;
        self.metadata(id)?;
        self.save()
    }
}
