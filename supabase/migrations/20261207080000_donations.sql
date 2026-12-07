-- Donasi lewat QRIS di web balBul.
-- Pengunjung (boleh tanpa akun) mengunggah bukti transfer + nama. Data masuk sebagai 'pending'.
-- Pemilik mengecek bukti di Supabase (Table Editor -> donations), lalu ubah status jadi 'approved'.
-- Hanya nama donatur yang sudah 'approved' yang tampil di running text web (lewat fungsi donor_ticker).

create table if not exists public.donations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  amount integer check (amount is null or (amount > 0 and amount <= 100000000)),
  message text check (message is null or char_length(message) <= 200),
  receipt_path text not null check (receipt_path ~ '^receipts/[0-9a-f-]{36}\.(png|jpe?g|webp|pdf)$'),
  hide_name boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

alter table public.donations enable row level security;

-- Siapa pun boleh mengirim donasi baru, tapi hanya berstatus pending.
drop policy if exists "donations insert pending" on public.donations;
create policy "donations insert pending" on public.donations
  for insert to anon, authenticated
  with check (status = 'pending');
-- Tidak ada policy select/update/delete: isi tabel (termasuk pesan & bukti) hanya terlihat dari dashboard Supabase.

grant insert on public.donations to anon, authenticated;

-- Nama donatur yang sudah disetujui, untuk running text. Pesan & bukti tidak ikut keluar.
create or replace function public.donor_ticker()
returns table (name text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select case when d.hide_name then 'Hamba Allah' else d.name end, d.created_at
  from public.donations d
  where d.status = 'approved'
  order by d.created_at desc
  limit 50;
$$;
revoke all on function public.donor_ticker() from public;
grant execute on function public.donor_ticker() to anon, authenticated;

-- Bucket privat untuk bukti transfer (gambar/PDF, maks 5 MB). Hanya boleh unggah, tidak bisa dibaca publik.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('donation-receipts', 'donation-receipts', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "donation receipts upload" on storage.objects;
create policy "donation receipts upload" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'donation-receipts' and name ~ '^receipts/[0-9a-f-]{36}\.(png|jpe?g|webp|pdf)$');
