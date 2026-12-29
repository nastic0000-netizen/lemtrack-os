import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, Loader2, ShieldCheck, TrendingUp } from 'lucide-react';
import type { PublicShareBundle } from '../types';
import { fetchPublicShareBundle } from '../lib/dataService';
import { formatCompactNumber, formatShortDate } from '../lib/format';
import { ChannelPill, SentimentPill } from './StatusBadges';

interface PublicSharePortalProps {
  shareToken: string;
}

export const PublicSharePortal: React.FC<PublicSharePortalProps> = ({ shareToken }) => {
  const [bundle, setBundle] = useState<PublicShareBundle | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchPublicShareBundle(shareToken)
      .then((data) => {
        if (active) setBundle(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareToken]);

  const metrics = useMemo(() => {
    if (!bundle) return { reach: 0, impressions: 0, avgEr: 0, positivePct: 0 };
    const rows = bundle.verified_deliverables;
    const reach = rows.reduce((s, r) => s + r.reach, 0);
    const impressions = rows.reduce((s, r) => s + r.impressions, 0);
    const eng = rows.reduce((s, r) => s + r.likes + r.comments + r.shares, 0);
    const avgEr = reach > 0 ? (eng / reach) * 100 : 0;
    const pos = rows.filter((r) => r.sentiment === 'positive').length;
    const positivePct = rows.length > 0 ? (pos / rows.length) * 100 : 0;
    return { reach, impressions, avgEr, positivePct };
  }, [bundle]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1117] text-slate-300">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
      </div>
    );
  }

  if (!bundle) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1117] px-4 text-center">
        <div className="max-w-md rounded-2xl border border-[#1F2D3A] bg-[#111A22] p-8">
          <ShieldCheck className="mx-auto h-10 w-10 text-slate-500" />
          <h1 className="mt-3 text-lg font-bold text-white">Report Link Invalid or Expired</h1>
          <p className="mt-1 text-xs text-slate-400">
            This read-only sponsor link could not be verified. Contact your agency account lead for an updated share link.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B1117] px-4 py-8 text-slate-100 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2D3A] pb-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-white">
                LemTrack <span className="font-normal text-slate-400">// Sponsor Portal</span>
              </p>
              <p className="text-[11px] text-emerald-400">
                Read-Only Verified Execution Report
              </p>
            </div>
          </div>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
            Verified Data Only
          </span>
        </header>

        {/* Campaign Hero */}
        <section className="rounded-2xl border border-[#1F2D3A] bg-[#111A22] p-6">
          <p className="font-mono text-xs uppercase tracking-wider text-sky-400">
            {bundle.campaign.client} · {bundle.campaign.sub_brand}
          </p>
          <h1 className="mt-1 text-2xl font-extrabold text-white">{bundle.campaign.name}</h1>
          <p className="mt-1 text-xs text-slate-400">
            {formatShortDate(bundle.campaign.starts_at)} –{' '}
            {formatShortDate(bundle.campaign.ends_at)} · Markets:{' '}
            {bundle.campaign.markets.join(', ')}
          </p>

          <div className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4">
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Verified
              </span>
              <p className="mt-1.5 text-2xl font-bold text-emerald-400">
                {bundle.verified_deliverables.length}
                <span className="text-xs font-normal text-slate-500">
                  /{bundle.total_scheduled}
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4">
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <Eye className="h-3.5 w-3.5 text-sky-400" /> Verified Reach
              </span>
              <p className="mt-1.5 text-2xl font-bold text-white">
                {formatCompactNumber(metrics.reach)}
              </p>
            </div>
            <div className="rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4">
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-400" /> Avg. ER%
              </span>
              <p className="mt-1.5 text-2xl font-bold text-emerald-300">
                {metrics.avgEr.toFixed(2)}%
              </p>
            </div>
            <div className="rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4">
              <span className="text-xs text-slate-400">Positive Sentiment</span>
              <p className="mt-1.5 text-2xl font-bold text-sky-300">
                {metrics.positivePct.toFixed(0)}%
              </p>
            </div>
          </div>
        </section>

        {/* Verified Deliverables Grid */}
        <section className="rounded-2xl border border-[#1F2D3A] bg-[#111A22] p-6">
          <h2 className="text-sm font-bold text-white">
            Verified Deliverables & Proof ({bundle.verified_deliverables.length})
          </h2>
          {bundle.verified_deliverables.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">
              Verified deliverables will appear here once approved.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {bundle.verified_deliverables.map((d) => {
                const er =
                  d.reach > 0
                    ? (((d.likes + d.comments + d.shares) / d.reach) * 100).toFixed(2)
                    : '0.00';
                return (
                  <div
                    key={d.id}
                    className="rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-white">{d.creator_name}</p>
                        <p className="text-[11px] text-slate-400">
                          {d.creator_handle} ·{' '}
                          {d.creator_campus !== 'N/A' ? d.creator_campus : d.creator_market}
                        </p>
                      </div>
                      <ChannelPill channel={d.channel} />
                    </div>
                    {d.proof_image_url && (
                      <img
                        src={d.proof_image_url}
                        alt={`Proof ${d.id}`}
                        className="mt-3 max-h-44 w-full rounded-lg border border-[#1F2D3A] object-cover"
                      />
                    )}
                    <p className="mt-2.5 line-clamp-2 text-xs text-slate-300">{d.caption}</p>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#1F2D3A] pt-3 text-xs">
                      <span className="font-mono text-slate-300">
                        {formatCompactNumber(d.reach)} reach ·{' '}
                        <span className="text-emerald-300">{er}% ER</span>
                      </span>
                      <SentimentPill sentiment={d.sentiment} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <footer className="text-center text-[11px] text-slate-500">
          Powered by LemTrack // Campaign Execution &amp; Proof Verification OS
        </footer>
      </div>
    </div>
  );
};
