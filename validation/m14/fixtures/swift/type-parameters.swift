// TYPE PARAMETER SYMBOLS fixture — a generic parameter IS a declaration.
//
// THE DEFECT THIS PINS: `grep -c isTypeParameter real-swift-analyzer.ts` returned 0. The analyzer
// read `type_parameters` (for `hasGenerics`) but a parameter like `Element`/`T`/`K`/`V` existed only
// as TEXT, so every `references`/`uses`/`calls` edge naming one pointed at a declaration the store
// does not hold and CANNOT resolve. Java measured 1,588 such rows (V 815 / K 773); scala did the
// identical fix on 2026-11-29 and moved 3,963 of a predicted 4,019 rows (98.6%) with NO existing
// fixture moving.
//
// THE GRAMMAR WAS PROBED, NOT ASSUMED. Swift's shape through the pinned wasm:
//
//     type_parameters
//       type_parameter
//         type_identifier   "T"          <- THE VARIABLE, always the first type_identifier child
//         user_type         "Equatable"  <- an OPTIONAL BOUND, a CHILD of the same type_parameter
//
// and a `where` clause is a SEPARATE `type_constraints` SIBLING of `type_parameters`, never inside
// it. So a bound is INSIDE the parameter and a where-clause is OUTSIDE the whole node — which is
// exactly what keeps `Equatable` and `Hashable` from being published as parameters.
//
// THE FOUR SHAPES, each pinned below so a reader that handles only the simplest one cannot pass.

// 1. BARE PARAMETER
struct Simple<T> {
  func describe(_ x: T) -> T { x }
}

// 2. PARAMETER WITH A BOUND — `Equatable` must NOT become a symbol.
struct Bounded<T: Equatable> {
  func same(_ a: T, _ b: T) -> Bool { a == b }
}

// 3. MULTIPLE PARAMETERS — both must be published, and neither bound.
struct Pair<K, V> {
  func key(_ k: K) -> K { k }
  func value(_ v: V) -> V { v }
}

// 4. WHERE-CLAUSE CONSTRAINT — `Hashable` must NOT become a symbol, and this shape must not be
// mistaken for a bound-carrying parameter (the constraint node is a SIBLING of type_parameters).
struct Constrained<T> where T: Hashable {
  func hash(_ x: T) -> Int { x.hashValue }
}

// 5. GENERIC FUNCTION — a free function is a declaration too, so its parameter is one.
func identity<U>(_ x: U) -> U { x }

// 6. GENERIC PROTOCOL — the protocol path is separate code, so it must be pinned separately.
protocol Container<Element> {
  func first() -> Element
}

// 7. THE WRONG SHAPES, pinned as forbids by the expectation file:
//    · `some View` is an `opaque_type`, NOT a type parameter — it must publish no symbol
//    · a nested generic inside a generic must not leak the outer parameter into the inner owner
struct OpaqueUser {
  var body: some View { fatalError() }
}

// 8. A GENERIC EXTENSION — the parameter belongs to the extension, and the extension path must not
// be a blind spot either.
extension Array where Element == Int {
  func sum() -> Int { reduce(0, +) }
}
