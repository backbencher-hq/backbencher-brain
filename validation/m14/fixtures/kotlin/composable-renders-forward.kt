package com.acme.compose.forward

// THE `renders` GATE'S SATISFIABILITY, pinned behaviourally.
//
// The emitter at real-kotlin-analyzer.ts builds its `composableNames` set by looping over the symbols
// ALREADY PUBLISHED at the moment the rendering function is visited — so a composable could only ever
// "render" a component DECLARED EARLIER IN THE SAME FILE. A FORWARD REFERENCE was invisible, which made
// the gate unsatisfiable for the ordinary shape: a screen is almost always written above the components
// it composes, and every real Compose file with a forward reference would publish nothing.
//
// This fixture is the red proof. `ForwardScreen` is declared BEFORE `LaterHeader` and `LaterBadge`, and
// both edges are expected. Before the two-pass fix this file produced ZERO renders edges.

@Composable
fun ForwardScreen(title: String) {
    LaterHeader()
    LaterBadge(title)
}

// Declared AFTER the renderer that composes them: the forward-reference case.
@Composable
fun LaterHeader() {
}

@Composable
fun LaterBadge(label: String) {
}

// A forward reference to a PLAIN function must STILL NOT be a render, even though the two-pass pass
// now sees the whole file: the marker, not the order, is what decides.
@Composable
fun ForwardPlainUser(raw: String) {
    LaterPlain(raw)
}

fun LaterPlain(raw: String): String = raw.trim()

// A composable that forwards to one declared earlier is the ordinary case and must keep working.
@Composable
fun BackwardUser() {
    LaterHeader()
}
