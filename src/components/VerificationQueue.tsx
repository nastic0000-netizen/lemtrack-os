import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Search,
  Sparkles,
  X,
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
import { findDuplicateHash, findDuplicateUrl } from '../lib/verifyDeterministic';
import { resolveRepIdentity } from '../lib/identity';
import { ChannelPill, IdentityBadge, VerdictBadge } from './StatusBadges';
import { PRESET_REASONS } from './ReviewDrawer';

interface VerificationQueueProps {
  deliverables: Deliverable[];
  allDeliverables: Deliverable[];
  creators: CreatorRep[];
  creatorsById: Record<string, CreatorRep>;
  campaignsById: Record<string, Campaign>;
  resultsById: Record<string, VerificationResult>;
  initialStatusFilter?: Verdict | 'ALL';
  onSelectDeliverable: (id: string) => void;
  onBulkAction: (
    ids: string[],
    nextVerdict: Verdict,
    actionLabel: string,
    reason: string
  ) => Promise<void>;
}

export const VerificationQueue: React.FC<VerificationQueueProps> = ({
  deliverables,
  allDeliverables,
  creators,
  creatorsById,
  campaignsById,
  resultsById,
  initialStatusFilter = 'ALL',
  onSelectDeliverable,
  onBulkAction,
}) => {
  const [statusFilter, setStatusFilter] = useState<Verdict | 'ALL'>(initialStatusFilter);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkModal, setBulkModal] = useState<{
    verdict: Verdict;
    label: string;
    title: string;
  } | null>(null);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkPreset, setBulkPreset] = useState(PRESET_REASONS[0]);
  const [bulkSaving, setBulkSaving] = useState(false);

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

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((d) => selectedIds.includes(d.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((d) => d.id));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const openBulkModal = (verdict: Verdict, label: string, title: string) => {
    setBulkPreset(PRESET_REASONS[0]);
    setBulkReason(
      verdict === 'VERIFIED'
        ? 'Bulk approved after verifying mandatory campaign tags and proof.'
        : PRESET_REASONS[0]
    );
    setBulkModal({ verdict, label, title });
  };

  const confirmBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkModal || selectedIds.length === 0 || bulkReason.trim().length < 5) return;
    setBulkSaving(true);
    try {
      await onBulkAction(selectedIds, bulkModal.verdict, bulkModal.label, bulkReason.trim());
      setSelectedIds([]);
      setBulkModal(null);
      setBulkReason('');
    } finally {
      setBulkSaving(false);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Status Tabs + Search */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'ALL', label: `All (${counts.all})` },
              { key: 'VERIFIED', label: `Verified (${counts.v})` },
              { key: 'NEEDS_REVIEW', label: `Review (${counts.r})` },
              { key: 'MISSING_OR_FLAGGED', label: `Flagged (${counts.f})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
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

        <div className="relative w-full lg:w-64">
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

      {/* Sticky Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="sticky top-[104px] z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-[#0E1822]/95 px-4 py-2.5 shadow-xl backdrop-blur">
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono font-bold text-sky-300">
              {selectedIds.length}
            </span>
            <span className="font-medium text-slate-200">deliverable(s) selected</span>
            <button
              onClick={() => setSelectedIds([])}
              className="ml-1 text-[11px] text-slate-400 hover:text-white"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                openBulkModal(
                  'MISSING_OR_FLAGGED',
                  'REQUEST_REUPLOAD',
                  `Bulk Request Re-upload (${selectedIds.length})`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Bulk Request Re-upload
            </button>
            <button
              onClick={() =>
                openBulkModal(
                  'VERIFIED',
                  'MANUAL_APPROVE',
                  `Bulk Approve (${selectedIds.length})`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Bulk Approve
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[#1F2D3A] bg-[#111A22]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#1F2D3A] bg-[#0B1117]/60 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="w-9 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all visible deliverables"
                    className="h-3.5 w-3.5 rounded border-[#1F2D3A] accent-emerald-500"
                  />
                </th>
                <th className="px-3 py-2.5">Deliverable</th>
                <th className="px-3 py-2.5">Creator / Campus</th>
                <th className="px-3 py-2.5">Channel</th>
                <th className="px-3 py-2.5">AI</th>
                <th className="px-3 py-2.5">Verdict</th>
                <th className="px-3 py-2.5 text-right">Reach</th>
                <th className="px-3 py-2.5 text-right">ER %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2D3A]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-400">
                    No deliverables match this status/search filter.
                  </td>
                </tr>
              ) : (
                filtered.map((d) => {
                  const creator = creatorsById[d.creator_id];
                  const res = resultsById[d.id];
                  const verdict = res?.verdict ?? 'MISSING_OR_FLAGGED';
                  const aiPassCount = (res?.ai_checklist ?? []).filter((c) => c.passed).length;
                  const dupHash = findDuplicateHash(d, allDeliverables);
                  const dupUrl = findDuplicateUrl(d, allDeliverables);
                  const isChecked = selectedIds.includes(d.id);
                  const identity = resolveRepIdentity(d, creators);
                  const version = d.version ?? 1;

                  return (
                    <tr
                      key={d.id}
                      className={`cursor-pointer transition hover:bg-[#16222D] ${
                        isChecked ? 'bg-sky-500/5' : ''
                      }`}
                    >
                      <td
                        className="px-3 py-2.5"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleOne(d.id);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          aria-label={`Select ${d.id}`}
                          className="h-3.5 w-3.5 rounded border-[#1F2D3A] accent-emerald-500"
                        />
                      </td>
                      <td
                        className="px-3 py-2.5"
                        onClick={() => onSelectDeliverable(d.id)}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-sky-400 whitespace-nowrap">
                            {d.id}
                          </span>
                          {version > 1 && (
                            <span className="rounded border border-violet-500/35 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-violet-300 whitespace-nowrap">
                              RESUBMITTED (v{version})
                            </span>
                          )}
                          {(dupHash || dupUrl) && (
                            <span
                              title={
                                dupHash
                                  ? `Duplicate SHA-256 hash matches ${dupHash}`
                                  : `Duplicate URL matches ${dupUrl}`
                              }
                              className="inline-flex items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 whitespace-nowrap"
                            >
                              <AlertTriangle className="h-2.5 w-2.5" />
                              DUP
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 max-w-[170px] truncate text-[11px] text-slate-400">
                          {campaignsById[d.campaign_id]?.name}
                        </p>
                      </td>
                      <td
                        className="px-3 py-2.5"
                        onClick={() => onSelectDeliverable(d.id)}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="max-w-[150px] truncate text-xs font-semibold text-slate-100">
                            {identity.displaySubmittedName}
                          </p>
                          <IdentityBadge status={identity.status} compact />
                        </div>
                        <p className="max-w-[200px] truncate text-[11px] text-slate-400">
                          {identity.displaySubmittedHandle} ·{' '}
                          {creator?.campus !== 'N/A' ? creator?.campus : creator?.market}
                        </p>
                      </td>
                      <td
                        className="px-3 py-2.5"
                        onClick={() => onSelectDeliverable(d.id)}
                      >
                        <ChannelPill channel={d.channel} />
                      </td>
                      <td
                        className="px-3 py-2.5"
                        onClick={() => onSelectDeliverable(d.id)}
                      >
                        <div className="inline-flex items-center gap-1 text-xs whitespace-nowrap">
                          <Sparkles className="h-3 w-3 text-sky-400" />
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
                            <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3 w-3 text-amber-400" />
                          )}
                        </div>
                      </td>
                      <td
                        className="px-3 py-2.5"
                        onClick={() => onSelectDeliverable(d.id)}
                      >
                        <VerdictBadge verdict={verdict} />
                      </td>
                      <td
                        className="px-3 py-2.5 text-right font-mono text-xs text-slate-200 whitespace-nowrap"
                        onClick={() => onSelectDeliverable(d.id)}
                      >
                        {formatCompactNumber(d.reach)}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right font-mono text-xs text-emerald-300 whitespace-nowrap"
                        onClick={() => onSelectDeliverable(d.id)}
                      >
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

      <p className="text-[11px] text-slate-500">
        Tip: Click any row to open the Review Drawer. Use <kbd className="rounded border border-[#1F2D3A] px-1 font-mono text-[10px] text-slate-300">J</kbd>/<kbd className="rounded border border-[#1F2D3A] px-1 font-mono text-[10px] text-slate-300">K</kbd> or Arrow keys to step through deliverables, and <kbd className="rounded border border-[#1F2D3A] px-1 font-mono text-[10px] text-slate-300">Esc</kbd> to close.
      </p>

      {/* Bulk Action Modal */}
      {bulkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => void confirmBulk(e)}
            className="w-full max-w-md rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#1F2D3A] pb-3">
              <h3 className="text-base font-bold text-white">{bulkModal.title}</h3>
              <button
                type="button"
                onClick={() => setBulkModal(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Every selected deliverable will receive an individual timestamped audit log entry.
            </p>

            {bulkModal.verdict !== 'VERIFIED' && (
              <div className="mt-3">
                <label className="block text-xs font-medium text-slate-300">
                  Preset Reason
                </label>
                <select
                  value={bulkPreset}
                  onChange={(e) => {
                    setBulkPreset(e.target.value);
                    setBulkReason(e.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-xs text-white"
                >
                  {PRESET_REASONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="mt-3">
              <label className="block text-xs font-medium text-slate-300">
                Mandatory Audit Note <span className="text-rose-400">*</span>
              </label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
              />
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkModal(null)}
                className="rounded-lg border border-[#1F2D3A] px-3.5 py-2 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={bulkSaving || bulkReason.trim().length < 5}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {bulkSaving ? 'Applying...' : 'Confirm Bulk Action'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
