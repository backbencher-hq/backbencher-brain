# SWIFT — the 0.00% was an instrument blind spot; the rate is 2.01%

Checker: `validation/swift-lane/verify_swift_population.py`
Falsifier: `validation/swift-lane/falsify_swift_population.py`
Store: `.tmp-un8/swift/projects/89ff532a…/brain.db` (`complete`, 157 files)
Corpus: `.corpus3/swift-alamofire`

## The blind spot

The published figure was **0.00% (0 of 3,727)**. It is **2.01% (75 WRONG)**.

`swift_declares(src, leaf)` searches the **WHOLE FILE**. So a `calls` row scored OK simply because a
symbol of that name appears *somewhere* in the target file:

```swift
Tests/Completion.swift:249   lock.lock()
  target file declares:      private let lock = NSLock()        <- line 47
```

The call is **not** to that `lock`. It resolves to `NSLock.lock`. The checker was measuring *"does the
name exist in the file"*, not *"is anything of that name **callable**"*.

This is the **same class of defect that made rust look 580× cleaner than it was** one round ago. Two
languages, one instrument bug shape: a name-presence test standing in for a callability test.

## The fix

The checker now reads the **target's own declaration line** from the corpus and asks whether it is
callable at all. Two shapes are refuted by the source line itself:

```
Source/Core/DataStreamRequest.swift:389   self.eventMonitor?.request(self, didParseStream: result)
  bound to:  public let request: URLRequest?        line 60   <- a stored property, not a function

Source/Core/DataStreamRequest.swift:314   request()  ... actually a getter `var request { lastRequest }`
Tests/Completion.swift:249                lock.lock()  where `lock` is `let lock = NSLock()`
```

**Legitimate and KEPT:** 58 of the 139 property-call rows are closure-typed properties invoked as
`stopObserving?()`. That is correct Swift and must not be withdrawn.

## Two checker bugs I introduced while fixing it — both caught immediately

| attempt | rule | false WRONGs |
|---|---|---:|
| 1st | "is a closure type" | **705** — flagged `override func awakeFromNib()` as non-callable |
| 2nd | + `func`, + closure | **89** — omitted enum case constructors, flagged `case stream(Result<...>)` |
| 3rd | `func` **or** closure **or** `case` constructor | **75** |

Both were visible in `wrong_samples` within one run. Neither was visible by reasoning about the code.
Final rule: **callable = a `func` declaration, a closure-typed property, or an enum `case` constructor**
— and a plain `let`/`var` stored property is none of those.

## Falsification

```
baseline: OK 3652 WRONG 75
RED  : replanted 60 rows at an absent name -> WRONG 75 -> 135 (caught 60)
PASS
```

An earlier planted control on the byte-identical store: **40 planted → 40 detected**, planting both the
symbol and the spelling.

## Why no Swift guard ships

A guard would have to key on the property's declared type. The store records `return_type` for only
**699 of 2,369** Swift properties and for **none of the 139** property-call targets, so a metadata-keyed
guard would be **inert** — exactly as the C# guard was (`scanned=49 withdrawn=0`, built, wired, and then
**removed** rather than shipped).

The correct fix is for the analyzer to record the property type. Until then these 75 rows are
**measured and published**, not silently withdrawn. Withdrawing them would also require re-indexing,
which would move the number without fixing the binding decision.

## The rule this establishes across languages

"Target kind is not a function" means **different things per language**, and the discriminator has to be
derived each time:

| language | a function-typed value … | evidence used |
|---|---|---|
| kotlin | **is** invocable (`val f: () -> Unit` → `f()`) | `return_type` in store (6,688/8,620) |
| rust | field is not invocable; no types recorded | analyzer emission site (`field_declaration`) |
| csharp | **is** invocable (`Func<>`/`Action<>`) but types rarely recorded | none reliable → guard removed |
| swift | **is** invocable (closure) but types not recorded | corpus declaration text (checker only) |
| clojure | **is** invocable — functions ARE vars (`println` is a `variable`) | nothing to refuse |

So a rule copied from Kotlin to Clojure would withdraw every Clojure function call. That is why each
language gets its own derivation and its own control.

## Limits

1. **No guard ships** — the 75 rows remain bound. This is a measurement correction, not a fix.
2. Name-presence plus callability is necessary, not sufficient: no protocol-witness resolution, no
   overload selection, no receiver-static-type check.
3. One corpus (Alamofire, 157 files).
4. The oracle is the corpus. `brain_symbol` supplies identity only and never a verdict.
