// THE INCLUDED SCRIPT — the file `import-and-use.fs` names with `#load "Other.fsx"`.
//
// It lives at the TOP LEVEL of the language's fixture directory because that is what the
// utterance means: `#load "Other.fsx"` resolves against the INCLUDING FILE'S OWN DIRECTORY, and
// `import-and-use.fs` sits in `fixtures/fsharp/`. A target resolved against the PROJECT ROOT
// instead would land one directory deeper, so this file's location IS the rule under test.
//
// IT IS NOT ITS OWN FIXTURE, and it cannot be: it sits beside `import-and-use.fs`, so the runner
// treats every `.fsx` in that directory as a project member and would demand an expectation for
// it. It is a DEPENDENCY of a fixture, not a fixture — which is why the `part_of` row's target is
// adjudicated by `import-and-use` (see that expectation's `correction_2026_11_29`).
//
// IT DECLARES ONE THING, so the file has a published surface of its own: a script's top level is
// the program, its `let` is a value of that program, and the file-scoped module symbol carries
// this file's project-relative path — the symbol the host's `part_of` target binds to.
let scriptValue = 42
