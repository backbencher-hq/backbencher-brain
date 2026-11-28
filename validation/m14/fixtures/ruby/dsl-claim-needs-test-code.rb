# frozen_string_literal: true

# GATE 2 OF THE TEST-DSL CLAIM — the file itself must be TEST CODE.
#
# The same manifest (`validation/m14/fixtures/ruby/Gemfile` declares minitest and rspec) and the same
# vocabulary, in a LIBRARY file: no claim. This is not pedantry, it is the difference between a
# vocabulary wall and a laundering surface — in library code a receiverless `assert_equal` is far
# more likely a project method of another file than the gem's assertion, and the claim would then
# explain a name the project owns.
#
# The rule is the PATH (`spec/`, `test/`, `*_spec.rb`, `*_test.rb`), which is what the corpus's own
# layouts say and what `RUBY_LOAD_PATH_ROOTS` already treats as the test roots.
class Reporter
  def summarize
    assert_equal 1, 1
    describe "not a spec"
  end
end
