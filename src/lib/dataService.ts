import type {
  AuditLogEntry,
  Campaign,
  CreatorRep,
  Deliverable,
  PublicShareBundle,
  ReceiptStatusResult,
  VerificationResult,
} from '../types';
import {
  buildInitialResults,
  DEMO_DATA_VERSION,
  INITIAL_CAMPAIGNS,
  INITIAL_CREATORS,
  INITIAL_DELIVERABLES,
} from '../data/seed';
import { IS_LIVE_CLOUD, supabase } from './supabase';

export const STORAGE_KEY = `lemtrack_os_state_${DEMO_DATA_VERSION}`;

export interface AppDataset {
  campaigns: Campaign[];
  creators: CreatorRep[];
  deliverables: Deliverable[];
  resultsById: Record<string, VerificationResult>;
}

export function loadLocalDataset(): AppDataset {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppDataset>;
      if (
        Array.isArray(parsed.campaigns) &&
        Array.isArray(parsed.creators) &&
        Array.isArray(parsed.deliverables) &&
        parsed.resultsById
      ) {
        return {
          campaigns: parsed.campaigns,
          creators: parsed.creators,
          deliverables: parsed.deliverables,
          resultsById: parsed.resultsById,
        };
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return {
    campaigns: INITIAL_CAMPAIGNS,
    creators: INITIAL_CREATORS,
    deliverables: INITIAL_DELIVERABLES,
    resultsById: buildInitialResults(INITIAL_CAMPAIGNS, INITIAL_DELIVERABLES),
  };
}

export function saveLocalDataset(dataset: AppDataset): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dataset));
  } catch {
    // ignore quota errors
  }
}

export function resetLocalDemo(): AppDataset {
  const fresh: AppDataset = {
    campaigns: INITIAL_CAMPAIGNS,
    creators: INITIAL_CREATORS,
    deliverables: INITIAL_DELIVERABLES,
    resultsById: buildInitialResults(INITIAL_CAMPAIGNS, INITIAL_DELIVERABLES),
  };
  saveLocalDataset(fresh);
  return fresh;
}

export function clearLocalSandbox(): AppDataset {
  const blank: AppDataset = {
    campaigns: [],
    creators: [],
    deliverables: [],
    resultsById: {},
  };
  saveLocalDataset(blank);
  return blank;
}

export async function fetchAgencyDataset(): Promise<AppDataset> {
  if (!IS_LIVE_CLOUD || !supabase) {
    return loadLocalDataset();
  }

  const [campRes, creatorRes, delivRes, verRes, auditRes] = await Promise.all([
    supabase.from('campaigns').select('*').order('created_at', { ascending: false }),
    supabase.from('creators').select('*').order('created_at', { ascending: false }),
    supabase.from('deliverables').select('*').order('submitted_at', { ascending: false }),
    supabase.from('verification_results').select('*'),
    supabase.from('audit_logs').select('*').order('timestamp', { ascending: false }),
  ]);

  if (campRes.error) throw campRes.error;
  if (creatorRes.error) throw creatorRes.error;
  if (delivRes.error) throw delivRes.error;
  if (verRes.error) throw verRes.error;
  if (auditRes.error) throw auditRes.error;

  const auditByDeliv: Record<string, AuditLogEntry[]> = {};
  for (const row of auditRes.data ?? []) {
    const key = row.deliverable_id as string;
    if (!auditByDeliv[key]) auditByDeliv[key] = [];
    auditByDeliv[key].push({
      id: row.id,
      actor: row.actor,
      action: row.action,
      reason: row.reason,
      timestamp: row.timestamp,
    });
  }

  const resultsById: Record<string, VerificationResult> = {};
  for (const row of verRes.data ?? []) {
    resultsById[row.deliverable_id] = {
      deliverable_id: row.deliverable_id,
      deterministic_checks: row.deterministic_checks ?? [],
      ai_checklist: row.ai_checklist ?? [],
      sentiment: row.sentiment ?? 'neutral',
      brand_safety_flag: Boolean(row.brand_safety_flag),
      verdict: row.verdict ?? 'NEEDS_REVIEW',
      engine_source: row.engine_source ?? 'deterministic_local',
      checked_at: row.checked_at,
      audit_log: auditByDeliv[row.deliverable_id] ?? [],
    };
  }

  return {
    campaigns: (campRes.data ?? []) as Campaign[],
    creators: (creatorRes.data ?? []) as CreatorRep[],
    deliverables: (delivRes.data ?? []) as Deliverable[],
    resultsById,
  };
}

