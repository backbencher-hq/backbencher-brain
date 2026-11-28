// CONSTRUCTION SPELLINGS — `.new`, the generic head, and the tear-off.
//
// Dart 3 writes a construction in four shapes and the analyzer read only two of
// them (`T()` bare-callee and `T.named()` with an IN-FILE named constructor):
//
//   Holder.new()          -> `(identifier) (selector (… new)) (selector (argument_part))`
//                            published `calls -> new` — a leaf no project declares —
//                            and NO instantiates.
//   Generic<int>.new()    -> `(constructor_tearoff) (selector (argument_part))`
//                            published only the tear-off's `references -> Generic`.
//   Generic<int>.named()  -> the grammar reads `<int>` as relational operators and
//                            the member as a `dot_shorthand`: published NOTHING.
//   Holder.new (no call)  -> a constructor TEAR-OFF, not a value read: published
//                            `uses -> new`.
//
// `.new` is the unnamed constructor's own spelling and is UNAMBIGUOUS — `new` is a
// reserved word and cannot name a member (the rule `isRealConstructor` already
// states), so every invoked `.new` is a construction. A named constructor is only
// claimed as a construction when this file declares that named segment (`Generic.named`
// below); an unknown `X.y()` keeps the call spelling the receiver contract defines.
class Holder {
  Holder();
  Holder.named();
}

class Generic<T> {
  Generic.new();
  Generic.named();
}

void use() {
  final a = Holder.new();
  final b = Generic<int>.new();
  final c = Generic<int>.named();
  final d = Holder.new;
  final e = Generic<String>.new;
}
