# E3 — THE IDENTITY IS `Owner.name/arity`. Elixir dispatches on name AND arity,
# and this lane published the bare name, so every arity-overloaded function
# counted as several declarations of one name (855 of 15,316 qualified names;
# Path.join 2, Enum.reduce 2, Process.get 2, Kernel.raise 2).
#
# E3b: a default argument makes the compiler generate the LOWER arities too, so
# `fetch/2` with one default really has `fetch/1`. Those generated rows exist as
# symbols but are NOT members of their own right: contains/exports skip them.
defmodule ArityIdentity do
  def fetch(url, opts \\ []), do: {url, opts}
  defmacro twice(x), do: quote(do: unquote(x) + unquote(x))
  def same_name(a), do: a
  def same_name(a, b), do: {a, b}
end
