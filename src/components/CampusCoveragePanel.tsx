import React, { useState } from 'react';
import { Check, Copy, Users } from 'lucide-react';
import type { Campaign, CreatorRep, Deliverable } from '../types';
import { computeCampaignCoverage } from '../lib/identity';

interface CampusCoveragePanelProps {
  campaign: Campaign;
  creators: CreatorRep[];
  deliverables: Deliverable[];
  compact?: boolean;
  onCopied?: (msg: string) => void;
}

export const CampusCoveragePanel: React.FC<CampusCoveragePanelProps> = ({
  campaign,
  creators,
  deliverables,
  compact = false,
  onCopied,
}) => {
  const [copiedCampus, setCopiedCampus] = useState<string | null>(null);
  const summary = computeCampaignCoverage(campaign, creators, deliverables);

  const handleCopyMissing = async (campus: string, missingReps: CreatorRep[]) => {
    const submitUrl = `${window.location.origin}/submit/${campaign.slug}`;
    const handles = missingReps.map((r) => `${r.handle} (${r.name})`).join('\n');
    const msg = [
      `Reminder — *${campaign.name}* (${campus})`,
      `Still awaiting proof from:`,
      handles,
      ``,
      `Submit here: ${submitUrl}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(msg);
      setCopiedCampus(campus);
      onCopied?.(`Copied ${missingReps.length} missing handle(s) for ${campus}`);
      window.setTimeout(() => setCopiedCampus(null), 1800);
    } catch {
      onCopied?.('Copy blocked by browser');
    }
  };

  if (summary.rows.length === 0) {
    return (
      <p className="text-[11px] text-slate-500">
        No official roster reps matched this campaign’s markets or assigned list.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <Users className="h-3.5 w-3.5 text-sky-400" />
          Submission Coverage by Campus
        </span>
        <span className="rounded bg-[#0B1117] border border-[#1F2D3A] px-2 py-0.5 font-mono text-[10px] text-slate-300 whitespace-nowrap">
          {summary.totalSubmitted}/{summary.totalExpected}{' '}
          {summary.mode === 'assigned' ? 'assigned' : 'campus roster'}
        </span>
      </div>

      <div className={compact ? 'grid grid-cols-1 gap-2 sm:grid-cols-2' : 'space-y-2'}>
        {summary.rows.map((row) => (
          <div
            key={row.campus}
            className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-2.5"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-slate-200">{row.campus}</span>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono text-[11px] text-slate-300 whitespace-nowrap">
                  {row.submittedCount}/{row.totalCount} submitted
                </span>
                {row.missingReps.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCopyMissing(row.campus, row.missingReps)}
                    title={`Copy ${row.missingReps.length} missing handle(s)`}
                    className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                  >
                    {copiedCampus === row.campus ? (
                      <Check className="h-2.5 w-2.5" />
                    ) : (
                      <Copy className="h-2.5 w-2.5" />
                    )}
                    Copy Missing ({row.missingReps.length})
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1F2D3A]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  row.pct >= 100
                    ? 'bg-emerald-500'
                    : row.pct >= 50
                    ? 'bg-sky-500'
                    : 'bg-amber-500'
                }`}
                style={{ width: `${row.pct}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
