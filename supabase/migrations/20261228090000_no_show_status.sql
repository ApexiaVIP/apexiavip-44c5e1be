-- A chauffeur can press No Show, and the database has been refusing it.
--
-- The button, the function and the email were all built and shipped on
-- 27 December, but driver_status has been held to a fixed list since 6 October
-- and nobody widened it. So every press failed on the very first write and the
-- chauffeur was told "Something went wrong", with nothing in front of them to
-- explain why or anything they could do about it. It has never once worked.
--
-- The waypoint carries what the chauffeur typed about what happened, which is
-- the part the office actually reads, and its own list refused 'no_show' too.
-- That failure was only logged, so even once the status saves the note would
-- have gone missing without a word.
--
-- Both lists are restated in full rather than appended to: a CHECK constraint
-- cannot be added to in place, and this file is the only record anywhere of
-- what these columns are allowed to hold.

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_driver_status_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_driver_status_check
  CHECK (
    driver_status IS NULL
    OR driver_status IN (
      'en_route',
      'arrived',
      'pob',
      'waiting',
      'clear',
      'no_show'
    )
  );

ALTER TABLE public.booking_waypoints
  DROP CONSTRAINT IF EXISTS booking_waypoints_kind_check;
ALTER TABLE public.booking_waypoints
  ADD CONSTRAINT booking_waypoints_kind_check
  CHECK (
    kind IN (
      'en_route',
      'arrived',
      'pob',
      'waiting',
      'clear',
      'set_down',
      'collected',
      'note',
      'destination',
      'no_show'
    )
  );
