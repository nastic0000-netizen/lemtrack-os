import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Fingerprint,
  Link2,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserPlus,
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
import {
  calcEngagementRate,
  formatCompactNumber,
  formatDateTime,
} from '../lib/format';
import { findDuplicateHash } from '../lib/verifyDeterministic';
import {
  computeRepContextStats,
  isOfficialRosterRep,
  resolveRepIdentity,
} from '../lib/identity';
import { ChannelPill, IdentityBadge, SentimentPill, VerdictBadge } from './StatusBadges';

export const PRESET_REASONS = [
  'Blurry / unreadable screenshot',
  'Missing mandatory @mention or #hashtag',
  'Duplicate proof image',
  'Wrong platform / broken link',
  'Late submission',
];

interface ReviewDrawerProps {
  deliverable: Deliverable | null;
  campaign: Campaign | undefined;
  creator: CreatorRep | undefined;
  creators: CreatorRep[];
  result: VerificationResult | undefined;
  resultsById: Record<string, VerificationResult>;
  allDeliverables: Deliverable[];
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onRerunCheck: (deliverableId: string) => Promise<void>;
  onManualAction: (
    deliverableId: string,
    nextVerdict: Verdict,
    actionLabel: string,
    reason: string
  ) => void;
  onLinkRep: (
    deliverableId: string,
    targetCreatorId: string,
    promoteToRoster?: boolean
  ) => Promise<void>;
}

const CRITERION_LABELS: Record<
  'brief_aligned' | 'cta_present' | 'brand_safe' | 'proof_relevant',
  string
> = {
  brief_aligned: 'Brief & Message Alignment',
  cta_present: 'Call-to-Action / Promo Cue',
  brand_safe: 'Brand Safety Compliance',
  proof_relevant: 'Proof Image Relevance',
};

