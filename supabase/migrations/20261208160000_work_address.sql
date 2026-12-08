-- A work address, kept beside the home one.
--
-- Home was the only place worth a fixed slot when the address book was built,
-- which was wrong for the people this firm actually carries: a footballer's
-- second address is the training ground, and a chairman's is the office. Both
-- ends of the journey most often made were a search every time.
--
-- Held as its own flag rather than folded into the label, because a label is
-- whatever the member types and cannot be relied on to say what a place is.

ALTER TABLE public.saved_addresses
  ADD COLUMN IF NOT EXISTS is_work boolean NOT NULL DEFAULT false;

-- One work address per member, the same way home is held
CREATE UNIQUE INDEX IF NOT EXISTS saved_addresses_one_work
  ON public.saved_addresses (member_id)
  WHERE is_work;

-- Nowhere is both. The app offers one choice of three, and this is the same
-- rule stated where it cannot be got round.
ALTER TABLE public.saved_addresses
  DROP CONSTRAINT IF EXISTS saved_addresses_home_or_work;
ALTER TABLE public.saved_addresses
  ADD CONSTRAINT saved_addresses_home_or_work CHECK (NOT (is_home AND is_work));

COMMENT ON COLUMN public.saved_addresses.is_work IS
  'The member''s work address: a training ground, an office, a club';
