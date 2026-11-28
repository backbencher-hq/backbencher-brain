# frozen_string_literal: true

# THE LANGUAGE-NAMESPACE CITATION — `Hash.new` constructs the CORE `Hash`, `Set.new` the standard
# library's `Set`, and neither is a name this project is expected to declare.
#
# MEASURED before the citation existed: 1,359 `instantiates` rows on the admitted population read
# `unresolved`, naming classes the interpreter itself defines — Class 578, OpenStruct 187, Hash 109,
# StringIO 83, Object 64, Set 46 — because a per-file analyzer cannot see the language's own runtime
# in the key space.
#
# THE CLAIM IS `languageNamespace: [<name>, <Core|stdlib>]` WITH `languageNamespacePolicy:
# "strict-absent"`, so the arbiter reads it ONLY where the run publishes nothing under that name: a
# project that declares its OWN `Hash` keeps its own answer and the citation falls through (the cpp
# lane's `std::move` lesson, where an unguarded citation displaced 12,883 name-model resolutions).
#
# AND THE DECOYS ARE THE POINT: a project class (`Widget`) and a scoped path (`Other::Thing`) are NOT
# in either closed list, so they must carry no citation at all — a "capitalised identifier" heuristic
# would certify both, which is why the lists are closed sets with a stated membership rule.
class Widget
end

def build
  Hash.new
  Set.new
  File.new("x")
  Widget.new
  Other::Thing.new
end
