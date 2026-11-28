// EXTENSION METHODS RESOLVE TO THE EXTENSION'S MEMBER.
//
// Dart resolves `x.extra()` to an extension method when the receiver's type does
// not declare `extra` and some in-scope `extension E on T` does. The analyzer
// kept the bare leaf with `receiverCause: receiverMemberOutsideRun`, so the row
// named nothing even when the extension was declared three lines above — while
// the extension's own member IS a published symbol (`ApiX.extra`), which is the
// declaration the call reaches.
//
// IN-FILE FIRST, THEN THE PROJECT INDEX: an extension symbol carries its `on`
// type as `metadata.targetType`; the index records the same fact as the
// extension's BASE and its members in `typeMembers`, so the lookup is invertible
// across files. AMBIGUITY IS REFUSED: two extensions on the same target that
// declare the same member are a specificity question this pass does not compute,
// so both are dropped and the bare leaf (with its cause) stands — pinned below.
// A `dynamic` receiver is the absence of a type and gets no extension lookup at
// all; its bare leaf and cause are pinned too.
class Api {
  void load() {}
}

extension ApiX on Api {
  void extra() {}
  int get sizeX => 0;
}

extension ApiY on Api {
  void extra2() {}
}

extension ApiZ on Api {
  void extra2() {}
}

void use(Api a, dynamic d) {
  a.load();
  a.extra();
  a.sizeX;
  a.extra2();
  d.extra();
}
