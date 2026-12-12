package main

import (
	"fmt"
	"net/http"
	"os/exec"
)

// Positive control: a request value reaches a command. The engine MUST lead.
func handler(w http.ResponseWriter, r *http.Request) {
	target := r.FormValue("host")
	out, err := exec.Command("ping", "-c", "1", target).Output()
	if err != nil {
		fmt.Fprintf(w, "error")
		return
	}
	w.Write(out)
}
