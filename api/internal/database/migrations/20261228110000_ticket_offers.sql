-- +goose Up
-- Existing tiers remain public and individual. No secret is included in a
-- ticket_types projection. The code lookup key is scoped to the event.
ALTER TABLE ticket_types
 ADD COLUMN group_offer jsonb CHECK (group_offer IS NULL OR jsonb_typeof(group_offer)='object'),
 ADD COLUMN access_policy jsonb CHECK (access_policy IS NULL OR jsonb_typeof(access_policy)='object');
CREATE TABLE ticket_offer_codes (
  ticket_type_id uuid PRIMARY KEY REFERENCES ticket_types(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  code_digest bytea NOT NULL CHECK(octet_length(code_digest)=32),
  generation uuid NOT NULL DEFAULT gen_random_uuid(),
  UNIQUE(event_id,code_digest)
);

-- Orders retain one item per tier and quantity is always a person count.
-- Persist the exact charges and terms accepted at checkout. Old items with
-- NULL amounts continue through the existing unit_price_ron calculation.
ALTER TABLE order_items
 ADD COLUMN group_count integer NOT NULL DEFAULT 0 CHECK(group_count>=0 AND group_count*2<=quantity),
 ADD COLUMN offer_terms jsonb,
 ADD COLUMN unit_amounts_bani bigint[] CHECK (unit_amounts_bani IS NULL OR (
    cardinality(unit_amounts_bani)=quantity AND array_position(unit_amounts_bani,NULL) IS NULL
    AND 0<=ALL(unit_amounts_bani)));
CREATE INDEX order_items_offer_usage_idx ON order_items(ticket_type_id,order_id) WHERE offer_terms IS NOT NULL;
-- Compute active usage from the same reservation states as base inventory.
-- After acquiring the tier lock, PostgreSQL READ COMMITTED sees prior commits.
-- +goose StatementBegin
CREATE FUNCTION ticket_groups_reserved(tier uuid) RETURNS integer LANGUAGE sql STABLE AS $$
 SELECT COALESCE(sum(i.group_count),0)::integer FROM order_items i JOIN orders o ON o.id=i.order_id
 WHERE i.ticket_type_id=tier AND i.offer_terms IS NOT NULL AND o.status IN ('pending','completed')
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
 IF EXISTS(SELECT FROM ticket_types WHERE group_offer IS NOT NULL OR access_policy IS NOT NULL)
 OR EXISTS(SELECT FROM order_items WHERE offer_terms IS NOT NULL OR unit_amounts_bani IS NOT NULL)
 OR EXISTS(SELECT FROM ticket_offer_codes) THEN
   RAISE EXCEPTION 'Cannot remove protected tiers or accepted commercial terms';
 END IF;
END $$;
-- +goose StatementEnd
DROP FUNCTION ticket_groups_reserved(uuid);
DROP INDEX order_items_offer_usage_idx;
ALTER TABLE order_items DROP COLUMN group_count, DROP COLUMN offer_terms, DROP COLUMN unit_amounts_bani;
DROP TABLE ticket_offer_codes;
ALTER TABLE ticket_types DROP COLUMN group_offer, DROP COLUMN access_policy;
