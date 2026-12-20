-- Vroom: saved room messages (run once in Supabase → SQL Editor → New query → Run).
-- Keeps typed messages and bubbles for 24 hours so people who join late or reload see the chat.
-- Voice clips, locations and horns are never stored.

create table if not exists public.vroom_messages (
  id         text primary key check (length(id) <= 64),
  room       text not null check (room ~ '^[A-Z0-9]{6}$'),
  sender     text not null check (length(sender) <= 64),
  name       text not null check (length(name) between 1 and 24),
  ts         bigint not null,
  kind       text not null check (kind in ('text', 'bubble')),
  text       text not null check (length(text) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists vroom_messages_room_ts on public.vroom_messages (room, ts desc);

-- Row level security: the website may add messages, but can't list or change the table.
alter table public.vroom_messages enable row level security;
drop policy if exists "vroom insert" on public.vroom_messages;
create policy "vroom insert" on public.vroom_messages for insert to anon with check (true);
revoke all on public.vroom_messages from anon, authenticated;
grant insert on public.vroom_messages to anon;

-- Reading goes through this function, which only returns one room's last 24 hours,
-- so nobody can read other rooms without knowing their code.
create or replace function public.vroom_history(p_room text)
returns table (id text, sender text, name text, ts bigint, kind text, text text)
language sql stable security definer set search_path = public as $$
  select m.id, m.sender, m.name, m.ts, m.kind, m.text
  from public.vroom_messages m
  where m.room = p_room and m.created_at > now() - interval '24 hours'
  order by m.ts desc
  limit 50
$$;
revoke all on function public.vroom_history(text) from public;
grant execute on function public.vroom_history(text) to anon;

-- Optional clean-up: delete messages older than a day, every hour.
-- Needs the pg_cron extension (Database → Extensions → pg_cron → enable), then run:
-- select cron.schedule('vroom-cleanup', '17 * * * *',
--   $$delete from public.vroom_messages where created_at < now() - interval '24 hours'$$);
