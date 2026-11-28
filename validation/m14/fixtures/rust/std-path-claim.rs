// THE SYSTEM-ROOT CLAIM (RUST-D47) and the MODULE-ALIAS PACKAGE CLAIM (RUST-D46).
//
// `std`, `core` and `alloc` cannot be shadowed by a crate, so a written path rooted at one of them
// names a symbol of the standard library — a fact the COMPILER checks, not this analyzer. `fmt` below
// is a local name this file binds to `std::fmt`, i.e. the same statement with the import as evidence.
// The decoy is a module THIS FILE declares: `mymod::Thing` is this project's own type, so no claim
// may say otherwise.
use std::fmt;

pub mod mymod {
    pub struct Thing;
}

pub struct Envelope {
    pub fields: std::collections::HashMap<u8, u8>,
    pub mine: mymod::Thing,
}

impl fmt::Display for Envelope {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let _ = self.mine;
        Ok(())
    }
}

pub fn describe(v: std::sync::Arc<u8>) -> usize {
    let _ = v;
    0
}
