-- Applied to WoodstockMemory. Do not run again on that project.
create table public.woodstock_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  slot smallint not null unique check (slot in (1,2)),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 32),
  avatar_jpeg text check (avatar_jpeg is null or (char_length(avatar_jpeg)<=180000 and avatar_jpeg ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')),
  created_at timestamptz not null default now()
);
create table public.woodstock_private_memory (
  user_id uuid not null references public.woodstock_accounts(user_id) on delete cascade,
  kind text not null check (kind in ('music','conversation','preferences','favorites','personal_playlists','playback','gemini_credential')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload)='object' and octet_length(payload::text)<=262144),
  updated_at timestamptz not null default now(),
  primary key(user_id,kind)
);
alter table public.woodstock_accounts enable row level security;
alter table public.woodstock_private_memory enable row level security;
revoke all on public.woodstock_accounts, public.woodstock_private_memory from public, anon, authenticated;
grant select on public.woodstock_accounts to authenticated;
grant update(display_name,avatar_jpeg) on public.woodstock_accounts to authenticated;
grant select,insert,update,delete on public.woodstock_private_memory to authenticated;
create policy woodstock_account_read_own on public.woodstock_accounts for select to authenticated using ((select auth.uid())=user_id);
create policy woodstock_account_update_own on public.woodstock_accounts for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy woodstock_memory_read_own on public.woodstock_private_memory for select to authenticated using ((select auth.uid())=user_id and exists(select 1 from public.woodstock_accounts a where a.user_id=(select auth.uid())));
create policy woodstock_memory_insert_own on public.woodstock_private_memory for insert to authenticated with check ((select auth.uid())=user_id and exists(select 1 from public.woodstock_accounts a where a.user_id=(select auth.uid())));
create policy woodstock_memory_update_own on public.woodstock_private_memory for update to authenticated using ((select auth.uid())=user_id and exists(select 1 from public.woodstock_accounts a where a.user_id=(select auth.uid()))) with check ((select auth.uid())=user_id and exists(select 1 from public.woodstock_accounts a where a.user_id=(select auth.uid())));
create policy woodstock_memory_delete_own on public.woodstock_private_memory for delete to authenticated using ((select auth.uid())=user_id and exists(select 1 from public.woodstock_accounts a where a.user_id=(select auth.uid())));
