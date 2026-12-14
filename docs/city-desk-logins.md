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

## Granting access

The person needs an Apexia account first, then one line of SQL. There is no
screen for the second step yet, which is the one rough edge in this.

**1. Create the account.** Admin screen, Invite. Use their club email address.
They get an email, set a password, and sign in once. Nothing of the club's is
visible to them yet: they are an ordinary member at this point.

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

**3. Tell them where to go.** `apexiavip.com/mcfc` on a computer. They sign in
with the account from step 1 and the desk is simply there. No separate portal
address and no second password.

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
