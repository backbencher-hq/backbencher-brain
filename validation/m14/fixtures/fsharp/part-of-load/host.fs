// The `#load` DIRECTIVE — F#'s `part_of` construct (the R3 remedy, 2026-10-22).
//
// `#load "Other.fs"` is a TEXTUAL INCLUDE: the named file's source is compiled as part of
// THIS compilation unit. It is not a module — it shares this file's single scope, it imports
// nothing, and it cannot be resolved as a separate module. That is exactly the `part_of`
// contract (src/ast/types.ts:164-190) and exactly DART's `part 'x.dart'`.
//
// THE TARGET is the PROJECT-RELATIVE PATH of the file the directive names, resolved against
// the INCLUDING FILE'S OWN DIRECTORY, and the row carries `metadata.partRole: "library"`
// because F# has only one of Dart's two forms: the file carrying the directive is the host
// that INCLUDES the part.
//
// THE TARGET SPELLING WAS CORRECTED ON 2026-11-29 (final round), AND THE OLD ONE WAS NOT A
// PREFERENCE — IT WAS UNPRODUCIBLE. This fixture used to expect
// "fixtures/fsharp/part-of-load/Other.fs" (the harness's own pseudo path for `analyze()`).
// `run-fixtures.ts` stopped handing that pseudo path to the analyzer when the ruby lane made
// the runner pass PRODUCTION PARITY (`run-fixtures.ts:1036-1060`, 2026-11-28, commit
// `962f73d13`): the analyzer now receives an ABSOLUTE real path, so no real call can produce a
// `fixtures/...` spelling and the row went MISSING. The expectation is therefore the TRUE
// project-relative path of a real file in this directory, and `Other.fs` EXISTS now — a target
// that resolves, rather than a path string the store may or may not place.
//
// The fixture opts into `"projectRoot": true` and the runner supplies the file's own logical
// path (`fixtures/fsharp/part-of-load/host.fs`) beside that root. That pair is what makes the
// row publishable at all: with the root alone and an absolute path the two spellings cancel
// (`FS-P1b`, `real-fsharp-analyzer.ts` `fsharpTerminatedPath`), which was measured before it
// was fixed (`.tmp-probe/final/ab-projectroot.mts`).
//
// THE FORBID ROWS ARE THE POINT. A relabel that ADDS `part_of` without REMOVING the `imports`
// row would pass an expect-only fixture, and it would be wrong: one construct, two labels.
//
// THE MODULE COMES FIRST, and that is not a style choice: the wired grammar MIS-LEXES
// `#load` BEFORE a module declaration — `#load "a.fs"` then `module M` parses as
// `(fsi_directive_decl (string))` plus `(module_defn (ERROR (identifier) (identifier)) …)`,
// a file with an ERROR tree. `module M` then `#load "a.fs"` parses clean
// (`(named_module name: (long_identifier (identifier)) (fsi_directive_decl (string)) …)`), and
// that is the shape the corpus writes.
module Host

#load "Other.fs"

let value = 42
