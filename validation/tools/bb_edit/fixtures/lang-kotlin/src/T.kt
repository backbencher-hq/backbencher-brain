fun computeTarget(x: Int): Int {
    return x + 1
}

fun computeCaller(): Int {
    return computeTarget(41)
}
