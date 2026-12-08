-- Foto proyek: dipakai di kartu proyek (desktop & web) dan sebagai foto grup chat proyek.
alter table public.projects add column if not exists image_url text;

-- Bucket publik supaya foto bisa langsung dipakai di <img> desktop maupun web.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-photos', 'project-photos', true, 3145728, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Nama file: <project_id>/<waktu>.<ext>. Subquery ke public.projects ikut RLS proyek,
-- jadi hanya pemilik/anggota proyek yang boleh menulis ke foldernya.
drop policy if exists "project photos read" on storage.objects;
create policy "project photos read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'project-photos');

drop policy if exists "project photos insert" on storage.objects;
create policy "project photos insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'project-photos' and (storage.foldername(name))[1] in (select p.id::text from public.projects p));

drop policy if exists "project photos update" on storage.objects;
create policy "project photos update" on storage.objects
  for update to authenticated
  using (bucket_id = 'project-photos' and (storage.foldername(name))[1] in (select p.id::text from public.projects p))
  with check (bucket_id = 'project-photos' and (storage.foldername(name))[1] in (select p.id::text from public.projects p));

drop policy if exists "project photos delete" on storage.objects;
create policy "project photos delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'project-photos' and (storage.foldername(name))[1] in (select p.id::text from public.projects p));
