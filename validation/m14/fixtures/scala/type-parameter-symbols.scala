// SDJ-15 (2026-11-29) — a TYPE PARAMETER is a DECLARATION, and `references -> A` must be able to
// find the thing it names.
//
// BEFORE: the analyzer published the type parameters only as `symbol.metadata.typeParameters`
// (a string list) while the declared-type walk emitted `references` edges TO those strings. The
// declaration existed as metadata and the edge pointed at nothing that could ever resolve — the
// lane's largest fixable class inside `references` (4,019 of 14,600 non-resolved rows on the
// cats-effect population, 27.5%).
//
// This file pins BOTH halves. The positive rows are what a revert breaks; the forbids are the
// wrong shapes a too-eager fix produces: a QUALIFIED name (`Box.A`), a decorated name (`+C`), or a
// symbol whose range sits on the DECLARATION instead of the variable.
//
// The bound siblings (`<: AnyRef`, `: Ordering`) are here on purpose: in scala's grammar a bound is
// a SIBLING that FOLLOWS the parameter it constrains, never a child of it, so a reader that takes
// "the named children of type_parameters" as parameters would publish `AnyRef` and `Ordering` as
// type parameters of this class. That is the defect this file's forbids catch.

package p

class Box[A, B >: Null, +C] {
  def map[D](f: A => D): D = f(v)
  def rank[E <: AnyRef](e: E): E = e
}

class Votes[T: Ordering]

trait Service[F[_]] {
  def run[G](t: G): F[G]
}
