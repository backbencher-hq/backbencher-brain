// DOT SHORTHANDS — Dart's context-typed shorthand, which published NOTHING.
//
// `.red` / `.fromRGB(...)` take their TYPE from the CONTEXT, and the context is
// written in the source even though it is not repeated at the use:
//   * the declared type of the variable being initialized (`Color first = .red;`)
//   * the callee's NAMED parameter type (`paint(c: .blue)`)
//   * the callee's POSITIONAL parameter type (`draw(.red)`)
//   * a collection literal's single written type argument (`<Color>[.blue]`)
//   * the initializer's declared type, across a switch expression
//     (`Color picked = switch (n) { 1 => .red, _ => .blue };`)
//   * the grammar-recovery head of a generic construction
//     (`Box<int>.named()` — pinned by constructor-spellings)
//
// WHEN THE CONTEXT IS NOT WRITTEN THIS PASS PUBLISHES NOTHING: `var inferred = .red;`
// has no written type, and inventing one would be the owner fabrication the
// receiver contract forbids. That absence is deliberate and is why it is stated
// here rather than asserted with a count (a count would also pin every unrelated
// row in the file).
//
// A shorthand that is INVOKED is a construction when the member is a known named
// constructor or `.new`, a static-member CALL when the type declares that member,
// and otherwise keeps the receiver contract's spelling/claim.
enum Color { red, blue }

class Box {
  Box.fromRGB(int r);
  static Box make() => Box();
}

void draw(Color c) {}

void paint({required Color c}) {}

void use(int n) {
  Color first = .red;
  paint(c: .blue);
  draw(.red);
  var list = <Color>[.blue];
  Color picked = switch (n) { 1 => .red, _ => .blue };
  Box box = .fromRGB(1);
  Box made = .make();
  var inferred = .red;
}
