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

create table if not exists public.verification_results (
  deliverable_id text primary key references public.deliverables(id) on delete cascade,
  deterministic_checks jsonb not null default '[]'::jsonb,
  ai_checklist jsonb not null default '[]'::jsonb,
  sentiment text not null default 'neutral',
  brand_safety_flag boolean not null default false,
  verdict text not null default 'NEEDS_REVIEW',
  engine_source text not null default 'deterministic_local',
  checked_at timestamptz not null default now()
);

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
  p_engine_source text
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

  select id into v_creator_id
  from public.creators
  where lower(handle) = lower(p_creator_handle)
  limit 1;

  if v_creator_id is null then
    v_creator_id := 'REP-' || upper(substr(md5(random()::text), 1, 6));
    insert into public.creators (id, name, handle, platform, tier, market, campus)
    values (
      v_creator_id,
      trim(p_creator_name),
      trim(p_creator_handle),
      coalesce(nullif(p_creator_platform, ''), 'instagram'),
      'campus_rep',
      coalesce(nullif(p_creator_market, ''), 'GH'),
      coalesce(nullif(p_creator_campus, ''), 'N/A')
    );
  end if;

  insert into public.deliverables (
    id, campaign_id, creator_id, channel, post_url, caption, transcript_or_notes,
    proof_file_hash, proof_file_name, proof_image_url, campus_code, check_in_at,
    due_at, submitted_at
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
    nullif(p_campus_code, ''),
    case when p_channel = 'campus_activation' then v_now else null end,
    v_campaign.ends_at,
    v_now
  );

  insert into public.verification_results (
    deliverable_id, deterministic_checks, ai_checklist, sentiment,
    brand_safety_flag, verdict, engine_source, checked_at
  ) values (
    p_deliverable_id,
    coalesce(p_deterministic_checks, '[]'::jsonb),
    coalesce(p_ai_checklist, '[]'::jsonb),
    coalesce(p_sentiment, 'neutral'),
    coalesce(p_brand_safety_flag, false),
    coalesce(p_verdict, 'NEEDS_REVIEW'),
    coalesce(p_engine_source, 'deterministic_local'),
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
    'feedback_note', (
      select a.reason
      from public.audit_logs a
      where a.deliverable_id = d.id
        and a.action in ('REQUEST_REUPLOAD', 'MANUAL_OVERRIDE', 'MANUAL_APPROVE')
      order by a.timestamp desc
      limit 1
    )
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

-- Grant execute permissions cleanly
grant execute on function public.get_public_campaign_by_slug(text) to anon, authenticated;
grant execute on function public.check_proof_hash_exists(text) to anon, authenticated;
grant execute on function public.submit_public_deliverable(
  text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, jsonb, jsonb, text, boolean, text
) to anon, authenticated;
grant execute on function public.get_public_share_bundle(text) to anon, authenticated;
grant execute on function public.get_submission_status_by_receipt(text, text) to anon, authenticated;
