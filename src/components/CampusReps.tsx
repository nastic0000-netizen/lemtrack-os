import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  MapPin,
  Plus,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  Campus,
  CreatorRep,
  CreatorTier,
  Deliverable,
  Market,
  Platform,
  VerificationResult,
} from '../types';
import { calcEngagementTotal, formatCompactNumber } from '../lib/format';
import { isOfficialRosterRep } from '../lib/identity';

interface CampusRepsProps {
  creators: CreatorRep[];
  deliverables: Deliverable[];
  resultsById: Record<string, VerificationResult>;
  onAddCreators: (newCreators: CreatorRep[]) => Promise<void>;
}

export const CampusReps: React.FC<CampusRepsProps> = ({
  creators,
  deliverables,
  resultsById,
  onAddCreators,
}) => {
  const [showAdd, setShowAdd] = useState(false);
  const [showCsv, setShowCsv] = useState(false);

  // Single creator form
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [tier, setTier] = useState<CreatorTier>('campus_rep');
  const [market, setMarket] = useState<Market>('GH');
  const [campus, setCampus] = useState<Campus>('UG Legon');

  // Bulk CSV text
  const [csvText, setCsvText] = useState(
    'name,handle,platform,tier,market,campus\nAkosua Mensah,@akosuavibes,tiktok,micro,GH,UG Legon\nSamuel Osei,@sam_knust,instagram,campus_rep,GH,KNUST'
  );
  const [csvFeedback, setCsvFeedback] = useState('');

  const rows = useMemo(() => {
    return creators
      .filter((c) => isOfficialRosterRep(c))
      .map((creator) => {
        const items = deliverables.filter((d) => d.creator_id === creator.id);
        const verified = items.filter((d) => resultsById[d.id]?.verdict === 'VERIFIED');
        const flagged = items.filter(
          (d) => resultsById[d.id]?.verdict === 'MISSING_OR_FLAGGED'
        );
        const reach = verified.reduce((sum, d) => sum + d.reach, 0);
        const eng = verified.reduce((sum, d) => sum + calcEngagementTotal(d), 0);
        const er = reach > 0 ? (eng / reach) * 100 : 0;
        const rate = items.length > 0 ? (verified.length / items.length) * 100 : 0;

        return {
          creator,
          total: items.length,
          verifiedCount: verified.length,
          flaggedCount: flagged.length,
          reach,
          er,
          rate,
        };
      })
      .sort((a, b) => b.reach - a.reach || b.total - a.total);
  }, [creators, deliverables, resultsById]);

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    const formattedHandle = handle.trim().startsWith('@')
      ? handle.trim()
      : `@${handle.trim()}`;
    const newCreator: CreatorRep = {
      id: `REP-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      name: name.trim(),
      handle: formattedHandle,
      platform,
      tier,
      market,
      campus,
    };
    await onAddCreators([newCreator]);
    setName('');
    setHandle('');
    setShowAdd(false);
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const hasHeader = lines[0].toLowerCase().includes('name') && lines[0].toLowerCase().includes('handle');
    const dataLines = hasHeader ? lines.slice(1) : lines;
    const validPlatforms = new Set(['instagram', 'tiktok', 'x', 'whatsapp', 'campus']);
    const validTiers = new Set(['campus_rep', 'nano', 'micro', 'macro']);
    const validMarkets = new Set(['GH', 'NG', 'LR', 'ZA']);
    const validCampuses = new Set(['UG Legon', 'KNUST', 'UCC', 'UPSA', 'N/A']);

    const imported: CreatorRep[] = [];
    for (const line of dataLines) {
      const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 2 || !cols[0] || !cols[1]) continue;
      const platRaw = (cols[2] ?? 'instagram').toLowerCase();
      const tierRaw = (cols[3] ?? 'campus_rep').toLowerCase();
      const mktRaw = (cols[4] ?? 'GH').toUpperCase();
      const campRaw = cols[5] ?? 'N/A';

      imported.push({
        id: `REP-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${imported.length}`,
        name: cols[0],
        handle: cols[1].startsWith('@') ? cols[1] : `@${cols[1]}`,
        platform: (validPlatforms.has(platRaw) ? platRaw : 'instagram') as Platform,
        tier: (validTiers.has(tierRaw) ? tierRaw : 'campus_rep') as CreatorTier,
        market: (validMarkets.has(mktRaw) ? mktRaw : 'GH') as Market,
        campus: (validCampuses.has(campRaw) ? campRaw : 'N/A') as Campus,
      });
    }

    if (imported.length === 0) {
      setCsvFeedback('No valid rows found. Format: name,handle,platform,tier,market,campus');
      return;
    }

    await onAddCreators(imported);
    setCsvFeedback(`Imported ${imported.length} creator(s) successfully.`);
    setTimeout(() => {
      setShowCsv(false);
      setCsvFeedback('');
    }, 1200);
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCsvText(reader.result);
    };
    reader.readAsText(file);
  };

  const unregisteredCount = useMemo(
    () => creators.filter((c) => !isOfficialRosterRep(c)).length,
    [creators]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Official Creator &amp; Campus Rep Roster ({rows.length})
          </h2>
          <p className="text-xs text-slate-400">
            Add reps individually or bulk-import a campus cohort via CSV.
            {unregisteredCount > 0 && (
              <span className="ml-1 text-amber-300">
                ({unregisteredCount} unregistered submitter{unregisteredCount === 1 ? '' : 's'} kept separate until linked in Verification Queue.)
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowCsv(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F2D3A] bg-[#111A22] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-500/50"
          >
            <Upload className="h-3.5 w-3.5 text-sky-400" />
            Bulk CSV Import
          </button>
          <button
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Creator
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-12 text-center">
          <Users className="mx-auto mb-3 h-8 w-8 text-slate-500" />
          <h3 className="text-base font-semibold text-slate-200">No creators in roster yet</h3>
          <p className="mt-1 text-sm text-slate-400">
            Add reps one by one or paste a CSV cohort to get started.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row, idx) => (
            <div
              key={row.creator.id}
              className="rounded-xl border border-[#1F2D3A] bg-[#111A22] p-5 transition hover:border-emerald-500/35"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">{row.creator.name}</span>
                    {idx < 3 && row.reach > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        <Award className="h-3 w-3" />#{idx + 1}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">{row.creator.handle}</p>
                </div>
                <span className="rounded-md border border-[#1F2D3A] bg-[#0B1117] px-2 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                  {row.creator.tier.replace('_', ' ')}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-500" />
                  {row.creator.campus !== 'N/A'
                    ? `${row.creator.campus} (${row.creator.market})`
                    : `${row.creator.market} Regional`}
                </span>
                <span className="font-mono text-[11px] uppercase text-slate-500">
                  {row.creator.platform}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-3">
                <div>
                  <span className="text-[10px] text-slate-500">Verified Reach</span>
                  <p className="mt-0.5 font-mono text-sm font-bold text-white">
                    {formatCompactNumber(row.reach)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500">Avg. ER%</span>
                  <p className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                    {row.er.toFixed(2)}%
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500">On-Spec</span>
                  <p className="mt-0.5 font-mono text-sm font-bold text-sky-300">
                    {row.verifiedCount}/{row.total}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {row.rate.toFixed(0)}% verified
                </span>
                {row.flaggedCount > 0 ? (
                  <span className="text-rose-400">{row.flaggedCount} flagged</span>
                ) : (
                  <span className="text-slate-500">Clean record</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Single Creator Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAddSingle}
            className="w-full max-w-md rounded-xl border border-[#1F2D3A] bg-[#111A22] p-6"
          >
            <div className="flex items-center justify-between border-b border-[#1F2D3A] pb-3">
              <h3 className="text-base font-bold text-white">Add Creator / Campus Rep</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Handle</label>
                <input
                  required
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  placeholder="@username"
                  className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Platform</label>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as Platform)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-2.5 py-2 text-sm text-white"
                  >
                    <option value="instagram">Instagram</option>
                    <option value="tiktok">TikTok</option>
                    <option value="x">X</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="campus">Campus</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Tier</label>
                  <select
                    value={tier}
                    onChange={(e) => setTier(e.target.value as CreatorTier)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-2.5 py-2 text-sm text-white"
                  >
                    <option value="campus_rep">Campus Rep</option>
                    <option value="nano">Nano</option>
                    <option value="micro">Micro</option>
                    <option value="macro">Macro</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Market</label>
                  <select
                    value={market}
                    onChange={(e) => setMarket(e.target.value as Market)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-2.5 py-2 text-sm text-white"
                  >
                    <option value="GH">GH</option>
                    <option value="NG">NG</option>
                    <option value="LR">LR</option>
                    <option value="ZA">ZA</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Campus</label>
                  <select
                    value={campus}
                    onChange={(e) => setCampus(e.target.value as Campus)}
                    className="mt-1 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-2.5 py-2 text-sm text-white"
                  >
                    <option value="UG Legon">UG Legon</option>
                    <option value="KNUST">KNUST</option>
                    <option value="UCC">UCC</option>
                    <option value="UPSA">UPSA</option>
                    <option value="N/A">N/A</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-lg border border-[#1F2D3A] px-3.5 py-2 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Save Creator
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk CSV Import Modal */}
      {showCsv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleImportCsv}
            className="w-full max-w-lg rounded-xl border border-[#1F2D3A] bg-[#111A22] p-6"
          >
            <div className="flex items-center justify-between border-b border-[#1F2D3A] pb-3">
              <h3 className="text-base font-bold text-white">Bulk CSV Import</h3>
              <button type="button" onClick={() => setShowCsv(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-400">
              Upload a `.csv` file or paste rows below. Format:{' '}
              <code className="font-mono text-sky-300">
                name,handle,platform,tier,market,campus
              </code>
            </p>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#1F2D3A] bg-[#0B1117] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50">
              <Upload className="h-3.5 w-3.5 text-sky-400" />
              Load .CSV File
              <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="hidden" />
            </label>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="mt-3 w-full rounded-lg border border-[#1F2D3A] bg-[#0B1117] p-3 font-mono text-xs text-slate-100 outline-none focus:border-emerald-500"
            />
            {csvFeedback && (
              <p className="mt-2 text-xs text-emerald-300">{csvFeedback}</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCsv(false)}
                className="rounded-lg border border-[#1F2D3A] px-3.5 py-2 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Import Roster
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
