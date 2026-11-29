package com.acme.generics

class Box<T> {
    T value

    T get() { value }
}

class Bounded<T extends Comparable> {
    T item
}

class Pair<K, V extends Number> {
    K key
    V val
}

class WildcardHolder {
    // A WILDCARD IN TYPE-ARGUMENTS POSITION. `?` must never become a symbol: it is a placeholder, not
    // a declaration (scala removed 230 fabricated rows of exactly this shape).
    java.util.List<? extends Comparable> items
}

class GenericMethodHost {
    // The spelling that PARSES on the pinned wasm. `def <T> T id(T x)` mis-parses as a
    // field_declaration and emits no type_parameters at all — probed, and recorded in the analyzer.
    <T> T identity(T input) { input }
}
