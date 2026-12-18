-- A card refund Paystack has accepted but not yet paid out is "processing".
-- It becomes "refunded" only when Paystack confirms the money left.
ALTER TABLE public.deliveries DROP CONSTRAINT IF EXISTS deliveries_refund_status_check;
ALTER TABLE public.deliveries ADD CONSTRAINT deliveries_refund_status_check
  CHECK (refund_status IS NULL OR refund_status IN ('none', 'pending', 'processing', 'refunded', 'failed', 'credited'));
