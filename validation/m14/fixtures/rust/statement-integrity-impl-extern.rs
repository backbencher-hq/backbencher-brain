// Three statements about an `impl` block and an `extern` block, each of which the
// analyzer published INVERTED — as a row that says the opposite of what the source says.
//
// 1. A BLANKET IMPL names no type of this file. `impl<T: Copy> Describe for T` implements
//    Describe for every T, but `T` is a generic PARAMETER: it may not be a container
//    identity (`T::r#impl`), a `contains` source, or an `implements` source.
//
// 2. A NEGATIVE IMPL states that the type does NOT implement the trait. `impl !Send` is
//    the opposite of an `implements` edge, so it publishes none.
//
// 3. A declaration inside `extern "C" { .. }` is a symbol the LINKER provides. `pub fn
//    strlen` there is not this file's publication, so it is not an export of this file.
pub trait Describe {
    fn describe(&self) -> usize;
}

impl<T: Copy> Describe for T {
    fn describe(&self) -> usize {
        1
    }
}

pub struct Unsendable;

impl !Send for Unsendable {}

impl Clone for Unsendable {
    fn clone(&self) -> Unsendable {
        Unsendable
    }
}

extern "C" {
    pub fn strlen(s: *const u8) -> usize;
    pub static errno: i32;
}

pub fn len_of(s: &[u8]) -> usize {
    unsafe { strlen(s.as_ptr()) }
}
