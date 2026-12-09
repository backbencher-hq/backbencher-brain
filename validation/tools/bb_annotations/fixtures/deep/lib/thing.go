package lib

// Go arm of the deep fixture: a note written against a Go symbol must round-trip
// with the same provenance fields, so the read door is not language-gated.
func ComputeTotal(items []float64) float64 {
	var total float64
	for _, v := range items {
		total += v
	}
	return total
}

type AccountService struct{}

func (a *AccountService) HandleRequest(id string) string {
	return "account:" + id
}

const OnlyGo = "go"
