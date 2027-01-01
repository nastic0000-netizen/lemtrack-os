import type {
  AICheckItem,
  AuditLogEntry,
  Campaign,
  Deliverable,
  Sentiment,
  VerificationResult,
} from '../types';
import {
  computeDeterministicVerdict,
  runDeterministicChecks,
  runLocalAIFallback,
} from './verifyDeterministic';

interface ApiVerifyResponse {
  fallback?: boolean;
  reason?: string;
  routing_mode?: 'fast' | 'deep';
  ocr_text?: string | null;
  engine_source?: VerificationResult['engine_source'];
  modelUsed?: string;
  model_used?: string;
  ai_checklist?: AICheckItem[];
  sentiment?: Sentiment;
  brand_safety_flag?: boolean;
}

export async function runHybridVerification(
  deliverable: Deliverable,
  campaign: Campaign,
  allDeliverables: Deliverable[],
  existingAuditLog: AuditLogEntry[] = [],
  proofImageBase64?: string,
  triggerReason = 'Hybrid rules + AI compliance check executed',
  mode: 'fast' | 'deep' = 'fast'
): Promise<VerificationResult> {
  const det = runDeterministicChecks(deliverable, campaign, allDeliverables);
  const localAI = runLocalAIFallback(deliverable, campaign);

  let aiChecklist = localAI.ai_checklist;
  let sentiment = localAI.sentiment;
  let brandSafetyFlag = localAI.brand_safety_flag;
  let engineSource: VerificationResult['engine_source'] = 'deterministic_local';
  let modelUsed = 'deterministic-local';
  let noteSuffix = 'Local deterministic fallback engine';

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), mode === 'deep' ? 12000 : 7500);

    const response = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        mode,
        deliverable: {
          id: deliverable.id,
          channel: deliverable.channel,
          post_url: deliverable.post_url,
          caption: deliverable.caption,
          transcript_or_notes: deliverable.transcript_or_notes,
          proof_image_base64: proofImageBase64,
          proof_image_url: deliverable.proof_image_url,
        },
        campaign: {
          name: campaign.name,
          client: campaign.client,
          key_message: campaign.key_message,
          required_mentions: campaign.channel_rules[deliverable.channel].required_mentions,
          required_hashtags: campaign.channel_rules[deliverable.channel].required_hashtags,
        },
      }),
    });

    clearTimeout(timeout);

    if (response.ok) {
      const data = (await response.json()) as ApiVerifyResponse;
      if (!data.fallback && data.ai_checklist && data.ai_checklist.length >= 3) {
        aiChecklist = data.ai_checklist;
        sentiment = data.sentiment ?? localAI.sentiment;
        brandSafetyFlag = Boolean(data.brand_safety_flag);
        engineSource = data.engine_source ?? 'freemodel_hybrid';
        modelUsed = data.modelUsed ?? data.model_used ?? 'unknown-model';
        noteSuffix = `${mode === 'deep' ? 'Escalated' : 'Verified'} via ${modelUsed}`;
      } else if (data.reason) {
        modelUsed = data.modelUsed ?? data.model_used ?? 'deterministic-local';
        noteSuffix = data.reason;
      }
    }
  } catch {
    noteSuffix = 'Offline / local sandbox — deterministic rule fallback used';
  }

  const verdict = computeDeterministicVerdict(det, aiChecklist, brandSafetyFlag);

  const newEntry: AuditLogEntry = {
    id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    actor:
      engineSource === 'deterministic_local'
        ? 'LemTrack Engine (Local)'
        : 'LemTrack AI Proxy',
    action: `RECHECK_${verdict}`,
    reason: `${triggerReason} • ${noteSuffix}`,
    timestamp: new Date().toISOString(),
  };

  return {
    deliverable_id: deliverable.id,
    deterministic_checks: det.checks,
    ai_checklist: aiChecklist,
    sentiment,
    brand_safety_flag: brandSafetyFlag,
    verdict,
    engine_source: engineSource,
    model_used: modelUsed,
    routing_mode: mode,
    checked_at: new Date().toISOString(),
    audit_log: [newEntry, ...existingAuditLog],
  };
}
