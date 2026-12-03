package pkg

import "testing"

func TestHelper(t *testing.T) {
	if Helper(2) != 4 {
		t.Fatal("bad")
	}
}
