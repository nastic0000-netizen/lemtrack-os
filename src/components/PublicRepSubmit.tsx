import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Fingerprint,
  Loader2,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type {
  Campaign,
  Campus,
  Channel,
  Deliverable,
  Market,
  Platform,
  ReceiptStatusResult,
  Verdict,
} from '../types';
import { CHANNEL_LABELS, formatDateTime } from '../lib/format';
import { computeFileSha256, computeTextSha256 } from '../lib/verifyDeterministic';
import { runHybridVerification } from '../lib/verifyClient';
import {
  checkProofHashDuplicate,
  fetchPublicCampaignBySlug,
  fetchSubmissionStatusByReceipt,
  loadLocalDataset,
  resubmitPublicDeliverable,
  saveLocalDataset,
  uploadProofImageCloud,
} from '../lib/dataService';
import {
  isOfficialRosterRep,
  normalizeHandle,
} from '../lib/identity';
import {
  createThumbnailWithStats,
  fileToBase64,
  formatBytes,
} from '../lib/imageUtils';
import { IS_LIVE_CLOUD, supabase } from '../lib/supabase';
import { VerdictBadge } from './StatusBadges';

interface PublicRepSubmitProps {
  campaignSlug: string;
}

interface DraftPayload {
  repName: string;
  repHandle: string;
  campus: Campus;
  market: Market;
  channel: Channel;
  postUrl: string;
  caption: string;
  notes: string;
  campusCode: string;
}

function channelToPlatform(ch: Channel): Platform {
  if (ch === 'tiktok') return 'tiktok';
  if (ch === 'x') return 'x';
  if (ch === 'whatsapp_status') return 'whatsapp';
  if (ch === 'campus_activation') return 'campus';
  return 'instagram';
}

