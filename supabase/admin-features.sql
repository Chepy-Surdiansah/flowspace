-- FlowSpace — pendaftaran akun, kode undangan admin, dan pengamanan akses tulis aktivitas
-- Jalankan sekali di Supabase SQL Editor (aman dijalankan ulang).

create extension if not exists pgcrypto with schema extensions;

-- 1) Kode undangan admin (hanya bisa diakses lewat fungsi di bawah)
create table if not exists public.admin_invites (
  id         uuid primary key default gen_random_uuid(),
  code_hash  text not null unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by    uuid references auth.users(id) on delete set null,
  used_at    timestamptz
);
alter table public.admin_invites enable row level security;
revoke all on public.admin_invites from anon, authenticated;   -- tanpa policy = tidak ada akses langsung

alter table public.admin_invites add column if not exists email text;

-- 2) Admin aktif membuat kode undangan (kode asli hanya dikembalikan sekali)
drop function if exists public.create_admin_invite();
create or replace function public.create_admin_invite(p_email text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare v_code text;
begin
  if not public.is_active_admin() then
    raise exception 'Hanya admin aktif yang dapat membuat kode undangan';
  end if;
  v_code := upper(encode(extensions.gen_random_bytes(6), 'hex'));
  insert into public.admin_invites (code_hash, created_by, email)
  values (encode(extensions.digest(v_code, 'sha256'), 'hex'), auth.uid(), lower(btrim(p_email)));
  return v_code;
end;
$$;
revoke all on function public.create_admin_invite(text) from public, anon;
grant execute on function public.create_admin_invite(text) to authenticated;

-- 3) Pembuatan profil saat pendaftaran.
--    Role selalu 'user', kecuali pendaftar membawa kode undangan admin yang sah.
--    Role TIDAK pernah diambil dari data yang dikirim pendaftar; hanya kode yang divalidasi di server.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_code      text := nullif(btrim(new.raw_user_meta_data ->> 'admin_invite_code'), '');
  v_invite_id uuid;
  v_role      text := 'user';
begin
  if v_code is not null then
    select id into v_invite_id
    from public.admin_invites
    where code_hash = encode(extensions.digest(upper(v_code), 'sha256'), 'hex')
      and email = lower(new.email)
      and used_at is null
      and expires_at > now()
    for update;

    if v_invite_id is null then
      raise exception 'Kode undangan admin tidak valid, sudah dipakai, atau kedaluwarsa';
    end if;
    v_role := 'admin';
  end if;

  insert into public.profiles (id, full_name, email, role)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', ''),
      coalesce(split_part(new.email, '@', 1), '')
    ),
    new.email,
    v_role
  )
  on conflict (id) do nothing;

  if v_invite_id is not null then
    update public.admin_invites set used_by = new.id, used_at = now() where id = v_invite_id;
  end if;

  insert into public.user_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- 4) Admin hanya mengelola aktivitas MILIKNYA SENDIRI.
--    Itu sudah diizinkan oleh policy "Users can insert/update/delete own activities"
--    (auth.uid() = user_id), jadi tidak ada policy tulis khusus admin.
--    Baris di bawah menghapus policy tulis admin dari versi sebelumnya (jika sempat dijalankan).
drop policy if exists "admin can insert activities" on public.activities;
drop policy if exists "admin can update activities" on public.activities;
drop policy if exists "admin can delete activities" on public.activities;
