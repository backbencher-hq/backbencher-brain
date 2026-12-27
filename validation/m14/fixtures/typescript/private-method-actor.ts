// Round-2 fixture (TS-A2-001 / TS-A2-002) — a #private method is its own actor AND a declared member.
//
// Two defects measured on the round-2 probe (r2-candidates.ts priv-method-actor / priv-method-same-class-call):
//
//   1. THE BODY'S SOURCE WAS THE CLASS. `resolveRelationshipSymbol`'s method branch stripped the
//      declared `#` (`stripPrivatePrefix`) to look for a public method named `open`, matched
//      nothing, and fell back to the enclosing class — so `class Vault { #open() { helper() } }`
//      published `calls Vault -> helper` while the symbol is stored as `#open` and the JavaScript
//      twin attributes the same source to `#open` (`calls:#open->helper`). Contract: the call /
//      read inside a private method's body is sourced from the private method, NEVER the class.
//
//   2. `this.#other()` DID NOT GET A `this` OWNER. `classMemberNames` (the proof the C8/`this`
//      receiver branches use) was populated from public method names only — the name node is a
//      `private_property_identifier` and was not admitted — so `this.#other()` carried
//      `typescriptUnresolvedReceiver` with no `owner`, although the class declares `#other` one
//      line below. Contract: a `this.#private()` call inside the declaring class gets
//      `owner: Vault`, `ownerEvidence: "this"`, and NO unresolved marker.
//
// Authored before the fix; the positive rows are the two contracts and the forbid rows guard the
// pre-fix (wrong) shapes.

class Vault {
  #secret = 1;

  #open(): number {
    return helper();
  }

  #other(): void {
    void this.#secret;
  }

  #callOther(): void {
    this.#other();
  }
}

function helper(): number {
  return 2;
}
