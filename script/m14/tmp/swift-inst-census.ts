// THE `instantiates` CAUSE TABLE, and the vocabulary it justifies.
//
// The unresolved class on --repo=alamofire is 194 rows / 65 distinct names, EVERY ONE
// capitalized and platform-shaped. This file records the split, because a name the CORPUS
// DECLARES must not be cited: measured, `FileHandle` is declared twice across the five
// repos, so it is EXCLUDED from the vocabulary even though `strict-absent` would make it
// safe. `Self` is excluded for a different reason: it is a language keyword, not a type a
// platform supplies, so citing it would misdescribe the fact.
export const SWIFT_PLATFORM_TYPE_EXCLUDED: Record<string, string> = {
  FileHandle: "DECLARED 2 times across the five admitted repos — a project/wrapper type, not a platform fact. THE HIDING RISK, excluded on the census.",
  Self: "a language keyword, not a platform type. Citing it would misdescribe the fact; the name-model answer is the honest one.",
}
