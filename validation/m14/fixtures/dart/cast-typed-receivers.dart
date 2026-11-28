// A CAST WRITES ITS TYPE IN THE INITIALIZER.
//
// `final a = d as Api; a.load();` types `a` exactly as `var a = Api()` does:
// the cast's type is written source, not an inference. The analyzer did not read
// it, so `a.load()` published a bare `load` with
// `receiverCause: receiverTypeUnknown` while `Api` sat three tokens away.
// MEASURED: 3,619 `as` casts in ProxiCall/lib, every one of them a receiver the
// pass could have named.
//
// Only a cast that IS THE WHOLE VALUE is read. A cast nested inside a larger
// expression (`(d as Api).field`) does not type the receiver, and the test below
// pins that boundary: the row it produces is the BARE call, not an invented
// owner.
class Api {
  int get size => 0;
  void load() {}
}

void use(dynamic d, Object o) {
  final a = d as Api;
  a.load();
  final b = (o as Api);
  b.size;
  final c = (o as Api).size;
}
