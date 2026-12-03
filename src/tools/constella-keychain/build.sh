#!/bin/sh
# Rebuild the helper only when its code changes: each rebuild makes macOS ask
# for the keychain again. Signs it with the local identity and puts it where
# the macOS bundle picks it up.
set -eu
cd "$(dirname "$0")"
PATH="$HOME/.cargo/bin:$PATH" cargo build --release --offline --target-dir target
out=../../apps/desktop/src-tauri/bin/constella-keychain
mkdir -p "$(dirname "$out")"
cp target/release/constella-keychain "$out"
codesign --force --sign "Constella Local Signing" --identifier local.constella.keychain "$out"
codesign -dv "$out" 2>&1 | grep -E 'Identifier|CDHash'
