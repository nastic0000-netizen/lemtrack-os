import type {
  AICheckItem,
  Campaign,
  Channel,
  Deliverable,
  DeterministicCheck,
  ExtractedMetrics,
  Sentiment,
  Verdict,
  VerificationMetadata,
} from '../types';

export interface DeterministicEvalOutput {
  checks: DeterministicCheck[];
  duplicate_hash_match: string | null;
  duplicate_url_match: string | null;
  is_late: boolean;
  mandatory_failed: boolean;
  optional_failed: boolean;
}

export interface LocalAIOutput {
  ai_checklist: AICheckItem[];
  sentiment: Sentiment;
  brand_safety_flag: boolean;
  metadata: VerificationMetadata;
}

const UNSAFE_PATTERNS = [
  /\bscam\b/i,
  /\bfake\b/i,
  /\bbuy\s+this\s+trash\b/i,
  /\bdrunk\s+driving\b/i,
  /\bbetting\s+tips\b/i,
  /\bcrypto\s+pump\b/i,
  /\bpolitical\s+endorse/i,
  /\bhate\b/i,
  /\bviolence\b/i,
  /\billegal\b/i,
];

const POSITIVE_WORDS = [
  'love',
  'amazing',
  'fire',
  'ready',
  'vibe',
  'vibes',
  'energy',
  'excited',
  'iconic',
  'best',
  'refreshing',
  'legendary',
  'unforgettable',
  'lit',
  'pull up',
  'massive',
  'celebrate',
  'win',
  'great',
  'shoutout',
];

const NEGATIVE_WORDS = [
  'disappointed',
  'worst',
  'delayed',
  'broken',
  'scam',
  'terrible',
  'hate',
  'bad',
  'annoying',
  'boring',
  'waste',
  'overpriced',
  'poor',
  'mess',
];

const CTA_PATTERN =
  /(https?:\/\/\S+|utm_|link in bio|bio link|code[:\s]+[A-Z0-9-]+|tap|dm us|register|get tickets|buy tickets|grab yours|join us|share yours|check in|use code|rsvp|swipe up|visit)/i;

