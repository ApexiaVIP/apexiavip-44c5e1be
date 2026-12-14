# Giving somebody a City travel desk login

Two desks exist. They are separate at the data level, not by a setting that
somebody could get wrong:

| Desk | Code | Who is on it | Groups |
|---|---|---|---|
| Men's team | `mcfc` | Abi, Sally, Issy, Karen | First Team, Management, Executives |
| Women's team | `mcfcw` | nobody yet | First Team, Management |

Passengers, the address book, bookings, saved addresses and the fixture list
are every one of them keyed on the desk code. So a women's desk login cannot
see the men's squad, the men's journeys, or the men's executives, because
there is no query anywhere that would return them. There is nothing to switch
off and nothing to remember.

**The women's desk has no Executives group at all.** That is not a
restriction applied to a person, it is the shape of the desk. The 32 people on
it are the women's first team squad and five management staff, loaded from the
club's own squad page on 27 October 2026.

## Two different invitations

The desk now hands out access itself, and what it hands out depends on who is
getting it. These are not the same thing and must not be confused:

| | **Invite to app** | **Give someone this desk** |
|---|---|---|
| Who it is for | A player, or anybody who only needs their own cars | Club operations staff, a PA |
| What they see | Their own journeys only | The whole desk: every journey, the squad, the address book |
| Can they book? | Yes, for themselves | Yes, for anybody on the desk |
| Who is invoiced | **Them, as an individual** | The club, or whoever the booking says |
| Where | On a phone, in the app | On a computer, at apexiavip.com/mcfc |

A player is never given the desk. The desk is the whole squad's movements, and
a player holding it could read where every team mate is going.

**Invite to app:** open the Travel Desk tab, pick the person, make sure they
have a mobile or an email on them, then press Invite to app. They get a text
or an email and sign in with no password. The button says "On the app" once
they have an account, so nobody gets invited twice.

**Give someone this desk:** same tab, bottom of the list, name and work email.
They get everything you have, including the power to invite somebody else,
which is why only an unrestricted desk user can do it. An assistant limited to
one group cannot hand out an account that is limited to nothing.

## Who pays for a journey

Every booking form now asks. **The club** is the default and is what every desk
booking has always been, so leaving it alone changes nothing. Choosing **the
passenger** marks the job for Accounts and the journey is invoiced to them
rather than to the club.

This is for the case the men's desk already has by hand, where the same person
has some journeys on the club's account and some on their own, and which is
which gets settled in an email weeks later. Asking the person booking it, at
the moment they book it, is earlier and better informed.

## Granting the first login on a desk

The first person on a desk has nobody to invite them, so they need an Apexia
account and one line of SQL. After that the desk invites its own people and
this is not needed again.

**1. Create the account.** Admin screen, Invite. Use their club email address.
They get an email, sign in with a code rather than a password, and that is
enough. Nothing of the club's is visible to them yet: they are an ordinary
member at this point.

**2. Put them on the desk.** In the Supabase SQL editor:

```sql
UPDATE public.profiles
   SET corporate = 'mcfcw', corporate_groups = NULL
 WHERE email = 'their.name@mancity.com';
```

`corporate_groups = NULL` means the whole of their own desk, which for the
women's desk is the squad and the staff and nothing else. Use `'mcfc'` for the
men's desk.

To limit somebody to part of a desk, name the groups instead:

```sql
   SET corporate = 'mcfc', corporate_groups = ARRAY['First Team']
```

That is how you would give a men's desk account the squad without the
executives. It is enforced in the database and on the server, not in the
screen, so it holds however they reach it.

**3. Tell them where to go.** `apexiavip.com/mcfc` on a computer. No separate
portal address and no second password.

Say this bit explicitly, because it is where people get stuck: **the sign-in
screen opens asking for a mobile number**, and signing in by email is behind a
link that says "Use email instead". A desk user invited by email will land on
the mobile box and think they are in the wrong place. Tell them to click that
link and enter their work address, and that the six digit code comes to that
address.

## What they get

On a computer, the full desk: book, amend, cancel, the squad directory, the
address book, the fixture list, the match day schedule and the live map.

On the phone app, the day sheet. The desk's journeys for the next fortnight
with the chauffeur's name as a tap to call once one is allocated. It is read
only on purpose: booking and amending stay at a computer, because a multi-car
booking with seated passengers, stops and children is not a phone job. The
"Team" tab appears in the app only for an account that is on a desk.

## Checking it worked

Sign in as them, or use the desk switch if you are an admin, and confirm:

- the squad list is the women's squad
- there is no Executives tab
- the fixture list is the women's fixtures
- recent bookings show only that desk's

An admin can switch desks from inside the portal without a second login. Your
own group limit, if you had one, does not follow you onto another desk: the
server drops it, because a limit belongs to the desk it was set on.

## One thing to verify before you send the login out

The women's squad was loaded by a migration
(`20261027090000_mcfc_women_desk.sql`). Confirm it has actually run against
the live database before you hand anybody the address, or they will sign in to
an empty desk:

```sql
SELECT grp, count(*) FROM public.corporate_passengers
 WHERE corporate = 'mcfcw' GROUP BY grp;
```

Expect First Team 27, Management 5. If it returns nothing, the migration has
not run and the file needs applying.
