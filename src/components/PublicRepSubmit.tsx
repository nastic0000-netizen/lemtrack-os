import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Fingerprint,
  Loader2,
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
  Verdict,
} from '../types';
import { CHANNEL_LABELS } from '../lib/format';
import { computeFileSha256, computeTextSha256 } from '../lib/verifyDeterministic';
import { runHybridVerification } from '../lib/verifyClient';
import {
  checkProofHashDuplicate,
  fetchPublicCampaignBySlug,
  loadLocalDataset,
  saveLocalDataset,
  uploadProofImageCloud,
} from '../lib/dataService';
import { createThumbnailDataUrl, fileToBase64 } from '../lib/imageUtils';
import { IS_LIVE_CLOUD, supabase } from '../lib/supabase';

interface PublicRepSubmitProps {
  campaignSlug: string;
}

function channelToPlatform(ch: Channel): Platform {
  if (ch === 'tiktok') return 'tiktok';
  if (ch === 'x') return 'x';
  if (ch === 'whatsapp_status') return 'whatsapp';
  if (ch === 'campus_activation') return 'campus';
  return 'instagram';
}

export const PublicRepSubmit: React.FC<PublicRepSubmitProps> = ({ campaignSlug }) => {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [loading, setLoading] = useState(true);

  const [repName, setRepName] = useState('');
  const [repHandle, setRepHandle] = useState('');
  const [campus, setCampus] = useState<Campus>('UG Legon');
  const [market, setMarket] = useState<Market>('GH');
  const [channel, setChannel] = useState<Channel>('instagram_reel');
  const [postUrl, setPostUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [notes, setNotes] = useState('');
  const [campusCode, setCampusCode] = useState('');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileHash, setFileHash] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | undefined>(undefined);
  const [isDuplicateHash, setIsDuplicateHash] = useState(false);
  const [hashing, setHashing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [receipt, setReceipt] = useState<{
    id: string;
    verdict: Verdict;
    campaignName: string;
  } | null>(null);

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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setFileName(file.name);
    setHashing(true);
    setIsDuplicateHash(false);
    try {
      const sha = await computeFileSha256(file);
      setFileHash(sha);
      const [thumb, dup] = await Promise.all([
        createThumbnailDataUrl(file),
        checkProofHashDuplicate(sha),
      ]);
      setPreviewUrl(thumb);
      setIsDuplicateHash(dup);
    } finally {
      setHashing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
        'Submitted via Public Rep Portal'
      );

      // Force duplicate flag if cloud RPC detected duplicate hash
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
        });
        if (rpcErr) throw rpcErr;
      } else {
        const dataset = loadLocalDataset();
        let creator = dataset.creators.find(
          (c) => c.handle.toLowerCase() === handleFormatted.toLowerCase()
        );
        if (!creator) {
          creator = {
            id: `REP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            name: repName.trim(),
            handle: handleFormatted,
            platform: channelToPlatform(channel),
            tier: 'campus_rep',
            market,
            campus,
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

      setReceipt({
        id: deliverableId,
        verdict: finalVerdict,
        campaignName: campaign.name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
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
    <div className="min-h-screen bg-[#0B1117] px-4 py-8 text-slate-100">
      <div className="mx-auto max-w-lg space-y-5">
        {/* Clean Brand Header (No sidebar, no internal KPIs) */}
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

        {receipt ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-[#111A22] p-7 text-center shadow-xl">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
            <h1 className="mt-3 text-xl font-bold text-white">Submission Received</h1>
            <p className="mt-1 text-xs text-slate-400">{receipt.campaignName}</p>

            <div className="mt-5 rounded-xl border border-[#1F2D3A] bg-[#0B1117] p-4">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">
                Receipt ID
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-300">
                {receipt.id}
              </p>
              <p className="mt-2 text-xs text-slate-300">
                Initial Status:{' '}
                <span
                  className={`font-semibold ${
                    receipt.verdict === 'VERIFIED'
                      ? 'text-emerald-400'
                      : receipt.verdict === 'NEEDS_REVIEW'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {receipt.verdict.replace(/_/g, ' ')}
                </span>
              </p>
            </div>

            <p className="mt-4 text-xs text-slate-400">
              Screenshot this receipt ID as proof of submission. Your coordinator will notify you if any update is needed.
            </p>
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
                setIsDuplicateHash(false);
              }}
              className="mt-5 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] py-2.5 text-xs font-semibold text-white hover:border-emerald-500/50"
            >
              Submit Another Deliverable
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#1F2D3A] bg-[#111A22] p-5 sm:p-6">
            <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
              {campaign.client} · Proof Upload
            </p>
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
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {error}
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
                        Instant SHA-256 anti-duplicate check runs locally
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

                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Proof preview"
                    className="mt-3 max-h-48 w-full rounded-lg border border-[#1F2D3A] object-cover"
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
                      <strong>Duplicate proof detected.</strong> This exact image was already submitted. Please upload a fresh, unique screenshot to avoid getting flagged.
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
                    Verifying & Submitting...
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
