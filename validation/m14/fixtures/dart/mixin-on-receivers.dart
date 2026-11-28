// MIXIN `on` IS A MEMBER-RESOLUTION BOUND.
//
// `mixin M on Api` may only be applied to an Api subtype, so inside its body `this` IS an Api
// and the Api members are reachable. The `on` clause is a `references` row — a constraint, not
// inheritance — and the resolution walk consulted only heritage bases, so `load()` inside the
// mixin published a bare leaf with `receiverCause: receiverMemberOutsideRun` although the
// declaring type is named in the clause two lines above.
//
// The clause is NOT an `extends`/`mixes_in` edge: it stays `references{isMixinOn}`. Only the
// member-resolution bases gained it.
class Api {
  int size = 0;
  void load() {}
}

mixin M on Api {
  void run() {
    load();
    print(size);
  }
}

class Impl extends Api with M {}
