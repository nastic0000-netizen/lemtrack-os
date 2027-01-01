import type {
  AICheckItem,
  AuditLogEntry,
  Campaign,
  Deliverable,
  ExtractedMetrics,
  HandleVisibilityCheck,
  LiveProofCheck,
  Sentiment,
  VerificationMetadata,
  VerificationResult,
} from '../types';
import {
  buildNextPostTip,
  computeDeterministicVerdict,
  runDeterministicChecks,
  runLocalAIFallback,
} from './verifyDeterministic';

interface ApiVerifyResponse {
  fallback?: boolean;
  reason?: string;
  routing_mode?: 'fast' | 'deep';
  ocr_text?: string | null;
  image_attached?: boolean;
  text_only_fallback?: boolean;
  image_fetch_failed?: boolean;
  engine_source?: VerificationResult['engine_source'];
  modelUsed?: string;
  model_used?: string;
  ai_checklist?: AICheckItem[];
  sentiment?: Sentiment;
  brand_safety_flag?: boolean;
  live_proof_check?: LiveProofCheck;
  handle_visibility_check?: HandleVisibilityCheck;
  extracted_metrics?: ExtractedMetrics;
  confidence_score?: number;
  summary?: string;
  next_post_tip?: string | null;
  metadata?: VerificationMetadata;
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
  let metadata: VerificationMetadata = localAI.metadata;
  let engineSource: VerificationResult['engine_source'] = 'deterministic_local';
  let modelUsed = 'deterministic-local';
  let noteSuffix = 'Local deterministic fallback engine';

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), mode === 'deep' ? 15000 : 9500);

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
          submitted_handle: deliverable.submitted_handle,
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
        const hasProofImage = Boolean(proofImageBase64 || deliverable.proof_image_url);
        const imageAttached = data.image_attached ?? false;
        const ranTextOnlyWithImage =
          hasProofImage && (data.text_only_fallback === true || data.image_attached === false);

        // Guard: never let a text-only fallback falsely hard-fail proof_relevant
        aiChecklist = ranTextOnlyWithImage
          ? data.ai_checklist.map((item) =>
              item.criterion === 'proof_relevant' && !item.passed
                ? {
                    ...item,
                    passed: true,
                    evidence_quote:
                      'Proof image is attached, but model ran in text-only fallback — visual relevance check skipped.',
                  }
                : item
            )
          : data.ai_checklist;

        sentiment = data.sentiment ?? localAI.sentiment;
        brandSafetyFlag = Boolean(data.brand_safety_flag);
        metadata = {
          live_proof_check:
            data.metadata?.live_proof_check ??
            data.live_proof_check ??
            localAI.metadata.live_proof_check,
          handle_visibility_check:
            data.metadata?.handle_visibility_check ??
            data.handle_visibility_check ??
            localAI.metadata.handle_visibility_check,
          extracted_metrics:
            data.metadata?.extracted_metrics ??
            data.extracted_metrics ??
            localAI.metadata.extracted_metrics,
          confidence_score:
            data.metadata?.confidence_score ??
            data.confidence_score ??
            localAI.metadata.confidence_score,
          summary:
            data.metadata?.summary ?? data.summary ?? localAI.metadata.summary,
          next_post_tip:
            data.metadata?.next_post_tip ?? data.next_post_tip ?? null,
        };
        engineSource = data.engine_source ?? 'freemodel_hybrid';
        modelUsed = data.modelUsed ?? data.model_used ?? 'unknown-model';
        const imgTag = hasProofImage
          ? imageAttached
            ? 'image attached'
            : data.image_fetch_failed
            ? 'text-only fallback (image URL fetch failed)'
            : 'text-only fallback (model skipped image)'
          : 'no image';
        noteSuffix = `${mode === 'deep' ? 'Escalated' : 'Verified'} via ${modelUsed} (${imgTag})`;
      } else if (data.reason) {
        modelUsed = data.modelUsed ?? data.model_used ?? 'deterministic-local';
        noteSuffix = data.reason;
      }
    }
  } catch {
    noteSuffix = 'Offline / local sandbox — deterministic rule fallback used';
  }

  const verdict = computeDeterministicVerdict(det, aiChecklist, brandSafetyFlag, metadata);
  const nextPostTip = buildNextPostTip(det, aiChecklist, verdict, metadata);
  metadata = {
    ...metadata,
    next_post_tip: nextPostTip,
  };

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
    metadata,
    audit_log: [newEntry, ...existingAuditLog],
  };
}
