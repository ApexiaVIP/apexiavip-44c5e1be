-- A chauffeur can press Accept, and the database has been refusing it.
--
-- Accept and decline shipped on 30 December. Accepting a job writes two
-- things: the answer itself in driver_response, and, when nothing has
-- happened on the job yet, driver_status 'accepted', so the office can see
-- the job is in hand rather than merely sent.
--
-- driver_status has been held to a fixed list since 6 October and that list
-- was widened for 'no_show' on 28 December but never for 'accepted'. So every
-- press failed on the write and the chauffeur was told the job would not save,
-- with nothing on the screen to say why. It has never once worked.
--
-- 'accepted' is the first step of the office's own progress list, so the two
-- systems already agree on the word. Only the constraint did not.
--
-- The list is restated in full rather than appended to: a CHECK constraint
-- cannot be added to in place, and these files are the only record anywhere
-- of what this column is allowed to hold.

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_driver_status_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_driver_status_check
  CHECK (
    driver_status IS NULL
    OR driver_status IN (
      'accepted',
      'en_route',
      'arrived',
      'pob',
      'waiting',
      'clear',
      'no_show'
    )
  );
