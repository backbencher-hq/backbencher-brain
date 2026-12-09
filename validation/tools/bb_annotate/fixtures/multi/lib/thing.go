package lib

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
