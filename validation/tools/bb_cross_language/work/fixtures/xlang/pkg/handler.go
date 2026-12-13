package pkg

import "xlang/scripts"

// Handler calls into the JavaScript bridge, which is a real cross-language import.
func Handler() string {
	return scripts.Entry
}
