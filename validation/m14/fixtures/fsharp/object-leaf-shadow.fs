// FS-P22 (2026-11-29, the final review) — A FILE THAT DECLARES `Equals` IS NOT MAKING A PLATFORM CALL.
//
// THE DEFECT, found by reading the analyzer as a reviewer and confirmed by execution: the noise
// filter in front of `calls` dropped an application on its LEAF NAME ALONE whenever the name was
// one of .NET `Object`'s five members (`ToString`, `GetHashCode`, `Equals`, `GetType`,
// `ReferenceEquals`). That is a claim about the PLATFORM applied as a claim about SPELLING — and
// F# does not make that claim: `Equals` is an ordinary identifier, `[<CustomEquality>]` with
// `override this.Equals` is the idiomatic way to define structural equality, and a module-level
// `let Equals a b` is a normal helper.
//
// THE THREE HALVES, in one file so they are checked against each other:
//
//   1. DROPPED, correctly  — `Console.WriteLine` really is a platform call with no information,
//      and it must STILL be filtered. Without this row the fix would be "remove the filter",
//      which is a different and worse change.
//   2. EMITTED             — `Override.ToString()` and `Helper.Equals 1 2` name declarations THIS
//      FILE publishes, so the file has said the opposite of the platform claim. Their calls must
//      produce edges.
//   3. THE SHAPE THAT HID THE BUG — `let Equals a b` uses `function_declaration_left`, not a bare
//      `identifier`. A collector reading only the identifier form finds nothing, which is why the
//      member case emitted (its name IS reachable) while every ARGUMENT-TAKING `let` did not. The
//      `member this.Equals(o)` case below emitted before the fix; the `let` case did not. Both are
//      pinned here so neither can silently regress.
//
// WHY A FIXTURE AND NOT ONLY THE MUTANT: this defect was invisible to the whole fixture suite, the
// mutation suite, the completeness inventory and the incoming gate for the lane's entire history.
// A fix without a pin is a fix that can be reverted by the next refactor with every gate green.
module ObjectLeafShadow

open System

module Helper =
  // (3) THE SHAPE THAT HID THE BUG: an argument-taking `let` is a `function_declaration_left`.
  let Equals (a: int) (b: int) = a = b
  let NotFiltered (a: int) (b: int) = a = b

  let exerciseCurried () =
    // (2) EMITTED — both name declarations THIS FILE publishes. `Equals` is a platform name and
    // `NotFiltered` is not, so the pair proves the fix is about the DECLARATION and not about
    // having stopped filtering: the control would pass even if the filter were deleted.
    let shadowed = Equals 1 2
    let controlled = NotFiltered 1 2
    shadowed && controlled

type Holder() =
  // (3) THE MEMBER FORM. This one emitted even BEFORE the fix, because the member's name is
  // reachable through `property_or_ident` — which is exactly what made the bare `let` case look
  // like platform noise instead of a gap.
  override this.ToString() = "holder"
  override this.Equals(o: obj) = false
  member this.Mine() = 1

let useMembers (h: Holder) =
  // (2) EMITTED — a call to a member this file declares, under a platform name.
  let s = h.ToString()
  let eq = h.Equals(null)
  let mine = h.Mine()
  s, eq, mine

let usePlatform () =
  // (1) DROPPED, AND THAT IS THE CONTRACT — a real platform call carries no information this lane
  // can resolve. If the fix is ever widened into "delete the filter", this row fails.
  Console.WriteLine("platform call, deliberately not an edge")

let usePlatformPrintf () =
  // (1) THE SAME, FOR THE OTHER PLATFORM FAMILY — and this file is the only place it CAN be
  // asserted. `console-shadow.fs` declares `let printfn`, and a module-level `let` in F# is in
  // scope for the WHOLE FILE, so every bare `printfn` there denotes that declaration. A genuine
  // `printfn` therefore has to live in a file that declares none, which is this one.
  printfn "genuine printfn, deliberately not an edge"
