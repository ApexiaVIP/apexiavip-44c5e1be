-- What a chauffeur standing by is doing.
--
-- Faz, 2 January: "Sometimes we have drivers on standby, and they have no
-- jobs. Should we have something where they have a comments box or a standby,
-- and they click and they just type in where they're going? It could be a car
-- wash, it could be picking things up, it could be going to cash and carries,
-- it could be anything."
--
-- The office's Live screen already drew a standby chauffeur on the map and
-- already called him standing by. The one thing it could not say is what he
-- was standing by doing, so the desk rang round to ask. On the shift rather
-- than on the chauffeur for the same reason being up is: it is true of a day
-- and not of a person, and signing off takes it with it.
ALTER TABLE public.driver_shifts
  ADD COLUMN IF NOT EXISTS doing text,
  ADD COLUMN IF NOT EXISTS doing_at timestamptz;

COMMENT ON COLUMN public.driver_shifts.doing IS
  'What the chauffeur said he is doing with no job on. Null when he has said nothing.';
COMMENT ON COLUMN public.driver_shifts.doing_at IS
  'When he said it. Read with the note: "car wash" set at seven this morning is not where he is now.';
