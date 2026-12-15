# objective-c `calls` GAP — cause census and the one provable defect

Store: `.tmp-objc/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db`
Corpus: `<corpus-root>/bb_tests/repositories/afnetworking`
GAP population: **2,821** (census `p1-census.ts`, CLOSES). `calls` share: **1,950 (69.1%)**.

## Answer to the headline question: the message-send gap is NOT a defect

The 1,247-row `message-send-dynamic-dispatch` class — the largest single class — is **correct by
design and undecidable**, and the evidence is that the analyzer's own binding holds up when it is
actually testable:

| test | result |
|---|---|
| distinct selectors in the message-send gap | **298** |
| those whose selector is declared as a method/property symbol ANYWHERE in the corpus | **0** |
| those declared in the **same file** as the call site (the easiest possible bind) | **0** |

A selector that IS declared in-corpus binds. `validateResponse:data:error:` is declared twice
(`AFURLResponseSerialization.h:97`, `.m:110`) and 1 of its 16 call rows binds with the other 15
resolving in the ambiguous column; `responseObjectForResponse:data:error:` (8 symbols) and
`downloadImageForURLRequest:success:failure:` (2) bind the same way. The 298 unresolved selectors
are Foundation/UIKit/XCTest surface (`initWithURL:`, `URLWithString:`, `fulfill`,
`expectationWithDescription:`, `dispatch_*`) — receivers whose class the language decides at
runtime. **Methods DO publish** (see table); the `@interface`/`@implementation` methods are symbols,
so the "every selector is unbindable" hypothesis in the brief is **false** and is the finding's
most important negative.

### `brain_symbol` by `symbol_type` (store-wide)

```
method        861      enum_member    27
property      598      constant        8
class         225      enum            7
type          155      interface       7
variable       76      macro           4
function       71      constructor     1
extension      38      struct          1
module         34
```

## The 20-row sample, classified (sums to 20)

| # | cause | n | verdict |
|---|---|---|---|
| a | selector-style send, receiver type unknown | 12 | undecidable, not a defect |
| c | C function from a system/framework header | 5 | external, not a defect |
| d | **call through a LOCAL callable** (`success(task)`, `block(...)`) | 2 | **REAL DEFECT — fixed** |
| — | C function, in-corpus name but other file | 1 | resolver-side (out of scope) |

Examples — (a): `[expectation fulfill]`, `[NSUUID UUID]`, `[NSURL URLWithString:...]`.
(c): `SecPolicyCreateBasicX509()`, `dispatch_time(...)`, `XCTAssertEqual(...)`.
(d): `success(task)` at `AFHTTPSessionManager.m:150`, `block([NSArray array...], nil)` at `Post.m:56`.

## The defect (d) — and why it is provable rather than a guess

`success` is a **block parameter** (`void (^)(NSURLSessionDataTask *)success`). The analyzer already
proves this: `isBoundValue` (`:350`) binds method/block parameters into the value frame, and the
bare-read producer writes a `uses` row for **the very same token at the very same line** carrying
`localBinding: true`. The C-call branch then publishes `calls -> success` with only
`isCFunctionCall: true`, and the post-pass stamps it `callee-not-resolved-in-unit`. Two rows, one
source token, contradicting each other — and the metalabel is false, because the callee is not
"defined outside this translation unit", it is a local value that can never name a project
declaration.

Scope, measured on the store: **7 rows** carry the `if (success) { success(task); }` shape
(`success`/`failure`/`handler`/`custom_msgSend`). Small, but the reasoning generalises to every
block-callback idiom in the language, which is pervasive Objective-C.

**Fix** (`src/ast/real-objective-c-analyzer.ts`): the walker records `isLocalValueCallee` from the
existing `isBoundValue` proof; the post-pass converts it to `metadata.localBinding` — the same
marker the bare-read pass writes, which `parallel-indexer.ts` statement 2c-bis turns into the
`terminal-local-binding` binding policy. A label only; no target is ever set. File-scope functions
are excluded, because they are also in `globals` and are legitimately silent.

## Withdrawn arm, stated rather than hidden

An arm relabelling Apple system functions (`dispatch_async`, `Sec*`, `NS*`, `XCTAssert*`) as
`isExternalTarget` was written, measured at 624 rows with **0** false-external risk, and then
**WITHDRAWN**: `objc/generics-and-reason-codes` and `objc/field-invocation` pin
`calls -> dispatch_once` / `calls -> dispatch_async` with
`reasonCode: "callee-not-resolved-in-unit"`, and those authored pins are the lane's contract. The
arm would have made the fixture suite 10/17 instead of its 12/17 baseline. The remaining 624-row
external relabel is a genuine coverage question, but it requires the fixture pins to be re-authored
deliberately — it is not a fix this lane may make unilaterally.

## What was NOT fixed, and why

* **`callee-not-resolved-in-unit` for framework C calls (624 rows).** Correct name, missing
  external disposition; blocked by the pins above.
* **In-corpus callee declared in another file but unbound (62 rows, e.g. `AFUTHTTPBinOrgServerTrust`).**
  Resolver-side, not the analyzer: the analyzer emits the exact bare name, and cross-file binding
  is `parallel-indexer.ts`'s job (out of this lane's write scope).
* **Message send (1,247 rows).** Correct by design — see the evidence table above.

## Falsifiers and controls

`validation/second-lanes/objective-c/calls-gap-falsifier.ts` — 8/8 pass.

| check | goes RED when |
|---|---|
| `block-parameter-call-is-local-binding[success:22]` | the post-pass `localBinding` stamp is reverted |
| `block-parameter-call-is-local-binding[failure:25]` | same |
| `block-valued-local-call-is-local-binding[cb:30]` | same (also covers `AFCompletion cb = ^...;`) |

Controls (stay PASS under the revert, i.e. they do not reward a blanket claim):

| control | asserts |
|---|---|
| `control-absent-selector-not-laundered[doUnicornThing]` | a genuinely-absent selector stays a plain `dynamic-dispatch-selector` — no `isExternalTarget`, no `localBinding` |
| `control-message-send-never-claimed-external[setFormat:]` | a message send is never touched by the C-call arm |
| `control-in-unit-function-keeps-no-code[AFHelper]` | a same-unit C function keeps NO reason code |
| `control-system-c-function-keeps-pinned-code[dispatch_async|dispatch_get_main_queue]` | the withdrawn arm's behaviour stays pinned |

Measured revert: **5/8** (3 falsifiers RED) with the fix removed; **8/8** with it restored.

## Gate state

* `npx tsc --noEmit` → **exit 0**
* `validation/m14/fixtures/objc/` → **12/17 clean, identical to the pre-change baseline** (the 5
  failures are pre-existing M59.A7 near-miss pins, unrelated to `calls`).