export const ReviewDrawer: React.FC<ReviewDrawerProps> = ({
  deliverable,
  campaign,
  creator,
  creators,
  result,
  resultsById,
  allDeliverables,
  onClose,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  onRerunCheck,
  onManualAction,
  onLinkRep,
}) => {
  const [rerunning, setRerunning] = useState(false);
  const [modalAction, setModalAction] = useState<{
    verdict: Verdict;
    label: string;
    title: string;
  } | null>(null);
  const [reason, setReason] = useState('');
  const [overrideTarget, setOverrideTarget] = useState<Verdict>('VERIFIED');
  const [selectedRosterId, setSelectedRosterId] = useState('');
  const [linking, setLinking] = useState(false);
  const [waToast, setWaToast] = useState(false);

  const officialRoster = creators.filter((c) => isOfficialRosterRep(c));
  const identity = deliverable ? resolveRepIdentity(deliverable, creators) : null;

  useEffect(() => {
    if (!deliverable || !identity) return;
    setSelectedRosterId(
      identity.suggestedCreator?.id ?? officialRoster[0]?.id ?? ''
    );
  }, [deliverable?.id, identity?.suggestedCreator?.id]);

  useEffect(() => {
    if (!deliverable) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (isTyping) return;

      if (e.key === 'Escape') {
        if (modalAction) setModalAction(null);
        else onClose();
      } else if (!modalAction && (e.key === 'j' || e.key === 'J' || e.key === 'ArrowRight')) {
        if (hasNext && onNext) onNext();
      } else if (!modalAction && (e.key === 'k' || e.key === 'K' || e.key === 'ArrowLeft')) {
        if (hasPrev && onPrev) onPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deliverable, modalAction, hasNext, hasPrev, onNext, onPrev, onClose]);

  if (!deliverable || !result || !identity) return null;

  const duplicateHashOf = findDuplicateHash(deliverable, allDeliverables);
  const repStats = computeRepContextStats(
    identity.matchedCreator?.id ?? deliverable.creator_id,
    campaign,
    allDeliverables,
    resultsById
  );
  const version = deliverable.version ?? 1;

  const handleCopyWhatsAppReply = async () => {
    const firstName = (identity.displaySubmittedName || 'there').split(' ')[0];
    const campName = campaign?.name ?? 'the campaign';
    const submitUrl = campaign
      ? `${window.location.origin}/submit/${campaign.slug}`
      : window.location.origin;

    const latestFeedback =
      result.audit_log.find((a) =>
        ['REQUEST_REUPLOAD', 'BULK_REQUEST_REUPLOAD', 'MANUAL_OVERRIDE'].includes(a.action)
      )?.reason ??
      result.deterministic_checks.find((c) => !c.passed)?.detail ??
      'Please verify your tags and screenshot proof.';

    let message = '';
    if (result.verdict === 'VERIFIED') {
      message = `Hi ${firstName}, great work! Your proof for ${campName} (Receipt ${deliverable.id}) has been VERIFIED and approved. Thank you for delivering on brief!`;
    } else if (result.verdict === 'NEEDS_REVIEW') {
      message = `Hi ${firstName}, quick update on your proof for ${campName} (Receipt ${deliverable.id}): it is currently in REVIEW (${latestFeedback}). Track live status at ${submitUrl} using "Check My Submission".`;
    } else {
      message = `Hi ${firstName}, your proof for ${campName} (Receipt ${deliverable.id}) needs a quick fix: ${latestFeedback}. Please resubmit under the same receipt at ${submitUrl} using "Check My Submission".`;
    }

    try {
      await navigator.clipboard.writeText(message);
      setWaToast(true);
      window.setTimeout(() => setWaToast(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleLinkToExisting = async () => {
    if (!selectedRosterId) return;
    setLinking(true);
    try {
      await onLinkRep(deliverable.id, selectedRosterId, false);
    } finally {
      setLinking(false);
    }
  };

  const handleAddToRoster = async () => {
    if (!creator) return;
    setLinking(true);
    try {
      await onLinkRep(deliverable.id, creator.id, true);
    } finally {
      setLinking(false);
    }
  };

  const handleRerun = async () => {
    setRerunning(true);
    try {
      await onRerunCheck(deliverable.id);
    } finally {
      setRerunning(false);
    }
  };

  const openModal = (verdict: Verdict, label: string, title: string) => {
    setOverrideTarget(verdict);
    setReason('');
    setModalAction({ verdict, label, title });
  };

  const confirmModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalAction || reason.trim().length < 5) return;
    const finalVerdict =
      modalAction.label === 'MANUAL_OVERRIDE' ? overrideTarget : modalAction.verdict;
    onManualAction(deliverable.id, finalVerdict, modalAction.label, reason.trim());
    setModalAction(null);
    setReason('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
      <div className="relative flex h-full w-full max-w-4xl flex-col border-l border-[#1F2D3A] bg-[#0B1117] shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#1F2D3A] bg-[#111A22] px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-sky-400">
                {deliverable.id}
              </span>
              {version > 1 && (
                <span className="rounded border border-violet-500/35 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-violet-300">
                  RESUBMITTED (v{version})
                </span>
              )}
              <VerdictBadge verdict={result.verdict} />
              <IdentityBadge status={identity.status} />
              <ChannelPill channel={deliverable.channel} />
              <SentimentPill sentiment={result.sentiment} />
            </div>
            <h2 className="mt-2 truncate text-lg font-bold text-white">
              {identity.displaySubmittedName}{' '}
              <span className="font-normal text-slate-400">
                {identity.displaySubmittedHandle} ·{' '}
                {creator?.campus !== 'N/A' ? creator?.campus : creator?.market}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              {campaign?.name} ({campaign?.client}) · Due {formatDateTime(deliverable.due_at)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onPrev && (
              <button
                onClick={onPrev}
                disabled={!hasPrev}
                title="Previous (K / ←)"
                className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-2 text-slate-400 transition hover:text-white disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            {onNext && (
              <button
                onClick={onNext}
                disabled={!hasNext}
                title="Next (J / →)"
                className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-2 text-slate-400 transition hover:text-white disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={onClose}
              title="Close (Esc)"
              className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-2 text-slate-400 transition hover:text-white"
              aria-label="Close drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Rep Context Strip + Identity Resolution Bar */}
        <div className="border-b border-[#1F2D3A] bg-[#0E151D] px-6 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Track Record:
              </span>
              <span className="font-mono text-[11px] text-slate-200">
                <strong className="text-emerald-400">{repStats.verified}</strong> Verified ·{' '}
                <strong className="text-amber-400">{repStats.needsReview}</strong> Needs Review ·{' '}
                <strong className="text-rose-400">{repStats.flagged}</strong> Flagged
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-[#1F2D3A] bg-[#111A22] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                Campaign Progress: {repStats.campaignSubmitted}/{repStats.campaignAssigned}{' '}
                {repStats.campaignProgressMode === 'assigned' ? 'assigned' : 'logged'}
              </span>
              {repStats.hasRepeatDuplicateFlag && (
                <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                  <AlertTriangle className="h-3 w-3" />
                  Repeat Duplicate Flag ({repStats.repeatFlagIds.join(', ')})
                </span>
              )}
            </div>
          </div>

          {identity.status !== 'roster_match' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2">
              <div className="text-xs text-amber-200">
                {identity.status === 'handle_mismatch' && identity.suggestedCreator ? (
                  <>
                    <strong>Handle Mismatch:</strong> Name matches{' '}
                    <span className="font-semibold text-white">
                      {identity.suggestedCreator.name}
                    </span>{' '}
                    (official handle{' '}
                    <code className="font-mono text-amber-100">
                      {identity.suggestedCreator.handle}
                    </code>
                    ), submitted as{' '}
                    <code className="font-mono text-amber-100">
                      {identity.displaySubmittedHandle}
                    </code>
                    .
                  </>
                ) : (
                  <>
                    <strong>Unregistered Handle:</strong>{' '}
                    <code className="font-mono text-amber-100">
                      {identity.displaySubmittedHandle}
                    </code>{' '}
                    is not on the official roster.
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={selectedRosterId}
                  onChange={(e) => setSelectedRosterId(e.target.value)}
                  className="rounded border border-[#1F2D3A] bg-[#0B1117] px-2 py-1 text-[11px] text-white"
                >
                  {officialRoster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.handle})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={linking || !selectedRosterId}
                  onClick={() => void handleLinkToExisting()}
                  className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  <Link2 className="h-3 w-3" />
                  1-Click Link
                </button>
                {identity.status === 'unregistered' && creator && creator.is_roster === false && (
                  <button
                    type="button"
                    disabled={linking}
                    onClick={() => void handleAddToRoster()}
                    className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                  >
                    <UserPlus className="h-3 w-3" />
                    Add to Roster
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Two-Column Side-by-Side Body */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Left Column: Submission & Proof Metadata */}
            <div className="space-y-4">
              <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Submitted Caption & Evidence
                </h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                  {deliverable.caption || 'No caption submitted.'}
                </p>
                {deliverable.transcript_or_notes && (
                  <div className="mt-3 rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-3">
                    <span className="text-[11px] font-medium text-slate-400">
                      Transcript / Field Notes
                    </span>
                    <p className="mt-1 text-xs text-slate-300">
                      {deliverable.transcript_or_notes}
                    </p>
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>
                    Submitted:{' '}
                    <span className="text-slate-200">
                      {deliverable.submitted_at
                        ? formatDateTime(deliverable.submitted_at)
                        : 'Missing / Overdue'}
                    </span>
                  </span>
                  {deliverable.post_url && (
                    <a
                      href={deliverable.post_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                    >
                      Open Post URL
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              {/* SHA-256 Proof Hash Card */}
              <div
                className={`rounded-xl border p-4 ${
                  duplicateHashOf
                    ? 'border-rose-500/40 bg-rose-500/10'
                    : 'border-[#1F2D3A] bg-[#111A22]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                    <Fingerprint className="h-4 w-4 text-sky-400" />
                    SHA-256 Proof Integrity
                  </span>
                  {duplicateHashOf ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
                      <AlertTriangle className="h-3 w-3" />
                      DUPLICATE ({duplicateHashOf})
                    </span>
                  ) : deliverable.proof_file_hash ? (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                      UNIQUE
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                      NONE
                    </span>
                  )}
                </div>
                <p className="mt-2 break-all font-mono text-[11px] text-slate-300">
                  {deliverable.proof_file_hash || 'No proof file hash uploaded.'}
                </p>
                {deliverable.proof_file_name && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    File: {deliverable.proof_file_name}
                  </p>
                )}
                {deliverable.proof_image_url && (
                  <div className="mt-3 overflow-hidden rounded-lg border border-[#1F2D3A] bg-[#0B1117]">
                    <img
                      src={deliverable.proof_image_url}
                      alt={`Uploaded proof for ${deliverable.id}`}
                      className="max-h-64 w-full object-contain"
                    />
                  </div>
                )}
              </div>

              {/* Engagement Metrics Snapshot */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-3">
                  <span className="text-[11px] text-slate-400">Reach</span>
                  <p className="mt-1 text-base font-bold text-white">
                    {formatCompactNumber(deliverable.reach)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-3">
                  <span className="text-[11px] text-slate-400">Impressions</span>
                  <p className="mt-1 text-base font-bold text-white">
                    {formatCompactNumber(deliverable.impressions)}
                  </p>
                </div>
                <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-3">
                  <span className="text-[11px] text-slate-400">Eng. Rate</span>
                  <p className="mt-1 text-base font-bold text-emerald-300">
                    {calcEngagementRate(deliverable).toFixed(2)}%
                  </p>
                </div>
              </div>

              {/* Audit Trail */}
              <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Audit Trail ({result.audit_log.length})
                </h3>
                <div className="mt-3 space-y-2.5 max-h-52 overflow-y-auto pr-1">
                  {result.audit_log.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-semibold text-sky-400">
                          {entry.action}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {formatDateTime(entry.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-200">{entry.reason}</p>
                      <p className="mt-0.5 text-[10px] text-slate-500">Actor: {entry.actor}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Column: Hybrid Rules + AI Checklist */}
            <div className="space-y-4">
              {/* Deterministic Policy Rules */}
              <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Deterministic Channel Rules
                  </h3>
                  <span className="text-[10px] font-mono text-slate-500">
                    Verdict Authority
                  </span>
                </div>
                <div className="mt-3 space-y-2.5">
                  {result.deterministic_checks.map((chk, idx) => (
                    <div
                      key={`${chk.rule}-${idx}`}
                      className={`rounded-lg border p-3 ${
                        chk.passed
                          ? 'border-emerald-500/20 bg-emerald-500/5'
                          : chk.severity === 'mandatory'
                          ? 'border-rose-500/30 bg-rose-500/10'
                          : 'border-amber-500/30 bg-amber-500/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                          {chk.passed ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <XCircle
                              className={`h-4 w-4 shrink-0 ${
                                chk.severity === 'mandatory'
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                              }`}
                            />
                          )}
                          {chk.rule}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            chk.passed
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : chk.severity === 'mandatory'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {chk.passed ? 'PASS' : chk.severity}
                        </span>
                      </div>
                      <p className="mt-1 pl-6 text-xs text-slate-300">{chk.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* AI Binary Brief Checklist */}
              <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                    AI Binary Brief Checklist
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      result.brand_safety_flag
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {result.brand_safety_flag ? (
                      <>
                        <ShieldAlert className="h-3 w-3" /> BRAND SAFETY FLAG
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3 w-3" /> BRAND SAFE
                      </>
                    )}
                  </span>
                </div>

                <div className="mt-3 space-y-2.5">
                  {result.ai_checklist.map((item) => (
                    <div
                      key={item.criterion}
                      className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">
                          {CRITERION_LABELS[item.criterion]}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            item.passed
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {item.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                      <blockquote className="mt-2 border-l-2 border-[#1F2D3A] pl-2.5 text-xs italic text-slate-300">
                        “{item.evidence_quote}”
                      </blockquote>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Engine: <span className="font-mono text-slate-400">{result.engine_source}</span> · Checked{' '}
                    {formatDateTime(result.checked_at)}
                  </span>
                  {result.model_used && result.model_used !== 'deterministic-local' && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        result.routing_mode === 'deep'
                          ? 'border-violet-500/35 bg-violet-500/15 text-violet-300'
                          : 'border-sky-500/35 bg-sky-500/10 text-sky-300'
                      }`}
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      {result.routing_mode === 'deep' ? 'Escalated via' : 'Verified via'}{' '}
                      {result.model_used}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Footer Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#1F2D3A] bg-[#111A22] px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleRerun}
              disabled={rerunning}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-sky-500/50 hover:text-white disabled:opacity-60"
            >
              {rerunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-sky-400" />
              )}
              Re-run Check
            </button>
            <button
              type="button"
              onClick={() => void handleCopyWhatsAppReply()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/20"
            >
              {waToast ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <MessageSquare className="h-3.5 w-3.5" />
              )}
              {waToast ? 'Copied WhatsApp Reply' : 'Copy WhatsApp Reply'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                openModal(
                  'MISSING_OR_FLAGGED',
                  'REQUEST_REUPLOAD',
                  'Request Proof Re-upload'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Request Re-upload
            </button>
            <button
              onClick={() =>
                openModal(result.verdict, 'MANUAL_OVERRIDE', 'Manual Verdict Override')
              }
              className="rounded-lg border border-[#1F2D3A] bg-[#16222D] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500"
            >
              Override Verdict
            </button>
            <button
              onClick={() =>
                openModal('VERIFIED', 'MANUAL_APPROVE', 'Approve Deliverable')
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Approve
            </button>
          </div>
        </div>

        {/* Mandatory Reason Modal */}
        {modalAction && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4">
            <form
              onSubmit={confirmModal}
              className="w-full max-w-md rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5 shadow-2xl"
            >
              <h3 className="text-base font-bold text-white">{modalAction.title}</h3>
              <p className="mt-1 text-xs text-slate-400">
                Every manual decision is permanently recorded in the audit log. Provide a clear reason.
              </p>

              {modalAction.label === 'MANUAL_OVERRIDE' && (
                <div className="mt-4">
                  <label className="block text-xs font-medium text-slate-300">
                    New Verdict
                  </label>
                  <select
                    value={overrideTarget}
                    onChange={(e) => setOverrideTarget(e.target.value as Verdict)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                  >
                    <option value="VERIFIED">VERIFIED</option>
                    <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                    <option value="MISSING_OR_FLAGGED">MISSING_OR_FLAGGED</option>
                  </select>
                </div>
              )}

              <div className="mt-4">
                <label className="block text-xs font-medium text-slate-300">
                  Preset Reasons (click to fill)
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {PRESET_REASONS.map((preset) => (
                    <button
                      type="button"
                      key={preset}
                      onClick={() => setReason(preset)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                        reason === preset
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-[#1F2D3A] bg-[#0B1117] text-slate-400 hover:border-slate-500 hover:text-slate-200'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3">
                <label className="block text-xs font-medium text-slate-300">
                  Mandatory Reason <span className="text-rose-400">*</span>
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  required
                  minLength={5}
                  placeholder="e.g., Confirmed alternate sponsor tag directly on IG Story video frame."
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500"
                />
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalAction(null)}
                  className="rounded-lg border border-[#1F2D3A] px-3.5 py-2 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reason.trim().length < 5}
                  className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  Confirm & Log
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
