-- ============================================================
-- Jigokubara-Gumi — Fase 7 (Arsip & Pengumuman)
-- 0023: pengumuman internal dan arsip dokumen organisasi
--
-- Pengumuman:
--   * dibaca seluruh anggota aktif
--   * dibuat/diubah/dihapus pemegang announcements.manage
--   * bisa disematkan (pin) agar tampil paling atas di dashboard
-- Arsip:
--   * metadata dokumen di public.archive_documents
--   * berkas di bucket privat "arsip" (signed URL berbatas waktu)
--   * hanya pemegang archives.manage yang dapat membaca
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Pengumuman
-- ------------------------------------------------------------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  is_pinned boolean not null default false,
  published_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint announcements_title_length
    check (char_length(btrim(title)) between 3 and 120),
  constraint announcements_body_length
    check (char_length(btrim(body)) between 5 and 4000)
);

create index if not exists announcements_published_idx
  on public.announcements (is_pinned desc, published_at desc);

drop trigger if exists announcements_set_updated_at on public.announcements;
create trigger announcements_set_updated_at
before update on public.announcements
for each row execute function public.set_updated_at();

alter table public.announcements enable row level security;

revoke all on public.announcements from anon;
revoke all on public.announcements from authenticated;
grant select on public.announcements to authenticated;
grant all privileges on public.announcements to service_role;

drop policy if exists "announcements_select_members" on public.announcements;
create policy "announcements_select_members"
on public.announcements for select
to authenticated
using (public.is_active_member());

-- ------------------------------------------------------------
-- 2. Arsip dokumen
-- ------------------------------------------------------------
create table if not exists public.archive_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'Dokumen',
  description text,
  file_path text not null,
  file_name text not null,
  file_size bigint not null default 0 check (file_size >= 0),
  mime_type text,
  uploaded_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint archive_documents_title_length
    check (char_length(btrim(title)) between 3 and 120),
  constraint archive_documents_category_valid
    check (category in ('Dokumen', 'Peraturan', 'Keuangan', 'Lainnya'))
);

create index if not exists archive_documents_category_idx
  on public.archive_documents (category, created_at desc);

drop trigger if exists archive_documents_set_updated_at on public.archive_documents;
create trigger archive_documents_set_updated_at
before update on public.archive_documents
for each row execute function public.set_updated_at();

alter table public.archive_documents enable row level security;

revoke all on public.archive_documents from anon;
revoke all on public.archive_documents from authenticated;
grant select on public.archive_documents to authenticated;
grant all privileges on public.archive_documents to service_role;

drop policy if exists "archive_documents_select_manage" on public.archive_documents;
create policy "archive_documents_select_manage"
on public.archive_documents for select
to authenticated
using (public.has_permission('archives.manage'));

-- ------------------------------------------------------------
-- 3. RPC pengumuman
-- ------------------------------------------------------------
create or replace function public.save_announcement(
  p_id uuid,
  p_title text,
  p_body text,
  p_pinned boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('announcements.manage') then
    raise exception 'Hanya pengelola pengumuman yang dapat menyimpan pengumuman.'
      using errcode = '42501';
  end if;

  if char_length(v_title) < 3 or char_length(v_title) > 120 then
    raise exception 'Judul pengumuman harus 3 sampai 120 karakter.'
      using errcode = '22023';
  end if;

  if char_length(v_body) < 5 or char_length(v_body) > 4000 then
    raise exception 'Isi pengumuman harus 5 sampai 4000 karakter.'
      using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.announcements (title, body, is_pinned, created_by)
    values (v_title, v_body, coalesce(p_pinned, false), v_actor)
    returning id into v_id;

    select to_jsonb(a) into v_after
    from public.announcements a
    where a.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'announcement.create', 'announcements', v_id, null, v_after);
  else
    select to_jsonb(a) into v_before
    from public.announcements a
    where a.id = p_id
    for update;

    if v_before is null then
      raise exception 'Pengumuman tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.announcements
    set title = v_title,
        body = v_body,
        is_pinned = coalesce(p_pinned, false),
        updated_by = v_actor
    where id = p_id;

    select to_jsonb(a) into v_after
    from public.announcements a
    where a.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'announcement.update', 'announcements', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.save_announcement(uuid, text, text, boolean)
  from public, anon;
grant execute on function public.save_announcement(uuid, text, text, boolean)
  to authenticated;

create or replace function public.delete_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
begin
  if v_actor is null or not public.has_permission('announcements.manage') then
    raise exception 'Hanya pengelola pengumuman yang dapat menghapus pengumuman.'
      using errcode = '42501';
  end if;

  select to_jsonb(a) into v_before
  from public.announcements a
  where a.id = p_id
  for update;

  if v_before is null then
    raise exception 'Pengumuman tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  delete from public.announcements where id = p_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'announcement.delete', 'announcements', p_id, v_before, null);
end;
$$;

revoke all on function public.delete_announcement(uuid) from public, anon;
grant execute on function public.delete_announcement(uuid) to authenticated;

