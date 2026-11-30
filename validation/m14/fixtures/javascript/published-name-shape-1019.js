// A NAME IN THIS GRAPH IS A KEY: it must be shaped like a name, so three shapes below must publish
// the name a reader would write rather than the source text they are spelled with.
class Iterable1 {
  [Symbol.iterator]() { return this }
}

class Private1 {
  #count = 0
  bump() { return ++this.#count }
}

// CONTROL: a computed key that is a RUNTIME VALUE names nothing — publishing `Symbol.for("x")`
// would put a call expression in the key space.
class RuntimeKey {
  [Symbol.for("edge-runtime.inspect.custom")]() { return 1 }
}

const it = new Iterable1()
const p = new Private1()
p.bump()
new RuntimeKey()
