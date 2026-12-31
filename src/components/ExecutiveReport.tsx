import React, { useMemo } from 'react';
import { Download, Printer, ShieldCheck } from 'lucide-react';
import type { Campaign, CreatorRep, Deliverable, VerificationResult } from '../types';
import {
  calcEngagementRate,
  calcEngagementTotal,
  exportVerifiedCsv,
  formatCompactNumber,
} from '../lib/format';

interface ExecutiveReportProps {
  campaigns: Campaign[];
  deliverables: Deliverable[];
  creatorsById: Record<string, CreatorRep>;
  resultsById: Record<string, VerificationResult>;
}

export const ExecutiveReport: React.FC<ExecutiveReportProps> = ({
  campaigns,
  deliverables,
  creatorsById,
  resultsById,
}) => {
  const report = useMemo(() => {
    const total = deliverables.length;
    const verified = deliverables.filter((d) => resultsById[d.id]?.verdict === 'VERIFIED');
    const review = deliverables.filter((d) => resultsById[d.id]?.verdict === 'NEEDS_REVIEW');
    const flagged = deliverables.filter(
      (d) => resultsById[d.id]?.verdict === 'MISSING_OR_FLAGGED'
    );

    const verifiedReach = verified.reduce((s, d) => s + d.reach, 0);
    const verifiedEng = verified.reduce((s, d) => s + calcEngagementTotal(d), 0);
    const completionRate = total > 0 ? (verified.length / total) * 100 : 0;
    const avgEr = verifiedReach > 0 ? (verifiedEng / verifiedReach) * 100 : 0;

    // Sentiment snapshot across verified
    const sent = { positive: 0, neutral: 0, negative: 0 };
    for (const d of verified) {
      const s = resultsById[d.id]?.sentiment ?? 'neutral';
      sent[s] += 1;
    }

    // Campus Leaderboard
    const campusMap: Record<
      string,
      { campus: string; verified: number; total: number; reach: number; eng: number }
    > = {};
    for (const d of deliverables) {
      const c = creatorsById[d.creator_id]?.campus ?? 'N/A';
      const label = c === 'N/A' ? 'Regional / Off-Campus' : c;
      if (!campusMap[label]) {
        campusMap[label] = { campus: label, verified: 0, total: 0, reach: 0, eng: 0 };
      }
      campusMap[label].total += 1;
      if (resultsById[d.id]?.verdict === 'VERIFIED') {
        campusMap[label].verified += 1;
        campusMap[label].reach += d.reach;
        campusMap[label].eng += calcEngagementTotal(d);
      }
    }
    const campusLeaderboard = Object.values(campusMap).sort((a, b) => b.reach - a.reach);

    // Top Creators (verified only)
    const creatorMap: Record<string, { name: string; handle: string; campus: string; reach: number; er: number; posts: number }> = {};
    for (const d of verified) {
      const cr = creatorsById[d.creator_id];
      if (!cr) continue;
      if (!creatorMap[cr.id]) {
        creatorMap[cr.id] = {
          name: cr.name,
          handle: cr.handle,
          campus: cr.campus,
          reach: 0,
          er: 0,
          posts: 0,
        };
      }
      creatorMap[cr.id].reach += d.reach;
      creatorMap[cr.id].posts += 1;
      creatorMap[cr.id].er = calcEngagementRate(d);
    }
    const topCreators = Object.values(creatorMap)
      .sort((a, b) => b.reach - a.reach)
      .slice(0, 5);

    // Verified Delivery Sign-Off counts per rep / campus
    const signOffMap: Record<
      string,
      { name: string; handle: string; campus: string; verified: number; total: number }
    > = {};
    for (const d of deliverables) {
      const cr = creatorsById[d.creator_id];
      if (!cr) continue;
      if (!signOffMap[cr.id]) {
        signOffMap[cr.id] = {
          name: cr.name,
          handle: cr.handle,
          campus: cr.campus !== 'N/A' ? cr.campus : cr.market,
          verified: 0,
          total: 0,
        };
      }
      signOffMap[cr.id].total += 1;
      if (resultsById[d.id]?.verdict === 'VERIFIED') {
        signOffMap[cr.id].verified += 1;
      }
    }
    const signOffRows = Object.values(signOffMap).sort(
      (a, b) => b.verified - a.verified || b.total - a.total
    );

    return {
      total,
      verifiedCount: verified.length,
      reviewCount: review.length,
      flaggedCount: flagged.length,
      verifiedReach,
      completionRate,
      avgEr,
      sent,
      campusLeaderboard,
      topCreators,
      signOffRows,
    };
  }, [deliverables, creatorsById, resultsById]);

  const campaignNamesById = useMemo(
    () => Object.fromEntries(campaigns.map((c) => [c.id, c.name])),
    [campaigns]
  );

  return (
    <div className="space-y-5">
      {/* Action Bar (hidden when printing) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Executive Sponsor Report (Print / PDF Ready)
          </h2>
          <p className="text-xs text-slate-400">
            Sign-off CSV exports verified deliverables only with zero fee/financial columns.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              exportVerifiedCsv(deliverables, creatorsById, resultsById, campaignNamesById)
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-white"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            Export Verified Sign-Off CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Printable Report Surface */}
      <article className="print-report space-y-6 rounded-xl border border-[#1F2D3A] bg-[#111A22] p-6 sm:p-8">
        {/* Report Header */}
        <header className="print-border flex flex-wrap items-start justify-between gap-4 border-b border-[#1F2D3A] pb-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-400">
              LemTrack // Verification OS · Executive Report
            </p>
            <h1 className="print-text-dark mt-1 text-2xl font-extrabold text-white">
              Campaign Execution & ROI Verification Summary
            </h1>
            <p className="print-text-muted mt-1 text-xs text-slate-400">
              Scope: {campaigns.map((c) => c.name).join(' · ')}
            </p>
          </div>
          <div className="print-card rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3.5 py-2 text-right">
            <span className="print-text-muted inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> Generated
            </span>
            <p className="print-text-dark font-mono text-xs font-semibold text-white">
              {new Date().toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </p>
          </div>
        </header>

        {/* Executive Summary KPIs */}
        <section>
          <h2 className="print-text-dark mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
            1. Executive Summary
          </h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="print-card rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
              <p className="print-text-muted text-[11px] text-slate-400">Completion Rate</p>
              <p className="print-text-dark mt-1 text-2xl font-bold text-emerald-400">
                {report.completionRate.toFixed(1)}%
              </p>
              <p className="print-text-muted text-[11px] text-slate-500">
                {report.verifiedCount} of {report.total} verified
              </p>
            </div>
            <div className="print-card rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
              <p className="print-text-muted text-[11px] text-slate-400">Verified Reach</p>
              <p className="print-text-dark mt-1 text-2xl font-bold text-white">
                {formatCompactNumber(report.verifiedReach)}
              </p>
              <p className="print-text-muted text-[11px] text-slate-500">
                Excludes flagged posts
              </p>
            </div>
            <div className="print-card rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
              <p className="print-text-muted text-[11px] text-slate-400">Avg. Engagement Rate</p>
              <p className="print-text-dark mt-1 text-2xl font-bold text-sky-400">
                {report.avgEr.toFixed(2)}%
              </p>
              <p className="print-text-muted text-[11px] text-slate-500">
                Verified submissions only
              </p>
            </div>
            <div className="print-card rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
              <p className="print-text-muted text-[11px] text-slate-400">Compliance Holds</p>
              <p className="print-text-dark mt-1 text-2xl font-bold text-rose-400">
                {report.flaggedCount}
              </p>
              <p className="print-text-muted text-[11px] text-slate-500">
                +{report.reviewCount} pending review
              </p>
            </div>
          </div>
        </section>

        {/* Campus Leaderboard */}
        <section>
          <h2 className="print-text-dark mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
            2. Campus Leaderboard
          </h2>
          <div className="print-card overflow-x-auto rounded-lg border border-[#1F2D3A] bg-[#0B1117]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="print-border border-b border-[#1F2D3A] text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="px-4 py-2.5">Campus / Cluster</th>
                  <th className="px-4 py-2.5 text-right">Verified</th>
                  <th className="px-4 py-2.5 text-right">Verified Reach</th>
                  <th className="px-4 py-2.5 text-right">Engagements</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D3A]">
                {report.campusLeaderboard.map((row) => (
                  <tr key={row.campus}>
                    <td className="print-text-dark px-4 py-2.5 font-medium text-slate-100">
                      {row.campus}
                    </td>
                    <td className="print-text-muted px-4 py-2.5 text-right font-mono text-slate-300">
                      {row.verified}/{row.total}
                    </td>
                    <td className="print-text-dark px-4 py-2.5 text-right font-mono font-semibold text-emerald-400">
                      {formatCompactNumber(row.reach)}
                    </td>
                    <td className="print-text-muted px-4 py-2.5 text-right font-mono text-slate-300">
                      {formatCompactNumber(row.eng)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Top Creators + Sentiment */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <section className="print-card rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
            <h2 className="print-text-dark mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
              3. Top Performing Creators
            </h2>
            <div className="space-y-2.5">
              {report.topCreators.map((c, idx) => (
                <div
                  key={c.handle}
                  className="print-border flex items-center justify-between border-b border-[#1F2D3A] pb-2 last:border-none last:pb-0 text-xs"
                >
                  <div>
                    <span className="print-text-dark font-semibold text-white">
                      {idx + 1}. {c.name}
                    </span>{' '}
                    <span className="print-text-muted text-slate-400">{c.handle}</span>
                  </div>
                  <span className="print-text-dark font-mono text-emerald-400">
                    {formatCompactNumber(c.reach)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="print-card rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
            <h2 className="print-text-dark mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
              4. Sentiment & Compliance Breakdown
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="print-text-muted text-slate-300">Positive Verified Posts</span>
                <span className="font-mono font-semibold text-emerald-400">
                  {report.sent.positive}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="print-text-muted text-slate-300">Neutral Verified Posts</span>
                <span className="print-text-dark font-mono font-semibold text-slate-200">
                  {report.sent.neutral}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="print-text-muted text-slate-300">Negative Verified Posts</span>
                <span className="font-mono font-semibold text-rose-400">
                  {report.sent.negative}
                </span>
              </div>
              <div className="print-border mt-3 border-t border-[#1F2D3A] pt-3">
                <div className="flex justify-between">
                  <span className="print-text-muted text-slate-400">Needs Review (Late / Optional CTA)</span>
                  <span className="font-mono font-semibold text-amber-400">
                    {report.reviewCount}
                  </span>
                </div>
                <div className="mt-1 flex justify-between">
                  <span className="print-text-muted text-slate-400">Flagged / Missing (Duplicate / Tag)</span>
                  <span className="font-mono font-semibold text-rose-400">
                    {report.flaggedCount}
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Next-Wave Recommendations */}
        <section className="print-card rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
          <h2 className="print-text-dark mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            5. Next-Wave Operational Recommendations
          </h2>
          <ul className="print-text-muted list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-slate-300">
            <li>
              Enforce automated SHA-256 hash verification at submission time on all Instagram Story and WhatsApp Status campaigns to eliminate recycled proof screenshots.
            </li>
            <li>
              Send automated 6-hour pre-deadline reminders to campus reps in KNUST, UCC, and UPSA to reduce late uploads ({report.reviewCount} currently in review).
            </li>
            <li>
              Double down on short-form TikTok and IG Reel formats featuring bio/promo codes, which drove the highest verified engagement rates across UG Legon and regional markets.
            </li>
          </ul>
        </section>

        {/* Verified Delivery Sign-Off (zero fee/rate columns) */}
        <section className="print-card print-break-before rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-4">
          <h2 className="print-text-dark mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">
            6. Verified Delivery Sign-Off
          </h2>
          <p className="print-text-muted mb-3 text-[11px] text-slate-400">
            Confirmed deliverable counts per creator / campus rep. Zero fee, rate, or financial figures included.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="print-border border-b border-[#1F2D3A] text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-3">Creator / Rep</th>
                  <th className="px-3 py-2">Campus / Market</th>
                  <th className="px-3 py-2 text-right">Verified</th>
                  <th className="py-2 pl-3 text-right">Completion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D3A]">
                {report.signOffRows.map((row) => {
                  const pct = row.total > 0 ? Math.round((row.verified / row.total) * 100) : 0;
                  return (
                    <tr key={row.handle}>
                      <td className="print-text-dark py-2 pr-3 font-medium text-slate-100">
                        {row.name}{' '}
                        <span className="print-text-muted text-slate-400">{row.handle}</span>
                      </td>
                      <td className="print-text-muted px-3 py-2 text-slate-300">{row.campus}</td>
                      <td className="print-text-dark px-3 py-2 text-right font-mono font-semibold text-emerald-400">
                        {row.verified}/{row.total}
                      </td>
                      <td className="print-text-muted py-2 pl-3 text-right font-mono text-slate-300">
                        {pct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="print-border mt-6 grid grid-cols-1 gap-6 border-t border-[#1F2D3A] pt-5 sm:grid-cols-2">
            <div>
              <p className="print-text-muted text-[10px] uppercase tracking-wider text-slate-500">
                Agency Ops Sign-Off
              </p>
              <div className="print-border mt-8 border-b border-slate-600" />
              <p className="print-text-muted mt-1 text-[11px] text-slate-400">Name · Role · Date</p>
            </div>
            <div>
              <p className="print-text-muted text-[10px] uppercase tracking-wider text-slate-500">
                Sponsor / Brand Confirmation
              </p>
              <div className="print-border mt-8 border-b border-slate-600" />
              <p className="print-text-muted mt-1 text-[11px] text-slate-400">Name · Title · Date</p>
            </div>
          </div>
        </section>

        <footer className="print-border border-t border-[#1F2D3A] pt-4 text-center text-[10px] text-slate-500">
          LemTrack OS — Campaign Execution &amp; Proof Verification Report · Zero fee or financial columns included.
        </footer>
      </article>
    </div>
  );
};
