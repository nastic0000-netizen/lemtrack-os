import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Megaphone,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Campaign, Market, SubBrand } from '../types';
import { buildDefaultChannelRules } from '../data/seed';
import { formatShortDate } from '../lib/format';
import { generateShareToken, slugify } from '../lib/imageUtils';

interface CampaignsManagerProps {
  campaigns: Campaign[];
  onSaveCampaign: (campaign: Campaign) => Promise<void>;
  onDeleteCampaign: (campaignId: string) => Promise<void>;
  onNavigatePath: (path: string) => void;
}

const ALL_MARKETS: Market[] = ['GH', 'NG', 'LR', 'ZA'];

export const CampaignsManager: React.FC<CampaignsManagerProps> = ({
  campaigns,
  onSaveCampaign,
  onDeleteCampaign,
  onNavigatePath,
}) => {
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
  const [saving, setSaving] = useState(false);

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
    setEndsAt(c.ends_at.slice(0, 10));
    setIsCreating(true);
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
        ends_at: endsAt ? new Date(`${endsAt}T23:59:00Z`).toISOString() : new Date(Date.now() + 14 * 86400000).toISOString(),
        channel_rules: buildDefaultChannelRules(mentions, hashtags),
      };

      await onSaveCampaign(campaign);
      setIsCreating(false);
    } finally {
      setSaving(false);
    }
  };

  const copyLink = async (path: string, key: string) => {
    const fullUrl = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Active Campaigns & Public Links</h2>
          <p className="text-xs text-slate-400">
            Create campaigns, manage mandatory tags, and share dedicated Rep Submit or Sponsor links.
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
            Create your first campaign to generate a public Rep Submission link and Client Share portal.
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
                className="flex flex-col justify-between rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-sky-400">
                          {c.id}
                        </span>
                        <span className="rounded bg-[#0B1117] border border-[#1F2D3A] px-2 py-0.5 text-[10px] font-medium text-slate-300">
                          {c.sub_brand}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {c.markets.join(' · ')}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-base font-bold text-white">{c.name}</h3>
                      <p className="text-xs text-slate-400">
                        {c.client} · Due {formatShortDate(c.ends_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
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

                  <p className="mt-3 text-xs leading-relaxed text-slate-300">
                    {c.key_message}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {igRules.required_mentions.map((m) => (
                      <span
                        key={m}
                        className="rounded bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-300"
                      >
                        {m}
                      </span>
                    ))}
                    {igRules.required_hashtags.map((h) => (
                      <span
                        key={h}
                        className="rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300"
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Public Portal Links */}
                <div className="mt-4 space-y-2 border-t border-[#1F2D3A] pt-4">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Public Rep Submit Link
                      </p>
                      <p className="truncate font-mono text-xs text-emerald-300">
                        {submitPath}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() => void copyLink(submitPath, `${c.id}-submit`)}
                        className="rounded border border-[#1F2D3A] p-1.5 text-slate-300 hover:text-white"
                        title="Copy link"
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
                      <p className="truncate font-mono text-xs text-sky-300">
                        {sharePath}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() => void copyLink(sharePath, `${c.id}-share`)}
                        className="rounded border border-[#1F2D3A] p-1.5 text-slate-300 hover:text-white"
                        title="Copy link"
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
    </div>
  );
};
