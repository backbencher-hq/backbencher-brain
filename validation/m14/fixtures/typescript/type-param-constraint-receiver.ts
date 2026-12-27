// Round-3 fixture (TS-A3-009) — a receiver typed by a TYPE PARAMETER resolves to its CONSTRAINT.
//
// `function put<T extends HasId>(t: T) { return t.id }` recorded the receiver type as the
// parameter name `T`, so the row carried `metadata.owner: "T"` — an owner no class-like
// declaration can be. The store's owner channel declines such a row (`ownerNotInPopulation`) while
// its name binding was already withdrawn for being owner-carrying, so the edge was LOST although
// `T extends HasId` states the concrete supertype every T has. An UNCONSTRAINED type parameter
// states nothing, so its row stays withdrawn (the proof bound).
//
// Contract: `t.id` inside `put<T extends HasId>` and `store.put(...)`/class-method params carry
// `owner: HasId`, `ownerEvidence: "param"` (constraint) with no unresolved marker; `f<T>(w: T)`
// with no constraint keeps the unresolved marker and no owner; no row anywhere carries an `owner`
// that is a type-parameter name.

interface HasId {
  id: number;
}

function put<T extends HasId>(t: T): number {
  return t.id;
}

class Store<T extends HasId> {
  putClass(t: T): number {
    return t.id;
  }
}

interface Worker {
  go(): void;
}

function viaMethodConstraint<T extends Worker>(w: T): void {
  w.go();
}

function unconstrained<T>(w: T): void {
  w.go();
}
