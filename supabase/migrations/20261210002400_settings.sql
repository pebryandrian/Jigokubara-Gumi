-- ============================================================
-- Jigokubara-Gumi — Fase 8 (Master Data & Pengaturan)
-- 0024: pengaturan organisasi yang benar-benar dipakai UI
--
-- `organization_settings` sudah ada sejak Fase 1 sebagai key-value
-- JSONB, tetapi belum ada jalan resmi untuk menulisnya dan nilainya
-- belum dibaca aplikasi. Migrasi ini menambah RPC penyimpan yang:
--   * hanya untuk pemegang settings.manage (Oyabun),
--   * memvalidasi kunci yang diizinkan beserta panjang nilainya,
--   * menulis audit log `settings.update` berisi before/after.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- Nilai bawaan agar UI selalu punya sesuatu untuk ditampilkan.
-- ------------------------------------------------------------
insert into public.organization_settings (key, value)
values
  ('org_name', to_jsonb('Jigokubara-Gumi'::text)),
  ('org_tagline', to_jsonb('FiveM Kotakita'::text))
on conflict (key) do nothing;

-- ------------------------------------------------------------
-- save_organization_settings
-- Menerima objek JSONB; hanya kunci di bawah yang diterima.
-- ------------------------------------------------------------
create or replace function public.save_organization_settings(p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_key text;
  v_raw jsonb;
  v_text text;
  v_allowed text[] := array[
    'org_name', 'org_tagline', 'org_logo_url', 'contact_discord'
  ];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_prev jsonb;
begin
  if v_actor is null or not public.has_permission('settings.manage') then
    raise exception 'Hanya pengelola pengaturan yang dapat menyimpan pengaturan.'
      using errcode = '42501';
  end if;

  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Data pengaturan tidak valid.'
      using errcode = '22023';
  end if;

  -- Tolak kunci asing agar tabel tidak menjadi tempat sampah.
  for v_key in select jsonb_object_keys(p_settings)
  loop
    if not (v_key = any (v_allowed)) then
      raise exception 'Kunci pengaturan "%" tidak dikenal.', v_key
        using errcode = '22023';
    end if;
  end loop;

  for v_key in select jsonb_object_keys(p_settings)
  loop
    v_raw := p_settings -> v_key;

    if jsonb_typeof(v_raw) = 'null' then
      v_text := '';
    elsif jsonb_typeof(v_raw) = 'string' then
      v_text := btrim(v_raw #>> '{}');
    else
      raise exception 'Nilai pengaturan "%" harus berupa teks.', v_key
        using errcode = '22023';
    end if;

    if v_key = 'org_name' then
      if char_length(v_text) < 2 or char_length(v_text) > 60 then
        raise exception 'Nama organisasi harus 2 sampai 60 karakter.'
          using errcode = '22023';
      end if;
    elsif v_key = 'org_tagline' then
      if char_length(v_text) > 80 then
        raise exception 'Tagline maksimal 80 karakter.'
          using errcode = '22023';
      end if;
    elsif v_key = 'org_logo_url' then
      if char_length(v_text) > 300 then
        raise exception 'URL logo maksimal 300 karakter.'
          using errcode = '22023';
      end if;
      if v_text <> '' and v_text !~ '^(/|https?://)' then
        raise exception 'URL logo harus diawali "/" atau "http(s)://".'
          using errcode = '22023';
      end if;
    elsif v_key = 'contact_discord' then
      if char_length(v_text) > 120 then
        raise exception 'Kontak Discord maksimal 120 karakter.'
          using errcode = '22023';
      end if;
    end if;

    select s.value into v_prev
    from public.organization_settings s
    where s.key = v_key;

    if found then
      v_before := v_before || jsonb_build_object(v_key, v_prev);
    end if;

    insert into public.organization_settings (key, value, updated_by)
    values (v_key, to_jsonb(v_text), v_actor)
    on conflict (key) do update
      set value = excluded.value,
          updated_by = excluded.updated_by;

    v_after := v_after || jsonb_build_object(v_key, to_jsonb(v_text));
  end loop;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'settings.update',
    'organization_settings',
    null,
    v_before,
    v_after
  );

  return v_after;
end;
$$;

revoke all on function public.save_organization_settings(jsonb) from public, anon;
grant execute on function public.save_organization_settings(jsonb) to authenticated;

notify pgrst, 'reload schema';
