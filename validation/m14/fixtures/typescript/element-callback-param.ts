// Round-3 fixture (TS-A3-002) — an array-method CALLBACK parameter is an element of the array.
//
// `class W { go(){} }; function f(items: W[]){ items.forEach(it => it.go()) }` emitted the
// callback body's call with `typescriptUnresolvedReceiver` and no owner, although `items: W[]`
// states the element type and the `for (const it of items)` binding of the same array already
// gets the `element` owner. The callback's first parameter is typed as the element type of the
// receiver (`forEach`/`map`/`filter`/`find`/…).
//
// Contract: `it.go()` inside the callback gets `owner: W`, `ownerEvidence: "element"`, and NO
// unresolved marker. The controls: an explicitly annotated callback parameter keeps the `param`
// evidence, and an untyped element (not an array of a named type) keeps the unresolved marker.

class Widget {
  go(): number {
    return 1;
  }
}

function viaForEach(items: Widget[]): void {
  items.forEach((it) => it.go());
}

function viaMap(items: Widget[]): void {
  items.map((it) => it.go());
}

function annotatedParam(items: Widget[]): void {
  items.forEach((it: Widget) => it.go());
}

function unknownElement(items: unknown[]): void {
  items.forEach((it) => it.go());
}
