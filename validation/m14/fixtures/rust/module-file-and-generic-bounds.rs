// RUST-D33 — the two dependency sites the language states explicitly and this lane published
// nothing for until 2026-11-27.
//
// (1) A FILE MODULE. `pub mod files;` declares a module in THIS file whose body is ANOTHER file, so
//     the two files stand in a dependency relation. It publishes `imports` — the same kind a `use`
//     publishes — and NOT `part_of`: the fleet's L-2026-10-21-06 ruling puts `mod` out of `part_of`
//     because a module has its own scope and is resolvable as `x::item`, while a `part_of` fragment
//     shares the includer's scope and has no identity at all (the `include!` case). The edge's
//     target is the module NAME as written, and its honest terminal state is the FILE claim
//     (`importProjectFile`) the other import rows already use — statted before it is written, so the
//     arbiter can never refute it. In a bare fixture run (no project root) the claim is absent, which
//     is the safe answer: an unconfirmed claim is one the arbiter refutes.
//
// (2) A GENERIC PARAMETER'S BOUND. `<T: Repository<u8>>` names a trait the declaration depends on.
//     The declared-type pass skips every `type_parameters` subtree because a parameter LIST declares
//     its own names — and that skip took the BOUNDS with it, so a bounded parameter contributed
//     nothing. The bound's named types now publish `references` (metadata.genericBound), and the
//     parameter NAMES are excluded (a parameter is locally bound, not a dependency).
//
// WHAT MUST NOT HAPPEN, pinned below: an INLINE module (`mod inline_inner { … }`) is not a file
// dependency and publishes no `imports` row; a generic parameter is never its own reference.

use std::fmt::Display;

pub mod files;

pub mod nested {
    pub mod deeper;

    pub mod inline_inner {
        pub fn noop() {}
    }
}

pub trait Repository<T> {}

pub struct Service<T: Repository<u8>> {
    inner: T,
}

impl<T: Display> Service<T> {}

pub fn show<X: Clone>(x: X, y: u8) -> u8 {
    let _ = x;
    y
}
