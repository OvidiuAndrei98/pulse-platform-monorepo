// Package offers owns tier terms shared by the Studio and checkout handlers.
package offers

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"pulse-api/internal/abuse"
)

type Limits struct {
	StartsAt time.Time `json:"startsAt"`
	EndsAt   time.Time `json:"endsAt"`
	Limit    int32     `json:"limit"`
	PerOrder int32     `json:"perOrder"`
}

type Group struct {
	Limits
	Size            int32 `json:"size"`
	TotalPriceRon   int32 `json:"totalPriceRon,omitempty"`
	DiscountPercent int32 `json:"discountPercent,omitempty"`
	IndividualSales bool  `json:"individualSales"`
}

type Terms struct {
	GroupOffer   *Group  `json:"groupOffer,omitempty"`
	AccessPolicy *Limits `json:"accessPolicy,omitempty"`
}

type Input struct {
	Terms
	AccessCode        string `json:"accessCode,omitempty"`
	ClearGroupOffer   bool   `json:"clearGroupOffer,omitempty"`
	ClearAccessPolicy bool   `json:"clearAccessPolicy,omitempty"`
}

var ErrInvalid = errors.New("INVALID_TICKET_OFFER")

func (l *Limits) valid(start, end time.Time) bool {
	return l.PerOrder > 0 && l.Limit >= l.PerOrder && !l.StartsAt.Before(start) && !l.EndsAt.After(end) && l.StartsAt.Before(l.EndsAt)
}

func (l *Limits) Open(now time.Time) bool {
	return l != nil && !now.Before(l.StartsAt) && now.Before(l.EndsAt)
}

// Keep the accepted checkout currency grain (whole RON per group). Calculate
// the discount in bani and round once per group. Distribute remaining bani to
// the first members so an indivisible amount still adds up exactly.
func (g *Group) PriceBani(price int32) int64 {
	if g.TotalPriceRon > 0 {
		return int64(g.TotalPriceRon) * 100
	}
	discounted := int64(price) * int64(g.Size) * int64(100-g.DiscountPercent)
	return ((discounted + 50) / 100) * 100
}

func (g *Group) Amounts(price, quantity, groups int32) ([]int64, bool) {
	if g == nil || g.Size < 2 || g.Size > 8 || quantity < 1 || quantity > 8 || groups < 0 || groups > quantity/g.Size ||
		groups > g.PerOrder || (!g.IndividualSales && groups*g.Size != quantity) {
		return nil, false
	}
	amounts := make([]int64, 0, quantity)
	total := g.PriceBani(price)
	if total < 100 || total > int64(price)*int64(g.Size)*100 {
		return nil, false
	}
	for range groups {
		for i := range int64(g.Size) {
			bani := total / int64(g.Size)
			if i < total%int64(g.Size) {
				bani++
			}
			amounts = append(amounts, bani)
		}
	}
	for len(amounts) < int(quantity) {
		amounts = append(amounts, int64(price)*100)
	}
	return amounts, true
}

func Decode(group, policy []byte) (Terms, error) {
	var t Terms
	if len(group) > 0 && json.Unmarshal(group, &t.GroupOffer) != nil || len(policy) > 0 && json.Unmarshal(policy, &t.AccessPolicy) != nil {
		return Terms{}, ErrInvalid
	}
	return t, nil
}

func CodeDigest(protection *abuse.Protection, event pgtype.UUID, code string) []byte {
	code = strings.TrimSpace(code)
	if utf8.RuneCountInString(code) < 6 || len(code) > 96 {
		return nil
	}
	return protection.SubjectDigest("ticket_offer_code", event.String()+":"+code)
}

// Caller holds the event and tier locks. An omitted setting preserves the old
// configuration and secret. Explicit removal or rotation invalidates every grant.
func Save(ctx context.Context, tx pgx.Tx, protection *abuse.Protection, event, tier pgtype.UUID, in Input) error {
	var price, capacity, sold, reserved int32
	var group, policy []byte
	var start, end time.Time
	err := tx.QueryRow(ctx, `SELECT price_ron,capacity,tickets_sold,start_sales,end_sales,group_offer,access_policy,ticket_groups_reserved(id)
	 FROM ticket_types WHERE id=$1 AND event_id=$2`, tier, event).Scan(&price, &capacity, &sold, &start, &end, &group, &policy, &reserved)
	if err != nil {
		return err
	}
	old, err := Decode(group, policy)
	if err != nil {
		return err
	}
	g, p := in.GroupOffer, in.AccessPolicy
	if in.ClearGroupOffer && g != nil || in.ClearAccessPolicy && (p != nil || in.AccessCode != "") {
		return ErrInvalid
	}
	if g == nil && !in.ClearGroupOffer {
		g = old.GroupOffer
	}
	if p == nil && !in.ClearAccessPolicy {
		p = old.AccessPolicy
	}
	if g != nil {
		if !g.valid(start, end) || g.Size < 2 || g.Size > 8 || g.PerOrder > 8/g.Size || g.Size > capacity || g.Limit < reserved ||
			g.TotalPriceRon < 0 || g.DiscountPercent < 0 || g.DiscountPercent >= 100 || (g.TotalPriceRon == 0) == (g.DiscountPercent == 0) ||
			g.PriceBani(price) < 100 || g.PriceBani(price) > int64(price)*int64(g.Size)*100 {
			return ErrInvalid
		}
	}
	if p != nil {
		if !p.valid(start, end) || p.PerOrder > 8 || p.Limit < sold || g != nil && (p.PerOrder < g.Size || !g.StartsAt.Before(p.EndsAt) || !p.StartsAt.Before(g.EndsAt)) {
			return ErrInvalid
		}
		if in.AccessCode != "" {
			digest := CodeDigest(protection, event, in.AccessCode)
			if len(digest) == 0 {
				return ErrInvalid
			}
			if _, err = tx.Exec(ctx, `INSERT INTO ticket_offer_codes(ticket_type_id,event_id,code_digest) VALUES($1,$2,$3)
			  ON CONFLICT(ticket_type_id) DO UPDATE SET code_digest=EXCLUDED.code_digest,generation=gen_random_uuid()`, tier, event, digest); err != nil {
				return ErrInvalid
			}
		} else if old.AccessPolicy == nil {
			return ErrInvalid
		}
	} else if in.AccessCode != "" {
		return ErrInvalid
	}
	if in.ClearAccessPolicy {
		if _, err = tx.Exec(ctx, "DELETE FROM ticket_offer_codes WHERE ticket_type_id=$1", tier); err != nil {
			return err
		}
	}
	if g == nil && p == nil && old.GroupOffer == nil && old.AccessPolicy == nil {
		return nil
	}
	_, err = tx.Exec(ctx, `UPDATE ticket_types SET group_offer=$2,access_policy=$3 WHERE id=$1`, tier, g, p)
	return err
}