export async function upsertCampaignCloud(campaign: Campaign): Promise<void> {
  if (!IS_LIVE_CLOUD || !supabase) return;
  const { error } = await supabase.from('campaigns').upsert({
    id: campaign.id,
    slug: campaign.slug,
    share_token: campaign.share_token,
    name: campaign.name,
    client: campaign.client,
    sub_brand: campaign.sub_brand,
    markets: campaign.markets,
    key_message: campaign.key_message,
    starts_at: campaign.starts_at,
    ends_at: campaign.ends_at,
    channel_rules: campaign.channel_rules,
  });
  if (error) throw error;
}

export async function deleteCampaignCloud(campaignId: string): Promise<void> {
  if (!IS_LIVE_CLOUD || !supabase) return;
  const { error } = await supabase.from('campaigns').delete().eq('id', campaignId);
  if (error) throw error;
}

export async function upsertCreatorsCloud(creators: CreatorRep[]): Promise<void> {
  if (!IS_LIVE_CLOUD || !supabase || creators.length === 0) return;
  const { error } = await supabase.from('creators').upsert(
    creators.map((c) => ({
      id: c.id,
      name: c.name,
      handle: c.handle,
      platform: c.platform,
      tier: c.tier,
      market: c.market,
      campus: c.campus,
    }))
  );
  if (error) throw error;
}

export async function persistVerificationResultCloud(
  result: VerificationResult,
  newAuditEntry?: AuditLogEntry
): Promise<void> {
  if (!IS_LIVE_CLOUD || !supabase) return;
  const { error } = await supabase.from('verification_results').upsert({
    deliverable_id: result.deliverable_id,
    deterministic_checks: result.deterministic_checks,
    ai_checklist: result.ai_checklist,
    sentiment: result.sentiment,
    brand_safety_flag: result.brand_safety_flag,
    verdict: result.verdict,
    engine_source: result.engine_source,
    checked_at: result.checked_at,
  });
  if (error) throw error;

  if (newAuditEntry) {
    const { error: audErr } = await supabase.from('audit_logs').insert({
      id: newAuditEntry.id,
      deliverable_id: result.deliverable_id,
      actor: newAuditEntry.actor,
      action: newAuditEntry.action,
      reason: newAuditEntry.reason,
      timestamp: newAuditEntry.timestamp,
    });
    if (audErr) throw audErr;
  }
}

