# E11 — `part_of`: the QUOTED INCLUDE, which Elixir spells as a runtime Code call
# naming a PROJECT FILE. The fleet's rule (c/cpp/css): a quoted include of the
# project's own file is `part_of`; an angle include is another module's
# interface and stays `imports`. The `require`/`import` DIRECTIVES stay imports.
#
# The old ruling was "0 include tokens" — measured with a token grep, which
# cannot see a call. 252 literal-path sites exist in the admitted corpus.
defmodule FilePartOf do
  def load_helpers do
    Code.require_file("templates/helpers.exs")
  end

  # NEGATIVE: an interpolated path is a runtime value this pass cannot know.
  def load_dynamic(name) do
    Code.require_file("templates/#{name}.exs")
  end

  # NEGATIVE: a literal that names no file on disk is refused and counted.
  def load_absent do
    Code.compile_file("templates/absent.exs")
  end
end
