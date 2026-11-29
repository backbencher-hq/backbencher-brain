# E9 — `renders`: a function that renders a TEMPLATE FILE. The exclusion this
# replaces said "grammar-absence", but the corpus carries 164 `.eex` templates
# and Mix's generator API consumes them; what was absent was a rule.
#
# The rule is a FILE CLAIM: the target is the template's project-relative path,
# written only after the file is stat-confirmed, so the arbiter can check it and
# can never refute it. Refusals are counted (`renderUnconfirmed`): an
# interpolated path is a value this pass cannot know.
defmodule TemplateRenders do
  @template "templates/demo.html.eex"

  def render_demo(assigns) do
    EEx.eval_file("templates/demo.html.eex", assigns: assigns)
  end

  def render_gitignore(binding) do
    Mix.Generator.create_file("templates/gitignore.eex", binding)
  end

  # NEGATIVE: an interpolated path names no file this pass can confirm.
  def render_dynamic(name) do
    EEx.eval_file("templates/#{name}.html.eex", [])
  end

  # NEGATIVE: a real file path, but the API is not a template API.
  def open_file do
    File.read("templates/demo.html.eex")
  end

  # NEGATIVE: a template API naming a file that does not exist.
  def render_missing do
    EEx.eval_file("templates/absent.html.eex", [])
  end
end
