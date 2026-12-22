-- Persetujuan akun oleh Admin. Jalankan di SQL Editor (aman diulang).

-- 1) Akun User baru menunggu persetujuan; akun Admin (lewat undangan) langsung aktif.
create or replace function public.set_initial_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.status := case when new.role = 'admin' then 'active' else 'inactive' end;
  return new;
end; $$;
drop trigger if exists profiles_initial_status on public.profiles;
create trigger profiles_initial_status before insert on public.profiles
  for each row execute function public.set_initial_status();

-- 2) Pengguna tidak boleh mengubah role/status lewat API (termasuk miliknya sendiri).
create or replace function public.guard_role_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.role is distinct from old.role or new.status is distinct from old.status) then
    raise exception 'Role dan status tidak boleh diubah langsung';
  end if;
  return new;
end; $$;
drop trigger if exists profiles_guard_role_status on public.profiles;
create trigger profiles_guard_role_status before update on public.profiles
  for each row execute function public.guard_role_status();

-- 3) Hanya Admin aktif yang bisa mengaktifkan/menonaktifkan akun User.
create or replace function public.set_user_status(p_user uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_active_admin(), false) then
    raise exception 'Hanya admin aktif';
  end if;
  update public.profiles
     set status = case when p_active then 'active' else 'inactive' end
   where id = p_user and role = 'user';
  if not found then raise exception 'Akun User tidak ditemukan'; end if;
end; $$;
revoke all on function public.set_user_status(uuid, boolean) from public, anon;
grant execute on function public.set_user_status(uuid, boolean) to authenticated;