const CODE_OR_BIO_PATTERN =
  /(code[:\s]+[A-Z0-9-]+|link in bio|bio link|#[a-z0-9]+|#[a-z]{2,}\d+|ref[:\s]+[A-Z0-9-]+)/i;

function normalizeText(value: string): string {
  return value.toLowerCase().trim();
}

export function findDuplicateHash(
  deliverable: Deliverable,
  allDeliverables: Deliverable[]
): string | null {
  const hash = deliverable.proof_file_hash.trim();
  if (!hash) return null;
  const match = allDeliverables.find(
    (other) => other.id !== deliverable.id && other.proof_file_hash.trim() === hash
  );
  return match ? match.id : null;
}

export function findDuplicateUrl(
  deliverable: Deliverable,
  allDeliverables: Deliverable[]
): string | null {
  const url = deliverable.post_url.trim().toLowerCase().replace(/\/+$/, '');
  if (!url) return null;
  const match = allDeliverables.find((other) => {
    if (other.id === deliverable.id) return false;
    const otherUrl = other.post_url.trim().toLowerCase().replace(/\/+$/, '');
    return otherUrl.length > 0 && otherUrl === url;
  });
  return match ? match.id : null;
}

function stripTagsAndMentions(
  caption: string,
  requiredMentions: string[],
  requiredHashtags: string[]
): string {
  let cleaned = caption.toLowerCase();
  for (const m of requiredMentions) {
    cleaned = cleaned.split(m.toLowerCase()).join(' ');
  }
  for (const h of requiredHashtags) {
    cleaned = cleaned.split(h.toLowerCase()).join(' ');
  }
  return cleaned
    .replace(/[@#][a-z0-9_.]+/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenJaccardSimilarity(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter((w) => w.length >= 3));
  const tokensB = new Set(b.split(' ').filter((w) => w.length >= 3));
  if (tokensA.size < 4 || tokensB.size < 4) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function findNearDuplicateCaption(
  deliverable: Deliverable,
  campaign: Campaign,
  allDeliverables: Deliverable[],
  threshold = 0.85
): { id: string; similarity: number } | null {
  const rules = campaign.channel_rules[deliverable.channel];
  const base = stripTagsAndMentions(
    deliverable.caption,
    rules.required_mentions,
    rules.required_hashtags
  );
  if (base.split(' ').filter((w) => w.length >= 3).length < 4) return null;

  for (const other of allDeliverables) {
    if (other.id === deliverable.id || other.campaign_id !== deliverable.campaign_id) continue;
    const otherRules = campaign.channel_rules[other.channel];
    const compare = stripTagsAndMentions(
      other.caption,
      otherRules.required_mentions,
      otherRules.required_hashtags
    );
    const sim = tokenJaccardSimilarity(base, compare);
    if (sim >= threshold) {
      return { id: other.id, similarity: sim };
    }
  }
  return null;
}

export function runDeterministicChecks(
  deliverable: Deliverable,
  campaign: Campaign,
  allDeliverables: Deliverable[]
): DeterministicEvalOutput {
  const rules = campaign.channel_rules[deliverable.channel];
  const combined = `${deliverable.caption}\n${deliverable.transcript_or_notes}\n${deliverable.post_url}`;
  const combinedLower = normalizeText(combined);
  const checks: DeterministicCheck[] = [];

  const duplicateHashMatch = findDuplicateHash(deliverable, allDeliverables);
  const duplicateUrlMatch = findDuplicateUrl(deliverable, allDeliverables);

  const dueMs = new Date(campaign.ends_at).getTime();
  const deliverableDueMs = new Date(deliverable.due_at).getTime();
  const effectiveDueMs = Number.isFinite(deliverableDueMs) ? deliverableDueMs : dueMs;
  const submittedMs = deliverable.submitted_at ? new Date(deliverable.submitted_at).getTime() : NaN;
  const hasSubmission = Number.isFinite(submittedMs);
  const isLate = hasSubmission && submittedMs > effectiveDueMs;
  const hoursDiff = hasSubmission ? Math.round((submittedMs - effectiveDueMs) / 3600000) : 0;

  const checkMentions = () => {
    if (rules.required_mentions.length === 0) return;
    const missing = rules.required_mentions.filter(
      (m) => !combinedLower.includes(normalizeText(m))
    );
    checks.push({
      rule: 'Required @mentions',
      passed: missing.length === 0,
      severity: 'optional',
      detail:
        missing.length === 0
          ? `All required mentions found: ${rules.required_mentions.join(', ')}`
          : `Soft note — missing mention(s): ${missing.join(', ')}`,
    });
  };

  const checkHashtags = () => {
    if (rules.required_hashtags.length === 0) return;
    const missing = rules.required_hashtags.filter(
      (h) => !combinedLower.includes(normalizeText(h))
    );
    checks.push({
      rule: 'Required #hashtags',
      passed: missing.length === 0,
      severity: 'optional',
      detail:
        missing.length === 0
          ? `All required hashtags found: ${rules.required_hashtags.join(', ')}`
          : `Soft note — missing hashtag(s): ${missing.join(', ')}`,
    });
  };

  const checkDeadline = () => {
    if (!hasSubmission) {
      checks.push({
        rule: 'Submission deadline',
        passed: false,
        severity: 'optional',
        detail: 'No submission timestamp recorded (pending review).',
      });
      return;
    }
    checks.push({
      rule: 'Submission deadline',
      passed: !isLate,
      severity: 'optional',
      detail: !isLate
        ? `Submitted on time (${Math.abs(hoursDiff)}h before/at deadline)`
        : `Submitted ${hoursDiff}h past deadline window`,
    });
  };

  const checkDuplicateHash = () => {
    const hasHash = deliverable.proof_file_hash.trim().length > 0;
    if (!hasHash && rules.requires_screenshot) {
      checks.push({
        rule: 'Proof screenshot uploaded',
        passed: false,
        severity: 'mandatory',
        detail: 'Required proof image/hash is missing.',
      });
      return;
    }
    if (hasHash) {
      checks.push({
        rule: 'Unique SHA-256 proof hash',
        passed: !duplicateHashMatch,
        severity: 'mandatory',
        detail: duplicateHashMatch
          ? `DUPLICATE hash collides with deliverable ${duplicateHashMatch}`
          : `Unique SHA-256 verified (${deliverable.proof_file_hash.slice(0, 12)}…)`,
      });
    }
  };

  const checkDuplicateUrl = () => {
    if (!deliverable.post_url.trim()) return;
    checks.push({
      rule: 'Unique post URL',
      passed: !duplicateUrlMatch,
      severity: 'mandatory',
      detail: duplicateUrlMatch
        ? `DUPLICATE URL matches deliverable ${duplicateUrlMatch}`
        : 'No duplicate post URL detected across campaigns',
    });
  };

  const checkChannelSpecifics = (channel: Channel) => {
    switch (channel) {
      case 'instagram_reel':
      case 'x': {
        checkMentions();
        checkHashtags();
        if (rules.requires_link_or_code) {
          const hasLink = /(https?:\/\/\S+|utm_|link in bio|code[:\s]+[A-Z0-9-]+)/i.test(combined);
          checks.push({
            rule: 'Tracking link / CTA code',
            passed: hasLink,
            severity: 'optional',
            detail: hasLink
              ? 'Tracking link or promo CTA detected'
              : 'Optional link/UTM/code not found in caption',
          });
        }
        checkDuplicateUrl();
        checkDuplicateHash();
        checkDeadline();
        break;
      }
      case 'tiktok': {
        // Never fail TikTok for missing clickable UTM links — accept promo/bio codes
        checkMentions();
        checkHashtags();
        const hasCodeOrBio = CODE_OR_BIO_PATTERN.test(combined);
        checks.push({
          rule: 'TikTok promo / bio code mention',
          passed: hasCodeOrBio,
          severity: 'optional',
          detail: hasCodeOrBio
            ? 'Bio link / promo code reference found (clickable UTM waived for TikTok)'
            : 'No promo/bio code cue detected (clickable UTM not required on TikTok)',
        });
        checkDuplicateUrl();
        checkDuplicateHash();
        checkDeadline();
        break;
      }
      case 'instagram_story':
      case 'whatsapp_status': {
        checkDuplicateHash();
        checkDeadline();
        checkMentions();
        break;
      }
      case 'campus_activation': {
        const hasCheckIn = Boolean(deliverable.check_in_at && deliverable.check_in_at.trim());
        checks.push({
          rule: 'On-site check-in timestamp',
          passed: hasCheckIn,
          severity: 'optional',
          detail: hasCheckIn
            ? `Checked in at ${new Date(deliverable.check_in_at!).toLocaleString()}`
            : 'Missing campus activation check-in timestamp (needs agency review)',
        });
        const hasCode = Boolean(deliverable.campus_code && deliverable.campus_code.trim());
        checks.push({
          rule: 'Campus verification code',
          passed: hasCode,
          severity: 'optional',
          detail: hasCode
            ? `Campus code verified: ${deliverable.campus_code}`
            : 'Missing campus activation code (needs agency review)',
        });
        const hasNotes = deliverable.transcript_or_notes.trim().length >= 15;
        checks.push({
          rule: 'Activation field notes',
          passed: hasNotes,
          severity: 'optional',
          detail: hasNotes
            ? 'Field summary notes logged'
            : 'Field notes are brief or incomplete (< 15 chars)',
        });
        checkDuplicateHash();
        checkDeadline();
        break;
      }
    }
  };

  checkChannelSpecifics(deliverable.channel);

  // Soft anomaly warning: near-identical caption after stripping mandatory @mentions/#hashtags
  const nearDup = findNearDuplicateCaption(deliverable, campaign, allDeliverables, 0.85);
  if (nearDup) {
    checks.push({
      rule: 'Caption originality check',
      passed: false,
      severity: 'optional',
      detail: `Soft warning: ${Math.round(nearDup.similarity * 100)}% caption overlap with ${nearDup.id} (tags stripped). Confirm not copy-paste spam.`,
    });
  }

  const mandatoryFailed = checks.some((c) => c.severity === 'mandatory' && !c.passed);
  const optionalFailed = checks.some((c) => c.severity === 'optional' && !c.passed);

  return {
    checks,
    duplicate_hash_match: duplicateHashMatch,
    duplicate_url_match: duplicateUrlMatch,
    is_late: isLate,
    mandatory_failed: mandatoryFailed,
    optional_failed: optionalFailed,
  };
}

function extractBestSentence(text: string, keywords: string[]): string {
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return 'No caption or notes text submitted.';
  const lowerKeys = keywords.map((k) => k.toLowerCase()).filter((k) => k.length > 2);
  const match = sentences.find((s) =>
    lowerKeys.some((k) => s.toLowerCase().includes(k))
  );
  const chosen = match ?? sentences[0];
  return chosen.length > 140 ? `${chosen.slice(0, 137)}…` : chosen;
}

function expandShorthandCount(numStr: string, suffix?: string): number | null {
  const cleaned = numStr.replace(/,/g, '');
  const n = parseFloat(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  const s = (suffix ?? '').toLowerCase();
  if (s === 'm') return Math.round(n * 1_000_000);
  if (s === 'k') return Math.round(n * 1_000);
  return Math.round(n);
}

/**
 * Deterministic regex extractor for metrics mentioned in caption / transcript / field notes
 * (e.g. "94 views", "1.2K reach", "340 impressions", "18 likes", "5 comments", "4 shares").
 */
export function parseMetricsFromText(text: string): ExtractedMetrics {
  const src = text || '';
  const evidence: string[] = [];

  const matchMetric = (pattern: RegExp): number | null => {
    const m = src.match(pattern);
    if (!m) return null;
    const val = expandShorthandCount(m[1], m[2]);
    if (val !== null) evidence.push(m[0].trim());
    return val;
  };

  const views = matchMetric(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*([kKmM])?\s*(?:views?|plays?)\b/i);
  const reachRaw = matchMetric(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*([kKmM])?\s*(?:reach|reached|accounts?\s+reached)\b/i);
  const impRaw = matchMetric(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*([kKmM])?\s*impressions?\b/i);
  const likes = matchMetric(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*([kKmM])?\s*likes?\b/i);
  const comments = matchMetric(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*([kKmM])?\s*comments?\b/i);
  const shares = matchMetric(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*([kKmM])?\s*(?:shares?|reposts?|retweets?|saves?)\b/i);

  return {
    views,
    reach: reachRaw ?? views,
    impressions: impRaw ?? views,
    likes,
    comments,
    shares,
    raw_evidence: evidence.length > 0 ? evidence.join(', ').slice(0, 180) : null,
  };
}

export interface DeliverableMetricsPatch {
  reach?: number;
  impressions?: number;
  likes?: number;
  comments?: number;
  shares?: number;
}

/**
 * Fill-only-when-zero guard: returns ONLY fields where the deliverable currently has `0`
 * and extracted metrics provide a positive integer. Never overwrites non-zero audited numbers.
 */
export function buildFillZeroMetricsPatch(
  deliverable: Pick<Deliverable, 'reach' | 'impressions' | 'likes' | 'comments' | 'shares'>,
  extracted?: ExtractedMetrics
): DeliverableMetricsPatch {
  if (!extracted) return {};
  const patch: DeliverableMetricsPatch = {};

  const reachCandidate = extracted.reach ?? extracted.views ?? null;
  const impCandidate = extracted.impressions ?? extracted.views ?? null;

  if ((deliverable.reach ?? 0) === 0 && typeof reachCandidate === 'number' && reachCandidate > 0) {
    patch.reach = Math.round(reachCandidate);
  }
  if ((deliverable.impressions ?? 0) === 0 && typeof impCandidate === 'number' && impCandidate > 0) {
    patch.impressions = Math.round(impCandidate);
  }
  if ((deliverable.likes ?? 0) === 0 && typeof extracted.likes === 'number' && extracted.likes > 0) {
    patch.likes = Math.round(extracted.likes);
  }
  if ((deliverable.comments ?? 0) === 0 && typeof extracted.comments === 'number' && extracted.comments > 0) {
    patch.comments = Math.round(extracted.comments);
  }
  if ((deliverable.shares ?? 0) === 0 && typeof extracted.shares === 'number' && extracted.shares > 0) {
    patch.shares = Math.round(extracted.shares);
  }

  return patch;
}

export function runLocalAIFallback(
  deliverable: Deliverable,
  campaign: Campaign
): LocalAIOutput {
  const text = `${deliverable.caption} ${deliverable.transcript_or_notes}`.trim();
  const textLower = text.toLowerCase();

  // Extract meaningful words from campaign key_message
  const stopWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'that',
    'this',
    'from',
    'your',
    'into',
    'over',
    'across',
    'have',
    'make',
    'every',
  ]);
  const keyTokens = `${campaign.name} ${campaign.client} ${campaign.key_message}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w));
  const uniqueKeyTokens = Array.from(new Set(keyTokens));

  const matchedTokens = uniqueKeyTokens.filter((t) => textLower.includes(t));
  const hasProofVisual = Boolean(deliverable.proof_image_url || deliverable.proof_file_hash);
  // Smarter / more lenient: pass if caption reasonably supports the topic (>=1 keyword) or flyer/story proof is attached with context
  const briefAligned = matchedTokens.length >= 1 || (hasProofVisual && text.length >= 12);

  const ctaMatch = text.match(CTA_PATTERN);
  const promoAwareChannel =
    deliverable.channel === 'instagram_story' ||
    deliverable.channel === 'whatsapp_status' ||
    deliverable.channel === 'campus_activation';
  const promoSignal =
    /(ticket|tickets|pass|date|venue|tonight|today|tomorrow|weekend|nov|dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|live|campus|event|festival|party|launch|tour|booth|popup|rave|coke|free|now|soon|coming)/i.test(
      text
    );
  const ctaPresent =
    Boolean(ctaMatch) || (promoAwareChannel && hasProofVisual) || (matchedTokens.length >= 1 && promoSignal);

  const unsafeMatch = UNSAFE_PATTERNS.find((re) => re.test(text));
  const brandSafe = !unsafeMatch;

  // Sentiment scoring
  let posHits = 0;
  let negHits = 0;
  for (const w of POSITIVE_WORDS) {
    if (textLower.includes(w)) posHits += 1;
  }
  for (const w of NEGATIVE_WORDS) {
    if (textLower.includes(w)) negHits += 1;
  }
  let sentiment: Sentiment = 'neutral';
  if (!brandSafe || negHits > posHits) sentiment = 'negative';
  else if (posHits > negHits && posHits >= 1) sentiment = 'positive';

  const briefQuote = briefAligned
    ? matchedTokens.length > 0
      ? extractBestSentence(text, matchedTokens)
      : 'Supporting visual proof / flyer attached for campaign review.'
    : `No clear match to campaign topic (${uniqueKeyTokens.slice(0, 4).join(', ')}).`;

  const ctaQuote = ctaPresent
    ? ctaMatch
      ? extractBestSentence(text, [ctaMatch[0]])
      : 'Promotional event/brand awareness share detected (implicit promo cue).'
    : 'No promotional event/brand cue, link, or call-to-action found.';

  const safeQuote = brandSafe
    ? text.length > 0
      ? 'No prohibited, defamatory, or high-risk phrasing detected in text.'
      : 'Empty text payload — awaiting proof review.'
    : `Flagged phrase matched safety rule: "${unsafeMatch?.source ?? 'restricted term'}".`;

  const ai_checklist: AICheckItem[] = [
    {
      criterion: 'brief_aligned',
      passed: briefAligned,
      evidence_quote: briefQuote,
    },
    {
      criterion: 'cta_present',
      passed: ctaPresent,
      evidence_quote: ctaQuote,
    },
    {
      criterion: 'brand_safe',
      passed: brandSafe,
      evidence_quote: safeQuote,
    },
    {
      criterion: 'proof_relevant',
      passed: true,
      evidence_quote: hasProofVisual
        ? 'Proof image/hash attached (awaiting vision model for deeper visual check).'
        : 'Text-only submission evaluated locally.',
    },
  ];

  const metadata: VerificationMetadata = {
    live_proof_check: {
      is_live_screenshot: false,
      proof_type: hasProofVisual ? 'unclear' : 'raw_flyer',
      evidence: hasProofVisual
        ? 'Local fallback cannot inspect image UI chrome — agency review may confirm live screenshot.'
        : 'No proof screenshot attached.',
    },
    handle_visibility_check: {
      status: 'unconfirmed',
      visible_handle: null,
      note: 'Local fallback cannot read creator handle inside image.',
    },
    extracted_metrics: parseMetricsFromText(text),
    confidence_score: hasProofVisual ? 62 : 50,
    summary: brandSafe
      ? briefAligned
        ? 'Caption/notes align with campaign topic; local fallback check completed.'
        : 'Submission received; agency review recommended to confirm campaign alignment.'
      : 'Flagged by brand-safety text rule.',
    next_post_tip: null,
  };

  return {
    ai_checklist,
    sentiment,
    brand_safety_flag: !brandSafe,
    metadata,
  };
}

/**
 * Generates a friendly, non-blocking coaching tip for minor omissions
 * without punishing creators.
 */
export function buildNextPostTip(
  det: DeterministicEvalOutput,
  aiChecklist: AICheckItem[],
  verdict: Verdict,
  metadata?: VerificationMetadata
): string | null {
  if (verdict === 'MISSING_OR_FLAGGED') return null;
  if (metadata?.next_post_tip && metadata.next_post_tip.trim()) {
    return metadata.next_post_tip.trim();
  }

  const tips: string[] = [];
  if (metadata?.live_proof_check?.proof_type === 'raw_flyer') {
    tips.push('uploading a live screenshot showing your view count/timestamp instead of the raw flyer');
  }
  const ctaFailed = aiChecklist.some((c) => c.criterion === 'cta_present' && !c.passed);
  if (ctaFailed) {
    tips.push('adding a short call-to-action (like "Tap link in bio" or event date)');
  }
  const missingTag = det.checks.find(
    (c) =>
      !c.passed &&
      (c.rule === 'Required #hashtags' || c.rule === 'Required @mentions')
  );
  if (missingTag) {
    tips.push('including all campaign @mentions and #hashtags');
  }
  const missingLink = det.checks.find(
    (c) =>
      !c.passed &&
      (c.rule === 'Tracking link / CTA code' ||
        c.rule === 'TikTok promo / bio code mention')
  );
  if (missingLink) {
    tips.push('mentioning the tracking link or promo code');
  }
  if (metadata?.handle_visibility_check?.status === 'unconfirmed') {
    tips.push('making sure your @handle is visible in the screenshot');
  }

  if (tips.length === 0) return null;
  const prefix = verdict === 'VERIFIED' ? 'Approved!' : 'Received for review!';
  return `${prefix} For your next post, try ${tips.slice(0, 2).join(' and ')}.`;
}

export interface InferenceVerdictOptions {
  recommendedVerdict?: Verdict;
  imageAttached?: boolean;
  requiresScreenshot?: boolean;
}

/**
 * Reasoning-first verdict mapping with objective safety guards:
 * 1. Hard flags (MISSING_OR_FLAGGED) ALWAYS win for objective failures:
 *    - Duplicate SHA-256 hash
 *    - Duplicate post URL
 *    - Brand-safety violation
 *    - Unrelated / unreadable image (`proof_relevant === false`)
 *    - Missing proof image when `requires_screenshot` is true
 * 2. When no objective hard failure tripped and the AI returned `recommendedVerdict`:
 *    - Honor `VERIFIED` ONLY when `confidence_score >= 75` AND (if `requiresScreenshot`,
 *      `imageAttached === true`). Anything below 75 or text-only fallback stays `NEEDS_REVIEW`.
 *    - Missing `@mentions`, `#hashtags`, links, literal CTAs, and imperfect captions
 *      NEVER downgrade a valid high-confidence `VERIFIED`.
 *    - Never let an AI `MISSING_OR_FLAGGED` without an objective hard failure punish a rep
 *      (downgrade to `NEEDS_REVIEW`).
 * 3. Without `recommendedVerdict` (pure local fallback), fall back to pragmatic rule checks.
 */
export function computeDeterministicVerdict(
  det: DeterministicEvalOutput,
  aiChecklist: AICheckItem[],
  brandSafetyFlag: boolean,
  metadata?: VerificationMetadata,
  options?: InferenceVerdictOptions
): Verdict {
  const proofRelevantItem = aiChecklist.find((c) => c.criterion === 'proof_relevant');
  const proofIrrelevant = proofRelevantItem !== undefined && !proofRelevantItem.passed;

  if (
    det.mandatory_failed ||
    det.duplicate_hash_match !== null ||
    det.duplicate_url_match !== null ||
    brandSafetyFlag ||
    proofIrrelevant
  ) {
    return 'MISSING_OR_FLAGGED';
  }

  const recommended = options?.recommendedVerdict;
  if (recommended) {
    const confidence = metadata?.confidence_score ?? 0;
    const requiresScreenshot = options?.requiresScreenshot ?? false;
    const imageAttached = options?.imageAttached ?? false;

    if (recommended === 'VERIFIED') {
      if (confidence >= 75 && (!requiresScreenshot || imageAttached)) {
        return 'VERIFIED';
      }
      return 'NEEDS_REVIEW';
    }

    return 'NEEDS_REVIEW';
  }

  const briefItem = aiChecklist.find((c) => c.criterion === 'brief_aligned');
  const needsReviewRule = det.checks.some(
    (c) =>
      !c.passed &&
      (c.rule === 'Submission deadline' ||
        c.rule === 'Caption originality check' ||
        c.rule === 'On-site check-in timestamp' ||
        c.rule === 'Campus verification code')
  );

  const isRawFlyer = metadata?.live_proof_check?.proof_type === 'raw_flyer';
  const handleStatus = metadata?.handle_visibility_check?.status;
  const handleMismatchOrUnconfirmed =
    handleStatus === 'mismatch' ||
    (metadata?.live_proof_check?.is_live_screenshot === true &&
      handleStatus === 'unconfirmed');

  if (
    det.is_late ||
    needsReviewRule ||
    (briefItem && !briefItem.passed) ||
    isRawFlyer ||
    handleMismatchOrUnconfirmed
  ) {
    return 'NEEDS_REVIEW';
  }

  return 'VERIFIED';
}

export async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(digest));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function computeTextSha256(text: string): Promise<string> {
  const enc = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  const hashArray = Array.from(new Uint8Array(digest));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}
