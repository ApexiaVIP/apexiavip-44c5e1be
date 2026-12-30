-- A chauffeur's answer to a job they have been given.
--
-- Until now a job landed on a phone and that was that: no way to say yes, and
-- no way to say no but ring the office and hope. The office asked for both.
--
-- Held on the booking rather than in a table of its own, because it is one
-- fact about one job and a join to learn whether a chauffeur said yes is a
-- join on every screen they look at.
--
-- driver_response_by is the point of this. A decline has to be the decision of
-- a named person: while the desk is still dual running, Dispatch keeps naming
-- a chauffeur on a job it believes is theirs, and without knowing who turned
-- it down the app could not tell a job this chauffeur refused from one the
-- next chauffeur has not seen yet.

alter table public.bookings
  add column if not exists driver_response      text,
  add column if not exists driver_response_at   timestamptz,
  add column if not exists driver_response_note text,
  add column if not exists driver_response_by   uuid;

-- Only the two answers. A third spelling arriving from anywhere would be read
-- as "not answered yet" by every screen and the job would quietly reappear.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'bookings_driver_response_check'
  ) then
    alter table public.bookings
      add constraint bookings_driver_response_check
      check (driver_response is null or driver_response in ('accepted', 'declined'));
  end if;
end $$;

comment on column public.bookings.driver_response is
  'accepted or declined, as answered by the chauffeur in the app';
comment on column public.bookings.driver_response_by is
  'the profile that answered, so a decline belongs to a person and not to the job';
