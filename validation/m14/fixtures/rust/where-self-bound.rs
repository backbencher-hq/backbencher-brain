// `where Self: Bound` — a predicate whose SUBJECT is the `Self` keyword rather than a name.
//
// The where-bound emitter publishes the SUBJECT of each predicate (R8/R16's rule, pinned by
// `where-clause-bounds-798`), and `Self` is a keyword: publishing it produced `references -> Self`,
// a target NO symbol in any project can ever have — the same name-surface class that removed
// `&mut ProcessBuilder` and `global` from name-bearing fields. MEASURED 10 rows over the admitted
// population (2026-11-27).
//
// The rule applied here is D2's, the same one the declared-type surface already follows: `Self`
// resolves to the ENCLOSING IMPL TYPE. In a trait body there is no impl type, so the honest state is
// ABSENCE (counted in `metadata.unattributedEdges`), never the literal.
pub struct Logger;

impl Logger {
    pub fn log(&self) -> usize
    where
        Self: Send,
    {
        0
    }
}

pub trait Sink
where
    Self: Sized,
{
    fn write(&self);
}

// A bound on a METHOD inside the trait is NOT a supertrait: `Self` there is the method's
// subject, so `extends` must not fire (the RUST-D44 control).
pub trait Task {
    fn run(&self)
    where
        Self: Send;
}
