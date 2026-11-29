// TYPE PARAMETERS ARE DECLARATIONS — the shapes that must and must not become symbols.
//
// THE VARIABLE IS A SYMBOL: `class Plain<T>`, `interface Container<T>`, `fun <T> identity(x: T): T`.
// NO GENERIC OBJECT SHAPE EXISTS: Kotlin FORBIDS a type parameter on an `object` ("objects cannot have
// type parameters"), so `object O<T>` is not a case this reader can or should cover. The object path in
// the analyzer is wired anyway for symmetry with class/interface/function, and the pinned wasm parses
// `object O<T>` as a `call_expression` with an ERROR node — i.e. the language-level prohibition shows up
// as a parse error, which is the grammar agreeing with the spec.
// THE BOUND IS NOT: `T : Any` / `T : Comparable<T>` must never publish `Any` / `Comparable` as a
// parameter — kotlin's bound is a `user_type` CHILD of type_parameter, so a named-children walk would
// publish it (this is the shape that caught swift, whose field lookup returned the bound itself).
// VARIANCE IS NOT A NAME: `out T` must yield `T`, never `outT`.
// A STAR PROJECTION IS NOT A PARAMETER: `List<*>` yields nothing.
// A WHERE CLAUSE IS NOT A PARAMETER: `where T : Comparable<T>` has T declared in the header only.

class Plain<T> {
    fun f(x: T): T = x
}

class Bounded<T : Any> {
    fun g(x: T): T = x
}

class Multi<T : Comparable<T>, U : Any> {
    fun h(a: T, b: U): T = a
}

class Box<out T>(val item: T)

class Sink<in T> {
    fun put(x: T) {}
}

interface Container<T> {
    fun get(): T
}

fun <K, V> pairOf(k: K, v: V): Map<K, V> = mapOf(k to v)

fun <U> identity(x: U): U = x

fun <T> whereFn() where T : Comparable<T> {}

fun starProjection(x: List<*>) {}
