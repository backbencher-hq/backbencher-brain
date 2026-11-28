// TYPE PROMOTION FROM A WRITTEN TEST.
//
// Dart promotes a local's static type inside the branch a test guards:
// `if (x is Api) { x.load(); }` and `if (x is! Api) { … } else { x.load(); }`.
// The language guarantees the promoted type is a subtype of the declared one, so
// reading it is sound with no inference. The analyzer did not: `Object o` stayed
// Object inside the branch, so every call published a bare leaf with
// `receiverCause: receiverTypeUnknown` while the type was written in the
// condition (1,415 `is` tests over 299 ProxiCall/lib files).
//
// Both branch spellings are pinned, the `else if` chain (whose promoted scope is
// its OWN branch, not the outer else), the while condition, and the boundary:
// the promotion is scoped to the branch, so the same read OUTSIDE the branch is
// the declared type again — pinned as a separate row below.
class Api {
  int get size => 0;
  void load() {}
}

class Impl implements Api {
  int get size => 1;
  void load() {}
}

void branchThen(Object o) {
  if (o is Api) {
    o.load();
    print(o.size);
  }
}

void branchNot(Object o) {
  if (o is! Api) {
    print(0);
  } else {
    o.load();
  }
}

void elseIfChain(Object o) {
  if (o is Impl) {
    print(1);
  } else if (o is Api) {
    o.load();
  }
}

void loopWhile(Object o) {
  while (o is Api) {
    o.load();
    break;
  }
}

void outside(Object o) {
  o.toString();
  if (o is Api) {
    print(1);
  }
  o.toString();
}

void negatedElseIf(Object o) {
  if (o is! Impl) {
    print(0);
  } else if (o is Api) {
    o.load();
  }
}