export const PublicRepSubmit: React.FC<PublicRepSubmitProps> = ({ campaignSlug }) => {
  const draftKey = `lemtrack_draft_${campaignSlug.toLowerCase()}`;
  const recentKey = `lemtrack_recent_receipts_${campaignSlug.toLowerCase()}`;

  const readRecentReceipts = (): string[] => {
    try {
      const raw = localStorage.getItem(recentKey);
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch {
      return [];
    }
  };

  const saveRecentReceipt = (id: string) => {
    const next = [id, ...readRecentReceipts().filter((x) => x !== id)].slice(0, 6);
    setRecentReceipts(next);
    try {
      localStorage.setItem(recentKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const [tab, setTab] = useState<'submit' | 'status'>('submit');
  const [recentReceipts, setRecentReceipts] = useState<string[]>(readRecentReceipts);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [loading, setLoading] = useState(true);

  // Load saved draft immediately
  const readDraft = (): Partial<DraftPayload> => {
    try {
      const raw = localStorage.getItem(draftKey);
      return raw ? (JSON.parse(raw) as Partial<DraftPayload>) : {};
    } catch {
      return {};
    }
  };
  const initialDraft = readDraft();

  const [repName, setRepName] = useState(initialDraft.repName ?? '');
  const [repHandle, setRepHandle] = useState(initialDraft.repHandle ?? '');
  const [campus, setCampus] = useState<Campus>(initialDraft.campus ?? 'UG Legon');
  const [market, setMarket] = useState<Market>(initialDraft.market ?? 'GH');
  const [channel, setChannel] = useState<Channel>(initialDraft.channel ?? 'instagram_reel');
  const [postUrl, setPostUrl] = useState(initialDraft.postUrl ?? '');
  const [caption, setCaption] = useState(initialDraft.caption ?? '');
  const [notes, setNotes] = useState(initialDraft.notes ?? '');
  const [campusCode, setCampusCode] = useState(initialDraft.campusCode ?? '');
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileHash, setFileHash] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | undefined>(undefined);
  const [compressionStats, setCompressionStats] = useState<{
    original: number;
    compressed: number;
  } | null>(null);
  const [isDuplicateHash, setIsDuplicateHash] = useState(false);
  const [hashing, setHashing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [receipt, setReceipt] = useState<{
    id: string;
    verdict: Verdict;
    campaignName: string;
    nextPostTip?: string | null;
  } | null>(null);

  // Receipt Status Lookup & Resubmission state
  const [lookupId, setLookupId] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<ReceiptStatusResult | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [showResubmitForm, setShowResubmitForm] = useState(false);
  const [resubmitUrl, setResubmitUrl] = useState('');
  const [resubmitCaption, setResubmitCaption] = useState('');
  const [resubmitFile, setResubmitFile] = useState<File | null>(null);
  const [resubmitFileName, setResubmitFileName] = useState('');
  const [resubmitHash, setResubmitHash] = useState('');
  const [resubmitPreview, setResubmitPreview] = useState<string | undefined>(undefined);
  const [resubmitCompression, setResubmitCompression] = useState<{
    original: number;
    compressed: number;
  } | null>(null);
  const [resubmitDupHash, setResubmitDupHash] = useState(false);
  const [resubmitBusy, setResubmitBusy] = useState(false);
  const [resubmitMessage, setResubmitMessage] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchPublicCampaignBySlug(campaignSlug)
      .then((c) => {
        if (active) setCampaign(c);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [campaignSlug]);

  // Auto-save form draft to localStorage
  useEffect(() => {
    if (receipt) return;
    if (!repName && !repHandle && !postUrl && !caption && !notes) return;
    const payload: DraftPayload = {
      repName,
      repHandle,
      campus,
      market,
      channel,
      postUrl,
      caption,
      notes,
      campusCode,
    };
    try {
      localStorage.setItem(draftKey, JSON.stringify(payload));
      setDraftSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch {
      // ignore storage errors
    }
  }, [draftKey, receipt, repName, repHandle, campus, market, channel, postUrl, caption, notes, campusCode]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setFileName(file.name);
    setHashing(true);
    setIsDuplicateHash(false);
    setCompressionStats(null);
    try {
      const sha = await computeFileSha256(file);
      setFileHash(sha);
      const [compressed, dup] = await Promise.all([
        createThumbnailWithStats(file, 720, 0.72),
        checkProofHashDuplicate(sha),
      ]);
      setPreviewUrl(compressed.dataUrl);
      if (compressed.dataUrl) {
        setCompressionStats({
          original: compressed.originalBytes,
          compressed: compressed.compressedBytes,
        });
      }
      setIsDuplicateHash(dup);
    } finally {
      setHashing(false);
    }
  };

  const executeSubmit = async () => {
    if (!campaign) return;
    setSubmitting(true);
    setError('');
    try {
      const finalHash =
        fileHash ||
        (caption.trim()
          ? await computeTextSha256(`${repHandle}-${caption}-${Date.now()}`)
          : '');

      const deliverableId = `DLV-${Math.floor(1000 + Math.random() * 8999)}`;
      const nowIso = new Date().toISOString();
      const handleFormatted = repHandle.trim().startsWith('@')
        ? repHandle.trim()
        : `@${repHandle.trim()}`;

      let storedImageUrl = previewUrl;
      let ocrBase64: string | undefined;

      if (selectedFile) {
        ocrBase64 = await fileToBase64(selectedFile);
        if (IS_LIVE_CLOUD) {
          const uploadedUrl = await uploadProofImageCloud(
            selectedFile,
            campaign.slug,
            finalHash
          );
          if (uploadedUrl) storedImageUrl = uploadedUrl;
        }
      }

      const tempDeliverable: Deliverable = {
        id: deliverableId,
        campaign_id: campaign.id,
        creator_id: 'PUBLIC-PENDING',
        channel,
        post_url: postUrl.trim(),
        caption: caption.trim(),
        transcript_or_notes: notes.trim(),
        proof_file_hash: finalHash,
        proof_file_name: fileName || undefined,
        proof_image_url: storedImageUrl,
        submitted_name: repName.trim(),
        submitted_handle: handleFormatted,
        version: 1,
        campus_code: channel === 'campus_activation' ? campusCode.trim() : undefined,
        check_in_at: channel === 'campus_activation' ? nowIso : undefined,
        due_at: campaign.ends_at,
        submitted_at: nowIso,
        reach: 0,
        impressions: 0,
        likes: 0,
        comments: 0,
        shares: 0,
      };

      const existingLocal = IS_LIVE_CLOUD ? [] : loadLocalDataset().deliverables;
      const result = await runHybridVerification(
        tempDeliverable,
        campaign,
        [tempDeliverable, ...existingLocal],
        [],
        ocrBase64,
        'Submitted via Public Rep Portal',
        'fast'
      );

      const finalVerdict: Verdict = isDuplicateHash ? 'MISSING_OR_FLAGGED' : result.verdict;

      if (IS_LIVE_CLOUD && supabase) {
        const { error: rpcErr } = await supabase.rpc('submit_public_deliverable', {
          p_campaign_slug: campaign.slug,
          p_creator_name: repName.trim(),
          p_creator_handle: handleFormatted,
          p_creator_platform: channelToPlatform(channel),
          p_creator_campus: campus,
          p_creator_market: market,
          p_deliverable_id: deliverableId,
          p_channel: channel,
          p_post_url: postUrl.trim(),
          p_caption: caption.trim(),
          p_notes: notes.trim(),
          p_proof_file_hash: finalHash,
          p_proof_file_name: fileName || null,
          p_proof_image_url: storedImageUrl ?? null,
          p_campus_code: campusCode.trim() || null,
          p_verdict: finalVerdict,
          p_deterministic_checks: result.deterministic_checks,
          p_ai_checklist: result.ai_checklist,
          p_sentiment: result.sentiment,
          p_brand_safety_flag: result.brand_safety_flag,
          p_engine_source: result.engine_source,
          p_metadata: result.metadata ?? {},
        });
        if (rpcErr) throw rpcErr;
      } else {
        const dataset = loadLocalDataset();
        // Match ONLY official roster reps by normalized handle so unknown submitters never pollute the roster
        const normSubmitted = normalizeHandle(handleFormatted);
        let creator = dataset.creators.find(
          (c) =>
            isOfficialRosterRep(c) &&
            normalizeHandle(c.handle) === normSubmitted
        );
        if (!creator) {
          creator = {
            id: `EXT-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            name: repName.trim(),
            handle: handleFormatted,
            platform: channelToPlatform(channel),
            tier: 'campus_rep',
            market,
            campus,
            is_roster: false,
          };
          dataset.creators = [creator, ...dataset.creators];
        }
        const savedDeliverable: Deliverable = {
          ...tempDeliverable,
          creator_id: creator.id,
        };
        dataset.deliverables = [savedDeliverable, ...dataset.deliverables];
        dataset.resultsById[deliverableId] = {
          ...result,
          verdict: finalVerdict,
        };
        saveLocalDataset(dataset);
      }

      try {
        localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      saveRecentReceipt(deliverableId);
      setDraftSavedAt(null);
      setReceipt({
        id: deliverableId,
        verdict: finalVerdict,
        campaignName: campaign.name,
        nextPostTip: result.metadata?.next_post_tip ?? null,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} — your draft is safely saved. Tap Retry to send again.`
          : 'Network upload failed — your draft is safely saved. Tap Retry to send again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeSubmit();
  };

  const runReceiptLookup = async (idToCheck: string) => {
    const clean = idToCheck.trim().toUpperCase();
    if (!clean) return;
    setLookupId(clean);
    setLookupLoading(true);
    setLookupError('');
    setLookupResult(null);
    setShowResubmitForm(false);
    setResubmitMessage('');
    try {
      const res = await fetchSubmissionStatusByReceipt(campaignSlug, clean);
      if (!res) {
        setLookupError('No submission matched that Receipt ID for this campaign.');
      } else {
        setLookupResult(res);
        setResubmitUrl(res.post_url);
        setResubmitCaption(res.caption);
        saveRecentReceipt(res.receipt_id);
      }
    } catch {
      setLookupError('Unable to reach status service. Check your connection and try again.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    await runReceiptLookup(lookupId);
  };

  const handleResubmitFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResubmitFile(file);
    setResubmitFileName(file.name);
    setResubmitDupHash(false);
    setResubmitCompression(null);
    const sha = await computeFileSha256(file);
    setResubmitHash(sha);
    const [compressed, dup] = await Promise.all([
      createThumbnailWithStats(file, 720, 0.72),
      checkProofHashDuplicate(sha),
    ]);
    setResubmitPreview(compressed.dataUrl);
    if (compressed.dataUrl) {
      setResubmitCompression({
        original: compressed.originalBytes,
        compressed: compressed.compressedBytes,
      });
    }
    setResubmitDupHash(dup);
  };

  const handleResubmitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupResult || !campaign) return;
    setResubmitBusy(true);
    setLookupError('');
    setResubmitMessage('');
    try {
      let proofUrl = resubmitPreview;
      if (resubmitFile && IS_LIVE_CLOUD) {
        const uploaded = await uploadProofImageCloud(
          resubmitFile,
          campaign.slug,
          resubmitHash || `v${lookupResult.version + 1}`
        );
        if (uploaded) proofUrl = uploaded;
      }

      const updated = await resubmitPublicDeliverable({
        slug: campaign.slug,
        receiptId: lookupResult.receipt_id,
        postUrl: resubmitUrl,
        caption: resubmitCaption,
        proofHash: resubmitHash,
        proofUrl,
        proofFileName: resubmitFileName || undefined,
      });

      setResubmitMessage(
        updated.duplicate_flag
          ? `Resubmitted as v${updated.version}, but duplicate proof/URL is still flagged. Please upload a fresh unique screenshot.`
          : `Fixed proof attached as v${updated.version} under ${updated.receipt_id}. Status updated to NEEDS REVIEW.`
      );
      setShowResubmitForm(false);
      setResubmitFile(null);
      setResubmitFileName('');
      setResubmitHash('');
      setResubmitPreview(undefined);
      setResubmitCompression(null);

      const refreshed = await fetchSubmissionStatusByReceipt(
        campaignSlug,
        lookupResult.receipt_id
      );
      if (refreshed) setLookupResult(refreshed);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Resubmission failed.');
    } finally {
      setResubmitBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1117] text-slate-300">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1117] px-4 text-center">
        <div className="max-w-md rounded-2xl border border-[#1F2D3A] bg-[#111A22] p-8">
          <ShieldCheck className="mx-auto h-10 w-10 text-slate-500" />
          <h1 className="mt-3 text-lg font-bold text-white">Campaign Link Not Found</h1>
          <p className="mt-1 text-xs text-slate-400">
            No active campaign matched <code className="font-mono text-sky-300">/submit/{campaignSlug}</code>. Check the link shared by your coordinator.
          </p>
        </div>
      </div>
    );
  }

  const rules = campaign.channel_rules[channel];

  return (
    <div className="min-h-screen bg-[#0B1117] px-4 py-6 text-slate-100 sm:py-8">
      <div className="mx-auto max-w-lg space-y-4">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <span className="text-sm font-extrabold tracking-tight text-white">
              LemTrack <span className="font-normal text-slate-400">Submit</span>
            </span>
          </div>
          <span className="rounded-full border border-[#1F2D3A] bg-[#111A22] px-2.5 py-0.5 font-mono text-[10px] text-slate-400">
            {IS_LIVE_CLOUD ? 'LIVE' : 'DEMO SANDBOX'}
          </span>
        </header>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#1F2D3A] bg-[#111A22] p-1">
          <button
            type="button"
            onClick={() => setTab('submit')}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'submit'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Submit Proof
          </button>
          <button
            type="button"
            onClick={() => setTab('status')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'status'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            Check My Submission
          </button>
        </div>

        {tab === 'status' ? (
          <div className="rounded-2xl border border-[#1F2D3A] bg-[#111A22] p-5 sm:p-6">
            <h2 className="text-base font-bold text-white">Check Submission Status</h2>
            <p className="mt-1 text-xs text-slate-400">
              Enter your Receipt ID (e.g., <code className="font-mono text-sky-300">DLV-101</code>) to see your verification status and any reviewer feedback.
            </p>
            <form onSubmit={handleLookup} className="mt-4 flex gap-2">
              <input
                required
                value={lookupId}
                onChange={(e) => setLookupId(e.target.value)}
                placeholder="DLV-XXXX"
                className="flex-1 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2.5 font-mono text-sm uppercase text-white outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={lookupLoading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {lookupLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Check'}
              </button>
            </form>

            {recentReceipts.length > 0 && (
              <div className="mt-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Recent Receipts on this phone
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {recentReceipts.map((id) => (
                    <button
                      type="button"
                      key={id}
                      onClick={() => void runReceiptLookup(id)}
                      className="rounded-md border border-[#1F2D3A] bg-[#0B1117] px-2.5 py-1 font-mono text-[11px] font-semibold text-sky-300 transition hover:border-emerald-500/50 hover:text-emerald-300"
                    >
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {lookupError && (
              <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {lookupError}
              </div>
            )}

            {resubmitMessage && (
              <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                {resubmitMessage}
              </div>
            )}

            {lookupResult && (
              <div className="mt-4 rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-sky-400">
                      {lookupResult.receipt_id}
                    </span>
                    <span className="rounded border border-[#1F2D3A] bg-[#111A22] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      v{lookupResult.version}
                    </span>
                  </div>
                  <VerdictBadge verdict={lookupResult.verdict} />
                </div>
                <p className="text-xs text-slate-300">
                  {lookupResult.campaign_name} · {CHANNEL_LABELS[lookupResult.channel]}
                </p>
                <p className="text-[11px] text-slate-500">
                  Submitted: {formatDateTime(lookupResult.submitted_at)}
                </p>
                {lookupResult.feedback_note && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                      Reviewer Note
                    </span>
                    <p className="mt-1">{lookupResult.feedback_note}</p>
                  </div>
                )}

                {lookupResult.metadata?.next_post_tip && (
                  <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-100">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                      Next Post Tip
                    </span>
                    <p className="mt-1">{lookupResult.metadata.next_post_tip}</p>
                  </div>
                )}

                {lookupResult.metadata?.summary && (
                  <div className="rounded-lg border border-[#1F2D3A] bg-[#111A22] px-3 py-2 text-[11px] text-slate-300">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      {typeof lookupResult.metadata.confidence_score === 'number' && (
                        <span className="rounded border border-slate-600/50 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
                          Confidence: {lookupResult.metadata.confidence_score}%
                        </span>
                      )}
                      {lookupResult.metadata.live_proof_check?.proof_type && (
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            lookupResult.metadata.live_proof_check.proof_type === 'live_screenshot'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {lookupResult.metadata.live_proof_check.proof_type === 'live_screenshot'
                            ? 'Live Screenshot'
                            : lookupResult.metadata.live_proof_check.proof_type === 'raw_flyer'
                            ? 'Raw Flyer'
                            : 'Proof Type Unclear'}
                        </span>
                      )}
                      {lookupResult.metadata.handle_visibility_check?.status && (
                        <span className="rounded border border-slate-600/50 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          Handle: {lookupResult.metadata.handle_visibility_check.status}
                        </span>
                      )}
                    </div>
                    <p>{lookupResult.metadata.summary}</p>
                  </div>
                )}

                {((lookupResult.failed_deterministic_checks?.length ?? 0) > 0 ||
                  (lookupResult.failed_ai_checklist?.length ?? 0) > 0) && (
                  <div
                    className={`rounded-lg border p-3 text-xs ${
                      lookupResult.verdict === 'MISSING_OR_FLAGGED'
                        ? 'border-rose-500/30 bg-rose-500/10'
                        : 'border-amber-500/30 bg-amber-500/10'
                    }`}
                  >
                    <span
                      className={`block text-[10px] font-semibold uppercase tracking-wider ${
                        lookupResult.verdict === 'MISSING_OR_FLAGGED'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {lookupResult.verdict === 'MISSING_OR_FLAGGED'
                        ? 'Why this was flagged / What to fix'
                        : 'Notes / What to improve'}
                    </span>
                    <ul className="mt-2 space-y-2 text-slate-100">
                      {(lookupResult.failed_deterministic_checks ?? []).map((chk, idx) => (
                        <li key={`det-${idx}`} className="flex items-start gap-2">
                          <AlertTriangle
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              lookupResult.verdict === 'MISSING_OR_FLAGGED'
                                ? 'text-rose-400'
                                : 'text-amber-400'
                            }`}
                          />
                          <span>
                            <strong className="text-white">{chk.rule}:</strong> {chk.detail}
                          </span>
                        </li>
                      ))}
                      {(lookupResult.failed_ai_checklist ?? []).map((item, idx) => {
                        const label =
                          item.criterion === 'brief_aligned'
                            ? 'Brief & Message Alignment'
                            : item.criterion === 'cta_present'
                            ? 'Call-to-Action / Promo Cue'
                            : item.criterion === 'proof_relevant'
                            ? 'Proof Image Relevance'
                            : 'Brand Safety';
                        return (
                          <li key={`ai-${idx}`} className="flex items-start gap-2">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                            <span>
                              <strong className="text-white">{label}:</strong>{' '}
                              {item.evidence_quote}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {((lookupResult.passed_deterministic_checks?.length ?? 0) > 0 ||
                  (lookupResult.passed_ai_checklist?.length ?? 0) > 0) && (
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                      Passed checks
                    </span>
                    <ul className="mt-2 space-y-1.5 text-emerald-100">
                      {(lookupResult.passed_deterministic_checks ?? []).map((chk, idx) => (
                        <li key={`pdet-${idx}`} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          <span>
                            <strong className="text-white">{chk.rule}:</strong> {chk.detail}
                          </span>
                        </li>
                      ))}
                      {(lookupResult.passed_ai_checklist ?? []).map((item, idx) => {
                        const label =
                          item.criterion === 'brief_aligned'
                            ? 'Brief & Message Alignment'
                            : item.criterion === 'cta_present'
                            ? 'Call-to-Action / Promo Cue'
                            : item.criterion === 'proof_relevant'
                            ? 'Proof Image Relevance'
                            : 'Brand Safety';
                        return (
                          <li key={`pai-${idx}`} className="flex items-start gap-2">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            <span>
                              <strong className="text-white">{label}:</strong>{' '}
                              {item.evidence_quote}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {lookupResult.verdict === 'VERIFIED' && (
                  <p className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                    This receipt is verified and locked. No further resubmission is needed.
                  </p>
                )}

                {lookupResult.can_resubmit && !showResubmitForm && (
                  <button
                    type="button"
                    onClick={() => setShowResubmitForm(true)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Resubmit Fixed Proof (v{lookupResult.version + 1})
                  </button>
                )}

                {showResubmitForm && (
                  <form
                    onSubmit={(e) => void handleResubmitSubmit(e)}
                    className="space-y-3 border-t border-[#1F2D3A] pt-3"
                  >
                    <p className="text-xs font-semibold text-white">
                      Upload Fixed Proof (attaches as v{lookupResult.version + 1} to {lookupResult.receipt_id})
                    </p>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-300">
                        Updated Post URL
                      </label>
                      <input
                        type="url"
                        value={resubmitUrl}
                        onChange={(e) => setResubmitUrl(e.target.value)}
                        placeholder="https://..."
                        className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#111A22] px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-300">
                        Updated Caption
                      </label>
                      <textarea
                        required
                        rows={3}
                        value={resubmitCaption}
                        onChange={(e) => setResubmitCaption(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#111A22] px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-300">
                        New Proof Screenshot
                      </label>
                      <label className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-[#2C3F52] bg-[#111A22] px-3 py-3 text-xs text-slate-300 hover:border-emerald-500/60">
                        <Camera className="h-4 w-4 text-emerald-400" />
                        <span className="truncate">
                          {resubmitFileName || 'Tap to pick fresh screenshot'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleResubmitFile(e)}
                          className="hidden"
                        />
                      </label>
                      {resubmitCompression && (
                        <p className="mt-1 font-mono text-[10px] text-emerald-300">
                          Compressed: {formatBytes(resubmitCompression.original)} →{' '}
                          {formatBytes(resubmitCompression.compressed)}
                        </p>
                      )}
                      {resubmitPreview && (
                        <img
                          src={resubmitPreview}
                          alt="Resubmission preview"
                          className="mt-2 max-h-40 w-full rounded-lg border border-[#1F2D3A] object-cover"
                        />
                      )}
                      {resubmitDupHash && (
                        <p className="mt-2 rounded border border-rose-500/40 bg-rose-500/10 p-2 text-[11px] text-rose-200">
                          Duplicate image detected — please upload a different screenshot.
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowResubmitForm(false)}
                        className="flex-1 rounded-lg border border-[#1F2D3A] py-2 text-xs font-semibold text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={resubmitBusy}
                        className="flex-1 rounded-lg bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                      >
                        {resubmitBusy ? 'Uploading...' : `Submit v${lookupResult.version + 1}`}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        ) : receipt ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-[#111A22] p-7 text-center shadow-xl">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
            <h1 className="mt-3 text-xl font-bold text-white">Submission Received</h1>
            <p className="mt-1 text-xs text-slate-400">{receipt.campaignName}</p>

            <div className="mt-5 rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Receipt ID</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-300">
                {receipt.id}
              </p>
              <div className="mt-2 flex justify-center">
                <VerdictBadge verdict={receipt.verdict} />
              </div>
            </div>

            {receipt.nextPostTip && (
              <div className="mt-4 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-left text-xs text-sky-100">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                  Next Post Tip
                </span>
                <p className="mt-1">{receipt.nextPostTip}</p>
              </div>
            )}

            <p className="mt-4 text-xs text-slate-400">
              Screenshot this Receipt ID. Use the <strong className="text-slate-200">Check My Submission</strong> tab anytime to check approval status.
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                onClick={() => {
                  setLookupId(receipt.id);
                  setReceipt(null);
                  setTab('status');
                }}
                className="flex-1 rounded-lg bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Track Receipt Status
              </button>
              <button
                onClick={() => {
                  setReceipt(null);
                  setPostUrl('');
                  setCaption('');
                  setNotes('');
                  setSelectedFile(null);
                  setFileName('');
                  setFileHash('');
                  setPreviewUrl(undefined);
                  setCompressionStats(null);
                  setIsDuplicateHash(false);
                }}
                className="flex-1 rounded-lg border border-[#1F2D3A] bg-[#0B1117] py-2.5 text-xs font-semibold text-white hover:border-emerald-500/50"
              >
                Submit Another
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#1F2D3A] bg-[#111A22] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
                {campaign.client} · Proof Upload
              </p>
              {draftSavedAt && (
                <span className="text-[10px] text-slate-500">
                  Draft saved {draftSavedAt}
                </span>
              )}
            </div>
            <h1 className="mt-1 text-xl font-bold text-white">{campaign.name}</h1>
            <p className="mt-2 rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-3 text-xs leading-relaxed text-slate-300">
              <strong className="text-slate-100">Campaign Brief:</strong>{' '}
              {campaign.key_message}
            </p>

            {rules && (rules.required_mentions.length > 0 || rules.required_hashtags.length > 0) && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {rules.required_mentions.map((m) => (
                  <span
                    key={m}
                    className="rounded bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] text-sky-300"
                  >
                    {m}
                  </span>
                ))}
                {rules.required_hashtags.map((h) => (
                  <span
                    key={h}
                    className="rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300"
                  >
                    {h}
                  </span>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {error && (
                <div className="space-y-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => void executeSubmit()}
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded bg-rose-500 px-3 py-1 text-[11px] font-semibold text-white hover:bg-rose-400"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry Upload
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Your Name</label>
                  <input
                    required
                    value={repName}
                    onChange={(e) => setRepName(e.target.value)}
                    placeholder="Full name"
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Social Handle</label>
                  <input
                    required
                    value={repHandle}
                    onChange={(e) => setRepHandle(e.target.value)}
                    placeholder="@yourhandle"
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Campus</label>
                  <select
                    value={campus}
                    onChange={(e) => setCampus(e.target.value as Campus)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-2.5 py-2.5 text-sm text-white"
                  >
                    <option value="UG Legon">UG Legon</option>
                    <option value="KNUST">KNUST</option>
                    <option value="UCC">UCC</option>
                    <option value="UPSA">UPSA</option>
                    <option value="N/A">Off-Campus</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Market</label>
                  <select
                    value={market}
                    onChange={(e) => setMarket(e.target.value as Market)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-2.5 py-2.5 text-sm text-white"
                  >
                    {campaign.markets.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Channel</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as Channel)}
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                >
                  {(Object.keys(CHANNEL_LABELS) as Channel[]).map((ch) => (
                    <option key={ch} value={ch}>
                      {CHANNEL_LABELS[ch]}
                    </option>
                  ))}
                </select>
              </div>

              {channel !== 'whatsapp_status' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Post URL {channel === 'instagram_story' || channel === 'campus_activation' ? '(optional)' : ''}
                  </label>
                  <input
                    type="url"
                    value={postUrl}
                    onChange={(e) => setPostUrl(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {channel === 'campus_activation' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Campus Check-in Code
                  </label>
                  <input
                    required
                    value={campusCode}
                    onChange={(e) => setCampusCode(e.target.value)}
                    placeholder="e.g., UG-LIVE-26"
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Caption / Post Text
                </label>
                <textarea
                  required
                  rows={3}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Paste the exact caption posted..."
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Notes (optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Turnout, views, or context..."
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Proof Screenshot (Camera or Gallery)
                </label>
                <label className="mt-1 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-[#2C3F52] bg-[#0B1117] px-4 py-4 transition hover:border-emerald-500/60">
                  <div className="flex items-center gap-3 min-w-0">
                    {hashing ? (
                      <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-400" />
                    ) : (
                      <Camera className="h-5 w-5 shrink-0 text-emerald-400" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-100">
                        {fileName || 'Tap to take photo or pick screenshot'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Auto-compressed for fast campus upload + SHA-256 check
                      </p>
                    </div>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>

                {compressionStats && (
                  <p className="mt-2 font-mono text-[11px] text-emerald-300">
                    Compressed: {formatBytes(compressionStats.original)} →{' '}
                    {formatBytes(compressionStats.compressed)}
                  </p>
                )}

                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Proof preview"
                    className="mt-2 max-h-48 w-full rounded-lg border border-[#1F2D3A] object-cover"
                  />
                )}

                {fileHash && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2">
                    <Fingerprint className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span className="truncate font-mono text-[10px] text-slate-300">
                      SHA-256: {fileHash}
                    </span>
                  </div>
                )}

                {isDuplicateHash && (
                  <div className="mt-2 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>
                      <strong>Duplicate proof detected.</strong> This exact image was already submitted. Please upload a fresh screenshot to avoid getting flagged.
                    </span>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || hashing}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying &amp; Submitting...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Submit Proof
                  </>
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
