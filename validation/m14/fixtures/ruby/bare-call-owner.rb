# frozen_string_literal: true

# THE BARE-CALL OWNER, BY LOCAL PROOF — `helper` inside `Report#render` is `self.helper`, and `self`
# is an instance of `Report`, which THIS FILE declares.
#
# MEASURED before the proof existed: 3,196 bare calls over the corpus carried `bareCall: true` and
# nothing else, of which **1,199 name a method the same file declares in the enclosing class**
# (`.tmp-rb/probe14.ts`). After the proof: 1,189 rows carry `ownerEvidence: "lexical-self"` — 941
# resolve through the store's owner channel and 248 decline because the enclosing class's NAME is
# declared more than once in the repository (probe16: 543 unique, 646 duplicated), which is the
# honest NULL this programme prefers to a name-model bind it cannot check.
#
# THE RULE IS NARROW ON PURPOSE, and the refuses below are the contract:
#   · `missing_thing` is declared NOWHERE in the file — no owner, and the row stays an honest gap;
#   · `other_helper` is declared in ANOTHER class of the same file — a bare call cannot reach it;
#   · `toplevel_helper` is called from a top-level `def`, whose `self` is `main`, not a class.
class Report
  def render
    helper
    missing_thing
    other_helper
  end

  def helper
    "h"
  end
end

class Other
  def other_helper
    "o"
  end
end

def toplevel
  toplevel_helper
end

def toplevel_helper
  "t"
end