-- ------------------------------------------------------------
-- 4. RPC arsip
-- ------------------------------------------------------------
create or replace function public.save_archive_document(
  p_id uuid,
  p_title text,
  p_category text,
  p_description text,
  p_file_path text,
  p_file_name text,
  p_file_size bigint,
  p_mime_type text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_category text := coalesce(nullif(btrim(coalesce(p_category, '')), ''), 'Dokumen');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_path text := nullif(btrim(coalesce(p_file_path, '')), '');
  v_name text := nullif(btrim(coalesce(p_file_name, '')), '');
  v_size bigint := coalesce(p_file_size, 0);
  v_id uuid;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('archives.manage') then
    raise exception 'Hanya pengelola arsip yang dapat menyimpan dokumen.'
      using errcode = '42501';
  end if;

  if char_length(v_title) < 3 or char_length(v_title) > 120 then
    raise exception 'Judul dokumen harus 3 sampai 120 karakter.'
      using errcode = '22023';
  end if;

  if v_category not in ('Dokumen', 'Peraturan', 'Keuangan', 'Lainnya') then
    raise exception 'Kategori arsip tidak dikenal.'
      using errcode = '22023';
  end if;

  if v_size < 0 or v_size > 20971520 then
    raise exception 'Ukuran berkas maksimal 20 MB.'
      using errcode = '22023';
  end if;

  if p_id is null then
    if v_path is null or v_name is null then
      raise exception 'Berkas arsip wajib diunggah.'
        using errcode = '22023';
    end if;

    -- Berkas baru harus berada di folder pengunggah.
    if v_path not like (v_actor::text || '/%') then
      raise exception 'Berkas arsip tidak valid.'
        using errcode = '42501';
    end if;

    insert into public.archive_documents (
      title, category, description, file_path, file_name,
      file_size, mime_type, uploaded_by
    )
    values (
      v_title, v_category, v_description, v_path, v_name,
      v_size, nullif(btrim(coalesce(p_mime_type, '')), ''), v_actor
    )
    returning id into v_id;

    select to_jsonb(d) into v_after
    from public.archive_documents d
    where d.id = v_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'archive.upload', 'archive_documents', v_id, null, v_after);
  else
    select to_jsonb(d) into v_before
    from public.archive_documents d
    where d.id = p_id
    for update;

    if v_before is null then
      raise exception 'Dokumen arsip tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.archive_documents
    set title = v_title,
        category = v_category,
        description = v_description,
        file_path = coalesce(v_path, file_path),
        file_name = coalesce(v_name, file_name),
        file_size = case when v_path is null then file_size else v_size end,
        mime_type = case
          when v_path is null then mime_type
          else nullif(btrim(coalesce(p_mime_type, '')), '')
        end
    where id = p_id;

    select to_jsonb(d) into v_after
    from public.archive_documents d
    where d.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (v_actor, 'archive.update', 'archive_documents', p_id, v_before, v_after);

    v_id := p_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.save_archive_document(
  uuid, text, text, text, text, text, bigint, text
) from public, anon;
grant execute on function public.save_archive_document(
  uuid, text, text, text, text, text, bigint, text
) to authenticated;

create or replace function public.delete_archive_document(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_before jsonb;
  v_path text;
begin
  if v_actor is null or not public.has_permission('archives.manage') then
    raise exception 'Hanya pengelola arsip yang dapat menghapus dokumen.'
      using errcode = '42501';
  end if;

  select to_jsonb(d), d.file_path into v_before, v_path
  from public.archive_documents d
  where d.id = p_id
  for update;

  if v_before is null then
    raise exception 'Dokumen arsip tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  delete from public.archive_documents where id = p_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (v_actor, 'archive.delete', 'archive_documents', p_id, v_before, null);

  return v_path;
end;
$$;

revoke all on function public.delete_archive_document(uuid) from public, anon;
grant execute on function public.delete_archive_document(uuid) to authenticated;

-- ------------------------------------------------------------
-- 5. Bucket arsip + policy storage
--    Dilewati bila proyek tidak memakai Supabase Storage.
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('arsip', 'arsip', false, 20971520)
    on conflict (id) do update
      set public = false,
          file_size_limit = 20971520;
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'objects'
  ) then
    execute 'drop policy if exists "arsip_insert_manage" on storage.objects';
    execute $p$
      create policy "arsip_insert_manage"
      on storage.objects for insert
      to authenticated
      with check (
        bucket_id = 'arsip'
        and public.has_permission('archives.manage')
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
    $p$;

    execute 'drop policy if exists "arsip_select_manage" on storage.objects';
    execute $p$
      create policy "arsip_select_manage"
      on storage.objects for select
      to authenticated
      using (
        bucket_id = 'arsip'
        and public.has_permission('archives.manage')
      )
    $p$;

    execute 'drop policy if exists "arsip_delete_manage" on storage.objects';
    execute $p$
      create policy "arsip_delete_manage"
      on storage.objects for delete
      to authenticated
      using (
        bucket_id = 'arsip'
        and public.has_permission('archives.manage')
      )
    $p$;
  end if;
end
$$;

notify pgrst, 'reload schema';
