-- ==============================================================================
-- LemTrack OS — Supabase Cloud Schema, Storage & Hardened RLS Policies
-- Paste this entire file into: Supabase Dashboard -> SQL Editor -> Run
-- ==============================================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. TABLES
-- ------------------------------------------------------------------------------

create table if not exists public.campaigns (
  id text primary key,
  slug text not null unique,
  share_token text not null unique default encode(gen_random_bytes(12), 'hex'),
  name text not null,
  client text not null,
  sub_brand text not null default 'Influencer Africa',
  markets text[] not null default array['GH'],
  key_message text not null default '',
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  assigned_creator_ids text[] not null default '{}'::text[],
  channel_rules jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.creators (
  id text primary key,
  name text not null,
  handle text not null,
  platform text not null default 'instagram',
  tier text not null default 'campus_rep',
  market text not null default 'GH',
  campus text not null default 'UG Legon',
  is_roster boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.deliverables (
  id text primary key,
  campaign_id text not null references public.campaigns(id) on delete cascade,
  creator_id text not null references public.creators(id) on delete cascade,
  channel text not null,
  post_url text not null default '',
  caption text not null default '',
  transcript_or_notes text not null default '',
  proof_file_hash text not null default '',
  proof_file_name text,
  proof_image_url text,
  submitted_name text,
  submitted_handle text,
  version integer not null default 1,
  campus_code text,
  check_in_at timestamptz,
  due_at timestamptz not null,
  submitted_at timestamptz,
  reach integer not null default 0,
  impressions integer not null default 0,
  likes integer not null default 0,
  comments integer not null default 0,
  shares integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_deliverables_campaign on public.deliverables(campaign_id);
create index if not exists idx_deliverables_hash on public.deliverables(proof_file_hash) where proof_file_hash <> '';

-- Safe idempotent upgrades for existing deployments (v2.0 -> v2.1)
alter table public.campaigns add column if not exists assigned_creator_ids text[] not null default '{}'::text[];
alter table public.creators add column if not exists is_roster boolean not null default true;
alter table public.deliverables add column if not exists submitted_name text;
alter table public.deliverables add column if not exists submitted_handle text;
alter table public.deliverables add column if not exists version integer not null default 1;

create table if not exists public.verification_results (
  deliverable_id text primary key references public.deliverables(id) on delete cascade,
  deterministic_checks jsonb not null default '[]'::jsonb,
  ai_checklist jsonb not null default '[]'::jsonb,
  sentiment text not null default 'neutral',
  brand_safety_flag boolean not null default false,
  verdict text not null default 'NEEDS_REVIEW',
  engine_source text not null default 'deterministic_local',
  metadata jsonb not null default '{}'::jsonb,
  checked_at timestamptz not null default now()
);

-- Safe idempotent upgrade for existing deployments (v2.1 -> v2.2)
alter table public.verification_results add column if not exists metadata jsonb not null default '{}'::jsonb;

create table if not exists public.audit_logs (
  id text primary key,
  deliverable_id text not null references public.deliverables(id) on delete cascade,
  actor text not null,
  action text not null,
  reason text not null,
  timestamp timestamptz not null default now()
);

create index if not exists idx_audit_deliverable on public.audit_logs(deliverable_id);
create index if not exists idx_audit_timestamp on public.audit_logs(timestamp desc);

-- ------------------------------------------------------------------------------
-- 2. STORAGE BUCKET (`proof-uploads`)
-- ------------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('proof-uploads', 'proof-uploads', true)
on conflict (id) do nothing;

-- ------------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS)
-- ------------------------------------------------------------------------------

alter table public.campaigns enable row level security;
alter table public.creators enable row level security;
alter table public.deliverables enable row level security;
alter table public.verification_results enable row level security;
alter table public.audit_logs enable row level security;

-- Authenticated agency users: FULL CRUD across all tables
drop policy if exists "auth_all_campaigns" on public.campaigns;
create policy "auth_all_campaigns" on public.campaigns
  for all to authenticated using (true) with check (true);

drop policy if exists "auth_all_creators" on public.creators;
create policy "auth_all_creators" on public.creators
  for all to authenticated using (true) with check (true);

drop policy if exists "auth_all_deliverables" on public.deliverables;
create policy "auth_all_deliverables" on public.deliverables
  for all to authenticated using (true) with check (true);

drop policy if exists "auth_all_results" on public.verification_results;
create policy "auth_all_results" on public.verification_results
  for all to authenticated using (true) with check (true);

drop policy if exists "auth_all_audit" on public.audit_logs;
create policy "auth_all_audit" on public.audit_logs
  for all to authenticated using (true) with check (true);

-- Storage policies: authenticated full access; anon can upload proof screenshots
drop policy if exists "proof_uploads_public_read" on storage.objects;
create policy "proof_uploads_public_read" on storage.objects
  for select using (bucket_id = 'proof-uploads');

drop policy if exists "proof_uploads_anon_insert" on storage.objects;
create policy "proof_uploads_anon_insert" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'proof-uploads');

drop policy if exists "proof_uploads_auth_delete" on storage.objects;
create policy "proof_uploads_auth_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'proof-uploads');

-- ------------------------------------------------------------------------------
-- 4. HARDENED PUBLIC RPCs (Avoids exposing full tables to anonymous users)
-- ------------------------------------------------------------------------------

-- 4a. Public rep submission page: fetch ONLY safe metadata by campaign slug
create or replace function public.get_public_campaign_by_slug(p_slug text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', c.id,
    'slug', c.slug,
    'name', c.name,
    'client', c.client,
    'sub_brand', c.sub_brand,
    'markets', c.markets,
    'key_message', c.key_message,
    'starts_at', c.starts_at,
    'ends_at', c.ends_at,
    'channel_rules', c.channel_rules
  )
  from public.campaigns c
  where lower(c.slug) = lower(p_slug)
  limit 1;
$$;

-- 4b. Duplicate SHA-256 check: returns boolean only (never leaks other reps)
create or replace function public.check_proof_hash_exists(p_hash text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists(
    select 1 from public.deliverables d
    where d.proof_file_hash = p_hash
      and p_hash is not null
      and length(trim(p_hash)) > 0
  );
$$;

-- 4c. Public rep submission insert (creates/matches creator stub + deliverable + initial result + audit)
create or replace function public.submit_public_deliverable(
  p_campaign_slug text,
  p_creator_name text,
  p_creator_handle text,
  p_creator_platform text,
  p_creator_campus text,
  p_creator_market text,
  p_deliverable_id text,
  p_channel text,
  p_post_url text,
  p_caption text,
  p_notes text,
  p_proof_file_hash text,
  p_proof_file_name text,
  p_proof_image_url text,
  p_campus_code text,
  p_verdict text,
  p_deterministic_checks jsonb,
  p_ai_checklist jsonb,
  p_sentiment text,
  p_brand_safety_flag boolean,
  p_engine_source text,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campaign public.campaigns%rowtype;
  v_creator_id text;
  v_now timestamptz := now();
begin
  select * into v_campaign
  from public.campaigns
  where lower(slug) = lower(p_campaign_slug)
  limit 1;

  if not found then
    raise exception 'Campaign not found for slug %', p_campaign_slug;
  end if;

  -- Match ONLY official roster creators (`is_roster = true`) by normalized handle
  select id into v_creator_id
  from public.creators
  where is_roster = true
    and lower(regexp_replace(trim(handle), '^@+', '')) = lower(regexp_replace(trim(p_creator_handle), '^@+', ''))
  limit 1;

  -- If unknown handle, create an ad-hoc stub marked is_roster = false so it never pollutes the official roster
  if v_creator_id is null then
    v_creator_id := 'EXT-' || upper(substr(md5(random()::text), 1, 6));
    insert into public.creators (id, name, handle, platform, tier, market, campus, is_roster)
    values (
      v_creator_id,
      trim(p_creator_name),
      trim(p_creator_handle),
      coalesce(nullif(p_creator_platform, ''), 'instagram'),
      'campus_rep',
      coalesce(nullif(p_creator_market, ''), 'GH'),
      coalesce(nullif(p_creator_campus, ''), 'N/A'),
      false
    );
  end if;

  insert into public.deliverables (
    id, campaign_id, creator_id, channel, post_url, caption, transcript_or_notes,
    proof_file_hash, proof_file_name, proof_image_url, submitted_name, submitted_handle,
    version, campus_code, check_in_at, due_at, submitted_at
  ) values (
    p_deliverable_id,
    v_campaign.id,
    v_creator_id,
    p_channel,
    coalesce(p_post_url, ''),
    coalesce(p_caption, ''),
    coalesce(p_notes, ''),
    coalesce(p_proof_file_hash, ''),
    p_proof_file_name,
    p_proof_image_url,
    trim(p_creator_name),
    trim(p_creator_handle),
    1,
    nullif(p_campus_code, ''),
    case when p_channel = 'campus_activation' then v_now else null end,
    v_campaign.ends_at,
    v_now
  );

  insert into public.verification_results (
    deliverable_id, deterministic_checks, ai_checklist, sentiment,
    brand_safety_flag, verdict, engine_source, metadata, checked_at
  ) values (
    p_deliverable_id,
    coalesce(p_deterministic_checks, '[]'::jsonb),
    coalesce(p_ai_checklist, '[]'::jsonb),
    coalesce(p_sentiment, 'neutral'),
    coalesce(p_brand_safety_flag, false),
    coalesce(p_verdict, 'NEEDS_REVIEW'),
    coalesce(p_engine_source, 'deterministic_local'),
    coalesce(p_metadata, '{}'::jsonb),
    v_now
  );

  insert into public.audit_logs (id, deliverable_id, actor, action, reason, timestamp)
  values (
    'AUD-' || upper(substr(md5(random()::text), 1, 8)),
    p_deliverable_id,
    'Public Rep Portal',
    'SUBMITTED_' || coalesce(p_verdict, 'NEEDS_REVIEW'),
    'Submitted via /submit/' || v_campaign.slug || ' with SHA-256 integrity hash.',
    v_now
  );

  return jsonb_build_object(
    'deliverable_id', p_deliverable_id,
    'creator_id', v_creator_id,
    'verdict', coalesce(p_verdict, 'NEEDS_REVIEW'),
    'submitted_at', v_now
  );
end;
$$;

-- 4d. Public read-only sponsor share portal: returns ONLY verified deliverables for valid share_token
create or replace function public.get_public_share_bundle(p_share_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campaign public.campaigns%rowtype;
  v_total_count integer;
  v_verified jsonb;
begin
  select * into v_campaign
  from public.campaigns
  where share_token = p_share_token
  limit 1;

  if not found then
    return null;
  end if;

  select count(*) into v_total_count
  from public.deliverables
  where campaign_id = v_campaign.id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', d.id,
      'channel', d.channel,
      'post_url', d.post_url,
      'caption', d.caption,
      'proof_image_url', d.proof_image_url,
      'submitted_at', d.submitted_at,
      'reach', d.reach,
      'impressions', d.impressions,
      'likes', d.likes,
      'comments', d.comments,
      'shares', d.shares,
      'creator_name', c.name,
      'creator_handle', c.handle,
      'creator_campus', c.campus,
      'creator_market', c.market,
      'sentiment', vr.sentiment
    ) order by d.reach desc
  ), '[]'::jsonb)
  into v_verified
  from public.deliverables d
  join public.verification_results vr on vr.deliverable_id = d.id
  join public.creators c on c.id = d.creator_id
  where d.campaign_id = v_campaign.id
    and vr.verdict = 'VERIFIED';

  return jsonb_build_object(
    'campaign', jsonb_build_object(
      'id', v_campaign.id,
      'name', v_campaign.name,
      'client', v_campaign.client,
      'sub_brand', v_campaign.sub_brand,
      'markets', v_campaign.markets,
      'key_message', v_campaign.key_message,
      'starts_at', v_campaign.starts_at,
      'ends_at', v_campaign.ends_at
    ),
    'total_scheduled', v_total_count,
    'verified_deliverables', v_verified
  );
end;
$$;

-- 4e. Safe receipt status lookup: strictly scoped to ONE receipt + campaign slug
-- Never exposes other reps' data or internal audit chatter.
create or replace function public.get_submission_status_by_receipt(
  p_slug text,
  p_receipt_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
    'receipt_id', d.id,
    'campaign_name', c.name,
    'channel', d.channel,
    'submitted_at', d.submitted_at,
    'verdict', vr.verdict,
    'version', coalesce(d.version, 1),
    'post_url', coalesce(d.post_url, ''),
    'caption', coalesce(d.caption, ''),
    'notes', coalesce(d.transcript_or_notes, ''),
    'can_resubmit', (
      vr.verdict = 'MISSING_OR_FLAGGED'
      or (
        vr.verdict <> 'VERIFIED'
        and exists (
          select 1 from public.audit_logs a2
          where a2.deliverable_id = d.id
            and a2.action in ('REQUEST_REUPLOAD', 'BULK_REQUEST_REUPLOAD')
        )
      )
    ),
    'feedback_note', (
      select a.reason
      from public.audit_logs a
      where a.deliverable_id = d.id
        and a.action in (
          'REQUEST_REUPLOAD',
          'BULK_REQUEST_REUPLOAD',
          'MANUAL_OVERRIDE',
          'MANUAL_APPROVE',
          'BULK_MANUAL_APPROVE'
        )
      order by a.timestamp desc
      limit 1
    ),
    'failed_deterministic_checks', coalesce(
      (
        select jsonb_agg(item)
        from jsonb_array_elements(coalesce(vr.deterministic_checks, '[]'::jsonb)) as item
        where coalesce((item->>'passed')::boolean, false) = false
      ),
      '[]'::jsonb
    ),
    'failed_ai_checklist', coalesce(
      (
        select jsonb_agg(item)
        from jsonb_array_elements(coalesce(vr.ai_checklist, '[]'::jsonb)) as item
        where coalesce((item->>'passed')::boolean, false) = false
      ),
      '[]'::jsonb
    ),
    'passed_deterministic_checks', coalesce(
      (
        select jsonb_agg(item)
        from jsonb_array_elements(coalesce(vr.deterministic_checks, '[]'::jsonb)) as item
        where coalesce((item->>'passed')::boolean, false) = true
      ),
      '[]'::jsonb
    ),
    'passed_ai_checklist', coalesce(
      (
        select jsonb_agg(item)
        from jsonb_array_elements(coalesce(vr.ai_checklist, '[]'::jsonb)) as item
        where coalesce((item->>'passed')::boolean, false) = true
      ),
      '[]'::jsonb
    ),
    'metadata', coalesce(vr.metadata, '{}'::jsonb)
  )
  into v_result
  from public.deliverables d
  join public.campaigns c on c.id = d.campaign_id
  join public.verification_results vr on vr.deliverable_id = d.id
  where lower(c.slug) = lower(trim(p_slug))
    and upper(d.id) = upper(trim(p_receipt_id))
  limit 1;

  return v_result;
end;
$$;

-- 4f. Hardened public resubmission RPC: attaches v2/v3 under the SAME Receipt ID.
-- Strictly blocks overwriting VERIFIED receipts and re-checks duplicate hash / URL server-side.
create or replace function public.resubmit_public_deliverable(
  p_slug text,
  p_receipt_id text,
  p_post_url text,
  p_caption text,
  p_proof_hash text,
  p_proof_url text,
  p_proof_file_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campaign public.campaigns%rowtype;
  v_deliv public.deliverables%rowtype;
  v_verdict text;
  v_latest_action text;
  v_next_version integer;
  v_dup_hash boolean := false;
  v_dup_url boolean := false;
  v_new_verdict text;
  v_now timestamptz := now();
begin
  select * into v_campaign
  from public.campaigns
  where lower(slug) = lower(trim(p_slug))
  limit 1;

  if not found then
    raise exception 'Campaign not found for slug %', p_slug;
  end if;

  select * into v_deliv
  from public.deliverables
  where campaign_id = v_campaign.id
    and upper(id) = upper(trim(p_receipt_id))
  limit 1;

  if not found then
    raise exception 'Receipt % not found for campaign %', p_receipt_id, p_slug;
  end if;

  select verdict into v_verdict
  from public.verification_results
  where deliverable_id = v_deliv.id;

  select action into v_latest_action
  from public.audit_logs
  where deliverable_id = v_deliv.id
  order by timestamp desc
  limit 1;

  -- HARD GUARD: Never allow anonymous overwrite of VERIFIED deliverables
  if v_verdict = 'VERIFIED' then
    raise exception 'Receipt % is already VERIFIED and cannot be overwritten.', v_deliv.id;
  end if;

  if v_verdict <> 'MISSING_OR_FLAGGED'
     and coalesce(v_latest_action, '') not in ('REQUEST_REUPLOAD', 'BULK_REQUEST_REUPLOAD') then
    raise exception 'Receipt % is not open for resubmission.', v_deliv.id;
  end if;

  -- Re-check duplicate SHA-256 hash and post_url against OTHER deliverables
  if p_proof_hash is not null and length(trim(p_proof_hash)) > 0 then
    select exists(
      select 1 from public.deliverables d
      where d.id <> v_deliv.id
        and d.proof_file_hash = trim(p_proof_hash)
    ) into v_dup_hash;
  end if;

  if p_post_url is not null and length(trim(p_post_url)) > 0 then
    select exists(
      select 1 from public.deliverables d
      where d.id <> v_deliv.id
        and lower(rtrim(trim(d.post_url), '/')) = lower(rtrim(trim(p_post_url), '/'))
    ) into v_dup_url;
  end if;

  v_next_version := coalesce(v_deliv.version, 1) + 1;
  v_new_verdict := case when (v_dup_hash or v_dup_url) then 'MISSING_OR_FLAGGED' else 'NEEDS_REVIEW' end;

  update public.deliverables
  set
    post_url = coalesce(p_post_url, v_deliv.post_url),
    caption = coalesce(p_caption, v_deliv.caption),
    proof_file_hash = coalesce(nullif(trim(p_proof_hash), ''), v_deliv.proof_file_hash),
    proof_image_url = coalesce(nullif(trim(p_proof_url), ''), v_deliv.proof_image_url),
    proof_file_name = coalesce(nullif(trim(p_proof_file_name), ''), v_deliv.proof_file_name),
    version = v_next_version,
    submitted_at = v_now
  where id = v_deliv.id;

  update public.verification_results
  set
    verdict = v_new_verdict,
    engine_source = 'deterministic_local',
    checked_at = v_now
  where deliverable_id = v_deliv.id;

  insert into public.audit_logs (id, deliverable_id, actor, action, reason, timestamp)
  values (
    'AUD-' || upper(substr(md5(random()::text), 1, 8)),
    v_deliv.id,
    'Public Rep Portal',
    'RESUBMITTED_V' || v_next_version::text,
    case
      when v_dup_hash then 'v' || (v_next_version - 1)::text || ' flagged → v' || v_next_version::text || ' resubmitted, but duplicate SHA-256 hash still detected.'
      when v_dup_url then 'v' || (v_next_version - 1)::text || ' flagged → v' || v_next_version::text || ' resubmitted, but duplicate post URL still detected.'
      else 'v' || (v_next_version - 1)::text || ' flagged → v' || v_next_version::text || ' resubmitted for agency review.'
    end,
    v_now
  );

  return jsonb_build_object(
    'receipt_id', v_deliv.id,
    'version', v_next_version,
    'verdict', v_new_verdict,
    'duplicate_flag', (v_dup_hash or v_dup_url)
  );
end;
$$;

-- Grant execute permissions cleanly
grant execute on function public.get_public_campaign_by_slug(text) to anon, authenticated;
grant execute on function public.check_proof_hash_exists(text) to anon, authenticated;
grant execute on function public.submit_public_deliverable(
  text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, jsonb, jsonb, text, boolean, text, jsonb
) to anon, authenticated;
grant execute on function public.get_public_share_bundle(text) to anon, authenticated;
grant execute on function public.get_submission_status_by_receipt(text, text) to anon, authenticated;
grant execute on function public.resubmit_public_deliverable(
  text, text, text, text, text, text, text
) to anon, authenticated;
