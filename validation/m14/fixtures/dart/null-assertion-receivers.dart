// NULL-ASSERTION RECEIVERS — `!` removes nullability, it does not remove the TYPE.
//
// `a!.load()` parses as `identifier a` + `selector(!)` + `selector(.load)` + `selector(args)`.
// The `!` is an anonymous token inside a member-less selector, and both the invocation-chain
// walk and the read arm took that token as the receiver: the call published a bare `load` with
// `receiverUnnamed` although `a`'s declared type is written one line above. `!` cannot change
// the static type; the receiver keeps it.
//
// The CHAIN half is the same defect one link out: `h.next!.load()` walks `next` (a field of
// `Holder` whose written type is `Api?`) and then the bang — the intermediate field's type is
// the receiver's type, so the call is `Api.load`.
class Api {
  int? size;
  void load() {}
}

class Holder {
  Api? next;
}

void assertParam(Api? api) {
  api!.load();
}

void assertRead(Api? api) {
  print(api!.size);
}

void assertChain(Holder h) {
  h.next!.load();
}
