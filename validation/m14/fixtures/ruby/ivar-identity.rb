# frozen_string_literal: true

# INSTANCE-VARIABLE MEMBER IDENTITY — `uses` was the lane's worst label by construction before
# 2026-11-29: 4,760 edges, **14 resolved and 4,746 unresolved**, every one an instance-variable read.
# The reason was structural rather than hard: an ivar IS a member of exactly one class and the class
# is the file's own lexical scope, but the analyzer published no symbol for it, so no key space could
# hold the target and no consumer could answer "what owns @balance".
#
# The rule is the asymmetry, not a guess: an ivar is DECLARED by its first assignment in the file,
# and a read-only ivar (one a framework DSL sets) gets NO symbol and its `uses` row stays an honest
# gap. Publishing a symbol at a READ site would put a declaration where the source has none.
class Account
  def initialize
    @balance = 0
  end

  def read
    @balance
  end

  def ghost
    @never_set
  end
end
