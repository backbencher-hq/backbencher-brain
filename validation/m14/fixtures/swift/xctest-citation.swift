// XCTEST RESERVED-NAME CITATION fixture — the lane's first external claim mechanism.
//
// THE DEFECT THIS PINS: this analyzer emitted NO claim of any kind (`languageNamespace`,
// `isExternalTarget`, `isStdlib`, `externalTarget` — zero occurrences), so every `calls` target the
// project does not declare was unresolvable BY CONSTRUCTION. The alamofire cause census
// (3,732 residual rows over 98 files) prices the cheapest slice: **781 rows (20.9%) from only FOUR
// distinct names** — expectation 390, waitForExpectations 333, wait 53, fulfillment 5.
//
// THE RULE, and the census that makes it evidence:
//   · `expectation`, `waitForExpectations`, `fulfillment` — declared NOWHERE as CALLABLES across the
//     five admitted swift repositories. The 281 `expectation` hits are all
//     `let expectation = XCTestExpectation(...)`, and a local is not a symbol (handleVariable returns
//     early on localScope, the C# LocalsAreNotSymbols rule). CLAIMED.
//   · `wait` (4 declarations) and `measure` (5) ARE real project functions. NOT CLAIMED — claiming
//     them would certify the project's own code as external.
//
// `strict-absent` IS THE SAFETY ARGUMENT, NOT DECORATION: the arbiter honours the claim ONLY where
// the run declares nothing for the target, so the second half of this fixture — a project that
// declares its OWN `expectation` — must still resolve to its own declaration and NOT be certified.

import XCTest

final class CitationTests: XCTestCase {
  // THE POSITIVES: three framework-only names, none declared in this file or this project.
  func testFrameworkHelpers() {
    let exp = XCTestExpectation(description: "x")
    waitForExpectations(timeout: 1.0)
    exp.fulfill()
    XCTFail("boom")
  }

  // THE NEGATIVE THAT MATTERS — HIDING RISK. This file declares its OWN `expectation` as a real
  // FUNCTION. The claim must fall through (`strict-absent`): the row must bind to THIS declaration,
  // never be certified external. A claim that swallowed this name would be the over-claim that
  // makes a citation a blanket excuse.
  func expectation(_ label: String) -> Int { label.count }

  func testLocalDeclarationWins() {
    _ = expectation("local")
  }

  // `wait` is deliberately NOT claimed because real projects declare it — this file declares one, and
  // the row must resolve to it rather than be certified. It is CALLED here so the row exists.
  func wait() -> Int { 0 }

  // CALLED FROM A DIFFERENT DECLARATION than the one that declares it, because the emitter pools by
  // (source, leaf, declarationLine) — calling it from its own body would dedupe into the declaring
  // method's pool and produce no row for this source at all.
  func testWaitIsNotClaimed() {
    _ = wait()
  }
}
