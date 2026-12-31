import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  QrCode,
  Trash2,
  X,
} from 'lucide-react';
import type { Campaign, CreatorRep, Deliverable, Market, SubBrand } from '../types';
import { buildDefaultChannelRules } from '../data/seed';
import { formatShortDate } from '../lib/format';
import { generateShareToken, slugify } from '../lib/imageUtils';
import { isOfficialRosterRep } from '../lib/identity';
import { CampusCoveragePanel } from './CampusCoveragePanel';

interface CampaignsManagerProps {
  campaigns: Campaign[];
  creators: CreatorRep[];
  deliverables: Deliverable[];
  onSaveCampaign: (campaign: Campaign) => Promise<void>;
  onDeleteCampaign: (campaignId: string) => Promise<void>;
  onNavigatePath: (path: string) => void;
}

const ALL_MARKETS: Market[] = ['GH', 'NG', 'LR', 'ZA'];

export const CampaignsManager: React.FC<CampaignsManagerProps> = ({
  campaigns,
  creators,
  deliverables,
  onSaveCampaign,
  onDeleteCampaign,
  onNavigatePath,
}) => {
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [qrCampaign, setQrCampaign] = useState<Campaign | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Form state
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [client, setClient] = useState('');
  const [subBrand, setSubBrand] = useState<SubBrand>('Influencer Africa');
  const [markets, setMarkets] = useState<Market[]>(['GH']);
  const [keyMessage, setKeyMessage] = useState('');
  const [mentionsText, setMentionsText] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [assignedIds, setAssignedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const officialRoster = creators.filter((c) => isOfficialRosterRep(c));

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2200);
  };

  useEffect(() => {
    if (!qrCampaign) {
      setQrDataUrl('');
      return;
    }
    const url = `${window.location.origin}/submit/${qrCampaign.slug}`;
    QRCode.toDataURL(url, {
      width: 320,
      margin: 2,
      color: { dark: '#0B1117', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((dataUrl) => setQrDataUrl(dataUrl))
      .catch(() => setQrDataUrl(''));
  }, [qrCampaign]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setSlug('');
    setClient('');
    setSubBrand('Influencer Africa');
    setMarkets(['GH']);
    setKeyMessage('');
    setMentionsText('');
    setHashtagsText('');
    setAssignedIds([]);
    setEndsAt(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
    setIsCreating(true);
  };

  const openEdit = (c: Campaign) => {
    setEditing(c);
    setName(c.name);
    setSlug(c.slug);
    setClient(c.client);
    setSubBrand(c.sub_brand);
    setMarkets(c.markets);
    setKeyMessage(c.key_message);
    setMentionsText(c.channel_rules.instagram_reel.required_mentions.join(', '));
    setHashtagsText(c.channel_rules.instagram_reel.required_hashtags.join(', '));
    setAssignedIds(c.assigned_creator_ids ?? []);
    setEndsAt(c.ends_at.slice(0, 10));
    setIsCreating(true);
  };

  const toggleAssignedRep = (id: string) => {
    setAssignedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleMarket = (m: Market) => {
    setMarkets((prev) =>
      prev.includes(m)
        ? prev.length > 1
          ? prev.filter((x) => x !== m)
          : prev
        : [...prev, m]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const mentions = mentionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => (s.startsWith('@') ? s : `@${s}`));
      const hashtags = hashtagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => (s.startsWith('#') ? s : `#${s}`));

      const finalSlug = slugify(slug || name) || `campaign-${Date.now().toString().slice(-4)}`;
      const campaign: Campaign = {
        id: editing?.id ?? `CMP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        slug: finalSlug,
        share_token: editing?.share_token ?? generateShareToken(),
        name: name.trim(),
        client: client.trim(),
        sub_brand: subBrand,
        markets,
        key_message: keyMessage.trim(),
        starts_at: editing?.starts_at ?? new Date().toISOString(),
        ends_at: endsAt
          ? new Date(`${endsAt}T23:59:00Z`).toISOString()
          : new Date(Date.now() + 14 * 86400000).toISOString(),
        assigned_creator_ids: assignedIds,
        channel_rules: buildDefaultChannelRules(mentions, hashtags),
      };

      await onSaveCampaign(campaign);
      setIsCreating(false);
      showToast(editing ? 'Campaign Updated' : 'Campaign Created');
    } finally {
      setSaving(false);
    }
  };

  const copyText = async (text: string, key: string, toastLabel: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(toastLabel);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      showToast('Copy blocked by browser');
    }
  };

  const copyWhatsAppBrief = async (c: Campaign) => {
    const igRules = c.channel_rules.instagram_reel;
    const url = `${window.location.origin}/submit/${c.slug}`;
    const mentions = igRules.required_mentions.join(' ') || 'None';
    const hashtags = igRules.required_hashtags.join(' ') || 'None';
    const brief = [
      `*${c.name}* (${c.client})`,
      ``,
      `*Key Message:* ${c.key_message}`,
      `*Required @mentions:* ${mentions}`,
      `*Required #hashtags:* ${hashtags}`,
      `*Deadline:* ${formatShortDate(c.ends_at)}`,
      ``,
      `*Submit your proof screenshot here:*`,
      url,
      ``,
      `Keep your Receipt ID after submitting.`,
    ].join('\n');
    await copyText(brief, `${c.id}-wa`, 'Copied WhatsApp Brief');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Active Campaigns &amp; Public Links</h2>
          <p className="text-xs text-slate-400">
            Create campaigns, generate QR codes, copy WhatsApp briefs, and share read-only sponsor links.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
        >
          <Plus className="h-3.5 w-3.5" />
          New Campaign
        </button>
      </div>

      {campaigns.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#1F2D3A] bg-[#111A22] p-12 text-center">
          <Megaphone className="mx-auto mb-3 h-8 w-8 text-slate-500" />
          <h3 className="text-base font-semibold text-slate-200">No campaigns yet</h3>
          <p className="mt-1 text-xs text-slate-400">
            Create your first campaign to generate a public Rep Submission link, QR code, and Sponsor portal.
          </p>
          <button
            onClick={openCreate}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" /> Create First Campaign
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {campaigns.map((c) => {
            const submitPath = `/submit/${c.slug}`;
            const sharePath = `/share/${c.share_token}`;
            const igRules = c.channel_rules.instagram_reel;

            return (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-xl border border-[#1F2D3A] bg-[#111A22] p-4 sm:p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-sky-400">
                          {c.id}
                        </span>
                        <span className="rounded border border-[#1F2D3A] bg-[#0B1117] px-2 py-0.5 text-[10px] font-medium text-slate-300 whitespace-nowrap">
                          {c.sub_brand}
                        </span>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          {c.markets.join(' · ')}
                        </span>
                      </div>
                      <h3 className="mt-1.5 truncate text-base font-bold text-white">{c.name}</h3>
                      <p className="text-xs text-slate-400">
                        {c.client} · Due {formatShortDate(c.ends_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() => openEdit(c)}
                        className="rounded-lg border border-[#1F2D3A] p-1.5 text-slate-400 hover:text-white"
                        title="Edit campaign"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          if (window.confirm(`Delete campaign "${c.name}" and its deliverables?`)) {
                            void onDeleteCampaign(c.id);
                          }
                        }}
                        className="rounded-lg border border-[#1F2D3A] p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
                        title="Delete campaign"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-300">
                    {c.key_message}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {igRules.required_mentions.map((m) => (
                      <span
                        key={m}
                        className="rounded bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-300 whitespace-nowrap"
                      >
                        {m}
                      </span>
                    ))}
                    {igRules.required_hashtags.map((h) => (
                      <span
                        key={h}
                        className="rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300 whitespace-nowrap"
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Campus Submission Coverage & Missing Handles */}
                <div className="mt-4 border-t border-[#1F2D3A] pt-3.5">
                  <CampusCoveragePanel
                    campaign={c}
                    creators={creators}
                    deliverables={deliverables}
                    onCopied={(msg) => showToast(msg)}
                  />
                </div>

                {/* Public Portal Links + Quick Distribution Actions */}
                <div className="mt-4 space-y-2 border-t border-[#1F2D3A] pt-3.5">
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setQrCampaign(c)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-white whitespace-nowrap"
                    >
                      <QrCode className="h-3.5 w-3.5 text-emerald-400" />
                      Show QR Code
                    </button>
                    <button
                      onClick={() => void copyWhatsAppBrief(c)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-sky-500/50 hover:text-white whitespace-nowrap"
                    >
                      {copiedKey === `${c.id}-wa` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <MessageSquare className="h-3.5 w-3.5 text-sky-400" />
                      )}
                      Copy WhatsApp Brief
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Public Rep Submit Link
                      </p>
                      <p className="truncate font-mono text-xs text-emerald-300">{submitPath}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() =>
                          void copyText(
                            `${window.location.origin}${submitPath}`,
                            `${c.id}-submit`,
                            'Copied Rep Link'
                          )
                        }
                        className="rounded border border-[#1F2D3A] p-1.5 text-slate-300 hover:text-white"
                        title="Copy Rep Link"
                      >
                        {copiedKey === `${c.id}-submit` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        onClick={() => onNavigatePath(submitPath)}
                        className="rounded border border-[#1F2D3A] p-1.5 text-sky-400 hover:text-sky-300"
                        title="Open Rep Portal"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Read-Only Sponsor Share Link
                      </p>
                      <p className="truncate font-mono text-xs text-sky-300">{sharePath}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() =>
                          void copyText(
                            `${window.location.origin}${sharePath}`,
                            `${c.id}-share`,
                            'Copied Sponsor Link'
                          )
                        }
                        className="rounded border border-[#1F2D3A] p-1.5 text-slate-300 hover:text-white"
                        title="Copy Sponsor Link"
                      >
                        {copiedKey === `${c.id}-share` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        onClick={() => onNavigatePath(sharePath)}
                        className="rounded border border-[#1F2D3A] p-1.5 text-sky-400 hover:text-sky-300"
                        title="Open Client Portal"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* QR Code Modal */}
      {qrCampaign && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setQrCampaign(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#1F2D3A] bg-[#111A22] p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#1F2D3A] pb-3">
              <h3 className="truncate text-sm font-bold text-white">Rep Submission QR Code</h3>
              <button
                onClick={() => setQrCampaign(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs font-semibold text-emerald-300">{qrCampaign.name}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Scan on any phone camera to open the proof upload form
            </p>
            <div className="mx-auto mt-4 flex h-64 w-64 items-center justify-center rounded-xl bg-white p-3">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for ${qrCampaign.slug}`}
                  className="h-full w-full"
                />
              ) : (
                <span className="text-xs text-slate-500">Generating QR…</span>
              )}
            </div>
            <p className="mt-3 break-all font-mono text-[10px] text-slate-400">
              {`${window.location.origin}/submit/${qrCampaign.slug}`}
            </p>
            <div className="mt-4 flex gap-2">
              {qrDataUrl && (
                <a
                  href={qrDataUrl}
                  download={`lemtrack-qr-${qrCampaign.slug}.png`}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PNG
                </a>
              )}
              <button
                onClick={() => void copyWhatsAppBrief(qrCampaign)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-500/50"
              >
                <MessageSquare className="h-3.5 w-3.5 text-sky-400" />
                Copy Brief
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {isCreating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSave}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#1F2D3A] bg-[#111A22] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#1F2D3A] pb-3">
              <h3 className="text-base font-bold text-white">
                {editing ? 'Edit Campaign' : 'Create New Campaign'}
              </h3>
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300">Campaign Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!editing) setSlug(slugify(e.target.value));
                  }}
                  placeholder="e.g., Freshers Week Activation 2027"
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Public Slug</label>
                  <input
                    required
                    value={slug}
                    onChange={(e) => setSlug(slugify(e.target.value))}
                    placeholder="freshers-week-2027"
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 font-mono text-xs text-emerald-300 outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Client / Sponsor</label>
                  <input
                    required
                    value={client}
                    onChange={(e) => setClient(e.target.value)}
                    placeholder="e.g., MTN Ghana"
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Sub-brand</label>
                  <select
                    value={subBrand}
                    onChange={(e) => setSubBrand(e.target.value as SubBrand)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                  >
                    <option value="Influencer Africa">Influencer Africa</option>
                    <option value="Kuulpeeps">Kuulpeeps</option>
                    <option value="PRJKTS">PRJKTS</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Deadline Date</label>
                  <input
                    type="date"
                    required
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Markets</label>
                <div className="mt-1.5 flex gap-2">
                  {ALL_MARKETS.map((m) => {
                    const active = markets.includes(m);
                    return (
                      <button
                        type="button"
                        key={m}
                        onClick={() => toggleMarket(m)}
                        className={`rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                          active
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-[#1F2D3A] bg-[#0B1117] text-slate-400'
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Key Brief Message (Used by AI Compliance Check)
                </label>
                <textarea
                  required
                  rows={2}
                  value={keyMessage}
                  onChange={(e) => setKeyMessage(e.target.value)}
                  placeholder="Describe the core message reps must communicate..."
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Required @mentions (comma-separated)
                  </label>
                  <input
                    value={mentionsText}
                    onChange={(e) => setMentionsText(e.target.value)}
                    placeholder="@brand, @agency"
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Required #hashtags (comma-separated)
                  </label>
                  <input
                    value={hashtagsText}
                    onChange={(e) => setHashtagsText(e.target.value)}
                    placeholder="#Campaign2027, #Campus"
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-300">
                    Assigned Roster Reps (optional — {assignedIds.length} selected)
                  </label>
                  {assignedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAssignedIds([])}
                      className="text-[10px] text-slate-400 hover:text-white"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] text-slate-500">
                  Leave empty to measure coverage against all roster reps in the selected markets.
                </p>
                <div className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-2 space-y-1">
                  {officialRoster.length === 0 ? (
                    <p className="text-[11px] text-slate-500 p-1">No official roster reps yet.</p>
                  ) : (
                    officialRoster.map((rep) => (
                      <label
                        key={rep.id}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-[#111A22]"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={assignedIds.includes(rep.id)}
                            onChange={() => toggleAssignedRep(rep.id)}
                            className="h-3.5 w-3.5 accent-emerald-500"
                          />
                          <span className="truncate text-slate-200">{rep.name}</span>
                          <span className="truncate font-mono text-[10px] text-slate-400">
                            {rep.handle}
                          </span>
                        </span>
                        <span className="shrink-0 text-[10px] text-slate-500">
                          {rep.campus !== 'N/A' ? rep.campus : rep.market}
                        </span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="rounded-lg border border-[#1F2D3A] px-3.5 py-2 text-xs font-semibold text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Campaign'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Copy Confirmation Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-[70] flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-[#111A22] px-4 py-2.5 text-xs font-semibold text-emerald-300 shadow-2xl">
          <Check className="h-4 w-4 text-emerald-400" />
          {toast}
        </div>
      )}
    </div>
  );
};
