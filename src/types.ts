export type SubBrand = 'Influencer Africa' | 'Kuulpeeps' | 'PRJKTS';

export type Platform = 'instagram' | 'tiktok' | 'x' | 'whatsapp' | 'campus';

export type CreatorTier = 'campus_rep' | 'nano' | 'micro' | 'macro';

export type Campus = 'UG Legon' | 'KNUST' | 'UCC' | 'UPSA' | 'N/A';

export type Market = 'GH' | 'NG' | 'LR' | 'ZA';

export type Channel =
  | 'instagram_reel'
  | 'instagram_story'
  | 'tiktok'
  | 'x'
  | 'whatsapp_status'
  | 'campus_activation';

export type Verdict = 'VERIFIED' | 'NEEDS_REVIEW' | 'MISSING_OR_FLAGGED';

export type Sentiment = 'positive' | 'neutral' | 'negative';

export type CriterionKey =
  | 'brief_aligned'
  | 'cta_present'
  | 'brand_safe'
  | 'proof_relevant';

export interface LiveProofCheck {
  is_live_screenshot: boolean;
  proof_type: 'live_screenshot' | 'raw_flyer' | 'unclear';
  evidence: string;
}

export interface HandleVisibilityCheck {
  status: 'matched' | 'unconfirmed' | 'mismatch';
  visible_handle: string | null;
  note: string;
}

export interface ExtractedMetrics {
  views: number | null;
  reach?: number | null;
  impressions?: number | null;
  likes: number | null;
  comments: number | null;
  shares?: number | null;
  raw_evidence: string | null;
}

export interface VerificationMetadata {
  live_proof_check?: LiveProofCheck;
  handle_visibility_check?: HandleVisibilityCheck;
  extracted_metrics?: ExtractedMetrics;
  confidence_score?: number;
  summary?: string;
  next_post_tip?: string | null;
}

export interface ChannelRule {
  required_mentions: string[];
  required_hashtags: string[];
  requires_link_or_code: boolean;
  requires_screenshot: boolean;
}

export interface Campaign {
  id: string;
  slug: string;
  share_token: string;
  name: string;
  client: string;
  sub_brand: SubBrand;
  markets: Market[];
  key_message: string;
  starts_at: string;
  ends_at: string;
  assigned_creator_ids?: string[];
  channel_rules: Record<Channel, ChannelRule>;
}

export interface CreatorRep {
  id: string;
  name: string;
  handle: string;
  platform: Platform;
  tier: CreatorTier;
  market: Market;
  campus: Campus;
  is_roster?: boolean;
}

export interface Deliverable {
  id: string;
  campaign_id: string;
  creator_id: string;
  channel: Channel;
  post_url: string;
  caption: string;
  transcript_or_notes: string;
  proof_file_hash: string;
  proof_file_name?: string;
  proof_image_url?: string;
  submitted_name?: string;
  submitted_handle?: string;
  version?: number;
  due_at: string;
  submitted_at: string;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  campus_code?: string;
  check_in_at?: string;
}

export interface DeterministicCheck {
  rule: string;
  passed: boolean;
  detail: string;
  severity: 'mandatory' | 'optional';
}

export interface AICheckItem {
  criterion: CriterionKey;
  passed: boolean;
  evidence_quote: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  action: string;
  reason: string;
  timestamp: string;
}

export interface VerificationResult {
  deliverable_id: string;
  deterministic_checks: DeterministicCheck[];
  ai_checklist: AICheckItem[];
  sentiment: Sentiment;
  brand_safety_flag: boolean;
  verdict: Verdict;
  engine_source:
    | 'deterministic_local'
    | 'freemodel_hybrid'
    | 'openrouter_hybrid'
    | 'nvidia_vision_hybrid'
    | 'manual_override';
  model_used?: string;
  routing_mode?: 'fast' | 'deep';
  checked_at: string;
  metadata?: VerificationMetadata;
  audit_log: AuditLogEntry[];
}

export interface FilterState {
  campaignId: string;
  market: string;
  subBrand: string;
  campus: string;
}

export type RouteKey =
  | 'overview'
  | 'campaigns'
  | 'queue'
  | 'reps'
  | 'client'
  | 'audit'
  | 'report';

export interface PublicShareDeliverable {
  id: string;
  channel: Channel;
  post_url: string;
  caption: string;
  proof_image_url?: string;
  submitted_at: string;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  creator_name: string;
  creator_handle: string;
  creator_campus: string;
  creator_market: string;
  sentiment: Sentiment;
}

export interface PublicShareBundle {
  campaign: Pick<
    Campaign,
    'id' | 'name' | 'client' | 'sub_brand' | 'markets' | 'key_message' | 'starts_at' | 'ends_at'
  >;
  total_scheduled: number;
  verified_deliverables: PublicShareDeliverable[];
}

export type IdentityStatus = 'roster_match' | 'handle_mismatch' | 'unregistered';

export interface IdentityMatch {
  status: IdentityStatus;
  matchedCreator?: CreatorRep;
  suggestedCreator?: CreatorRep;
  normalizedSubmittedHandle: string;
  displaySubmittedName: string;
  displaySubmittedHandle: string;
}

export interface ReceiptStatusResult {
  receipt_id: string;
  campaign_name: string;
  channel: Channel;
  submitted_at: string;
  verdict: Verdict;
  feedback_note: string | null;
  version: number;
  can_resubmit: boolean;
  post_url: string;
  caption: string;
  notes: string;
  failed_deterministic_checks?: DeterministicCheck[];
  failed_ai_checklist?: AICheckItem[];
  passed_deterministic_checks?: DeterministicCheck[];
  passed_ai_checklist?: AICheckItem[];
  metadata?: VerificationMetadata;
}

export interface ResubmitDeliverableResult {
  receipt_id: string;
  version: number;
  verdict: Verdict;
  duplicate_flag: boolean;
}
