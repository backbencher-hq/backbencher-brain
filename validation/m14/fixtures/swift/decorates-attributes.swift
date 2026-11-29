// `decorates` — THE MISSING EMITTER fixture (boom round, 2026-11-29).
//
// THE DEFECT THIS PINS: `grep -c decorates real-swift-analyzer.ts` returned **0** for the entire
// analyzer, so the gate read `decorates 0` on a language where Swift ATTRIBUTES are everywhere.
// That was a MISSING EMITTER, not an absence. The census that proves it, over alamofire's tracked
// `Source/` files: **567 attribute occurrences across 11 distinct names** — `@escaping` 153,
// `@Sendable` 152, `@available` 82, `@discardableResult` 68, `@preconcurrency` 67, `@unchecked` 23,
// `@autoclosure` 9, `@_disfavoredOverload` 6, `@_spi` 5, `@unknown` 1, `@_exported` 1. A SwiftUI
// project adds `@State`, `@Published`, `@ObservedObject`, `@EnvironmentObject`, `@MainActor`,
// `@propertyWrapper`, `@objc`, `@IBOutlet`. Groovy recovered 13,961 rows by giving this label a
// citation; here the FIRST defect is simply that no edge was emitted at all.
//
// THE GRAMMAR WAS PROBED, NOT ASSUMED (`.swtmp/deco.swift` through the pinned wasm):
//
//     class_declaration
//       modifiers
//         attribute
//           user_type > type_identifier "MainActor"     <- the NAME lives here
//         visibility_modifier
//
// so an attribute is a child of the declaration's `modifiers` node and its name is the
// `type_identifier` under `attribute > user_type`. `@available(iOS 15.0, *)` carries its argument
// list INSIDE the attribute — the edge target must still be `available`, never the operands.

// 1. TYPE-LEVEL attribute, single.
@MainActor
public final class Store {
  // 2. PROPERTY-WRAPPER attributes — the SwiftUI family, and the reason `@State`/`@Published`
  //    matter: these are DECORATORS with real framework meaning, not comments.
  @Published private(set) var items: [String] = []
  @State private var flag = false

  // 3. STACKED attributes on one declaration: both must be emitted, and `@available`'s ARGUMENT LIST
  //    (`iOS 15.0, *`) must not leak into the target. This is the row that catches a naive
  //    "use the attribute's source text as the name" reader.
  @available(iOS 15.0, *)
  @discardableResult
  @objc public func save() -> Int { 0 }

  // 4. PARAMETER-LEVEL attribute — `@escaping` is the single most common attribute in the corpus
  //    census (153 occurrences) and it sits on a PARAMETER, not a declaration. Swift params are not
  //    symbols in this analyzer, so this row pins that the emitter does not crash or invent edges
  //    for attributes it cannot attach.
  func load(then handler: @escaping () -> Void) { handler() }
}

// 5. GENERIC + attribute, so the attribute survives on a generic declaration.
@MainActor
struct GenericStore<T> {
  // 6. An attribute-bearing FUNCTION inside a generic type.
  @discardableResult
  func put(_ x: T) -> Bool { true }
}

// 7. @propertyWrapper itself — an attribute on a TYPE whose name is also a declaration, which is the
//    case where a claim would be WRONG (the project declares `Wrapper` itself).
@propertyWrapper
struct Wrapper<T> {
  var wrappedValue: T
}

// 8. ENUM with an attribute: the enum path must not be a blind spot either.
@frozen
enum Direction {
  case up
  case down
}
