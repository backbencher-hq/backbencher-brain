// SDJ-17 (2026-11-29) — the KIND-PROJECTOR PLACEHOLDER `*` in a type position is not a name,
// and THIS FILE DECLARES NO `*`, so the guard must fire.
//
// `*` is the third spelling of the same wildcard as `?` and `_`, left out of the guard on a
// measurement that stopped one case short. The analyzer's comment said: "193 `*` targets also
// resolve: `def *(x: Byte): Int` is declared six times over in library/src/scala/Char.scala.
// A literal ban here would delete 210 real edges." TRUE OF THE METHOD, FALSE OF THE PLACEHOLDER:
// a method `*` arrives through a method_value position and never reaches the type_identifier
// branch; the placeholder arrives exactly there, because the grammar parses it as a bare
// `type_identifier "*"` (probe: script/m14/tmp/scala-star-shape.ts) and never as a `wildcard`.
//
// MEASURED on cats-effect (462 files): 230 `references` rows carry the target `*` and the
// project declares `*` NOWHERE — 30 of them in Resource.scala alone. This file pins the
// suppression; its sibling star-placeholder-declared.scala pins the half that must SURVIVE.
//
// THE GUARD IS FILE-SCOPED, which is why the two halves are two files and not two classes.

package p

class Holder[F[_], B] {
  // `Kleisli[F, B, *]` is a type lambda whose third argument is inferred: it names nothing.
  def widen: Kleisli[F, B, *] = ???
  def self: F[*] = ???
}

class Kleisli[F[_], A, B]
