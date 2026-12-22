-- Who the Concourse desk has put on a job.
--
-- Kept apart from driver_id on purpose, and this is the whole safety argument
-- for allocating in two places at once.
--
-- driver_id is Dispatch's answer. It is written by the discovery that asks
-- Dispatch who is on a booking, and Dispatch is believed over our own record,
-- because the office moving a job to another car is the case a chauffeur must
-- not be the last to know about. If the Concourse desk wrote into the same
-- column the two would overwrite each other every few minutes, and the job on
-- a chauffeur's phone would depend on which system answered last. That is the
-- mess this avoids.
--
-- So the desk writes here instead, and the rule is simply: Dispatch wins when
-- Dispatch has an answer. A chauffeur's day is the jobs Dispatch has given
-- them, plus the jobs the desk has given them that Dispatch has said nothing
-- about. Nothing that works today changes.
--
-- It is also what makes switching Dispatch off a non-event rather than a flag
-- day: once Dispatch stops answering, driver_id simply stays empty and the
-- desk's allocation stands on its own, with no further change needed here.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS desk_driver_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS desk_driver_name text;

-- The same shape as bookings_driver_idx, because it answers the same question
-- for the same screen: this chauffeur's work, soonest first.
CREATE INDEX IF NOT EXISTS bookings_desk_driver_idx
  ON public.bookings (desk_driver_id, collection_at DESC);
