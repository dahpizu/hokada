-- Rider identity verification ("KYC"), reviewed by HOKADA before approval.
-- NIN, ID and selfie photos and guarantor details are sensitive personal
-- data (NDPA 2023): server-only table, private bucket, no client access.

CREATE TABLE IF NOT EXISTS public.rider_kyc (
  rider_id uuid PRIMARY KEY REFERENCES public.rider_profiles (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'incomplete'
    CHECK (status IN ('incomplete', 'submitted', 'verified', 'rejected')),
  legal_name text CHECK (legal_name IS NULL OR length(legal_name) BETWEEN 3 AND 150),
  date_of_birth date,
  phone text CHECK (phone IS NULL OR phone ~ '^0[789][01][0-9]{8}$'),
  home_address text CHECK (home_address IS NULL OR length(home_address) <= 200),
  nin text CHECK (nin IS NULL OR nin ~ '^[0-9]{11}$'),
  id_type text CHECK (id_type IS NULL OR id_type IN
    ('nin_slip', 'national_id', 'drivers_licence', 'voters_card', 'passport')),
  licence_number text CHECK (licence_number IS NULL OR length(licence_number) <= 30),
  selfie_path text,
  id_front_path text,
  vehicle_path text,
  guarantor_name text CHECK (guarantor_name IS NULL OR length(guarantor_name) <= 150),
  guarantor_phone text CHECK (guarantor_phone IS NULL OR guarantor_phone ~ '^0[789][01][0-9]{8}$'),
  guarantor_relationship text CHECK (guarantor_relationship IS NULL OR length(guarantor_relationship) <= 60),
  guarantor_address text CHECK (guarantor_address IS NULL OR length(guarantor_address) <= 200),
  emergency_name text CHECK (emergency_name IS NULL OR length(emergency_name) <= 150),
  emergency_phone text CHECK (emergency_phone IS NULL OR emergency_phone ~ '^0[789][01][0-9]{8}$'),
  review_note text CHECK (review_note IS NULL OR length(review_note) <= 300),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One NIN per rider account.
CREATE UNIQUE INDEX IF NOT EXISTS rider_kyc_nin_unique
  ON public.rider_kyc (nin) WHERE nin IS NOT NULL;

ALTER TABLE public.rider_kyc ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rider_kyc FROM anon, authenticated;

-- Private photos. No client policies: the API issues one-time upload URLs
-- to the rider and short-lived view URLs to admins.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'rider-documents',
  'rider-documents',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- Quick flag the API checks before offering money-handling (shopping) jobs.
ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS identity_verified boolean NOT NULL DEFAULT false;
