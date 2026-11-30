// THE INCLUDED PART — the file `host.fs` names with `#load "Other.fs"`.
//
// It exists so the `part_of` row's target is a file this checkout CAN PLACE. A fixture whose
// named file does not exist cannot tell "the directive resolved to a project file" from "the
// analyzer published a path string"; with the file here, the target is an admitted file.
//
// IT DECLARES EXACTLY ONE THING, and that is a measurement rather than a style choice: an F# file
// with NO declaration publishes no symbol for its own scope (`fsharp` prints the file-scoped
// module symbol for every file, but this one must also be readable as a PROJECT FILE BY THE
// STORE, and a file with no declarations is a file the index has nothing to say about). The
// declaration is a top-level `let`, so the loaded source contributes a VALUE to the host's
// single scope — which is what "a part shares the library's scope" MEANS in F#. It is not a
// module and not a type: those would create a name of their own and could be mistaken for a
// separate compilation unit, which is the one thing `part_of` exists to say this file is not.
let loadedPartValue = 42
