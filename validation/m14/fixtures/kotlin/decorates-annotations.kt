@file:Suppress("unused")

package fixtures.annotations

import org.junit.Test

// A bare class with one annotation. The annotation sits under `modifiers > annotation`, and its
// name is the `user_type`'s LAST type_identifier — never the argument.
@Test
class SingleAnnotated

// TWO annotations on one declaration: each is its own `annotation` node under the SAME `modifiers`.
@SingleAnnotated
@Deprecated("gone")
class TwoAnnotated

// A fully-qualified annotation. The target must be the LEAF (`Test`), because the payload in
// `symbol.decorators` is already normalised by kotlinShortAnnotationName and the two channels
// must not disagree — a dotted target would also name something this file never imports.
@org.junit.Test
class FullyQualified

// AN ARGUMENTS case. `Suppress("X")` parses as constructor_invocation > value_arguments, so a
// reader that took "the last type_identifier under the annotation" would still be right here while
// a reader that took the annotation's TEXT or its value_argument would publish `X` or `"X"`.
@Suppress("X", "Y")
class WithArguments

// Annotation with a CLASS REFERENCE argument: `ExperimentalApi::class` must never become a target.
@OptIn(ExperimentalApi::class)
class WithClassArgument

// A MEMBER-LEVEL annotation: the decorated declaration is a function inside a class body, not a
// top-level type. Swift's fixture failed on exactly this shape, so it is pinned here.
class MemberHost {
    @JvmStatic
    fun decoratedMember() {}

    @Deprecated("old")
    val decoratedProperty: Int = 1
}

// An annotated PROPERTY at top level.
@Deprecated("legacy")
val annotatedTopLevel: Int = 2

// A TYPE-USE annotation inside a type argument. This is DELIBERATELY NOT a `decorates` edge: it
// annotates a TYPE OCCURRENCE, not the declaration `takesTypeUse`. A declaration-level decorator
// is written in the declaration's header and answers "what decorates this declaration"; a type-use
// annotation answers a different question and has no declaration to be the edge's source.
fun takesTypeUse(items: List<@Suppress("raw") String>) {}
