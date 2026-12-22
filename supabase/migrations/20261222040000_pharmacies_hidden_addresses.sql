-- Pharmacies as a shop type, and addresses a customer removed from "My addresses".

ALTER TABLE public.supermarkets DROP CONSTRAINT IF EXISTS supermarkets_kind_check;
ALTER TABLE public.supermarkets ADD CONSTRAINT supermarkets_kind_check
  CHECK (kind IN ('supermarket', 'restaurant', 'bakery', 'pharmacy'));

-- Past orders keep their address; this only hides it from the customer's list.
CREATE TABLE IF NOT EXISTS public.customer_hidden_addresses (
  customer_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  address_key text NOT NULL CHECK (char_length(address_key) BETWEEN 1 AND 500),
  hidden_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, address_key)
);

ALTER TABLE public.customer_hidden_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_hidden_addresses FROM anon, authenticated;
