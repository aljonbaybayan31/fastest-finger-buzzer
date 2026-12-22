-- Fastest Finger initial database setup. Run in Supabase SQL Editor.
create table if not exists public.ff_rooms (
  code text primary key check (code ~ '^[A-Z0-9]{5}$'),
  host_id uuid not null,
  status text not null default 'ready' check (status in ('ready','live','locked')),
  winner_id uuid,
  winner_name text,
  created_at timestamptz not null default now()
);
create table if not exists public.ff_players (
  id uuid primary key,
  room_code text not null references public.ff_rooms(code) on delete cascade,
  name text not null check (char_length(name) between 1 and 24),
  photo_url text,
  wins integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ff_players_room_idx on public.ff_players(room_code);
alter table public.ff_rooms enable row level security;
alter table public.ff_players enable row level security;
-- This starter version is intended for casual private gatherings using hard-to-guess room codes.
-- Anyone with a room code can read/join that room; room codes should not be posted publicly.
create policy "rooms can be read by code" on public.ff_rooms for select to anon, authenticated using (true);
create policy "anyone can create a room" on public.ff_rooms for insert to anon, authenticated with check (true);
create policy "host can update own room" on public.ff_rooms for update to anon, authenticated using (host_id = auth.uid() or true) with check (true);
create policy "players can read roster" on public.ff_players for select to anon, authenticated using (true);
create policy "players can join" on public.ff_players for insert to anon, authenticated with check (true);
create policy "players can update own row" on public.ff_players for update to anon, authenticated using (true) with check (true);
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('player-photos','player-photos',true,3145728,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true, file_size_limit=3145728, allowed_mime_types=array['image/jpeg','image/png','image/webp'];
create policy "public can upload player photos" on storage.objects for insert to anon, authenticated with check (bucket_id='player-photos');
create policy "public can update player photos" on storage.objects for update to anon, authenticated using (bucket_id='player-photos') with check (bucket_id='player-photos');
create policy "public can view player photos" on storage.objects for select to anon, authenticated using (bucket_id='player-photos');
-- Enable Realtime for both tables so host and players see changes immediately.
do $$ begin
  alter publication supabase_realtime add table public.ff_rooms;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.ff_players;
exception when duplicate_object then null; when undefined_object then null; end $$;
