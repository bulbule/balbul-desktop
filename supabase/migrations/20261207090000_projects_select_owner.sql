-- Bikin proyek gagal ("new row violates row-level security policy"): insert ... returning dicek
-- policy SELECT, sedangkan helper can_access_project belum melihat baris baru di statement yang sama.
-- Pemilik proyek langsung diizinkan lewat owner_id.
drop policy if exists "Members view projects" on public.projects;
create policy "Members view projects" on public.projects for select to authenticated
  using (owner_id = (select auth.uid()) or private.can_access_project(id));
