import type {
  AuditLogEntry,
  Campaign,
  CreatorRep,
  Deliverable,
  PublicShareBundle,
  ReceiptStatusResult,
  ResubmitDeliverableResult,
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
    campaigns: ((campRes.data ?? []) as Campaign[]).map((c) => ({
      ...c,
      assigned_creator_ids: c.assigned_creator_ids ?? [],
    })),
    creators: ((creatorRes.data ?? []) as CreatorRep[]).map((cr) => ({
      ...cr,
      is_roster: cr.is_roster !== false,
    })),
    deliverables: ((delivRes.data ?? []) as Deliverable[]).map((d) => ({
      ...d,
      version: d.version ?? 1,
    })),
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
    assigned_creator_ids: campaign.assigned_creator_ids ?? [],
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
      is_roster: c.is_roster !== false,
    }))
  );
  if (error) throw error;
}

export async function linkDeliverableToRepCloud(
  deliverableId: string,
  creatorId: string,
  auditEntry: AuditLogEntry,
  promoteCreator?: CreatorRep
): Promise<void> {
  if (!IS_LIVE_CLOUD || !supabase) return;
  if (promoteCreator) {
    await upsertCreatorsCloud([{ ...promoteCreator, is_roster: true }]);
  }
  const { error } = await supabase
    .from('deliverables')
    .update({ creator_id: creatorId })
    .eq('id', deliverableId);
  if (error) throw error;

  const { error: audErr } = await supabase.from('audit_logs').insert({
    id: auditEntry.id,
    deliverable_id: deliverableId,
    actor: auditEntry.actor,
    action: auditEntry.action,
    reason: auditEntry.reason,
    timestamp: auditEntry.timestamp,
  });
  if (audErr) throw audErr;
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
    metadata: result.metadata ?? {},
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

export async function updateDeliverableMetricsCloud(
  deliverableId: string,
  patch: Partial<Pick<Deliverable, 'reach' | 'impressions' | 'likes' | 'comments' | 'shares'>>
): Promise<void> {
  if (Object.keys(patch).length === 0) return;
  if (!IS_LIVE_CLOUD || !supabase) return;
  const { error } = await supabase
    .from('deliverables')
    .update(patch)
    .eq('id', deliverableId);
  if (error) throw error;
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
    const verdict = result?.verdict ?? 'NEEDS_REVIEW';
    const hasReuploadRequest = Boolean(
      result?.audit_log.some(
        (a) => a.action === 'REQUEST_REUPLOAD' || a.action === 'BULK_REQUEST_REUPLOAD'
      )
    );
    const feedback = result?.audit_log.find(
      (a) =>
        a.action === 'REQUEST_REUPLOAD' ||
        a.action === 'BULK_REQUEST_REUPLOAD' ||
        a.action === 'MANUAL_OVERRIDE' ||
        a.action === 'MANUAL_APPROVE' ||
        a.action === 'BULK_MANUAL_APPROVE'
    );
    return {
      receipt_id: deliverable.id,
      campaign_name: campaign.name,
      channel: deliverable.channel,
      submitted_at: deliverable.submitted_at || deliverable.due_at,
      verdict,
      feedback_note: feedback?.reason ?? null,
      version: deliverable.version ?? 1,
      can_resubmit:
        verdict === 'MISSING_OR_FLAGGED' ||
        (verdict !== 'VERIFIED' && hasReuploadRequest),
      post_url: deliverable.post_url ?? '',
      caption: deliverable.caption ?? '',
      notes: deliverable.transcript_or_notes ?? '',
      failed_deterministic_checks: (result?.deterministic_checks ?? []).filter(
        (c) => !c.passed
      ),
      failed_ai_checklist: (result?.ai_checklist ?? []).filter((c) => !c.passed),
      passed_deterministic_checks: (result?.deterministic_checks ?? []).filter(
        (c) => c.passed
      ),
      passed_ai_checklist: (result?.ai_checklist ?? []).filter((c) => c.passed),
      metadata: result?.metadata,
    };
  }

  const { data, error } = await supabase.rpc('get_submission_status_by_receipt', {
    p_slug: slug.trim(),
    p_receipt_id: cleanReceipt,
  });
  if (error || !data) return null;
  return data as ReceiptStatusResult;
}

