-- FlowSpace — akses baca Admin Dashboard (jalankan di Supabase SQL Editor)

-- 1) Kolom opsional yang dipakai dashboard
alter table public.profiles   add column if not exists email text;
alter table public.activities add column if not exists priority text not null default 'medium'
  check (priority in ('low','medium','high','urgent'));

update public.profiles p set email = u.email
from auth.users u where u.id = p.id and p.email is null;

-- 2) Fungsi cek admin aktif (security definer agar tidak rekursif pada RLS profiles)
create or replace function public.is_active_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'active'
  );
$$;
revoke all on function public.is_active_admin() from public, anon;
grant execute on function public.is_active_admin() to authenticated;

-- 3) Admin hanya boleh MEMBACA (tidak ada policy insert/update/delete untuk admin)
drop policy if exists "admin can read all profiles" on public.profiles;
create policy "admin can read all profiles"
  on public.profiles for select to authenticated
  using (public.is_active_admin());

drop policy if exists "admin can read all activities" on public.activities;
create policy "admin can read all activities"
  on public.activities for select to authenticated
  using (public.is_active_admin());
