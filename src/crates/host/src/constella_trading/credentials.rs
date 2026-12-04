use serde::{Deserialize, Serialize};

const SERVICE: &str = "Constella Alpaca Paper";
const ACCOUNT: &str = "paper";
const KEYCHAIN_ERROR: &str = "无法访问 Alpaca 模拟盘的钥匙串凭据。";

#[derive(Serialize, Deserialize)]
pub(super) struct Credentials {
    pub(super) key_id: String,
    pub(super) secret: String,
}

impl Credentials {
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
