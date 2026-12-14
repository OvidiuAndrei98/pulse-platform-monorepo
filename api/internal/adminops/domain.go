package adminops

import (
	"context"
	"github.com/jackc/pgx/v5"
)

func (h *Handler) domain(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	switch f.View {
	case "controls":
		return h.controls(ctx, a, f, d)
	case "reports":
		return h.reports(ctx, a, f, d)
	case "summary":
		return h.summary(ctx, a, f, d)
	case "overview":
		if err := h.alerts(ctx, a, Filter{View: "alerts"}, d); err != nil {
			d.Unavailable = append(d.Unavailable, "monitor")
		}
		if len(d.Rows) > 10 {
			d.Rows = d.Rows[:10]
		}
		d.More = false
		if h.Env == "unknown" {
			d.Unavailable = append(d.Unavailable, "environmentMissing")
			return nil
		}
		if err := h.live(ctx, d); err != nil {
			d.Unavailable = append(d.Unavailable, "liveUnavailable")
		}
		return nil
	case "alerts":
		return h.alerts(ctx, a, f, d)
	case "orders":
		return h.orders(ctx, a, f, d)
	case "rules":
		return h.rules(ctx, d)
	case "events":
		return h.events(ctx, a, f, d)
	case "users":
		return h.users(ctx, a, f, d)
	case "promotions":
		return h.promotions(ctx, f, d)
	case "health":
		return h.health(ctx, d)
	case "search":
		return h.lookup(ctx, a, f, d)
	}
	return invalid
}
func (h *Handler) live(ctx context.Context, d *Dataset) error {
	rows, err := h.Pool.Query(ctx, `select e.id::text,e.title,e.organizer_id::text,count(t.id) filter(where t.is_validated)
 from (select * from events where status='published' and start_time<=now() and end_time>now() order by start_time desc limit 25) e
 left join orders o on o.event_id=e.id and o.status='completed' and (o.stripe_livemode=$1 or o.total_amount=0) left join tickets t on t.order_id=o.id
 group by e.id,e.title,e.organizer_id,e.start_time order by e.start_time desc`, h.Env == "live")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		r := Entry{Kind: "event", State: "liveNow", Destination: "events"}
		var n int
		if err = rows.Scan(&r.ID, &r.Title, &r.Organizer, &n); err != nil {
			return err
		}
		r.Facts = []Fact{{"scanned", num(n)}}
		d.add(r)
	}
	return rows.Err()
}
func (h *Handler) apply(ctx context.Context, tx pgx.Tx, a Actor, t Transition, d *Dataset) (string, error) {
	switch t.Action {
	case "preview", "activate":
		return h.control(ctx, tx, a, t, d)
	case "limits", "recipient":
		return h.config(ctx, tx, a, t)
	case "resend":
		return h.resend(ctx, tx, a, t)
	}
	return h.caseAction(ctx, tx, a, t)
}
