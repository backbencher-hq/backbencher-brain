package main

func computeTarget(x int) int {
	return x + 1
}

func computeCaller() int {
	return computeTarget(41)
}
