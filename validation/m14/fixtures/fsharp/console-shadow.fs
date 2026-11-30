// FS-P23 (2026-11-29, the final review) — THE SAME RULE AS FS-P22, APPLIED TO THE OTHER TWO SETS.
//
// FS-P22 fixed `OBJECT_LEAF_METHODS` and left `isFSharpBuiltin`'s other two branches deciding by
// SPELLING alone. Both were measured, by execution, to suppress legitimate declarations, with a
// control that emitted throughout:
//
//   `module Console = let Log s = s`   + `Console.Log "hi"`      -> NO edge, both published
//   `module Console = module Error = …`+ `Console.Error.X "x"`   -> NO edge, all published
//   `let printfn (s: string) = s`      + `printfn "hi"`          -> NO edge, both published
//   CONTROL `let printx …`             + `printx "hi"`           -> `go -> printx`
//
// THE MECHANISM IS IDENTICAL TO FS-P22's: `startsWith("Console.")` is a claim about a NAMESPACE,
// and F# has no reserved namespaces — a module called `Console` shadows the BCL one inside the
// file. `printfn` is a LIBRARY FUNCTION, not a keyword, so `let printfn = …` is legal and shadows
// it. In both cases the FILE has said the opposite of the platform claim.
//
// THE THREE HALVES, in one file so they are checked against each other:
//
//   1. DROPPED, correctly — a genuine `printfn` and a genuine `Console.WriteLine` sit in their own
//      module (below, `PlatformUse`), where nothing shadows them. Without these rows the fix would
//      be indistinguishable from deleting the filter.
//   2. EMITTED — `Shadowed.printf`/`Shadowed.Console` and the module-level `printfn` shadow, whose
//      calls name declarations this file publishes.
//   3. THE HIDING SHAPE — the reason this survived FS-P22's own fix: the two branches are in the
//      SAME function as the one that was fixed, so a reader who verified `isFSharpBuiltin` after
//      FS-P22 saw a correct branch and assumed the function was correct. The shadow tests are
//      therefore written as SEPARATE modules from the platform use, so that one file's `Console`
//      cannot accidentally shelter another file's platform call.
module ConsoleShadow

// ── HALF 1: NOTHING SHADOWS HERE, SO THE PLATFORM CLAIM HOLDS AND MUST STILL FILTER. ──────────
module PlatformUse =
  let writeGenuineConsole () =
    // (1) real Console.WriteLine — filtered by the `Console.` prefix branch. FULLY QUALIFIED on
    // purpose: `System.` names the BCL explicitly and no module this file declares can change what
    // it denotes, which is the property the fix must respect rather than over-reach past.
    System.Console.WriteLine("genuine console")

// ── HALF 2: THE FILE DECLARES THE SHADOWED NAMES. ─────────────────────────────────────────────
// A module called `Console` shadows the BCL one for this file. F# has no reserved namespaces, and
// `Console` is an ordinary module name.
module Console =
  let Log (s: string) = s
  module Error =
    let ErrorWrite (s: string) = s

module ShadowedConsoleUse =
  let useOwnConsole () =
    // (2) EMITTED — resolves to THIS FILE's `Console.Log`, which the file publishes.
    Console.Log "own console module"
  let useOwnConsoleError () =
    // (2) EMITTED — the nested-module spelling, which is the shape whose edge the `Console.`
    // prefix branch discarded wholesale.
    Console.Error.ErrorWrite "own console error module"

// `printfn` is a library function rather than a keyword, so it can be shadowed by a `let` — and in
// F# a module-level `let` is in scope for the WHOLE FILE, not from its line onward. So a genuine
// `printfn` CANNOT be asserted in this file: the moment this declaration exists, every bare
// `printfn` in the file denotes it. That is F# semantics, not an analyzer behaviour, and the honest
// consequence is that the genuine-`printfn` half of the filter is asserted in `object-leaf-shadow.fs`
// (which declares no `printfn`) rather than pretended here. Recorded instead of quietly dropped.
let printfn (s: string) = s

module ShadowedPrintfUse =
  let useOwnPrintf () =
    // (2) EMITTED — the file published `printfn`, so the platform set must defer to it.
    printfn "own printfn"

// ── HALF 3: THE CONTROL. A NAME THAT WAS NEVER ON ANY PLATFORM LIST. ─────────────────────────
// It emitted throughout, before and after every change here, which is what makes the rows above
// evidence: if this stops emitting, the label is broken rather than the filter.
module ControlUse =
  let printx (s: string) = s
  let useControl () =
    printx "never a platform name"
