use serde::{Deserialize, Serialize};

const SERVICE: &str = "Constella Feishu Bot";
const ACCOUNT: &str = "bot";
const KEYCHAIN_ERROR: &str = "无法访问飞书机器人的钥匙串凭据。";

#[derive(Serialize, Deserialize)]
pub(super) struct Credentials {
    pub(super) app_id: String,
    pub(super) app_secret: String,
    /// Which open platform the app lives on; set from the settings, never stored here.
    #[serde(skip)]
    pub(super) lark: bool,
}

impl Credentials {
    /// Feishu (China) and Lark (international) serve the same API from separate hosts.
    pub(super) fn host(&self) -> &'static str {
        if self.lark {
            "https://open.larksuite.com"
        } else {
            "https://open.feishu.cn"
        }
    }

    pub(super) fn load() -> Result<Option<Self>, &'static str> {
        match security_framework::passwords::get_generic_password(SERVICE, ACCOUNT) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map(Some)
                .map_err(|_| KEYCHAIN_ERROR),
            Err(error) if error.code() == -25300 => Ok(None),
            Err(_) => Err(KEYCHAIN_ERROR),
        }
    }

    pub(super) fn save(&self) -> Result<(), &'static str> {
        let bytes = serde_json::to_vec(self).map_err(|_| KEYCHAIN_ERROR)?;
        security_framework::passwords::set_generic_password(SERVICE, ACCOUNT, &bytes)
            .map_err(|_| KEYCHAIN_ERROR)
    }

    pub(super) fn clear() -> Result<(), &'static str> {
        match security_framework::passwords::delete_generic_password(SERVICE, ACCOUNT) {
            Ok(()) => Ok(()),
            Err(error) if error.code() == -25300 => Ok(()),
            Err(_) => Err(KEYCHAIN_ERROR),
        }
    }
}
