// `super.<member>` READS — the second grammar shape the read arm was blind to.
//
// `this.count` parses as `(this) (selector (unconditional_assignable_selector …))`,
// but `super.count` parses as `(super) (unconditional_assignable_selector …)` with
// NO `selector` wrapper (probed against the pinned grammar; both shapes printed by
// `_tree-probe.ts`). The read arm fired only on `selector`, so every
// `super.field` / `super.getter` read published NOTHING while `super.method()` was
// already a `calls` row — a call keeps the `selector` wrapper.
//
// WHAT THIS FILE PINS, in both directions:
//   * a super FIELD read and a super GETTER read publish `uses` with the
//     DECLARING owner (`Base.count`, `Base.total`), not the subclass and not a
//     bare leaf;
//   * a COMPOUND assignment (`super.marks += 1`) is a READ (the value is read
//     before it is written) and each member is distinct so the per-edge dedup
//     cannot hide one behind another;
//   * a plain `super.zero = 5` is a WRITE and must publish nothing;
//   * `super.run()` keeps its `calls` row (regression pin — the call half was
//     already correct and must not move);
//   * a super read whose base is NOT in this file keeps the receiver spelling
//     and the `baseBeyondRunScope` claim (`ExternalThing.value`), the same
//     contract a receiver-typed read carries.
// MEASURED BEFORE THE FIX (the two checkouts this lane can walk whole): 412 reads
// over 225 ProxiCall/lib files, 2,813 over 643 flutter/packages files, every one
// invisible.
class Base {
  int count = 0;
  int get total => count;
  int marks = 0;
  int zero = 0;
  void run() {}
}

class Sub extends Base {
  void reads() {
    print(super.count);
    print(super.total);
    super.marks += 1;
  }

  void writeOnly() {
    super.zero = 5;
  }

  void callSuper() {
    super.run();
  }
}

class Shadow extends ExternalThing {
  void reads() {
    print(super.value);
  }
}
