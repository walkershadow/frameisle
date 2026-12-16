package app

import "testing"

func TestRewardProductValidation(t *testing.T) {
	req := TopupProductRequest{Name: "item", Currency: "USD", AmountFen: 100000, CreditsMicrocredits: 110000 * CreditScale, RewardMicrocredits: 10000 * CreditScale, RewardDays: 90}
	p, err := topupProductFromRequest("id", "admin", req)
	if err != nil || p.RewardMicrocredits != req.RewardMicrocredits || p.RewardDays != 90 {
		t.Fatal(p, err)
	}
	req.RewardDays = 0
	if p, err := topupProductFromRequest("id", "admin", req); err != nil || p.RewardDays != 0 {
		t.Fatal(p, err)
	}
	for _, v := range []struct {
		amount int64
		days   int
	}{{0, 90}, {-1, 90}, {1, -1}, {1, 3651}, {req.CreditsMicrocredits, 1}} {
		req.RewardMicrocredits = v.amount
		req.RewardDays = v.days
		if _, err := topupProductFromRequest("id", "admin", req); err == nil {
			t.Fatal(v)
		}
	}
}
