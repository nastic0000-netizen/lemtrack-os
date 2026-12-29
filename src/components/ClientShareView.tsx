import React, { useMemo } from 'react';
import { CheckCircle2, Eye, Lock, ShieldCheck, TrendingUp } from 'lucide-react';
import type { Campaign, CreatorRep, Deliverable, VerificationResult } from '../types';
import {
  calcEngagementRate,
  calcEngagementTotal,
  formatCompactNumber,
  formatShortDate,
} from '../lib/format';
import { ChannelPill, SentimentPill } from './StatusBadges';

interface ClientShareViewProps {
  campaigns: Campaign[];
  deliverables: Deliverable[];
  creatorsById: Record<string, CreatorRep>;
  resultsById: Record<string, VerificationResult>;
}

export const ClientShareView: React.FC<ClientShareViewProps> = ({
  campaigns,
  deliverables,
  creatorsById,
  resultsById,
}) => {
  const verifiedOnly = useMemo(
    () => deliverables.filter((d) => resultsById[d.id]?.verdict === 'VERIFIED'),
    [deliverables, resultsById]
  );

  const summary = useMemo(() => {
    const reach = verifiedOnly.reduce((s, d) => s + d.reach, 0);
    const impressions = verifiedOnly.reduce((s, d) => s + d.impressions, 0);
    const eng = verifiedOnly.reduce((s, d) => s + calcEngagementTotal(d), 0);
    const avgEr = reach > 0 ? (eng / reach) * 100 : 0;
    const positive = verifiedOnly.filter(
      (d) => resultsById[d.id]?.sentiment === 'positive'
    ).length;
    const positivePct = verifiedOnly.length > 0 ? (positive / verifiedOnly.length) * 100 : 0;
    return { reach, impressions, eng, avgEr, positivePct };
  }, [verifiedOnly, resultsById]);

  const activeCampaign = campaigns[0];

  return (
    <div className="space-y-6">
      {/* Read-only Client Portal Banner */}
      <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div>
            <p className="text-sm font-semibold text-emerald-200">
              Read-Only Sponsor Portal Preview
            </p>
            <p className="text-xs text-emerald-200/80">
              This is the clean, verified-only view shared with enterprise clients (e.g., Coca-Cola, MTN). Internal override tools, unverified posts, and raw audit chatter are hidden automatically.
            </p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-[#0B1117] px-3 py-1 text-[11px] font-semibold text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Verified Data Only
        </span>
      </div>

      {/* Hero Stats */}
      <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1F2D3A] pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              Live Campaign Snapshot
            </p>
            <h2 className="mt-1 text-xl font-bold text-white">
              {campaigns.length === 1
                ? activeCampaign?.name
                : `${campaigns.length} Active Campaigns (${campaigns.map((c) => c.client).join(' · ')})`}
            </h2>
            {campaigns.length === 1 && activeCampaign && (
              <p className="mt-1 text-xs text-slate-400">
                {activeCampaign.sub_brand} · {formatShortDate(activeCampaign.starts_at)} –{' '}
                {formatShortDate(activeCampaign.ends_at)} · Markets: {activeCampaign.markets.join(', ')}
              </p>
            )}
          </div>
          <div className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3.5 py-2 text-right">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">
              Verified Deliverables
            </span>
            <p className="text-lg font-bold text-emerald-400">
              {verifiedOnly.length}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {deliverables.length} scheduled
              </span>
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Eye className="h-3.5 w-3.5 text-sky-400" /> Verified Reach
            </span>
            <p className="mt-2 text-2xl font-bold text-white">
              {formatCompactNumber(summary.reach)}
            </p>
          </div>
          <div className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <TrendingUp className="h-3.5 w-3.5 text-emerald-400" /> Impressions
            </span>
            <p className="mt-2 text-2xl font-bold text-white">
              {formatCompactNumber(summary.impressions)}
            </p>
          </div>
          <div className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
            <span className="text-xs text-slate-400">Verified Avg. ER%</span>
            <p className="mt-2 text-2xl font-bold text-emerald-300">
              {summary.avgEr.toFixed(2)}%
            </p>
          </div>
          <div className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
            <span className="text-xs text-slate-400">Positive Sentiment</span>
            <p className="mt-2 text-2xl font-bold text-sky-300">
              {summary.positivePct.toFixed(0)}%
            </p>
          </div>
        </div>
      </div>

      {/* Verified Deliverables Feed */}
      <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5">
        <h3 className="text-sm font-semibold text-white">
          Verified Proof-of-Execution Gallery ({verifiedOnly.length})
        </h3>
        <p className="mt-0.5 text-xs text-slate-400">
          Every post below passed mandatory tag, deadline, uniqueness, and brand-safety checks.
        </p>

        {verifiedOnly.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">
            No verified deliverables match the active filters.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {verifiedOnly.map((d) => {
              const creator = creatorsById[d.creator_id];
              const res = resultsById[d.id];
              return (
                <div
                  key={d.id}
                  className="rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span className="text-sm font-semibold text-white">
                        {creator?.name ?? 'Creator'}
                      </span>
                      <span className="text-xs text-slate-400">{creator?.handle}</span>
                    </div>
                    <ChannelPill channel={d.channel} />
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs text-slate-300">{d.caption}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#1F2D3A] pt-3 text-xs">
                    <div className="flex items-center gap-3 font-mono text-slate-300">
                      <span>{formatCompactNumber(d.reach)} reach</span>
                      <span className="text-emerald-300">
                        {calcEngagementRate(d).toFixed(2)}% ER
                      </span>
                    </div>
                    {res && <SentimentPill sentiment={res.sentiment} />}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
