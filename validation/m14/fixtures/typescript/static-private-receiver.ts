// Round-3 fixture (TS-A3-005) — a STATIC `#private` field/method accessed on the class receiver.
//
// `class A { static #x = 1; static m(){ return A.#x } }` emitted `uses m -> #x` with
// `typescriptUnresolvedReceiver` and NO owner, although the class declares `#x` and the instance
// form `this.#x` already carries the `this` owner. The class-static receiver branch admitted only
// `property_identifier`/`identifier` property nodes; a static private member's property node is a
// `private_property_identifier`, so the proof never fired for `A.#x` / `A.#m()`.
//
// Contract: `A.#x` and `A.#m()` carry `owner: A`, `ownerEvidence: "class-static"`, and NO
// unresolved marker. The control: `A.zzz` (not a declared member) keeps no owner.

class Counter {
  static #x = 1;

  static #bump(): number {
    return 1;
  }

  static read(): number {
    return Counter.#x;
  }

  static call(): number {
    return Counter.#bump();
  }

  static unknown(): unknown {
    return Counter.zzz;
  }
}
