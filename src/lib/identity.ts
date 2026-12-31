import type { Campaign, CreatorRep, Deliverable, IdentityMatch, VerificationResult } from '../types';
import { findDuplicateHash, findDuplicateUrl } from './verifyDeterministic';

export function normalizeHandle(handle: string): string {
  return handle.trim().replace(/^@+/, '').toLowerCase();
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isOfficialRosterRep(creator: CreatorRep | undefined): boolean {
  if (!creator) return false;
  return creator.is_roster !== false;
}

/**
 * Resolves a deliverable's submitted identity against official roster reps ONLY
 * (`is_roster !== false`). Prevents unlinked/ad-hoc public submitters from
 * masquerading as verified roster matches.
 */
export function resolveRepIdentity(
  deliverable: Deliverable,
  creators: CreatorRep[]
): IdentityMatch {
  const creatorById = new Map(creators.map((c) => [c.id, c]));
  const linkedCreator = creatorById.get(deliverable.creator_id);
  const officialRoster = creators.filter((c) => isOfficialRosterRep(c));

  const displaySubmittedName =
    deliverable.submitted_name?.trim() || linkedCreator?.name || 'Unknown';
  const displaySubmittedHandle =
    deliverable.submitted_handle?.trim() || linkedCreator?.handle || '';

  const normHandle = normalizeHandle(displaySubmittedHandle);
  const normName = normalizeName(displaySubmittedName);

  // 1. Direct exact normalized handle match against official roster
  if (normHandle) {
    const exactHandleRep = officialRoster.find(
      (c) => normalizeHandle(c.handle) === normHandle
    );
    if (exactHandleRep) {
      return {
        status: 'roster_match',
        matchedCreator: exactHandleRep,
        normalizedSubmittedHandle: normHandle,
        displaySubmittedName,
        displaySubmittedHandle,
      };
    }
  }

  // 2. If linked directly to an official roster rep and no conflicting submitted_handle
  if (linkedCreator && isOfficialRosterRep(linkedCreator) && !deliverable.submitted_handle) {
    return {
      status: 'roster_match',
      matchedCreator: linkedCreator,
      normalizedSubmittedHandle: normalizeHandle(linkedCreator.handle),
      displaySubmittedName,
      displaySubmittedHandle,
    };
  }

  // 3. Name matches an official roster rep, but handle differs -> Handle Mismatch
  if (normName) {
    const nameMatchRep = officialRoster.find(
      (c) => normalizeName(c.name) === normName
    );
    if (nameMatchRep) {
      return {
        status: 'handle_mismatch',
        suggestedCreator: nameMatchRep,
        normalizedSubmittedHandle: normHandle,
        displaySubmittedName,
        displaySubmittedHandle,
      };
    }
  }

  // 4. Not found on the official roster
  return {
    status: 'unregistered',
    normalizedSubmittedHandle: normHandle,
    displaySubmittedName,
    displaySubmittedHandle,
  };
}

export interface RepContextStats {
  verified: number;
  needsReview: number;
  flagged: number;
  campaignSubmitted: number;
  campaignAssigned: number;
  campaignProgressMode: 'assigned' | 'roster';
  hasRepeatDuplicateFlag: boolean;
  repeatFlagIds: string[];
}

export function computeRepContextStats(
  creatorId: string,
  campaign: Campaign | undefined,
  allDeliverables: Deliverable[],
  resultsById: Record<string, VerificationResult>
): RepContextStats {
  const repItems = allDeliverables.filter((d) => d.creator_id === creatorId);
  let verified = 0;
  let needsReview = 0;
  let flagged = 0;
  const repeatFlagIds: string[] = [];

  for (const d of repItems) {
    const verdict = resultsById[d.id]?.verdict ?? 'MISSING_OR_FLAGGED';
    if (verdict === 'VERIFIED') verified += 1;
    else if (verdict === 'NEEDS_REVIEW') needsReview += 1;
    else flagged += 1;

    const dupHash = findDuplicateHash(d, allDeliverables);
    const dupUrl = findDuplicateUrl(d, allDeliverables);
    if (dupHash || dupUrl) {
      repeatFlagIds.push(d.id);
    }
  }

  const campaignSubmitted = campaign
    ? repItems.filter(
        (d) => d.campaign_id === campaign.id && Boolean(d.submitted_at)
      ).length
    : repItems.length;

  const hasExplicitAssigned = Boolean(
    campaign?.assigned_creator_ids && campaign.assigned_creator_ids.length > 0
  );
  const campaignAssigned = hasExplicitAssigned
    ? campaign!.assigned_creator_ids!.filter((id) => id === creatorId).length > 0
      ? 1
      : 0
    : campaignSubmitted;

  return {
    verified,
    needsReview,
    flagged,
    campaignSubmitted,
    campaignAssigned: Math.max(campaignAssigned, campaignSubmitted > 0 && !hasExplicitAssigned ? campaignSubmitted : campaignAssigned),
    campaignProgressMode: hasExplicitAssigned ? 'assigned' : 'roster',
    hasRepeatDuplicateFlag: repeatFlagIds.length > 0,
    repeatFlagIds,
  };
}

export interface CampusCoverageRow {
  campus: string;
  submittedCount: number;
  totalCount: number;
  missingReps: CreatorRep[];
  pct: number;
}

export interface CampaignCoverageSummary {
  mode: 'assigned' | 'roster';
  totalSubmitted: number;
  totalExpected: number;
  rows: CampusCoverageRow[];
}

export function computeCampaignCoverage(
  campaign: Campaign,
  creators: CreatorRep[],
  deliverables: Deliverable[]
): CampaignCoverageSummary {
  const official = creators.filter((c) => isOfficialRosterRep(c));
  const hasAssigned = Boolean(
    campaign.assigned_creator_ids && campaign.assigned_creator_ids.length > 0
  );

  const pool = hasAssigned
    ? official.filter((c) => campaign.assigned_creator_ids!.includes(c.id))
    : official.filter((c) => campaign.markets.includes(c.market));

  const submittedCreatorIds = new Set(
    deliverables
      .filter((d) => d.campaign_id === campaign.id && Boolean(d.submitted_at))
      .map((d) => d.creator_id)
  );

  const buckets = new Map<string, CreatorRep[]>();
  for (const rep of pool) {
    const key = rep.campus !== 'N/A' ? rep.campus : `Off-Campus (${rep.market})`;
    const list = buckets.get(key) ?? [];
    list.push(rep);
    buckets.set(key, list);
  }

  const rows: CampusCoverageRow[] = Array.from(buckets.entries())
    .map(([campus, reps]) => {
      const missingReps = reps.filter((r) => !submittedCreatorIds.has(r.id));
      const submittedCount = reps.length - missingReps.length;
      const pct = reps.length > 0 ? Math.round((submittedCount / reps.length) * 100) : 0;
      return {
        campus,
        submittedCount,
        totalCount: reps.length,
        missingReps,
        pct,
      };
    })
    .sort((a, b) => b.totalCount - a.totalCount || a.campus.localeCompare(b.campus));

  const totalExpected = rows.reduce((s, r) => s + r.totalCount, 0);
  const totalSubmitted = rows.reduce((s, r) => s + r.submittedCount, 0);

  return {
    mode: hasAssigned ? 'assigned' : 'roster',
    totalSubmitted,
    totalExpected,
    rows,
  };
}
