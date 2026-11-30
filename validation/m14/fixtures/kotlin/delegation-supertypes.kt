package fixtures.delegation

// KDJ-22: `by` DELEGATION IS THE ONE SUPERTYPE SHAPE THE DIRECT-CHILD SCAN MISSED.
//
// The grammar nests the delegated type one level deeper than the other two supertype forms:
//     class A : Speaker                      delegation_specifier > user_type
//     class A : Base()                       delegation_specifier > constructor_invocation > user_type
//     class A(d: Speaker) : Speaker by d     delegation_specifier > explicit_delegation > user_type
// `findChildByType` reads DIRECT children only, so the two branches that covered `: Speaker` and
// `: Base()` both returned null here — and `: Base(), Speaker by d` lost ONLY the delegated half.
//
// The delegated type IS a supertype the class conforms to: Kotlin's `by` makes the compiler generate
// every interface member, which is why KOTLIN-D2 itself called this "implements territory". So the
// expected edge is `implements` (a bare type with no constructor invocation), and for a delegated
// CLASS — `DatabaseConfig by DatabaseConfigImpl(builder)` — the existing ctor-call rule still applies.

interface Speaker {
    fun speak(): String
}

open class Base

// The plain case: the delegated type is an interface, so it is implemented.
class DelegatingHost(private val d: Speaker) : Speaker by d

// Delegation alongside a real base class: BOTH edges, and this is the shape that used to lose
// only the delegated half (`extends` was emitted, `implements` was not).
class MixedHost(d: Speaker) : Base(), Speaker by d

// A `by` clause whose DELEGATE EXPRESSION is a NEW instance — `Config by ConfigImpl(b)`. Note which
// name is the SUPERTYPE: it is `Config` (bare, no constructor invocation in the supertype position),
// so the edge is `implements`. The `ConfigImpl(b)` is the delegate EXPRESSION and is never a target:
// the class conforms to `Config` and hands the work to an instance of `ConfigImpl`.
class ConfigHost(b: Builder) : Config by ConfigImpl(b)

interface Config

class ConfigImpl(b: Builder) : Config

class Builder

// An `object` can delegate too, and an object is not a class_declaration in this grammar.
object ObjectHost : Speaker by object : Speaker {
    override fun speak(): String = "obj"
}

// The impostor: a PROPERTY delegate (`val x by lazy {}`) is NOT a mixin and NOT a supertype. It has
// no delegation_specifier and no supertype chain at all, so it must produce neither edge.
class PropertyDelegateHost {
    val lazyValue: Int by lazy { 42 }
}
