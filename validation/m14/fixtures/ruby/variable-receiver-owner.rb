# frozen_string_literal: true

# THE VARIABLE RECEIVER, OWNED BY A LOCAL ASSIGNMENT THE FILE PROVES.
#
# `r = Report.new` then `r.render`: the call site names no type, but one line above the file writes
# exactly what `r` is. MEASURED before the rule: 2,196 calls over the admitted corpus take an
# identifier receiver whose variable has exactly one constant-construction assignment
# (`.tmp-rb/probe20.ts`), and `calls` read 18,706 unresolved.
#
# THE PROOF IS REFUSED unless it is unambiguous, and each refuse below is a contract:
#   · `twice` is assigned twice, so no line can be trusted to describe what the call sees;
#   · `shadow` is a BLOCK PARAMETER at the call site (`items.each { |shadow| shadow.render }`) — that
#     `shadow` is the block's, not the method's, and inferring the method's would be a wrong owner
#     wearing a proven one's clothes;
#   · `nowhere` is never assigned in this method at all.
class Report
  def render
    1
  end

  def go
    r = Report.new
    r.render

    twice = Report.new
    twice = Other.new
    twice.render

    shadow = Report.new
    items.each { |shadow| shadow.render }

    nowhere.render
  end
end

class Other
  def render
    2
  end
end
