import type { Channel, CreatorRep, Deliverable, Verdict, VerificationResult } from '../types';

export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

export function calcEngagementTotal(d: Deliverable): number {
  return d.likes + d.comments + d.shares;
}

export function calcEngagementRate(d: Deliverable): number {
  if (d.reach <= 0) return 0;
  return (calcEngagementTotal(d) / d.reach) * 100;
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const CHANNEL_LABELS: Record<Channel, string> = {
  instagram_reel: 'IG Reel',
  instagram_story: 'IG Story',
  tiktok: 'TikTok',
  x: 'X Post',
  whatsapp_status: 'WA Status',
  campus_activation: 'Campus Check-in',
};

export const VERDICT_META: Record<
  Verdict,
  { label: string; shortLabel: string; badgeClass: string; dotClass: string }
> = {
  VERIFIED: {
    label: 'VERIFIED',
    shortLabel: 'Verified',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
    dotClass: 'bg-emerald-400',
  },
  NEEDS_REVIEW: {
    label: 'NEEDS REVIEW',
    shortLabel: 'Needs Review',
    badgeClass: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
    dotClass: 'bg-amber-400',
  },
  MISSING_OR_FLAGGED: {
    label: 'MISSING / FLAGGED',
    shortLabel: 'Flagged',
    badgeClass: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
    dotClass: 'bg-rose-400',
  },
};

export function exportVerifiedCsv(
  deliverables: Deliverable[],
  creatorsById: Record<string, CreatorRep>,
  resultsById: Record<string, VerificationResult>,
  campaignNamesById: Record<string, string>
): void {
  const verifiedRows = deliverables.filter(
    (d) => resultsById[d.id]?.verdict === 'VERIFIED'
  );

  const headers = [
    'Deliverable ID',
    'Campaign',
    'Creator Name',
    'Handle',
    'Market',
    'Campus',
    'Channel',
    'Post URL',
    'Submitted At',
    'Reach',
    'Impressions',
    'Likes',
    'Comments',
    'Shares',
    'Engagement Rate (%)',
    'Sentiment',
    'Verdict',
    'SHA-256 Proof Hash',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };

  const rows = verifiedRows.map((d) => {
    const creator = creatorsById[d.creator_id];
    const res = resultsById[d.id];
    return [
      d.id,
      campaignNamesById[d.campaign_id] ?? d.campaign_id,
      creator?.name ?? 'Unknown',
      creator?.handle ?? '',
      creator?.market ?? '',
      creator?.campus ?? 'N/A',
      CHANNEL_LABELS[d.channel],
      d.post_url,
      d.submitted_at,
      d.reach,
      d.impressions,
      d.likes,
      d.comments,
      d.shares,
      calcEngagementRate(d).toFixed(2),
      res?.sentiment ?? 'neutral',
      res?.verdict ?? 'VERIFIED',
      d.proof_file_hash,
    ]
      .map(escapeCsv)
      .join(',');
  });

  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `lemtrack-verified-signoff-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
