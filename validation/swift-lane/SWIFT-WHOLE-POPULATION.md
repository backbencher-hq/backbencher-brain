# SWIFT — WHOLE-POPULATION AXIS B VERIFICATION

Checker: `validation/swift-lane/verify_swift_population.py`
Store: `.tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db` (status `complete`)
Corpus: `.corpus3/swift-alamofire`

## Result — 0.00%, and the sample would have shipped a checker that could not fail

**0 WRONG of 3,727 decided**, over the whole checkable population.

| | value |
|---|---|
| resolved rows | 13,133 |
| checkable (non-`contains`) | 3,804 |
| excluded, non-swift target | 77 |
| **decided** | **3,727** |
| WRONG | 0 |
| UNVERIFIABLE | 0 |

The published figure was `0.00% (0 of 297)` — a **2.3% sample**. The population run first returned
**0.19%**, and all seven of those rows were checker gaps.

## The seven were ONE defect family, exposed only by the population

Both shapes are a Swift declaration preceded by something the modifier run could not cross:

```
Source/Core/Request.swift:88
    public private(set) weak var delegate: (any RequestDelegate)?
      -> `private(set)` contains parentheses; `(?:\w+\s+)*` stopped before `var`.   7 false WRONG
Source/Core/WebSocketRequest.swift:35
    @_spi(WebSocket) public final class WebSocketRequest: Request, @unchecked Sendable
      -> an attribute is not a word; the run stopped before `class`.                 1 false WRONG
```

Both are now admitted (`name(set)` modifiers and `@attr(...)` prefixes) and each fix was proved against
the source line before it was applied.

## A DEAD RULE WAS REMOVED RATHER THAN KEPT

An earlier version also accepted `leaf in decls[tp]`, where `decls` was built **from `brain_symbol`** —
the store's own symbol table. Every resolved row's target IS a symbol row in its own file, so that
disjunct was true unconditionally: **13,133 of 13,133**. It made the checker unfalsifiable.

That tautology was found independently on **three lanes** (elixir 2,907/2,907, swift 13,133/13,133,
clojure 12,874 of 16,586). The corpus text is now the only oracle; the store supplies the CLAIM, never
the VERDICT.

## Control

**40 wrong bindings planted → 40 detected.** Planted BOTH the target symbol and the spelling, because a
plant that repoints only the symbol is often still "declared" in the new file under the old name — that
mistake made an earlier control on another lane catch only 25 of 30 and look like a checker weakness
rather than a control defect.

## Limits

1. **Name presence is necessary, not sufficient.** Swift extensions split a type across files, so a
   member declared in `Extension+Foo.swift` and referenced from `Foo.swift` passes for the wrong reason.
2. **Overload selection is never checked.** The instrument asks whether the target file DECLARES the
   name, not whether the call site selects that particular overload.
3. One corpus.
