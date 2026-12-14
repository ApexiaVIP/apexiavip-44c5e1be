-- Two things a club desk needs: to invite its own people to the app, and to
-- say who is paying for a journey.

-- 1. Who on the passenger list already has a membership.
--
-- A desk invites its own squad and staff, and without this the desk cannot
-- tell who it has already invited, so the same player gets invited twice and
-- the second attempt fails on a duplicate account rather than saying they are
-- already on. Nullable, because most people on a desk list never need a login:
-- the desk books for them and they travel.
ALTER TABLE public.corporate_passengers
  ADD COLUMN IF NOT EXISTS member_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- 2. Who pays for a desk journey.
--
-- A club desk books for people whose travel is sometimes the club's and
-- sometimes their own. That decision is already being made, by Accounts,
-- after the fact, from what the office remembers: on the men's desk the same
-- passenger has journeys invoiced to the club and journeys invoiced to them,
-- and which is which is settled in an email weeks later. Asking the person who
-- books it, at the moment they book it, is both earlier and better informed.
--
-- Nullable rather than defaulted, because this table also holds ordinary
-- members' own bookings, where there is no club and no choice to record. NULL
-- means the question does not arise. 'club' and nothing else is what a desk
-- booking gets when nobody ticks anything.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payer text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_payer_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_payer_check
      CHECK (payer IS NULL OR payer IN ('club', 'passenger'));
  END IF;
END $$;

-- Nothing here needs a new policy. corporate_passengers has no write policy
-- for authenticated at all and bookings only lets the service role insert, so
-- both new columns are already writable by the edge function and by nobody
-- else. A member cannot put a journey on the club's bill.

-- Safe to run again.
