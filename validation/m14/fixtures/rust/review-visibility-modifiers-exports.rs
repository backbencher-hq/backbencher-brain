// Review 2026-12-26 (RUST-A-01/A-02/A-03/A-04/A-05): pins the batch-1 fixes.
#[macro_export]
macro_rules! exported_thing { () => {} }

pub(crate) struct Restricted {
    pub(crate) x: u32,
    pub(super) y: u32,
}

pub async fn async_fn() {}

const fn const_fn() {}

unsafe fn unsafe_fn() {}

pub enum PublicEnum { A }

pub trait PublicTrait {}

pub mod public_mod {}

pub const PUBLIC_CONST: u32 = 1;

pub type PublicAlias = u32;

trait MyTrait { fn m(&self); }

#[cfg(test)]
impl MyTrait for Foo { fn m(&self) {} }

struct Foo;
