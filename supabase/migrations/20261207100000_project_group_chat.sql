-- Chat grup per proyek.
-- Begitu proyek punya anggota (teman yang diajak), dibuat satu percakapan kind='group' yang
-- terhubung ke proyek itu. Anggotanya = pemilik + semua anggota proyek, judulnya ikut nama proyek.
-- Saat teman diajak, pesan sambutan otomatis dikirim ke grup atas nama yang mengajak. Pesan itu
-- memicu notifikasi yang sudah ada (push HP lewat trigger push_on_message, balon robot di desktop).

alter table public.conversations add column if not exists project_id uuid references public.projects(id) on delete cascade;
create unique index if not exists conversations_project_unique on public.conversations (project_id) where project_id is not null;

-- Pastikan grup proyek ada & anggotanya sama dengan anggota proyek. Mengembalikan id grup (atau null).
create or replace function private.sync_project_group(p_project_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project public.projects%rowtype;
  v_conv uuid;
  v_has_members boolean;
begin
  select * into v_project from public.projects where id = p_project_id;
  if not found then return null; end if;
  select exists (select 1 from public.project_members where project_id = p_project_id) into v_has_members;
  select id into v_conv from public.conversations where project_id = p_project_id;
  if v_conv is null then
    if not v_has_members then return null; end if;
    insert into public.conversations (kind, title, created_by, project_id)
    values ('group', left(v_project.emoji || ' ' || v_project.title, 120), v_project.owner_id, p_project_id)
    returning id into v_conv;
  else
    update public.conversations set title = left(v_project.emoji || ' ' || v_project.title, 120)
    where id = v_conv and title is distinct from left(v_project.emoji || ' ' || v_project.title, 120);
  end if;
  -- anggota: pemilik + anggota proyek
  insert into public.conversation_members (conversation_id, user_id)
  select v_conv, u from (
    select v_project.owner_id as u
    union select pm.user_id from public.project_members pm where pm.project_id = p_project_id
  ) s
  where not exists (select 1 from public.conversation_members cm where cm.conversation_id = v_conv and cm.user_id = s.u);
  -- yang sudah tidak di proyek dikeluarkan dari grup
  delete from public.conversation_members cm
  where cm.conversation_id = v_conv
    and cm.user_id <> v_project.owner_id
    and not exists (select 1 from public.project_members pm where pm.project_id = p_project_id and pm.user_id = cm.user_id);
  return v_conv;
end;
$$;
revoke all on function private.sync_project_group(uuid) from public, anon, authenticated;

-- Teman diajak -> grup disinkronkan + pesan sambutan (memicu notifikasi ke teman itu).
create or replace function private.on_project_member_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv uuid;
  v_project public.projects%rowtype;
  v_inviter text;
  v_friend text;
begin
  v_conv := private.sync_project_group(new.project_id);
  if v_conv is null then return new; end if;
  select * into v_project from public.projects where id = new.project_id;
  select coalesce(nullif(btrim(display_name), ''), 'Teman') into v_inviter from public.profiles where id = new.added_by;
  select coalesce(nullif(btrim(display_name), ''), 'teman') into v_friend from public.profiles where id = new.user_id;
  insert into public.messages (conversation_id, sender_id, body)
  values (v_conv, new.added_by,
    left('👋 ' || coalesce(v_inviter, 'Teman') || ' mengajak ' || coalesce(v_friend, 'teman') || ' ke proyek ' || v_project.emoji || ' ' || v_project.title || '. Yuk kerjain bareng! To-do proyek ini ada di menu Semua tugas / Reminder.', 4000));
  return new;
end;
$$;

create or replace function private.on_project_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.sync_project_group(old.project_id);
  return old;
end;
$$;

create or replace function private.on_project_renamed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.title is distinct from old.title or new.emoji is distinct from old.emoji then
    update public.conversations set title = left(new.emoji || ' ' || new.title, 120) where project_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists project_member_added_group on public.project_members;
create trigger project_member_added_group after insert on public.project_members
  for each row execute function private.on_project_member_added();
drop trigger if exists project_member_removed_group on public.project_members;
create trigger project_member_removed_group after delete on public.project_members
  for each row execute function private.on_project_member_removed();
drop trigger if exists project_renamed_group on public.projects;
create trigger project_renamed_group after update on public.projects
  for each row execute function private.on_project_renamed();

-- Grup untuk proyek yang sudah punya anggota sebelum fitur ini ada (tanpa pesan sambutan).
select private.sync_project_group(p.id) from public.projects p
where exists (select 1 from public.project_members pm where pm.project_id = p.id);
