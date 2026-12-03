//! 星汇's keychain reader. macOS ties a keychain item's "Always Allow" to the
//! exact code that asked (its cdhash). 星汇 changes with every build, this
//! helper does not, so the approval holds across rebuilds.
//!
//! Usage: `constella-keychain <service> <account>...`
//! Answers one line on stdout: `ok <hex of the password>` for the first
//! account the keychain has, else `err <OSStatus>`.
//!
//! It answers only 星汇 itself (its parent process must satisfy 星汇's
//! designated requirement) and only for the items 星汇 reads.
use security_framework::os::macos::code_signing::{
    Flags, GuestAttributes, SecCode, SecRequirement,
};
use std::process::ExitCode;
use std::str::FromStr;

const CALLER: &str = "identifier \"local.constella.desktop\" and certificate leaf = H\"6885c18c0ad922332865a68cece48a74c39eb056\"";
const SERVICES: &[&str] = &[
    "Claude Safe Storage",
    "Cursor Safe Storage",
    "ZCode Credential Encryption",
];
/// errSecItemNotFound
const NOT_FOUND: i32 = -25300;
/// errSecParam: a request this helper does not answer.
const REFUSED: i32 = -50;

fn caller_is_constella() -> bool {
    let parent = unsafe { getppid() };
    let Ok(requirement) = SecRequirement::from_str(CALLER) else {
        return false;
    };
    let mut attributes = GuestAttributes::new();
    attributes.set_pid(parent);
    SecCode::copy_guest_with_attribues(None, &attributes, Flags::NONE)
        .and_then(|code| code.check_validity(Flags::NONE, &requirement))
        .is_ok()
}

extern "C" {
    fn getppid() -> i32;
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let answer = match args.split_first() {
        Some((service, accounts))
            if !accounts.is_empty()
                && SERVICES.contains(&service.as_str())
                && caller_is_constella() =>
        {
            let mut answer = Err(NOT_FOUND);
            for account in accounts {
                answer = security_framework::passwords::get_generic_password(service, account)
                    .map_err(|error| error.code());
                if answer != Err(NOT_FOUND) {
                    break;
                }
            }
            answer
        }
        _ => Err(REFUSED),
    };
    match answer {
        Ok(password) => {
            let hex: String = password.iter().map(|byte| format!("{byte:02x}")).collect();
            println!("ok {hex}");
            ExitCode::SUCCESS
        }
        Err(code) => {
            println!("err {code}");
            ExitCode::FAILURE
        }
    }
}
