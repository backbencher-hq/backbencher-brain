package main

func GoFunc(x int) int {
	return x + 1
}

type GoStruct struct {
	N int
}

func (g GoStruct) GoMethod() int {
	return GoFunc(g.N)
}
