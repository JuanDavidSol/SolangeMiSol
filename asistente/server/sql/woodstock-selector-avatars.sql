-- Applied to WoodstockMemory; existing directory remains server-key protected.
alter table public.woodstock_account_directory add column if not exists avatar_jpeg text check (avatar_jpeg is null or (char_length(avatar_jpeg)<=180000 and avatar_jpeg ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'));
update public.woodstock_account_directory d set avatar_jpeg=a.avatar_jpeg from public.woodstock_accounts a where d.user_id=a.user_id;
create or replace function woodstock_internal.sync_account_display() returns trigger language plpgsql security definer set search_path='' as $function$
begin
 update public.woodstock_account_directory set display_name=new.display_name,avatar_jpeg=new.avatar_jpeg where user_id=new.user_id;
 return new;
end $function$;
create or replace trigger woodstock_display_sync after update of display_name,avatar_jpeg on public.woodstock_accounts for each row execute function woodstock_internal.sync_account_display();
