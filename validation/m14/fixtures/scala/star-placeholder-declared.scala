// SDJ-17 (2026-11-29) — the OTHER HALF, and the reason the guard is file-scoped rather than a
// blanket ban on `*`. `def *` is a perfectly legal Scala NAME and this file declares it, so
// every `*` here is a name and its edges must SURVIVE.
//
// The old comment's evidence for not touching `*` at all was `def *(x: Byte): Int` declared six
// times in scala/Char.scala. That evidence was right about the METHOD and was applied to the
// wrong position — this file is that method, and it pins that the fix did not cost it anything.
// The earlier blanket ban on `?` had exactly this defect (fixture scala/qmark-declared-is-a-name:
// a file declaring `type ?[A]` lost its real edges), so the shape of the guard is deliberate.

package p

class Scalable {
  def *(n: Int): Scalable = this
  def product(n: Int): Scalable = this * n
}

class Star {
  // a `*` that really IS a declared type name in this file
  def take(s: Star): Star = s
}
