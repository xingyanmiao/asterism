use std::{io::Write, path::Path};

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Mode {
    #[default]
    Manual,
    Paused,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub(crate) struct Limits {
    pub(crate) cap: f64,
    pub(crate) order: f64,
    pub(crate) stock: f64,
    pub(crate) loss: f64,
    pub(crate) mode: Mode,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            cap: 100_000.0,
            order: 10.0,
            stock: 20.0,
            loss: 5.0,
            mode: Mode::Manual,
        }
    }
}

impl Limits {
    fn validate(self) -> Result<Self, &'static str> {
        if !(1.0..=100_000.0).contains(&self.cap)
            || !(0.01..=10.0).contains(&self.order)
            || !(0.01..=20.0).contains(&self.stock)
            || !(0.01..=5.0).contains(&self.loss)
        {
            return Err("限额超出允许范围，请检查总额度及各项百分比。");
        }
        Ok(self)
    }

    pub(super) fn load(path: &Path) -> Result<Self, &'static str> {
        match std::fs::read(path) {
            Ok(bytes) => serde_json::from_slice::<Self>(&bytes)
                .map_err(|_| "资金限额文件格式无效。")?
                .validate(),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(_) => Err("无法读取资金限额。"),
        }
    }

    pub(super) fn save(self, path: &Path) -> Result<Self, &'static str> {
        let limits = self.validate()?;
        let failure = "无法保存资金限额。";
        let directory = path.parent().ok_or(failure)?;
        std::fs::create_dir_all(directory).map_err(|_| failure)?;
        let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|_| failure)?;
        serde_json::to_writer_pretty(&mut file, &limits).map_err(|_| failure)?;
        file.flush().map_err(|_| failure)?;
        file.as_file().sync_all().map_err(|_| failure)?;
        file.persist(path).map_err(|_| failure)?;
        Ok(limits)
    }

    pub(super) fn below_stop(self, equity: f64) -> bool {
        equity < self.cap * (1.0 - self.loss / 100.0)
    }

    pub(super) fn check(
        self,
        buy: bool,
        qty: u32,
        price: f64,
        held: f64,
        gross: f64,
        equity: f64,
    ) -> Result<(), RiskError> {
        use RiskError::*;
        if self.mode == Mode::Paused {
            return Err(Paused);
        }
        if qty == 0
            || !price.is_finite()
            || price <= 0.0
            || !held.is_finite()
            || !gross.is_finite()
            || !equity.is_finite()
        {
            return Err(Invalid);
        }
        if buy && self.below_stop(equity) {
            return Err(Stop);
        }
        let qty = f64::from(qty);
        let amount = qty * price;
        if amount > self.cap * self.order / 100.0 {
            return Err(Order);
        }
        if !buy && qty > held {
            return Err(Holdings);
        }
        let after = if buy { held + qty } else { held - qty };
        if (after * price).abs() > self.cap * self.stock / 100.0 {
            return Err(Position);
        }
        let gross_after = gross - (held * price).abs() + (after * price).abs();
        if buy && gross_after > self.cap {
            return Err(Total);
        }
        Ok(())
    }
}

#[derive(Debug, PartialEq)]
pub(super) enum RiskError {
    Paused,
    Invalid,
    Stop,
    Order,
    Holdings,
    Position,
    Total,
}

impl RiskError {
    pub(super) fn message(self) -> &'static str {
        match self {
            Self::Paused => "下单已暂停，请在资金权限中手动切回手动模式。",
            Self::Invalid => "股数、最新价格或账户数据无效。",
            Self::Stop => {
                "权益回撤超过止损线，买入已拒绝。请在权益恢复至止损线后手动切回手动模式。"
            }
            Self::Order => "本单估算金额超过单笔上限。",
            Self::Holdings => "卖出股数超过当前持仓。",
            Self::Position => "成交后该股估算仓位超过单股上限。",
            Self::Total => "成交后估算总持仓超过总额度。",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_and_legacy_limits_round_trip() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("trading-limits.json");
        assert_eq!(Limits::load(&path).unwrap(), Limits::default());
        std::fs::write(&path, r#"{"cap":50000}"#).unwrap();
        let legacy = Limits {
            cap: 50_000.0,
            ..Limits::default()
        };
        assert_eq!(Limits::load(&path).unwrap(), legacy);
        let paused = Limits {
            mode: Mode::Paused,
            ..legacy
        };
        paused.save(&path).unwrap();
        assert_eq!(Limits::load(&path).unwrap(), paused);
        assert!(Limits {
            order: 99.0,
            ..legacy
        }
        .save(&path)
        .is_err());
        assert_eq!(Limits::load(&path).unwrap(), paused);
    }

    #[test]
    fn risk_limits_cover_buy_sell_pause_and_stop() {
        let limits = Limits::default();
        assert_eq!(
            limits.check(true, 100, 100.0, 100.0, 10_000.0, 95_000.0),
            Ok(())
        );
        assert_eq!(
            limits.check(true, 101, 100.0, 0.0, 0.0, 100_000.0),
            Err(RiskError::Order)
        );
        assert_eq!(
            limits.check(false, 101, 100.0, 101.0, 10_100.0, 100_000.0),
            Err(RiskError::Order)
        );
        assert_eq!(
            limits.check(true, 1, 100.0, 200.0, 20_000.0, 100_000.0),
            Err(RiskError::Position)
        );
        assert_eq!(
            limits.check(true, 1, 100.0, 100.0, 100_000.0, 100_000.0),
            Err(RiskError::Total)
        );
        assert_eq!(
            limits.check(true, 1, 100.0, 1.0, 100.0, 94_999.0),
            Err(RiskError::Stop)
        );
        assert_eq!(limits.check(false, 1, 100.0, 1.0, 100.0, 94_999.0), Ok(()));
        assert_eq!(
            limits.check(false, 2, 100.0, 1.0, 100.0, 100_000.0),
            Err(RiskError::Holdings)
        );
        assert_eq!(
            limits.check(true, 0, 100.0, 0.0, 0.0, 100_000.0),
            Err(RiskError::Invalid)
        );
        assert_eq!(
            limits.check(true, 1, f64::NAN, 0.0, 0.0, 100_000.0),
            Err(RiskError::Invalid)
        );
        assert_eq!(
            Limits {
                mode: Mode::Paused,
                ..limits
            }
            .check(false, 1, 100.0, 1.0, 100.0, 100_000.0),
            Err(RiskError::Paused)
        );
    }
}
