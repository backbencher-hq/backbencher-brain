// A method call spelled with a TURBOFISH wraps its callee in a `generic_function`
// node: `it.map::<u8, _>(..)`, `v.collect::<Vec<u8>>()`.
//
// The field-expression branch emits `uses` for a field READ, and its guard against
// call callees tested the IMMEDIATE parent (`node.parent?.type !== "call_expression"`).
// The plain call `self.parts.iter()` was guarded; the turbofish call was not, so it
// published `uses -> collect`: a METHOD name in a field-read slot, a relationship the
// language never states (a method is not a field) and a member the type may not have.
//
// `map` below is deliberate: it is a REAL field of Dial AND a method name on Iterator,
// so a name-based shortcut cannot pass this fixture.
pub struct Dial {
    pub map: u8,
    pub parts: Vec<u16>,
}

impl Dial {
    pub fn field_read(&self) -> u8 {
        self.map
    }

    pub fn turbofish_call(&self) -> Vec<u8> {
        self.parts
            .iter()
            .map::<u8, _>(|b| *b as u8)
            .collect::<Vec<u8>>()
    }
}
