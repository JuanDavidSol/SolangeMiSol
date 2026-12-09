create table public.woodstock_account_directory (
 slot smallint primary key check(slot in (1,2)),
 user_id uuid not null unique references public.woodstock_accounts(user_id) on delete cascade,
 email text not null unique check(char_length(email) between 3 and 254),
 display_name text not null
);
alter table public.woodstock_account_directory enable row level security;
revoke all on public.woodstock_account_directory from public,anon,authenticated;
grant select on public.woodstock_account_directory to anon;
do $$ declare expr text; begin
select qual into expr from pg_policies where schemaname='public' and tablename='woodstock_memory' and policyname='woodstock_render_only';
if expr is null then raise exception 'Server-only policy missing'; end if;
execute 'create policy woodstock_directory_server_only on public.woodstock_account_directory for select to anon using ('||expr||')';
end $$;
insert into public.woodstock_account_directory(slot,user_id,email,display_name)
select a.slot,a.user_id,lower(u.email),a.display_name from public.woodstock_accounts a join auth.users u on u.id=a.user_id where u.email_confirmed_at is not null;
create schema if not exists woodstock_internal;
revoke all on schema woodstock_internal from public,anon,authenticated;
create function woodstock_internal.sync_verified_account_email() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.email_confirmed_at is not null and new.email is not null and new.email is distinct from old.email then
 update public.woodstock_account_directory set email=lower(new.email) where user_id=new.id;
 end if;
 return new;
end $$;
revoke all on function woodstock_internal.sync_verified_account_email() from public,anon,authenticated;
create trigger woodstock_verified_email_sync after update of email on auth.users for each row execute function woodstock_internal.sync_verified_account_email();
create function woodstock_internal.sync_account_display() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.woodstock_account_directory set display_name=new.display_name where user_id=new.user_id;
 return new;
end $$;
revoke all on function woodstock_internal.sync_account_display() from public,anon,authenticated;
create trigger woodstock_display_sync after update of display_name on public.woodstock_accounts for each row execute function woodstock_internal.sync_account_display();
