package pkg

import "xlang/scripts"

// BridgeOwner itself has no cross-language row; its method does.
type BridgeOwner struct {
	entry string
}

// MemberCallsJS is a METHOD of BridgeOwner and carries the cross-language row.
func (b BridgeOwner) MemberCallsJS() string {
	return scripts.Entry
}
