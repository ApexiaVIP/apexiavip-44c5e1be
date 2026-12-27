-- Who put a name on a club's passenger list, and when.
--
-- A desk adds its own squad and staff itself, which is the point of having a
-- desk, and nothing recorded who added whom. That matters because a name on
-- the list can be booked a club-paid car, so a name appearing is a spending
-- decision, and until now it was an anonymous one: the row looked identical
-- whether the club's travel manager added a new signing or somebody holding a
-- shared desk login added themselves.
--
-- The answer is not to take the add away from the desk, which would make them
-- wait on us for every arrival, but to make it attributable. The same session
-- that proves who is booking now proves who widened the list.
--
-- Nullable, because every name already on a list was added before this column
-- existed, and inventing an author for those would be worse than admitting we
-- do not know.
ALTER TABLE public.corporate_passengers
  ADD COLUMN IF NOT EXISTS added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.corporate_passengers
  ADD COLUMN IF NOT EXISTS added_at timestamptz;

-- No policy change, and deliberately so. The table has no write policy for
-- authenticated at all, so these columns are written only by the edge
-- function's service role, which takes the author from the verified session
-- rather than from the request body. A caller cannot name somebody else as
-- the person who added a passenger.

-- Safe to run again.
