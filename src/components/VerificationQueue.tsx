import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  Campaign,
  CreatorRep,
  Deliverable,
  Verdict,
  VerificationResult,
} from '../types';
import { calcEngagementRate, formatCompactNumber } from '../lib/format';
import { findDuplicateHash } from '../lib/verifyDeterministic';
import { ChannelPill, VerdictBadge } from './StatusBadges';

interface VerificationQueueProps {
  deliverables: Deliverable[];
  allDeliverables: Deliverable[];
  creatorsById: Record<string, CreatorRep>;
  campaignsById: Record<string, Campaign>;
  resultsById: Record<string, VerificationResult>;
  initialStatusFilter?: Verdict | 'ALL';
  onSelectDeliverable: (id: string) => void;
}

export const VerificationQueue: React.FC<VerificationQueueProps> = ({
  deliverables,
  allDeliverables,
  creatorsById,
  campaignsById,
  resultsById,
  initialStatusFilter = 'ALL',
  onSelectDeliverable,
}) => {
  const [statusFilter, setStatusFilter] = useState<Verdict | 'ALL'>(initialStatusFilter);
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deliverables.filter((d) => {
      const verdict = resultsById[d.id]?.verdict ?? 'MISSING_OR_FLAGGED';
      if (statusFilter !== 'ALL' && verdict !== statusFilter) return false;
      if (!q) return true;
      const creator = creatorsById[d.creator_id];
      const camp = campaignsById[d.campaign_id];
      return (
        d.id.toLowerCase().includes(q) ||
        d.caption.toLowerCase().includes(q) ||
        (creator?.name ?? '').toLowerCase().includes(q) ||
        (creator?.handle ?? '').toLowerCase().includes(q) ||
        (creator?.campus ?? '').toLowerCase().includes(q) ||
        (camp?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [deliverables, resultsById, statusFilter, search, creatorsById, campaignsById]);

  const counts = useMemo(() => {
    let v = 0;
    let r = 0;
    let f = 0;
    for (const d of deliverables) {
      const verdict = resultsById[d.id]?.verdict ?? 'MISSING_OR_FLAGGED';
      if (verdict === 'VERIFIED') v += 1;
      else if (verdict === 'NEEDS_REVIEW') r += 1;
      else f += 1;
    }
    return { all: deliverables.length, v, r, f };
  }, [deliverables, resultsById]);

  return (
    <div className="space-y-4">
      {/* Status Tabs + Search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'ALL', label: `All (${counts.all})` },
              { key: 'VERIFIED', label: `Verified (${counts.v})` },
              { key: 'NEEDS_REVIEW', label: `Needs Review (${counts.r})` },
              { key: 'MISSING_OR_FLAGGED', label: `Flagged (${counts.f})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-[#1F2D3A] bg-[#111A22] text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search creator, ID, campus..."
            className="w-full rounded-lg border border-[#1F2D3A] bg-[#111A22] py-1.5 pl-9 pr-3 text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#1F2D3A] bg-[#111A22]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#1F2D3A] bg-[#0B1117]/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="px-4 py-3">Deliverable</th>
                <th className="px-4 py-3">Creator / Campus</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">AI Check</th>
                <th className="px-4 py-3">Verdict</th>
                <th className="px-4 py-3 text-right">Reach</th>
                <th className="px-4 py-3 text-right">ER %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2D3A]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-400">
                    No deliverables match this status/search filter.
                  </td>
                </tr>
              ) : (
                filtered.map((d) => {
                  const creator = creatorsById[d.creator_id];
                  const res = resultsById[d.id];
                  const verdict = res?.verdict ?? 'MISSING_OR_FLAGGED';
                  const aiPassCount = (res?.ai_checklist ?? []).filter((c) => c.passed).length;
                  const dupMatch = findDuplicateHash(d, allDeliverables);

                  return (
                    <tr
                      key={d.id}
                      onClick={() => onSelectDeliverable(d.id)}
                      className="cursor-pointer transition hover:bg-[#16222D]"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-sky-400">
                            {d.id}
                          </span>
                          {dupMatch && (
                            <span
                              title={`Duplicate SHA-256 hash matches ${dupMatch}`}
                              className="inline-flex items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300"
                            >
                              <AlertTriangle className="h-2.5 w-2.5" />
                              DUP
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 max-w-[200px] truncate text-[11px] text-slate-400">
                          {campaignsById[d.campaign_id]?.name}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-sm font-medium text-slate-100">
                          {creator?.name ?? 'Unknown'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {creator?.handle} ·{' '}
                          {creator?.campus !== 'N/A' ? creator?.campus : creator?.market}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <ChannelPill channel={d.channel} />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="inline-flex items-center gap-1.5 text-xs">
                          <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                          <span
                            className={`font-mono font-semibold ${
                              aiPassCount === 3
                                ? 'text-emerald-300'
                                : aiPassCount === 2
                                ? 'text-amber-300'
                                : 'text-rose-300'
                            }`}
                          >
                            {aiPassCount}/3
                          </span>
                          {aiPassCount === 3 ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-amber-400" />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <VerdictBadge verdict={verdict} />
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-200">
                        {formatCompactNumber(d.reach)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-emerald-300">
                        {calcEngagementRate(d).toFixed(2)}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Click any row to open the side-by-side Hybrid Verification Drawer, inspect SHA-256 integrity, or log an override.
      </p>
    </div>
  );
};
