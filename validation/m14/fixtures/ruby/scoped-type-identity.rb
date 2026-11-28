# frozen_string_literal: true

# SCOPED TYPE IDENTITY — what a type is CALLED from outside, and what ruby's own constant lookup
# resolves inside.
#
# `Shop::Item` and `Shop::Base` are DECLARED as leaves inside `module Shop` and their identity is
# leaf + scope (RUBD13), but the name a source writes when it refers to them from anywhere is the
# PATH. Before 2026-11-29 a class published no `qualifiedName`, so the store's strategy-1 exact match
# had no key for the spelling the source uses, and 558 `extends` rows were ambiguous on the admitted
# population (dominated by exactly this shape).
#
# AND THE INSIDE CASE IS A DIFFERENT RULE: `class Item < Base` inside `module Shop` names
# `Shop::Base` — ruby's constant lookup prefers the lexical scope — which the file PROVES here
# because it declares the name in that same scope. The edge is retargeted on that proof alone
# (`metadata.retargetedBy: "lexical-scope"`), never on a guess.
module Shop
  class Base
  end

  class Item < Base
  end
end

class Outside < Shop::Item
end
