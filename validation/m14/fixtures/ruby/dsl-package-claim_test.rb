# frozen_string_literal: true

# THE TEST-DSL VOCABULARY CLAIM — `packageScope = {package, name}` for a receiverless call whose NAME
# and whose PROJECT both come from a gem's own test vocabulary.
#
# MEASURED, and this is the biggest number the lane moved: over the 958-file admitted population
# `calls` read 26,869 unresolved, and the dominant group was RSpec/Minitest vocabulary called with no
# receiver at all — `assert_equal` 4,797, `it` 3,242, `must_equal` 1,695, `describe` 1,412, `let` 946.
# That is a VOCABULARY wall, not a typing wall: the DSL is included into the example group by a gem no
# admission of `.rb` files can see, so no line in the file ever names the receiver.
#
# THREE GATES, EACH A FACT:
#   1. the NAME is in `RUBY_TEST_DSL` — a gem's own public vocabulary, a closed list with a stated
#      membership rule, so `helper_thing` below cannot be swept up for looking like a helper;
#   2. this FILE is test code (`spec/`, `test/`, `*_spec.rb`, `*_test.rb`) — the vocabulary is not
#      claimed in library code, where a same-named project method is far more likely;
#   3. the PROJECT's own manifest declares the gem (`Gemfile`, or a `*.gemspec`'s
#      `add_development_dependency` — which is where a library corpus puts its test framework).
#
# The arbiter reads a `packageScope` claim ONLY where the run declares nothing under that name, so a
# project member always wins, and a gem the manifest does not name reads UNVERIFIABLE — never
# verified. This file lives under a `_test.rb` name so gate 2 is satisfied by the file itself.
RSpec.describe "the claim" do
  it "prefers the vocabulary" do
    expect(1).to be(1)
    assert_equal 1, 1
    must_equal 2
    helper_thing
    Report.build
  end
end
