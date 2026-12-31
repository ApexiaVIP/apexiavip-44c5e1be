-- Where a chauffeur's phone can be reached when he is not looking at it.
--
-- A job allocated at the desk has until now arrived in silence: the row lands
-- here and the chauffeur finds out next time he opens the app. Zed said on 31
-- December that he only sees a job once he opens it, and Faz asked the same
-- morning whether a chauffeur gets an alert or has to keep checking. One row
-- here is one phone that can be told.
--
-- The endpoint is the key because it is what the push service issues and what
-- it recognises. One person can hold several: the phone in his hand, the one
-- in the glovebox, the browser at home. All of them get told.
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The phone's own keys. Only this phone can read a message sealed with them,
  -- so the passenger's name never reaches Google or Apple in the clear.
  p256dh text not null,
  auth text not null,
  -- Enough to tell one of his phones from another when one stops working
  device text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

-- Nothing but the edge functions touches this table. Row level security on
-- with no policy is exactly that: the service role still reads and writes,
-- and a signed-in browser gets nothing, so a chauffeur cannot read the
-- address of anybody else's phone, his own office included.
alter table public.push_subscriptions enable row level security;
