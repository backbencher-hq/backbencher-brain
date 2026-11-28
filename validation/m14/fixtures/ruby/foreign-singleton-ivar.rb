# frozen_string_literal: true

# AN INSTANCE VARIABLE INSIDE `def <other-object>.name` IS THAT OBJECT'S, NOT THE CLASS'S.
#
# Found by the M12 differential, not by a fixture: rake's
# `test/test_rake_top_level_functions.rb` writes
#
#     def @app.called; @called; end
#     def @app.method_missing(*a, &b); @called ||= []; end
#
# and this lane published `TestRakeTopLevelFunctions.@called` — a confident statement about an object
# whose type no line in the file writes. It was the run's only MISSING row. Ruby's own rule is plain:
# inside `def @app.x`, `self` is `@app`, so `@called` is `@app`'s instance variable.
#
# THE CARVE-OUT MATTERS AND IS PINNED BELOW: a def's OWN RECEIVER is evaluated where the `def` is
# written — in the enclosing class — so `def @cfg.memo` still READS `Watcher.@cfg` (ruby/second-review's
# RB-K row). The rule is about the BODY, not the receiver.
class TestRakeTopLevelFunctions
  def setup
    @app = Object.new

    def @app.called
      @called
    end

    def @app.method_missing(*args, &block)
      @called ||= []
      @called << [args, block]
    end
  end

  def helper
    1
  end
end

class Watcher
  def hook(obj)
    def @cfg.memo
      2
    end
    obj
  end
end
