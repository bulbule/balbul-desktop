-- Folder Proyek untuk To-Do (+ reminder yang "nempel" ke proyek), bisa dibagi ke teman.
-- Model:
--   projects          : satu folder (judul, emoji, deadline, arsip), pemiliknya owner_id
--   project_members   : teman yang diajak kerja bareng (harus sudah berteman)
--   tasks.project_id  : to-do / reminder masuk ke proyek (null = "Umum")
-- Anggota proyek boleh melihat, menambah, dan mencentang tugas di proyek itu.
-- Semua perubahan bersifat menambah, aman diulang.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  emoji text not null default '📁' check (char_length(emoji) between 1 and 16),
  deadline timestamptz,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_owner_idx on public.projects (owner_id);

create table if not exists public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index if not exists project_members_user_idx on public.project_members (user_id);

alter table public.tasks add column if not exists project_id uuid references public.projects(id) on delete set null;
create index if not exists tasks_project_idx on public.tasks (project_id) where project_id is not null;

-- izin per kolom di tasks
grant select (project_id) on public.tasks to authenticated;
grant insert (project_id) on public.tasks to authenticated;
grant update (project_id) on public.tasks to authenticated;

alter table public.projects enable row level security;
alter table public.project_members enable row level security;

-- Helper tanpa rekursi RLS: apakah user ini pemilik / anggota proyek?
create or replace function private.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects p
    where p.id = p_project_id and p.owner_id = (select auth.uid())
  ) or exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id and pm.user_id = (select auth.uid())
  );
$$;
revoke all on function private.can_access_project(uuid) from public, anon;
grant execute on function private.can_access_project(uuid) to authenticated;

grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, delete on public.project_members to authenticated;

-- projects
drop policy if exists "Members view projects" on public.projects;
create policy "Members view projects" on public.projects for select to authenticated
  using (private.can_access_project(id));
drop policy if exists "Users create own projects" on public.projects;
create policy "Users create own projects" on public.projects for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists "Members update projects" on public.projects;
create policy "Members update projects" on public.projects for update to authenticated
  using (private.can_access_project(id)) with check (private.can_access_project(id));
drop policy if exists "Owners delete projects" on public.projects;
create policy "Owners delete projects" on public.projects for delete to authenticated
  using (owner_id = (select auth.uid()));

-- pemilik proyek tidak bisa dipindah lewat update
create or replace function public.projects_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'owner_id tidak bisa diubah';
  end if;
  new.updated_at := greatest(coalesce(new.updated_at, now()), old.updated_at);
  return new;
end;
$$;
drop trigger if exists projects_guard on public.projects;
create trigger projects_guard before update on public.projects
  for each row execute function public.projects_guard();

-- project_members: hanya pemilik yang mengajak teman; anggota boleh keluar sendiri
drop policy if exists "Members view project members" on public.project_members;
create policy "Members view project members" on public.project_members for select to authenticated
  using (private.can_access_project(project_id));
drop policy if exists "Owners add friends to project" on public.project_members;
create policy "Owners add friends to project" on public.project_members for insert to authenticated
  with check (
    added_by = (select auth.uid())
    and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
    and exists (
      select 1 from public.friendships f
      where (f.user_low = (select auth.uid()) and f.user_high = project_members.user_id)
         or (f.user_high = (select auth.uid()) and f.user_low = project_members.user_id)
    )
  );
drop policy if exists "Owners remove or members leave" on public.project_members;
create policy "Owners remove or members leave" on public.project_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
  );

-- tasks: anggota proyek ikut bisa melihat / mengubah tugas di proyeknya,
-- dan tugas hanya boleh dimasukkan ke proyek yang bisa diakses.
drop policy if exists "Task owners and members view tasks" on public.tasks;
create policy "Task owners and members view tasks" on public.tasks for select to authenticated
  using (
    owner_id = (select auth.uid())
    or exists (select 1 from public.task_members tm where tm.task_id = tasks.id and tm.user_id = (select auth.uid()))
    or (project_id is not null and private.can_access_project(project_id))
  );
drop policy if exists "Users create own tasks" on public.tasks;
create policy "Users create own tasks" on public.tasks for insert to authenticated
  with check (
    owner_id = (select auth.uid()) and created_by = (select auth.uid())
    and (project_id is null or private.can_access_project(project_id))
  );
drop policy if exists "Owners and members update shared tasks" on public.tasks;
create policy "Owners and members update shared tasks" on public.tasks for update to authenticated
  using (
    owner_id = (select auth.uid())
    or exists (select 1 from public.task_members tm where tm.task_id = tasks.id and tm.user_id = (select auth.uid()))
    or (project_id is not null and private.can_access_project(project_id))
  )
  with check (
    (
      owner_id = (select auth.uid())
      or exists (select 1 from public.task_members tm where tm.task_id = tasks.id and tm.user_id = (select auth.uid()))
      or (project_id is not null and private.can_access_project(project_id))
    )
    and (project_id is null or private.can_access_project(project_id))
  );

-- realtime supaya HP / desktop / teman langsung ter-update
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'projects') then
    alter publication supabase_realtime add table public.projects;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'project_members') then
    alter publication supabase_realtime add table public.project_members;
  end if;
end $$;
