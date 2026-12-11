package main

import "fmt"

var X int = 100

func f() {
	X, y := 1, 2
	_, _ = X, y
	fmt.Println("f X =", X)
}
