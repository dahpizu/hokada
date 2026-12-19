-- One-off, before Paystack goes live: clear money that only exists because
-- of test-mode payments, so none of it can be spent or withdrawn for real.
-- Every change is recorded as a ledger entry; no history is deleted.

-- HOKADA can pay a rider back for groceries bought with their own money.
ALTER TABLE public.rider_payments DROP CONSTRAINT IF EXISTS rider_payments_kind_check;
ALTER TABLE public.rider_payments ADD CONSTRAINT rider_payments_kind_check
  CHECK (kind IN ('payout', 'float_returned', 'grocery_reimbursed'));

-- 1. Close the one test shopping order still in progress (paid in test mode).
ALTER TABLE public.deliveries DISABLE TRIGGER enforce_delivery_status_transitions;
UPDATE public.deliveries
SET status = 'cancelled', refund_status = 'none', updated_at = now()
WHERE id = '6fd40735-e09a-4adc-9431-7396171e6282' AND status = 'accepted';
ALTER TABLE public.deliveries ENABLE TRIGGER enforce_delivery_status_transitions;

-- 2. Zero every Hokada Change balance built from test payments.
INSERT INTO public.wallet_transactions (customer_id, amount_kobo, kind, description)
SELECT customer_id, -balance_kobo, 'adjustment', 'Test balance cleared before launch'
FROM public.wallets
WHERE balance_kobo > 0;

UPDATE public.wallets SET balance_kobo = 0, updated_at = now() WHERE balance_kobo > 0;

-- 3. Settle the test rider's balance: test earnings and test groceries.
INSERT INTO public.rider_payments (rider_id, kind, amount, note)
SELECT id, 'payout', 78540, 'Test-mode earnings settled before launch'
FROM public.rider_profiles WHERE id = '9b044213-5308-48a4-8838-fb76ca8dc56e';

INSERT INTO public.rider_payments (rider_id, kind, amount, note)
SELECT id, 'grocery_reimbursed', 135900, 'Test-mode groceries settled before launch'
FROM public.rider_profiles WHERE id = '9b044213-5308-48a4-8838-fb76ca8dc56e';
