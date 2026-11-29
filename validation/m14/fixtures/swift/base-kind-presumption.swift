// BASE-KIND PRESUMPTION fixture — the first base's kind, when this file cannot see it.
//
// THE DEFECT THIS PINS (measured, `swift-extends-split-probe.ts` over the 1,256-file draw):
// **452 of 1,336 `extends` edges (33.8%) name a type the corpus declares as a PROTOCOL** — an
// adoption published as a superclass. The mechanism is the first-base kind rule:
//
//     inFileKinds.get(base) ?? crossFileKinds?.get(base) ?? "class"
//
// A first base declared in ANOTHER FILE is unknown here, so it was silently presumed a class and
// published as `extends` at confidence 1.0 / evidenceClass `structural` — indistinguishable from a
// verified superclass. A WRONG LABEL IS WORSE THAN A MISSING ONE because a consumer acts on it.
//
// THE RULE THIS FIXTURE PINS:
//   · first base's kind KNOWN and a class  -> `extends`,  confidence 1.0, no reasonCode
//   · first base's kind KNOWN and a protocol -> `implements`, confidence 1.0, no reasonCode
//   · first base's kind UNKNOWN to this file -> the deterministic label still stands (the language
//     requires an answer) BUT the row now DISCLOSES the presumption: confidence 0.6 and
//     `reasonCode: "base-kind-presumed-class"`, which tier it `inferred` below the 0.7 line.
//
// WHAT IS NOT CHANGED: the LABEL. Guessing `implements` instead would mislabel every genuine
// cross-file superclass — the same defect in the other direction. The fix is disclosure, not a
// different coin flip.

import Foundation

// KNOWN AND A CLASS: LocalBase is declared right here, so `extends` is a fact.
class LocalBase {
  func handle() {}
}

class Verified: LocalBase {
  override func handle() {}
}

// KNOWN AND A PROTOCOL: LocalProtocol is declared right here, so the first base is an ADOPTION and
// must be `implements`, never `extends`.
protocol LocalProtocol {
  func adopt()
}

class Adopter: LocalProtocol {
  func adopt() {}
}

// UNKNOWN TO THIS FILE: `ExternalBase` is declared nowhere in this file. The deterministic rule says
// a class's first base is its superclass, so the label stays `extends` — but the row must SAY that
// the kind was presumed rather than seen.
class Presumed: ExternalBase {
  func handle() {}
}

// UNKNOWN AND THE CLAIM IS FALSE: `ExternalProto` is a protocol in the wider corpus (the 452-edge
// defect). This file cannot know that, so it publishes `extends` WITH the disclosure — which is the
// honest form. The forbid row below pins that the undisclosed 1.0 form is gone.
class MislabelCandidate: ExternalProto {
  func required() {}
}
