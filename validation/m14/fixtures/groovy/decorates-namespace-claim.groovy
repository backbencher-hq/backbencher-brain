package com.acme.groovy

// A PROJECT-DECLARED annotation type. This is exactly the name a citation must NOT certify:
// the project owns it, the name model must bind it, and `strict-absent` is what makes the
// claim fall through to the project's own declaration.
@interface ProjectMarker { }

// A LIBRARY annotation with no declaration anywhere in this project and none in the corpus —
// `@Override` is a Groovy/JVM language annotation.
class Cited {
    @Override
    String toString() { "cited" }

    @ProjectMarker
    def owned() { }

    @Deprecated
    def libraryToo() { }
}
