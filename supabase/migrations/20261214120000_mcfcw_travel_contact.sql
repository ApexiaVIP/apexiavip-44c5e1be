-- The women's desk travel contact, now that the club has named him.
--
-- 20261027090000_mcfc_women_desk.sql loaded the squad and staff and left the
-- fifth Management row as the role rather than a person, saying the contact
-- would stay a role until the club named them. They have: Sam Parsons, Head of
-- Operations for the women's first team.
--
-- Head of Operations and not the manager. The manager is Andree Jeglertz, who
-- is already the first Management row, so writing Parsons in as the manager
-- would have put two managers on the desk and named the wrong one in front of
-- a chauffeur.
--
-- Updating the placeholder rather than inserting keeps his sort order, which
-- is what puts him last in Management under the coaching staff, and avoids a
-- second row for the same seat if the squad load is ever run again.
--
-- His own login is granted separately, with the invitation, as
-- docs/city-desk-logins.md sets out. Nothing here grants anybody anything.
--
-- Safe to run again: the second run matches nothing and changes nothing.

UPDATE public.corporate_passengers
   SET name = 'Sam Parsons'
 WHERE corporate = 'mcfcw'
   AND grp = 'Management'
   AND name = 'Team Operations Manager';
