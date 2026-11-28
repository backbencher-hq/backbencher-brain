// SWITCH-CASE PATTERN BINDINGS BIND FOR THE CASE BODY — an inline case has no block.
//
// `switch (o) { case (int a, int b): print(a); }` binds `a` and `b` for that case's
// statements. The scope trigger only merged a node's declarations for `block`/`function_body`,
// and an inline case body is not a block, so the bindings never entered `locals`: their reads
// fell through to the bare-identifier arm and published the plain name (`uses -> a`) instead
// of the family's binding spelling (`<callable>\\0<a>`). The same shape exists in a
// `switch_expression_case` (`int k => k`) and an inline `if (o case int n) print(n);`.
//
// The fixture pins the binding spelling; the BARE target is forbidden. A constant pattern
// test (`case 1:`) binds nothing and must stay a read/test, which is the regression the
// existing constant-pattern fixtures guard.
class Point {
  final int x;
  const Point(this.x);
}

void inlineCase(Object o) {
  switch (o) {
    case (int a, int b):
      print(a);
    case Point(x: var n):
      print(n);
  }
}

void inlineIfCase(Object o) {
  if (o case int n) print(n);
}

int inlineSwitchExpr(Object o) {
  return switch (o) {
    int k => k,
    _ => 0,
  };
}
