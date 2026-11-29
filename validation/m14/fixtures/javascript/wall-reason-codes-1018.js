// Every member row this file emits that CANNOT resolve in-project must say WHY.
// One row per reason:
class Box {
  constructor() { this.value = 1 }
  read() { return this.value }        // owner-member: the class owns the member
}

const b = new Box()
b.read()                              // owner-member (known type)
document.addEventListener("x", () => {}) // host-global-receiver (WHATWG DOM)
mystery.call()                        // receiver-type-unknown (no stated type)
