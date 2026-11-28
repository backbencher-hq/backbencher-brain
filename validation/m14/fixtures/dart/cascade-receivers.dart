// CASCADES SPELL THEIR RECEIVER'S TYPE.
//
// A cascade section names no receiver: it is the expression the section hangs
// off (`b..write()`, `Buf()..write()`, `this..x`), and until now every cascade
// row was a bare leaf — ambiguous by construction, because `write`, `add` and
// `length` are declared by many classes. MEASURED: 6,202 cascade calls and 3,509
// cascade reads over 437 flutter/packages files; 105 + 150 in ProxiCall/lib.
//
// The receiver is read only when it is a SIMPLE value or a CONSTRUCTION. A
// cascade on a CALL RESULT (`make()..reset()`) has no type this pass can name,
// so it keeps the bare leaf WITH its declared cause (`receiverUnnamed`) rather
// than guessing the callee's return type; the same holds for a `dynamic`
// receiver. Both boundaries are pinned positively below, because they are the
// cases a wider rule would silently fabricate.
class Buf {
  Buf write(String s) => this;
  Buf add(int x) => this;
  Buf reset() => this;
  int get length => 0;
}

Buf make() => Buf();

void go(Buf b, dynamic d) {
  b..write('a');
  b..add(1);
  b..length;
  final c = Buf()..write('x');
  make()..reset();
  d..poke();
}