export async function resubmitPublicDeliverable(params: {
  slug: string;
  receiptId: string;
  postUrl: string;
  caption: string;
  proofHash: string;
  proofUrl?: string;
  proofFileName?: string;
}): Promise<ResubmitDeliverableResult> {
  const cleanReceipt = params.receiptId.trim().toUpperCase();

  if (!IS_LIVE_CLOUD || !supabase) {
    const dataset = loadLocalDataset();
    const campaign = dataset.campaigns.find(
      (c) => c.slug.toLowerCase() === params.slug.trim().toLowerCase()
    );
    if (!campaign) throw new Error('Campaign not found.');

    const idx = dataset.deliverables.findIndex(
      (d) => d.campaign_id === campaign.id && d.id.toUpperCase() === cleanReceipt
    );
    if (idx < 0) throw new Error(`Receipt ${cleanReceipt} not found.`);

    const existing = dataset.deliverables[idx];
    const currentResult = dataset.resultsById[existing.id];
    const currentVerdict = currentResult?.verdict ?? 'NEEDS_REVIEW';
    const latestAction = currentResult?.audit_log[0]?.action ?? '';

    if (currentVerdict === 'VERIFIED') {
      throw new Error(`Receipt ${existing.id} is already VERIFIED and cannot be overwritten.`);
    }
    if (
      currentVerdict !== 'MISSING_OR_FLAGGED' &&
      !['REQUEST_REUPLOAD', 'BULK_REQUEST_REUPLOAD'].includes(latestAction)
    ) {
      throw new Error(`Receipt ${existing.id} is not open for resubmission.`);
    }

    const trimmedHash = params.proofHash.trim();
    const trimmedUrl = params.postUrl.trim().toLowerCase().replace(/\/+$/, '');

    const dupHash =
      trimmedHash.length > 0 &&
      dataset.deliverables.some(
        (d) => d.id !== existing.id && d.proof_file_hash.trim() === trimmedHash
      );
    const dupUrl =
      trimmedUrl.length > 0 &&
      dataset.deliverables.some(
        (d) =>
          d.id !== existing.id &&
          d.post_url.trim().toLowerCase().replace(/\/+$/, '') === trimmedUrl
      );

    const prevVersion = existing.version ?? 1;
    const nextVersion = prevVersion + 1;
    const nextVerdict = dupHash || dupUrl ? 'MISSING_OR_FLAGGED' : 'NEEDS_REVIEW';
    const nowIso = new Date().toISOString();

    dataset.deliverables[idx] = {
      ...existing,
      post_url: params.postUrl.trim(),
      caption: params.caption.trim(),
      proof_file_hash: trimmedHash || existing.proof_file_hash,
      proof_image_url: params.proofUrl ?? existing.proof_image_url,
      proof_file_name: params.proofFileName ?? existing.proof_file_name,
      version: nextVersion,
      submitted_at: nowIso,
    };

    const auditEntry: AuditLogEntry = {
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      actor: 'Public Rep Portal',
      action: `RESUBMITTED_V${nextVersion}`,
      reason: dupHash
        ? `v${prevVersion} flagged → v${nextVersion} resubmitted, but duplicate SHA-256 hash still detected.`
        : dupUrl
        ? `v${prevVersion} flagged → v${nextVersion} resubmitted, but duplicate post URL still detected.`
        : `v${prevVersion} flagged → v${nextVersion} resubmitted for agency review.`,
      timestamp: nowIso,
    };

    dataset.resultsById[existing.id] = {
      ...(currentResult ?? {
        deliverable_id: existing.id,
        deterministic_checks: [],
        ai_checklist: [],
        sentiment: 'neutral',
        brand_safety_flag: false,
        verdict: nextVerdict,
        engine_source: 'deterministic_local',
        checked_at: nowIso,
        audit_log: [],
      }),
      verdict: nextVerdict,
      engine_source: 'deterministic_local',
      checked_at: nowIso,
      audit_log: [auditEntry, ...(currentResult?.audit_log ?? [])],
    };

    saveLocalDataset(dataset);
    return {
      receipt_id: existing.id,
      version: nextVersion,
      verdict: nextVerdict,
      duplicate_flag: dupHash || dupUrl,
    };
  }

  const { data, error } = await supabase.rpc('resubmit_public_deliverable', {
    p_slug: params.slug.trim(),
    p_receipt_id: cleanReceipt,
    p_post_url: params.postUrl.trim(),
    p_caption: params.caption.trim(),
    p_proof_hash: params.proofHash.trim(),
    p_proof_url: params.proofUrl ?? null,
    p_proof_file_name: params.proofFileName ?? null,
  });
  if (error) throw error;
  return data as ResubmitDeliverableResult;
}
