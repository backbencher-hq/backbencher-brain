// MEMBER-EXPRESSION `instanceof` TYPES (JA-066) — `v instanceof ns.Thing` is a RECEIVER reference.
//
// `instanceof` publishes the right-hand type name; for a BARE `Thing` that name is the lexical
// binding. For a MEMBER `ns.Thing` the name alone cannot identify WHICH Thing is tested — the
// receiver is the evidence. Without it the store's name pass bound `v instanceof ns.Thing` to an
// unrelated local `Thing` (probe `.tmp-probe/instof-lead.mts`: `Thing@a_mine.js`). The analyzer now
// stamps the same unresolved-receiver evidence a member CALL carries; the owner withdrawal NULLs
// the name guess and binding-resolution re-attaches only an IMPORT-proven receiver.

class Thing {}

function bare(v) {
  return v instanceof Thing;
}

function member(v) {
  return v instanceof ns.Thing;
}
