// FS-P24 (2026-11-29, the final review) — A PREDEFINED NAME THE FILE DECLARES IS NOT PREDEFINED.
//
// THE THIRD INSTANCE OF THE ROUND'S DEFECT CLASS, and the last name-keyed predicate in this file.
// `PREDEFINED` is a set of PROGRAM NAMES (`int`, `string`, `seq`, `list`, `option`, …) used by the
// declared-type pass to say "this annotation names a language builtin, not a dependency". Read as
// a claim about the LANGUAGE it is true. Read as a claim about SPELLING it is false, because F# is
// free to declare any of those names — and a parser, an AST library or a domain type called `seq`
// or `option` is not exotic; it is what someone writing a language tool does first.
//
// MEASURED BEFORE THE FIX (`.tmp-probe/final/probe-three-preds.mts`), with the control that
// emitted throughout:
//
//   `type seq<'T> = { Items: 'T list }`   + `(x: seq<int>)`  ->  NO `references` edge
//   `type list<'T> = { Head: 'T }`        + `(x: list<int>)` ->  NO `references` edge
//   `type option<'T> = { Has: bool }`     + `(x: option<int>)`-> NO `references` edge
//   CONTROL `type Widget<'T>`             + `(x: Widget<int>)`-> `references: f -> Widget`
//
// The set is still the rule for names the file does NOT declare: `int`/`string`/`unit` resolve to
// the language's own types and carry no dependency, and `GenuineBuiltins` below asserts exactly
// that. What the set cannot do is overrule the file that published the name.
//
// THE THREE HALVES, in one file so they are checked against each other:
//   1. SILENT, correctly — annotations with names nothing here declares.
//   2. EMITTED          — annotations with names THIS FILE declares.
//   3. THE HIDING SHAPE — `seq` and `option` are declared in the SAME file as the genuine builtin
//      uses, which is the configuration a per-test probe would have missed: the fix must not be
//      file-wide-all-or-nothing, so both halves live together and are asserted separately.
module PredefinedTypeShadow

// ── HALF 1: NOTHING SHADOWS THESE, SO THEY ARE THE LANGUAGE'S OWN TYPES AND CARRY NO EDGE. ─────
module GenuineBuiltins =
  let intValue (x: int) = x
  let stringValue (s: string) (n: int) = s, n
  let arrayValue (xs: int array) = xs.Length
  let unitValue () = ()

// ── HALF 2: THE FILE DECLARES THE NAMES, SO THEY ARE ITS OWN TYPES AND DO CARRY EDGES. ────────
type seq<'T> = { Items: 'T list }

type option<'T> = { Has: bool }

// A SECOND declaration, so the edge is not just a self-reference inside the first type: the pass
// must reach a declaration that merely NAMES the shadowed type in an annotation.
type Wrapper = { Items: seq<int>; Flag: option<string> }

module ShadowedUse =
  let readItems (w: Wrapper) = w.Items.Items
  let readFlag (s: seq<int>) = s.Items

// ── HALF 3: THE CONTROL — a name that was never on the predefined list. ───────────────────────
// It emitted throughout, before and after the change, which is what makes half 2 evidence rather
// than a coincidence: if it stops emitting, the declared-type pass is broken and not the set.
type Widget<'T> = { Head: 'T }

module ControlUse =
  let readHead (w: Widget<int>) = w.Head
