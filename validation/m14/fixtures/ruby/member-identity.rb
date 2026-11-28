# frozen_string_literal: true

# MEMBER IDENTITY, TOP-LEVEL CONSTANTS AND THE OVERRIDE TARGET — the three statements this
# fixture pins, each of them measured as broken on the admitted population before 2026-11-28:
#
#   1. `VERSION = "1.0"` at file scope published NOTHING (no symbol, no export) while the
#      lane's own doc claimed the export surface is "top-level constants and defs";
#   2. `Child#handle` overrode `Base#handle` and the edge read `Child.handle -> Base.handle`,
#      a DOTTED target — 2,424 of 2,595 whole-population override rows classified
#      `unresolved` because a member published no `qualifiedName`, so no key space held the
#      spelling the edge used;
#   3. the class symbol carried its heritage ONLY in `metadata.superClass`, which nothing on
#      the resolution side reads (`brain_symbol.super_types` is built from `metadata.superTypes`).
VERSION = "1.0"

class Base
  def handle
    1
  end
end

class Child < Base
  def handle
    2
  end
end
