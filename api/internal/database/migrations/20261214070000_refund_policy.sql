-- +goose Up
-- NULL preserves orders and clients that did not display the new checkout terms.
ALTER TABLE orders ADD COLUMN buyer_refund_policy text
    CHECK (buyer_refund_policy = 'ticket-only-v1');
ALTER TABLE order_refund_operations ADD COLUMN refund_kind text NOT NULL DEFAULT 'standard'
    CHECK (refund_kind IN ('standard','buyer','technical'));

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
    IF EXISTS (SELECT FROM orders WHERE buyer_refund_policy IS NOT NULL)
       OR EXISTS (SELECT FROM order_refund_operations WHERE refund_kind <> 'standard') THEN
        RAISE EXCEPTION 'Refund terms in use. Roll forward with a compatible worker.';
    END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE order_refund_operations DROP COLUMN refund_kind;
ALTER TABLE orders DROP COLUMN buyer_refund_policy;
