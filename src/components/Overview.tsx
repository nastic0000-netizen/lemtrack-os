import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  ShieldAlert,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Campaign, CreatorRep, Deliverable, VerificationResult } from '../types';
import { calcEngagementTotal, formatCompactNumber } from '../lib/format';
import { CampusCoveragePanel } from './CampusCoveragePanel';

interface OverviewProps {
  campaigns: Campaign[];
  creators: CreatorRep[];
  deliverables: Deliverable[];
  allDeliverables: Deliverable[];
  creatorsById: Record<string, CreatorRep>;
  resultsById: Record<string, VerificationResult>;
  onJumpToFlagged: () => void;
  onSelectDeliverable: (id: string) => void;
}

export const Overview: React.FC<OverviewProps> = ({
  campaigns,
  creators,
  deliverables,
  allDeliverables,
  creatorsById,
  resultsById,
  onJumpToFlagged,
  onSelectDeliverable,
}) => {
  const stats = useMemo(() => {
    const total = deliverables.length;
    let verifiedCount = 0;
    let reviewCount = 0;
    let flaggedCount = 0;
    let verifiedReach = 0;
    let totalEng = 0;
    let totalReachAll = 0;

    const campusBuckets: Record<string, { campus: string; reach: number; engagements: number; count: number }> = {};

    for (const d of deliverables) {
      const verdict = resultsById[d.id]?.verdict ?? 'MISSING_OR_FLAGGED';
      const eng = calcEngagementTotal(d);
      totalEng += eng;
      totalReachAll += d.reach;

      if (verdict === 'VERIFIED') {
        verifiedCount += 1;
        verifiedReach += d.reach;
      } else if (verdict === 'NEEDS_REVIEW') {
        reviewCount += 1;
      } else {
        flaggedCount += 1;
      }

      const campus = creatorsById[d.creator_id]?.campus ?? 'N/A';
      const label = campus === 'N/A' ? 'Regional / Off-Campus' : campus;
      if (!campusBuckets[label]) {
        campusBuckets[label] = { campus: label, reach: 0, engagements: 0, count: 0 };
      }
      if (verdict === 'VERIFIED') {
        campusBuckets[label].reach += d.reach;
        campusBuckets[label].engagements += eng;
      }
      campusBuckets[label].count += 1;
    }

    const completionRate = total > 0 ? (verifiedCount / total) * 100 : 0;
    const avgEr = totalReachAll > 0 ? (totalEng / totalReachAll) * 100 : 0;

    const campusData = Object.values(campusBuckets).sort((a, b) => b.reach - a.reach);
    const donutData = [
      { name: 'Verified', value: verifiedCount, color: '#10B981' },
      { name: 'Needs Review', value: reviewCount, color: '#F59E0B' },
      { name: 'Missing / Flagged', value: flaggedCount, color: '#F43F5E' },
    ].filter((d) => d.value > 0);

    const flaggedItems = deliverables.filter(
      (d) => resultsById[d.id]?.verdict === 'MISSING_OR_FLAGGED'
    );

    return {
      total,
      verifiedCount,
      reviewCount,
      flaggedCount,
      verifiedReach,
      completionRate,
      avgEr,
      campusData,
      donutData,
      flaggedItems,
    };
  }, [deliverables, creatorsById, resultsById]);

  if (deliverables.length === 0) {
    return (
      <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-12 text-center">
        <Activity className="mx-auto mb-3 h-8 w-8 text-slate-500" />
        <h3 className="text-base font-semibold text-slate-200">No deliverables match current filters</h3>
        <p className="mt-1 text-sm text-slate-400">
          Adjust the Campaign, Market, Sub-brand, or Campus filters above to inspect live performance.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4 transition hover:border-emerald-500/40">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Completion Rate
            </span>
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-white xl:text-3xl">
              {stats.completionRate.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-400 whitespace-nowrap">
              {stats.verifiedCount}/{stats.total} verified
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#1F2D3A]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${stats.completionRate}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4 transition hover:border-sky-500/40">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Verified Reach
            </span>
            <Eye className="h-4 w-4 shrink-0 text-sky-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-white xl:text-3xl">
              {formatCompactNumber(stats.verifiedReach)}
            </span>
            <span className="text-xs text-emerald-400 whitespace-nowrap">Verified only</span>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-400">
            Excludes unverified, duplicate, or flagged submissions.
          </p>
        </div>

        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4 transition hover:border-amber-500/40">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Avg. Engagement Rate
            </span>
            <Activity className="h-4 w-4 shrink-0 text-amber-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-white xl:text-3xl">
              {stats.avgEr.toFixed(2)}%
            </span>
            <span className="text-[11px] text-slate-400 whitespace-nowrap">likes+comm+shares</span>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-400">
            Benchmarked across active creators &amp; campus reps.
          </p>
        </div>

        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4 transition hover:border-rose-500/40">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Flagged / Overdue
            </span>
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-rose-300 xl:text-3xl">
              {stats.flaggedCount}
            </span>
            <span className="text-xs text-amber-300 whitespace-nowrap">
              +{stats.reviewCount} in review
            </span>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-400">
            Blocked from client ROI totals until resolved.
          </p>
        </div>
      </div>

      {/* Action Strip for Flagged / Overdue */}
      {stats.flaggedCount > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div>
              <p className="text-sm font-semibold text-rose-200">
                {stats.flaggedCount} deliverable{stats.flaggedCount === 1 ? '' : 's'} blocked by deterministic compliance policy
              </p>
              <p className="mt-0.5 text-xs text-rose-200/80">
                Review duplicate SHA-256 hashes, missing mandatory @mentions/#hashtags, or overdue campus check-ins before sign-off.
              </p>
            </div>
          </div>
          <button
            onClick={onJumpToFlagged}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-400"
          >
            Inspect Flagged Queue
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Multi-Campus Verified Performance
              </h2>
              <p className="text-xs text-slate-400">
                Verified Reach vs Total Engagements grouped by campus cluster
              </p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={stats.campusData}
                margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1F2D3A" vertical={false} />
                <XAxis
                  dataKey="campus"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={{ stroke: '#1F2D3A' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                />
                <Tooltip
                  cursor={{ fill: '#16222D' }}
                  contentStyle={{
                    backgroundColor: '#0B1117',
                    borderColor: '#1F2D3A',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#E2E8F0',
                  }}
                  formatter={(value: number, name: string) => [
                    formatCompactNumber(value),
                    name === 'reach' ? 'Verified Reach' : 'Engagements',
                  ]}
                />
                <Bar dataKey="reach" name="reach" fill="#10B981" radius={[6, 6, 0, 0]} />
                <Bar
                  dataKey="engagements"
                  name="engagements"
                  fill="#38BDF8"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5">
          <h2 className="text-sm font-semibold text-white">Verification Breakdown</h2>
          <p className="text-xs text-slate-400">Live status mix across filtered deliverables</p>
          <div className="mt-2 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={stats.donutData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={56}
                  outerRadius={82}
                  paddingAngle={4}
                  stroke="none"
                >
                  {stats.donutData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B1117',
                    borderColor: '#1F2D3A',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#E2E8F0',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 space-y-2">
            {stats.donutData.map((entry) => (
              <div key={entry.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-slate-300">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: entry.color }}
                  />
                  {entry.name}
                </span>
                <span className="font-mono font-semibold text-slate-100">{entry.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Compact Campus Submission Coverage Panel */}
      {campaigns.length > 0 && (
        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5 space-y-4">
          <CampusCoveragePanel
            campaign={campaigns[0]}
            creators={creators}
            deliverables={allDeliverables}
            compact
          />
          {campaigns.length > 1 && (
            <p className="text-[11px] text-slate-500">
              Showing coverage for <strong className="text-slate-300">{campaigns[0].name}</strong>. Open <strong className="text-slate-300">Campaigns</strong> or filter by Campaign above to inspect all {campaigns.length} campaigns.
            </p>
          )}
        </div>
      )}

      {/* Quick Flagged Snapshot */}
      {stats.flaggedItems.length > 0 && (
        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Immediate Attention List</h3>
            <button
              onClick={onJumpToFlagged}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Open full queue →
            </button>
          </div>
          <div className="divide-y divide-[#1F2D3A]">
            {stats.flaggedItems.slice(0, 4).map((item) => {
              const creator = creatorsById[item.creator_id];
              const failedRules = (resultsById[item.id]?.deterministic_checks ?? []).filter(
                (c) => !c.passed
              );
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectDeliverable(item.id)}
                  className="flex w-full items-center justify-between gap-4 py-3 text-left transition hover:bg-[#16222D]/60 px-2 rounded-lg"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-rose-300">{item.id}</span>
                      <span className="text-sm font-medium text-slate-100">
                        {creator?.name ?? 'Unknown'}
                      </span>
                      <span className="text-xs text-slate-400">
                        ({creator?.campus ?? 'N/A'})
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {failedRules[0]?.detail ?? 'Requires compliance review'}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-sky-400">Review →</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
