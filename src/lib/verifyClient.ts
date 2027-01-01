import type {
  AICheckItem,
  AuditLogEntry,
  Campaign,
  Deliverable,
  ExtractedMetrics,
  HandleVisibilityCheck,
  LiveProofCheck,
  Sentiment,
  Verdict,
  VerificationMetadata,
  VerificationResult,
} from '../types';
import {
  buildNextPostTip,
  computeDeterministicVerdict,
  parseMetricsFromText,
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
  recommended_verdict?: Verdict;
  metadata?: VerificationMetadata & {
    recommended_verdict?: Verdict;
    image_attached?: boolean;
    text_only_fallback?: boolean;
  };
}

interface CallVerifyResult {
  data?: ApiVerifyResponse;
  errorReason?: string;
}

async function callVerifyApi(
  runMode: 'fast' | 'deep',
  deliverable: Deliverable,
  campaign: Campaign,
  proofImageBase64?: string
): Promise<CallVerifyResult> {
  const timeoutMs = runMode === 'deep' ? 60000 : 30000;
  const timeoutSec = Math.round(timeoutMs / 1000);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        mode: runMode,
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

    if (!response.ok) {
      return {
        errorReason: `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''} from /api/verify`,
      };
    }

    const data = (await response.json()) as ApiVerifyResponse;
    return { data };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { errorReason: `timeout after ${timeoutSec}s (${runMode} pass)` };
    }
    if (err instanceof Error && err.name === 'AbortError') {
      return { errorReason: `timeout after ${timeoutSec}s (${runMode} pass)` };
    }
    const msg = err instanceof Error && err.message ? err.message : 'unknown network failure';
    return { errorReason: `network error: ${msg}` };
  } finally {
    clearTimeout(timeout);
  }
}

