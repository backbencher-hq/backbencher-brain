// SDJ-20 (2026-11-29) — `decorates` was a MISSING EMITTER, not an absence.
//
// The instrument read `decorates: 0 edges`, and the brief's rule is that a 0 is either a real absence
// or a missing emitter and proving which is the finding. For scala it is the second, on three
// measurements: the grammar HAS the `annotation` node type (scala-grammar-inventory.json, 189 named of
// 455); the analyzer ALREADY reads them into `symbol.decorators`/`metadata.annotations` and has since
// M14 — the payload carried the data while no edge did; and the construct is common, not exotic:
// 359 declarations carry at least one annotation on cats-effect alone (@Benchmark 83, @tailrec 56,
// @deprecated 51, @static 42, @inline 39).
//
// THE DIRECTION IS THE FLEET'S (types.ts, corrected 2026-10-21 against three agreeing sources):
// source = the DECORATED declaration, target = the DECORATOR's name. Python :6991 and javascript
// :2953 emit both ways; this follows them.
//
// THE TARGET IS THE SHORT NAME. `@tailrec` -> `tailrec`, not `scala.annotation.tailrec`, because
// `annotationShortName` already normalises the `decorators` payload that way and the two channels must
// not disagree about one annotation; a dotted target would also name something the file rarely imports.

package p

@deprecated("use NewThing", "1.0")
class OldThing {
  @tailrec
  final def loop(n: Int): Int = if (n <= 0) n else loop(n - 1)

  @inline def fast(x: Int): Int = x + 1

  @volatile var flag: Boolean = false

  def plain(x: Int): Int = x
}

@org.example.Qualified("x")
class QualifiedAnnotated
