// Round-4 fixture (TS-A4-002) — a class/interface FIELD annotation's type mention is ONE `uses`
// row, not two.
//
// `interface Id { x: number }; class C { field: Id }` emitted TWO `uses C -> Id` rows: the main
// usage pass's `isTypeReference` row AND the declared-type pass's `declaredTypeRole` row. The
// declared-type pass deduped `references` rows against the main pass through `alreadyPublished`
// but never tracked the `uses` surface, so the two uses rows both landed — the differential
// counted the duplicate as unexplained (oracle: one `uses C -> Id`).
//
// The OTHER declaration-owned positions stay a deliberate PAIR (the lead's ruling): an interface
// member / type alias / module-level annotation publishes `references X -> T` AND `uses X -> T`
// (`type-reference-uses-surfaces`, `type-alias-mentions-own-alias`). This fixture pins the one
// place the two surfaces overlap on the SAME label: a class field's `uses` row is published once.

interface Id {
  x: number
}

class Holder {
  field: Id
}

interface WithField {
  member: Id
}

type Alias = { nested: Id }

const moduleLevel: Id = { x: 1 }
