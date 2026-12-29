import React, { useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
  Loader2,
  Send,
  Smartphone,
  Upload,
} from 'lucide-react';
import type { Campaign, Channel, CreatorRep, Deliverable, Verdict } from '../types';
import { CHANNEL_LABELS } from '../lib/format';
import { computeFileSha256, computeTextSha256 } from '../lib/verifyDeterministic';

interface RepSubmitProps {
  campaigns: Campaign[];
  creators: CreatorRep[];
  onSubmitDeliverable: (
    deliverable: Deliverable,
    proofImageBase64?: string
  ) => Promise<Verdict>;
  onJumpToDeliverable: (id: string) => void;
}

export const RepSubmit: React.FC<RepSubmitProps> = ({
  campaigns,
  creators,
  onSubmitDeliverable,
  onJumpToDeliverable,
}) => {
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? '');
  const [creatorId, setCreatorId] = useState(creators[0]?.id ?? '');
  const [channel, setChannel] = useState<Channel>('instagram_reel');
  const [postUrl, setPostUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [notes, setNotes] = useState('');
  const [campusCode, setCampusCode] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileHash, setFileHash] = useState('');
  const [proofBase64, setProofBase64] = useState<string | undefined>(undefined);
  const [hashing, setHashing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    id: string;
    verdict: Verdict;
  } | null>(null);

  const selectedCampaign = campaigns.find((c) => c.id === campaignId);
  const activeRules = selectedCampaign?.channel_rules[channel];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setHashing(true);
    setFileName(file.name);
    try {
      const sha = await computeFileSha256(file);
      setFileHash(sha);

      // Prepare base64 only if image and reasonably small (< 1.5MB) for optional vision OCR
      if (file.type.startsWith('image/') && file.size < 1_500_000) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') setProofBase64(reader.result);
        };
        reader.readAsDataURL(file);
      } else {
        setProofBase64(undefined);
      }
    } finally {
      setHashing(false);
    }
  };

  const handleFillSample = () => {
    if (!selectedCampaign) return;
    const mentions = activeRules?.required_mentions.join(' ') ?? '';
    const tags = activeRules?.required_hashtags.join(' ') ?? '';
    setPostUrl(`https://instagram.com/reel/sample-${Date.now().toString().slice(-4)}`);
    setCaption(
      `Huge energy on campus today! ${selectedCampaign.key_message.slice(0, 72)} Tap link in bio to join us! ${mentions} ${tags}`.trim()
    );
    setNotes('Uploaded from campus quad during lunch activation window.');
    if (channel === 'campus_activation') setCampusCode('UG-LIVE-26');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campaignId || !creatorId) return;
    setSubmitting(true);
    try {
      const finalHash =
        fileHash || (caption.trim() ? await computeTextSha256(`${creatorId}-${caption}-${Date.now()}`) : '');
      const id = `DLV-${Math.floor(300 + Math.random() * 699)}`;
      const nowIso = new Date().toISOString();
      const dueIso = new Date(Date.now() + 24 * 3600000).toISOString();

      const newDeliverable: Deliverable = {
        id,
        campaign_id: campaignId,
        creator_id: creatorId,
        channel,
        post_url: postUrl.trim(),
        caption: caption.trim(),
        transcript_or_notes: notes.trim(),
        proof_file_hash: finalHash,
        proof_file_name: fileName || undefined,
        campus_code: channel === 'campus_activation' ? campusCode.trim() : undefined,
        check_in_at: channel === 'campus_activation' ? nowIso : undefined,
        due_at: dueIso,
        submitted_at: nowIso,
        reach: Math.floor(8500 + Math.random() * 42000),
        impressions: Math.floor(14000 + Math.random() * 58000),
        likes: Math.floor(620 + Math.random() * 3400),
        comments: Math.floor(35 + Math.random() * 240),
        shares: Math.floor(55 + Math.random() * 420),
      };

      const verdict = await onSubmitDeliverable(newDeliverable, proofBase64);
      setLastResult({ id, verdict });
      setPostUrl('');
      setCaption('');
      setNotes('');
      setFileName('');
      setFileHash('');
      setProofBase64(undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1F2D3A] pb-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-emerald-500/15 p-2 text-emerald-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Campus Rep Proof Submission (Simulator)
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Mobile-first form replacing WhatsApp screenshot chaos. Files are hashed locally via browser Web Crypto <code className="font-mono text-sky-300">SHA-256</code> to block reused screenshots.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleFillSample}
            className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-1.5 text-[11px] font-semibold text-sky-300 transition hover:border-sky-500/50"
          >
            Fill Passing Sample
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">Campaign</label>
              <select
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
              >
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Creator / Campus Rep</label>
              <select
                value={creatorId}
                onChange={(e) => setCreatorId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
              >
                {creators.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.campus !== 'N/A' ? r.campus : r.market})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">Channel</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as Channel)}
                className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
              >
                {(Object.keys(CHANNEL_LABELS) as Channel[]).map((ch) => (
                  <option key={ch} value={ch}>
                    {CHANNEL_LABELS[ch]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Post URL {channel === 'whatsapp_status' || channel === 'instagram_story' ? '(optional)' : ''}
              </label>
              <input
                type="url"
                value={postUrl}
                onChange={(e) => setPostUrl(e.target.value)}
                placeholder="https://instagram.com/reel/..."
                className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {activeRules && (
            <div className="rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-3 text-xs text-slate-400">
              <span className="font-semibold text-slate-200">Live rules for {CHANNEL_LABELS[channel]}:</span>{' '}
              {activeRules.required_mentions.length > 0 && (
                <span>Mentions: <code className="text-sky-300">{activeRules.required_mentions.join(', ')}</code> · </span>
              )}
              {activeRules.required_hashtags.length > 0 && (
                <span>Hashtags: <code className="text-sky-300">{activeRules.required_hashtags.join(', ')}</code> · </span>
              )}
              <span>
                {activeRules.requires_screenshot
                  ? 'Screenshot proof required'
                  : 'Caption/link verification'}
              </span>
              {channel === 'tiktok' && (
                <span className="text-emerald-300"> · Clickable UTM waived on TikTok</span>
              )}
            </div>
          )}

          {channel === 'campus_activation' && (
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Campus Verification Code
              </label>
              <input
                type="text"
                value={campusCode}
                onChange={(e) => setCampusCode(e.target.value)}
                placeholder="e.g., UG-TR-01"
                className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Post Caption / Story Text
            </label>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={3}
              required
              placeholder="Paste the exact caption posted..."
              className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Field Notes / Spoken Script (Optional)
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Short context or activation turnout notes..."
              className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500"
            />
          </div>

          {/* Proof Upload + Real SHA-256 Hash */}
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Proof Screenshot / Media (Real Client-Side SHA-256)
            </label>
            <label className="mt-1 flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-[#2C3F52] bg-[#0B1117] px-4 py-3 transition hover:border-emerald-500/60">
              <div className="flex items-center gap-3 min-w-0">
                {hashing ? (
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-400" />
                ) : (
                  <Upload className="h-5 w-5 shrink-0 text-slate-400" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-200">
                    {fileName || 'Select screenshot or photo to compute SHA-256 hash'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Uploading the exact same image twice will auto-flag as DUPLICATE.
                  </p>
                </div>
              </div>
              <input
                type="file"
                accept="image/*,.pdf"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {fileHash && (
              <div className="mt-2 flex items-center gap-2 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2">
                <Fingerprint className="h-4 w-4 shrink-0 text-emerald-400" />
                <span className="truncate font-mono text-[11px] text-emerald-300">
                  SHA-256: {fileHash}
                </span>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || hashing}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Running Hybrid Verification...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Submit to Verification Queue
              </>
            )}
          </button>
        </form>
      </div>

      {lastResult && (
        <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-400" />
            <div>
              <p className="text-sm font-semibold text-emerald-200">
                Submitted {lastResult.id} → Verdict: {lastResult.verdict}
              </p>
              <p className="text-xs text-emerald-200/80">
                Added live to Verification Queue, localStorage, and Audit Log.
              </p>
            </div>
          </div>
          <button
            onClick={() => onJumpToDeliverable(lastResult.id)}
            className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Inspect Now →
          </button>
        </div>
      )}
    </div>
  );
};
