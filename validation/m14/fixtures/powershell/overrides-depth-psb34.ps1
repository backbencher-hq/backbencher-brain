# PS34 — `overrides` was UNTESTED AT DEPTH, which is not the same as correct.
#
# PSD8/PS34 recorded the chain walk as exercised only at hop 1: the whole admitted
# population carries 26 classes whose base chain resolves in-file, 22 of them at
# depth 1 and 4 at depth 2, and **0 classes at depth 3 or more, 0 transitive
# pairs**. So the loop's `break` on the nearest matching hop had never run against
# real code, and the one probe that did walk the chain reported a FALSE POSITIVE
# (it recorded a pair at every matching hop, so `class D : C : A` with `GetName` on
# both C and A produced `D -> A`, which the analyzer is right not to publish).
#
# This fixture is the missing test. It is a four-storey chain, and the assertions
# are chosen so that each of the three possible wrong matchers fails it:
#
#   (1) MATCH ONLY THE IMMEDIATE BASE  -> `Leaf -> Root` (hop 2) and
#       `Deeper -> Root` (hop 3) are absent, and the two positives below fail.
#   (2) WALK THE WHOLE CHAIN AND PUBLISH AT EVERY MATCHING HOP -> `Depper`'s
#       `Shared` publishes `Deeper -> Root` beside `Deeper -> Mid`, and the
#       forbid row for that edge fails. This is the probe's own defect, pinned.
#   (3) IGNORE THE `break` AND KEEP THE LAST MATCH INSTEAD OF THE FIRST ->
#       `Deeper`'s `GetName` is published against `Root` (correct) but
#       `Deeper`'s `Shared` is published against `Root` (wrong), and the
#       `Shared` forbid row fails while the `GetName` positive passes.
#
# The nearest-hop rule is the whole contract: PowerShell resolves `D.GetName()` to
# the nearest declaration in the chain, so an `overrides` edge that named a
# grandparent when the parent declares the member would describe a binding the
# language does not perform.

class Root {
    [int] GetName() { return 1 }
    [int] Shared() { return 2 }
}

# Mid declares `Shared` and NOT `GetName`, so one member shadows at hop 1 and the
# other has to climb past it. That asymmetry inside ONE class pair is what makes
# this fixture able to tell "climbs to the right hop" from "climbs to the last hop".
class Mid : Root {
    [int] Shared() { return 3 }
}

class Leaf : Mid {
    # hop 1 — Mid declares it, so this must NOT reach Root.
    [int] Shared() { return 4 }
    # hop 2 — Mid declares nothing, Root does.
    [int] GetName() { return 5 }
}

# A base with no members of its own, so the walk has to pass THROUGH it without
# either stopping there or being reset by it.
class Deep : Leaf {
}

class Deeper : Deep {
    # hop 2 through a memberless base — Deep declares nothing, Leaf does.
    [int] Shared() { return 6 }
    # hop 3 — Deep and Leaf both declare nothing, Mid nothing, Root does.
    [int] GetName() { return 7 }
}