function needsSmartEscalation(
  data: ApiVerifyResponse,
  hasHardDeterministicFailure: boolean
): boolean {
  if (hasHardDeterministicFailure || data.fallback || !data.ai_checklist) return false;
  if (data.brand_safety_flag) return false;
  const proofRelFailed = data.ai_checklist.some(
    (c) => c.criterion === 'proof_relevant' && !c.passed
  );
  if (proofRelFailed) return false;

  const confidence =
    data.metadata?.confidence_score ?? data.confidence_score ?? 0;
  if (confidence < 75) return true;

  const liveCheck = data.metadata?.live_proof_check ?? data.live_proof_check;
  const handleCheck =
    data.metadata?.handle_visibility_check ?? data.handle_visibility_check;

  const rawFlyerOrUnclear =
    liveCheck?.proof_type === 'raw_flyer' ||
    (liveCheck?.is_live_screenshot === false && data.image_attached === true);
  const handleUnconfirmed =
    handleCheck?.status === 'unconfirmed' || handleCheck?.status === 'mismatch';

  return rawFlyerOrUnclear || handleUnconfirmed;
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
  let recommendedVerdict: Verdict | undefined = undefined;
  let imageAttached = false;
  let effectiveMode: 'fast' | 'deep' = mode;

  const hasHardDetFailure =
    det.mandatory_failed ||
    det.duplicate_hash_match !== null ||
    det.duplicate_url_match !== null;

  const firstCall = await callVerifyApi(mode, deliverable, campaign, proofImageBase64);
  const firstPass = firstCall.data;

  if (firstPass) {
    let chosenPass = firstPass;
    let autoEscalated = false;
    let deepEscalationNote = '';

    // Client-triggered smart escalation: keep /api/verify single-pass to avoid Vercel timeouts.
    // Escalate fast -> deep ONLY when no hard failure tripped and confidence < 75 or signals conflict.
    if (mode === 'fast' && needsSmartEscalation(firstPass, hasHardDetFailure)) {
      const deepCall = await callVerifyApi('deep', deliverable, campaign, proofImageBase64);
      const deepPass = deepCall.data;
      if (deepPass && !deepPass.fallback && deepPass.ai_checklist && deepPass.ai_checklist.length >= 3) {
        chosenPass = deepPass;
        autoEscalated = true;
        effectiveMode = 'deep';
      } else if (deepCall.errorReason) {
        deepEscalationNote = ` • deep escalation skipped: ${deepCall.errorReason}`;
      }
    }

    if (!chosenPass.fallback && chosenPass.ai_checklist && chosenPass.ai_checklist.length >= 3) {
      const hasProofImage = Boolean(proofImageBase64 || deliverable.proof_image_url);
      imageAttached = chosenPass.image_attached ?? false;
      const ranTextOnlyWithImage =
        hasProofImage &&
        (chosenPass.text_only_fallback === true || chosenPass.image_attached === false);

      // Guard: never let a text-only fallback falsely hard-fail proof_relevant
      aiChecklist = ranTextOnlyWithImage
        ? chosenPass.ai_checklist.map((item) =>
            item.criterion === 'proof_relevant' && !item.passed
              ? {
                  ...item,
                  passed: true,
                  evidence_quote:
                    'Proof image is attached, but model ran in text-only fallback — visual relevance check skipped.',
                }
              : item
          )
        : chosenPass.ai_checklist;

      sentiment = chosenPass.sentiment ?? localAI.sentiment;
      brandSafetyFlag = Boolean(chosenPass.brand_safety_flag);
      recommendedVerdict =
        chosenPass.metadata?.recommended_verdict ?? chosenPass.recommended_verdict;
      const aiExtracted =
        chosenPass.metadata?.extracted_metrics ??
        chosenPass.extracted_metrics ??
        localAI.metadata.extracted_metrics;
      const textParsed = parseMetricsFromText(
        `${deliverable.caption}\n${deliverable.transcript_or_notes}`
      );
      const mergedViews = aiExtracted?.views ?? textParsed.views ?? null;
      const mergedMetrics: ExtractedMetrics = {
        views: mergedViews,
        reach: aiExtracted?.reach ?? textParsed.reach ?? mergedViews,
        impressions: aiExtracted?.impressions ?? textParsed.impressions ?? mergedViews,
        likes: aiExtracted?.likes ?? textParsed.likes ?? null,
        comments: aiExtracted?.comments ?? textParsed.comments ?? null,
        shares: aiExtracted?.shares ?? textParsed.shares ?? null,
        raw_evidence: aiExtracted?.raw_evidence ?? textParsed.raw_evidence ?? null,
      };
      metadata = {
        live_proof_check:
          chosenPass.metadata?.live_proof_check ??
          chosenPass.live_proof_check ??
          localAI.metadata.live_proof_check,
        handle_visibility_check:
          chosenPass.metadata?.handle_visibility_check ??
          chosenPass.handle_visibility_check ??
          localAI.metadata.handle_visibility_check,
        extracted_metrics: mergedMetrics,
        confidence_score:
          chosenPass.metadata?.confidence_score ??
          chosenPass.confidence_score ??
          localAI.metadata.confidence_score,
        summary:
          chosenPass.metadata?.summary ?? chosenPass.summary ?? localAI.metadata.summary,
        next_post_tip:
          chosenPass.metadata?.next_post_tip ?? chosenPass.next_post_tip ?? null,
      };
      engineSource = chosenPass.engine_source ?? 'freemodel_hybrid';
      modelUsed = chosenPass.modelUsed ?? chosenPass.model_used ?? 'unknown-model';
      const imgTag = hasProofImage
        ? imageAttached
          ? 'image attached'
          : chosenPass.image_fetch_failed
          ? 'text-only fallback (image URL fetch failed)'
          : 'text-only fallback (model skipped image)'
        : 'no image';
      const verb = autoEscalated
        ? 'Auto-escalated fast → deep'
        : effectiveMode === 'deep'
        ? 'Escalated'
        : 'Verified';
      noteSuffix = `${verb} via ${modelUsed} (${imgTag})${deepEscalationNote}`;
    } else if (chosenPass.reason) {
      modelUsed = chosenPass.modelUsed ?? chosenPass.model_used ?? 'deterministic-local';
      noteSuffix = chosenPass.reason;
    }
  } else {
    noteSuffix = `Deterministic fallback (${firstCall.errorReason ?? 'unknown error'})`;
  }

  const requiresScreenshot =
    campaign.channel_rules[deliverable.channel].requires_screenshot;

  const verdict = computeDeterministicVerdict(det, aiChecklist, brandSafetyFlag, metadata, {
    recommendedVerdict,
    imageAttached,
    requiresScreenshot,
  });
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
    routing_mode: effectiveMode,
    checked_at: new Date().toISOString(),
    metadata,
    audit_log: [newEntry, ...existingAuditLog],
  };
}
