// MEMBER-EXPRESSION CONSTRUCTORS (JA-065) — `new ns.Thing()` is a RECEIVER reference, not a bare name.
//
// The edge target is the LEAF (TSD3 leaf identity), but the leaf alone cannot identify WHICH `Thing`
// is constructed: `new mapCaches.Hash(pairs)` bound to `Hash@lib/common/mapping.js` and
// `new Backbone.Model()` to a local `Model` via r2-bare-name before this. The analyzer now stamps
// the same unresolved-receiver evidence a member CALL carries, the store's owner withdrawal NULLs
// the name-pass guess, and binding-resolution re-attaches only the IMPORT-proven constructors
// (namespace / default / require). A BARE `new Thing()` keeps no marker and is unchanged.

class Thing {
  constructor() {
    this.kind = 'local';
  }
}

function bare() {
  return new Thing();
}

function member(ns) {
  return new ns.Thing();
}