export async function uploadProofImageCloud(
  file: File,
  campaignSlug: string,
  sha256: string
): Promise<string | undefined> {
  if (!IS_LIVE_CLOUD || !supabase) return undefined;
  const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
  const path = `${campaignSlug}/${sha256.slice(0, 16)}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from('proof-uploads')
    .upload(path, file, { upsert: false, contentType: file.type || 'image/jpeg' });
  if (error) return undefined;
  const { data } = supabase.storage.from('proof-uploads').getPublicUrl(path);
  return data.publicUrl;
}

export async function fetchPublicCampaignBySlug(slug: string): Promise<Campaign | null> {
  if (!IS_LIVE_CLOUD || !supabase) {
    const local = loadLocalDataset();
    return local.campaigns.find((c) => c.slug.toLowerCase() === slug.toLowerCase()) ?? null;
  }

  const { data, error } = await supabase.rpc('get_public_campaign_by_slug', {
    p_slug: slug,
  });
  if (error || !data) return null;
  return { ...(data as Campaign), share_token: '' };
}

export async function checkProofHashDuplicate(hash: string): Promise<boolean> {
  if (!hash.trim()) return false;
  if (!IS_LIVE_CLOUD || !supabase) {
    const local = loadLocalDataset();
    return local.deliverables.some((d) => d.proof_file_hash === hash);
  }
  const { data, error } = await supabase.rpc('check_proof_hash_exists', {
    p_hash: hash,
  });
  if (error) return false;
  return Boolean(data);
}

export async function fetchPublicShareBundle(
  shareToken: string
): Promise<PublicShareBundle | null> {
  if (!IS_LIVE_CLOUD || !supabase) {
    const local = loadLocalDataset();
    const campaign = local.campaigns.find((c) => c.share_token === shareToken);
    if (!campaign) return null;
    const creatorsById = Object.fromEntries(local.creators.map((c) => [c.id, c]));
    const allDeliv = local.deliverables.filter((d) => d.campaign_id === campaign.id);
    const verified = allDeliv
      .filter((d) => local.resultsById[d.id]?.verdict === 'VERIFIED')
      .map((d) => {
        const cr = creatorsById[d.creator_id];
        return {
          id: d.id,
          channel: d.channel,
          post_url: d.post_url,
          caption: d.caption,
          proof_image_url: d.proof_image_url,
          submitted_at: d.submitted_at,
          reach: d.reach,
          impressions: d.impressions,
          likes: d.likes,
          comments: d.comments,
          shares: d.shares,
          creator_name: cr?.name ?? 'Creator',
          creator_handle: cr?.handle ?? '',
          creator_campus: cr?.campus ?? 'N/A',
          creator_market: cr?.market ?? 'GH',
          sentiment: local.resultsById[d.id]?.sentiment ?? 'neutral',
        };
      })
      .sort((a, b) => b.reach - a.reach);

    return {
      campaign: {
        id: campaign.id,
        name: campaign.name,
        client: campaign.client,
        sub_brand: campaign.sub_brand,
        markets: campaign.markets,
        key_message: campaign.key_message,
        starts_at: campaign.starts_at,
        ends_at: campaign.ends_at,
      },
      total_scheduled: allDeliv.length,
      verified_deliverables: verified,
    };
  }

  const { data, error } = await supabase.rpc('get_public_share_bundle', {
    p_share_token: shareToken,
  });
  if (error || !data) return null;
  return data as PublicShareBundle;
}

export async function fetchSubmissionStatusByReceipt(
  slug: string,
  receiptId: string
): Promise<ReceiptStatusResult | null> {
  const cleanReceipt = receiptId.trim().toUpperCase();
  if (!cleanReceipt) return null;

  if (!IS_LIVE_CLOUD || !supabase) {
    const local = loadLocalDataset();
    const campaign = local.campaigns.find(
      (c) => c.slug.toLowerCase() === slug.trim().toLowerCase()
    );
    if (!campaign) return null;
    const deliverable = local.deliverables.find(
      (d) =>
        d.campaign_id === campaign.id &&
        d.id.toUpperCase() === cleanReceipt
    );
    if (!deliverable) return null;
    const result = local.resultsById[deliverable.id];
    const feedback = result?.audit_log.find(
      (a) =>
        a.action === 'REQUEST_REUPLOAD' ||
        a.action === 'MANUAL_OVERRIDE' ||
        a.action === 'MANUAL_APPROVE'
    );
    return {
      receipt_id: deliverable.id,
      campaign_name: campaign.name,
      channel: deliverable.channel,
      submitted_at: deliverable.submitted_at || deliverable.due_at,
      verdict: result?.verdict ?? 'NEEDS_REVIEW',
      feedback_note: feedback?.reason ?? null,
    };
  }

  const { data, error } = await supabase.rpc('get_submission_status_by_receipt', {
    p_slug: slug.trim(),
    p_receipt_id: cleanReceipt,
  });
  if (error || !data) return null;
  return data as ReceiptStatusResult;
}
