// RUST-D32 — THE RESOLUTION CLAIMS a per-file analyzer can honestly make, one of each kind.
//
// A name whose declaration lives outside the run cannot RESOLVE, and the honest terminal state is a
// claim the arbiter can CHECK. Three classes, and this fixture pins all three (the `packageScope`
// one needs a manifest, so it is pinned by `claim-census.mts` over a synthetic project instead —
// a bare fixture run has no project root and therefore emits no manifest claim at all):
//
//   1. `importedName` — the target is a name THIS FILE's own `use` binds in the same module scope:
//      `HashMap` from `std::collections`, `Serialize` from `serde`, `instrument` from `tracing`.
//      Verified from the run's own import evidence (`metadata.importedBindings`), never resolved.
//   2. `languageNamespace` with `languageNamespacePolicy: "strict-absent"` — a built-in ATTRIBUTE
//      (`derive`) or a STANDARD-LIBRARY PRELUDE name (`Vec`): a closed, documented language list,
//      and a project that declares the name itself keeps its own resolution (strict-absent).
//   3. the third class, `packageScope` (the written path's root is a dependency of the file's own
//      Cargo.toml), is pinned by the census instrument because it needs a manifest.
//
// WHAT MUST NOT HAPPEN: a name this file DECLARES is never claimed (a claim may not displace a real
// declaration), and a METHOD call's leaf is never claimed as an imported name — `value.method()`'s
// `method` is a member, not a scope name.

use std::collections::HashMap;
use serde::Serialize;
use tracing::instrument;

#[derive(Serialize)]
pub struct Config {
    map: HashMap<String, String>,
}

#[instrument]
pub fn load(name: &str) -> usize {
    name.len()
}

pub fn collect(items: Vec<u8>) -> u8 {
    items.first().copied().unwrap_or(0)
}

// ── THE 2026-11-27 CORRECTION TO THE PRELUDE LIST, and the blank alias (pinned here because they
// are the same object: a name the LANGUAGE puts in scope versus a name that is not there at all).
//
// `dbg!` and `format_args!` are `std::prelude` macros — the Rust reference's own prelude list — and
// were absent from the analyzer's CLOSED list, so every site read `unresolved` while the honest
// terminal state was a namespace claim (MEASURED 208 rows over the 2,532-file population).
//
// `use std::fmt as _;` imports the item ANONYMOUSLY: the dependency stands and no name enters the
// scope, so `items`/`importedBindings` must be EMPTY. 132 sites carried `["_"]` — a binding no Rust
// source can write (MEASURED 2026-11-27).
pub fn probe(v: u8) {
    dbg!(v);
    let _ = format_args!("{}", v);
}

use std::fmt as _;
