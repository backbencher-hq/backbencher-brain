// A LOCAL BINDING'S TYPE IS THE ANNOTATION THE SOURCE WRITES — not an inference.
//
// `self.m()` and `Self::m()` already resolve to `<ImplType>::m` because the receiver's type is fixed
// at parse time. `fn run(p: &Parser) { p.parse() }` is the same kind of fact: the type is WRITTEN,
// one token right of the name, and the file that declares the member is right there. Publishing the
// qualifier turns an ambiguous member name (`parse`, `close`, `read` are declared on many types in
// any real project) into the exact key.
//
// The refusals below are the point of the fixture. A SHADOWED name may hold a different type at the
// call site, and a GENERIC PARAMETER is not a type at all — both keep the bare leaf.
pub struct Parser;

impl Parser {
    pub fn parse(&self) -> u8 {
        1
    }
}

pub struct Handle;

impl Handle {
    pub fn close(&self) {}
}

pub struct Reader;

impl Reader {
    pub fn read(&self) -> u8 {
        2
    }
}

fn other() -> Reader {
    Reader
}

pub fn run(p: &Parser) -> u8 {
    p.parse()
}

pub fn go() {
    let h: Handle = Handle;
    h.close()
}

pub fn shadow(r: &Reader) -> u8 {
    let r = other();
    r.read()
}

pub fn generic<T: Clone>(t: T) -> u8 {
    t.parse()
}
