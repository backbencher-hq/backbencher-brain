package com.acme.misparse

class MisparseHost {
    // THE `def <T>` FORM. It does NOT parse as a method on the pinned grammar: with zero ERROR nodes
    // the wasm yields field_declaration("def <T> T") + constructor_declaration("f(T x)").
    // Nothing here may fabricate a field named `T` or a `references MisparseHost -> T` edge.
    def <T> T identity(T input) { input }

    // THE FORM THAT PARSES, for contrast: its type parameter IS published.
    <T> T plain(T value) { value }
}
