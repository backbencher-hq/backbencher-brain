package main

import "fmt"

type Server struct{ name string }

// used from another file
func UsedHelper() string { return "used" }

// genuinely unreferenced
func DeadFunction() string { return "dead" }

// method used externally through the type
func (s *Server) Serve() string { return s.name }

func main() {
	fmt.Println(UsedHelper())
	s := &Server{name: "x"}
	fmt.Println(s.Serve())
}
