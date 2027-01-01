import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Cloud,
  Eraser,
  Eye,
  FileText,
  Filter,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  Megaphone,
  Menu,
  RotateCcw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AuditLogEntry,
  Campaign,
  CreatorRep,
  Deliverable,
  FilterState,
  RouteKey,
  Verdict,
  VerificationResult,
} from './types';
import { IS_LIVE_CLOUD, supabase } from './lib/supabase';
import {
  clearLocalSandbox,
  deleteCampaignCloud,
  fetchAgencyDataset,
  linkDeliverableToRepCloud,
  loadLocalDataset,
  persistVerificationResultCloud,
  resetLocalDemo,
  saveLocalDataset,
  updateDeliverableMetricsCloud,
  upsertCampaignCloud,
  upsertCreatorsCloud,
} from './lib/dataService';
import { runHybridVerification } from './lib/verifyClient';
import { buildFillZeroMetricsPatch, parseMetricsFromText } from './lib/verifyDeterministic';
import { LoginGate } from './components/LoginGate';
import { PublicRepSubmit } from './components/PublicRepSubmit';
import { PublicSharePortal } from './components/PublicSharePortal';
import { CampaignsManager } from './components/CampaignsManager';
import { Overview } from './components/Overview';
import { VerificationQueue } from './components/VerificationQueue';
import { ReviewDrawer } from './components/ReviewDrawer';
import { CampusReps } from './components/CampusReps';
import { ClientShareView } from './components/ClientShareView';
import { AuditLogs } from './components/AuditLogs';
import { ExecutiveReport } from './components/ExecutiveReport';

const NAV_ITEMS: { key: RouteKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { key: 'queue', label: 'Verification Queue', icon: CheckSquare },
  { key: 'reps', label: 'Campus Reps', icon: Users },
  { key: 'client', label: 'Client Share View', icon: Eye },
  { key: 'audit', label: 'Audit Logs', icon: History },
  { key: 'report', label: 'Executive Report', icon: FileText },
];

type ParsedLocation =
  | { surface: 'submit'; slug: string }
  | { surface: 'share'; token: string }
  | { surface: 'app' };

function parsePathname(pathname: string): ParsedLocation {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const submitMatch = clean.match(/^\/submit\/([^/]+)$/i);
  if (submitMatch) {
    return { surface: 'submit', slug: decodeURIComponent(submitMatch[1]) };
  }
  const shareMatch = clean.match(/^\/share\/([^/]+)$/i);
  if (shareMatch) {
    return { surface: 'share', token: decodeURIComponent(shareMatch[1]) };
  }
  return { surface: 'app' };
}

export function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigatePath = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
      window.scrollTo(0, 0);
    }
  }, []);

  const loc = useMemo(() => parsePathname(pathname), [pathname]);

  // Surface 2: Public Rep Submission Portal (NO auth required, NO agency shell)
  if (loc.surface === 'submit') {
    return <PublicRepSubmit campaignSlug={loc.slug} />;
  }

  // Surface 3: Public Read-Only Sponsor Portal (NO auth required, NO agency shell)
  if (loc.surface === 'share') {
    return <PublicSharePortal shareToken={loc.token} />;
  }

  // Surface 1: Agency Console
  return <AgencyConsole onNavigatePath={navigatePath} />;
}

interface AgencyConsoleProps {
  onNavigatePath: (path: string) => void;
}

function AgencyConsole({ onNavigatePath }: AgencyConsoleProps) {
  const [authReady, setAuthReady] = useState(!IS_LIVE_CLOUD);
  const [signedIn, setSignedIn] = useState(!IS_LIVE_CLOUD);

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [creators, setCreators] = useState<CreatorRep[]>([]);
  const [deliverables, setDeliverables] = useState<Deliverable[]>([]);
  const [resultsById, setResultsById] = useState<Record<string, VerificationResult>>({});
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState('');

  const [route, setRoute] = useState<RouteKey>('overview');
  const [queueInitialFilter, setQueueInitialFilter] = useState<Verdict | 'ALL'>('ALL');
  const [selectedDeliverableId, setSelectedDeliverableId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [filters, setFilters] = useState<FilterState>({
    campaignId: 'ALL',
    market: 'ALL',
    subBrand: 'ALL',
    campus: 'ALL',
  });

  // Supabase Auth listener (only when in Live Cloud mode)
  useEffect(() => {
    if (!IS_LIVE_CLOUD || !supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSignedIn(Boolean(data.session));
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session));
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Load dataset
  const loadData = useCallback(async () => {
    setDataLoading(true);
    setDataError('');
    try {
      const ds = await fetchAgencyDataset();
      setCampaigns(ds.campaigns);
      setCreators(ds.creators);
      setDeliverables(ds.deliverables);
      setResultsById(ds.resultsById);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to load data.');
      if (!IS_LIVE_CLOUD) {
        const local = loadLocalDataset();
        setCampaigns(local.campaigns);
        setCreators(local.creators);
        setDeliverables(local.deliverables);
        setResultsById(local.resultsById);
      }
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && signedIn) {
      void loadData();
    }
  }, [authReady, signedIn, loadData]);

  // Persist local sandbox mutations automatically
  useEffect(() => {
    if (IS_LIVE_CLOUD || dataLoading) return;
    saveLocalDataset({ campaigns, creators, deliverables, resultsById });
  }, [campaigns, creators, deliverables, resultsById, dataLoading]);

  const campaignsById = useMemo(
    () => Object.fromEntries(campaigns.map((c) => [c.id, c])),
    [campaigns]
  );
  const creatorsById = useMemo(
    () => Object.fromEntries(creators.map((c) => [c.id, c])),
    [creators]
  );

  const filteredDeliverables = useMemo(() => {
    return deliverables.filter((d) => {
      const camp = campaignsById[d.campaign_id];
      const creator = creatorsById[d.creator_id];
      if (!camp || !creator) return false;
      if (filters.campaignId !== 'ALL' && d.campaign_id !== filters.campaignId) return false;
      if (filters.market !== 'ALL' && creator.market !== filters.market) return false;
      if (filters.subBrand !== 'ALL' && camp.sub_brand !== filters.subBrand) return false;
      if (filters.campus !== 'ALL' && creator.campus !== filters.campus) return false;
      return true;
    });
  }, [deliverables, campaignsById, creatorsById, filters]);

  const filteredCampaigns = useMemo(() => {
    const activeIds = new Set(filteredDeliverables.map((d) => d.campaign_id));
    if (filters.campaignId !== 'ALL') {
      return campaigns.filter((c) => c.id === filters.campaignId);
    }
    if (activeIds.size > 0) {
      return campaigns.filter((c) => activeIds.has(c.id));
    }
    return campaigns;
  }, [campaigns, filteredDeliverables, filters.campaignId]);

  const handleSaveCampaign = async (campaign: Campaign) => {
    await upsertCampaignCloud(campaign);
    setCampaigns((prev) => {
      const exists = prev.some((c) => c.id === campaign.id);
      return exists ? prev.map((c) => (c.id === campaign.id ? campaign : c)) : [campaign, ...prev];
    });
  };

  const handleDeleteCampaign = async (campaignId: string) => {
    await deleteCampaignCloud(campaignId);
    setCampaigns((prev) => prev.filter((c) => c.id !== campaignId));
    setDeliverables((prev) => prev.filter((d) => d.campaign_id !== campaignId));
  };

  const handleAddCreators = async (newCreators: CreatorRep[]) => {
    await upsertCreatorsCloud(newCreators);
    setCreators((prev) => [...newCreators, ...prev]);
  };

  const handleResetDemo = () => {
    const fresh = resetLocalDemo();
    setCampaigns(fresh.campaigns);
    setCreators(fresh.creators);
    setDeliverables(fresh.deliverables);
    setResultsById(fresh.resultsById);
    setSelectedDeliverableId(null);
    setFilters({ campaignId: 'ALL', market: 'ALL', subBrand: 'ALL', campus: 'ALL' });
  };

  const handleStartBlank = () => {
    if (!window.confirm('Clear all seeded demo data and start with a blank local workspace?')) return;
    const blank = clearLocalSandbox();
    setCampaigns(blank.campaigns);
    setCreators(blank.creators);
    setDeliverables(blank.deliverables);
    setResultsById(blank.resultsById);
    setSelectedDeliverableId(null);
    setFilters({ campaignId: 'ALL', market: 'ALL', subBrand: 'ALL', campus: 'ALL' });
    setRoute('campaigns');
  };

  const handleRerunCheck = async (deliverableId: string) => {
    const deliverable = deliverables.find((d) => d.id === deliverableId);
    if (!deliverable) return;
    const campaign = campaignsById[deliverable.campaign_id];
    if (!campaign) return;

    const existingLogs = resultsById[deliverableId]?.audit_log ?? [];
    const updated = await runHybridVerification(
      deliverable,
      campaign,
      deliverables,
      existingLogs,
      undefined,
      'Manual deep escalation re-check',
      'deep'
    );
    await persistVerificationResultCloud(updated, updated.audit_log[0]);
    setResultsById((prev) => ({ ...prev, [deliverableId]: updated }));

    // Fill-only-when-zero: auto-persist extracted metrics without overwriting non-zero audited numbers
    const metricsPatch = buildFillZeroMetricsPatch(
      deliverable,
      updated.metadata?.extracted_metrics
    );
    if (Object.keys(metricsPatch).length > 0) {
      await updateDeliverableMetricsCloud(deliverableId, metricsPatch);
      setDeliverables((prev) =>
        prev.map((d) => (d.id === deliverableId ? { ...d, ...metricsPatch } : d))
      );
    }
  };

  const handleManualAction = async (
    deliverableId: string,
    nextVerdict: Verdict,
    actionLabel: string,
    reason: string
  ) => {
    const current = resultsById[deliverableId];
    if (!current) return;
    const entry: AuditLogEntry = {
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      actor: IS_LIVE_CLOUD ? 'Authenticated Reviewer' : 'Account Reviewer (Local Session)',
      action: actionLabel,
      reason,
      timestamp: new Date().toISOString(),
    };
    const updated: VerificationResult = {
      ...current,
      verdict: nextVerdict,
      engine_source: 'manual_override',
      checked_at: new Date().toISOString(),
      audit_log: [entry, ...current.audit_log],
    };
    await persistVerificationResultCloud(updated, entry);
    setResultsById((prev) => ({ ...prev, [deliverableId]: updated }));

    // Fill-only-when-zero on manual approve so Overview VERIFIED REACH updates from OCR/text metrics
    if (nextVerdict === 'VERIFIED') {
      const deliverable = deliverables.find((d) => d.id === deliverableId);
      if (deliverable) {
        const textParsed = parseMetricsFromText(
          `${deliverable.caption}\n${deliverable.transcript_or_notes}`
        );
        const extracted = current.metadata?.extracted_metrics;
        const merged = {
          views: extracted?.views ?? textParsed.views ?? null,
          reach: extracted?.reach ?? textParsed.reach ?? extracted?.views ?? textParsed.views ?? null,
          impressions:
            extracted?.impressions ??
            textParsed.impressions ??
            extracted?.views ??
            textParsed.views ??
            null,
          likes: extracted?.likes ?? textParsed.likes ?? null,
          comments: extracted?.comments ?? textParsed.comments ?? null,
          shares: extracted?.shares ?? textParsed.shares ?? null,
          raw_evidence: extracted?.raw_evidence ?? textParsed.raw_evidence ?? null,
        };
        const metricsPatch = buildFillZeroMetricsPatch(deliverable, merged);
        if (Object.keys(metricsPatch).length > 0) {
          await updateDeliverableMetricsCloud(deliverableId, metricsPatch);
          setDeliverables((prev) =>
            prev.map((d) => (d.id === deliverableId ? { ...d, ...metricsPatch } : d))
          );
        }
      }
    }
  };

  const handleBulkAction = async (
    ids: string[],
    nextVerdict: Verdict,
    actionLabel: string,
    reason: string
  ) => {
    const nowIso = new Date().toISOString();
    const updates: Record<string, VerificationResult> = {};
    for (const id of ids) {
      const current = resultsById[id];
      if (!current) continue;
      const entry: AuditLogEntry = {
        id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        actor: IS_LIVE_CLOUD ? 'Authenticated Reviewer' : 'Account Reviewer (Local Session)',
        action: `BULK_${actionLabel}`,
        reason,
        timestamp: nowIso,
      };
      const updated: VerificationResult = {
        ...current,
        verdict: nextVerdict,
        engine_source: 'manual_override',
        checked_at: nowIso,
        audit_log: [entry, ...current.audit_log],
      };
      updates[id] = updated;
      await persistVerificationResultCloud(updated, entry);
    }
    setResultsById((prev) => ({ ...prev, ...updates }));
  };

  const handleLinkRep = async (
    deliverableId: string,
    targetCreatorId: string,
    promoteToRoster = false
  ) => {
    const deliverable = deliverables.find((d) => d.id === deliverableId);
    const targetCreator = creators.find((c) => c.id === targetCreatorId);
    if (!deliverable || !targetCreator) return;

    const nowIso = new Date().toISOString();
    const entry: AuditLogEntry = {
      id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      actor: IS_LIVE_CLOUD ? 'Authenticated Reviewer' : 'Account Reviewer (Local Session)',
      action: promoteToRoster ? 'ADDED_TO_ROSTER' : 'LINKED_TO_REP',
      reason: promoteToRoster
        ? `Promoted ${targetCreator.name} (${targetCreator.handle}) to official Campus Rep roster.`
        : `Linked submission ${deliverableId} to official roster rep ${targetCreator.name} (${targetCreator.handle}).`,
      timestamp: nowIso,
    };

    await linkDeliverableToRepCloud(
      deliverableId,
      targetCreator.id,
      entry,
      promoteToRoster ? targetCreator : undefined
    );

    if (promoteToRoster) {
      setCreators((prev) =>
        prev.map((c) => (c.id === targetCreator.id ? { ...c, is_roster: true } : c))
      );
    }

    setDeliverables((prev) =>
      prev.map((d) =>
        d.id === deliverableId
          ? {
              ...d,
              creator_id: targetCreator.id,
              submitted_name: targetCreator.name,
              submitted_handle: targetCreator.handle,
            }
          : d
      )
    );

    setResultsById((prev) => {
      const current = prev[deliverableId];
      if (!current) return prev;
      return {
        ...prev,
        [deliverableId]: {
          ...current,
          audit_log: [entry, ...current.audit_log],
        },
      };
    });
  };

  const handleSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setSignedIn(false);
  };

  if (IS_LIVE_CLOUD && !authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1117]">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
      </div>
    );
  }

  if (IS_LIVE_CLOUD && !signedIn) {
    return <LoginGate onAuthenticated={() => setSignedIn(true)} />;
  }

  const selectedDeliverable = selectedDeliverableId
    ? deliverables.find((d) => d.id === selectedDeliverableId) ?? null
    : null;

  const selectedIndex = selectedDeliverableId
    ? filteredDeliverables.findIndex((d) => d.id === selectedDeliverableId)
    : -1;
  const hasPrevDeliverable = selectedIndex > 0;
  const hasNextDeliverable =
    selectedIndex >= 0 && selectedIndex < filteredDeliverables.length - 1;
  const goPrevDeliverable = () => {
    if (hasPrevDeliverable) {
      setSelectedDeliverableId(filteredDeliverables[selectedIndex - 1].id);
    }
  };
  const goNextDeliverable = () => {
    if (hasNextDeliverable) {
      setSelectedDeliverableId(filteredDeliverables[selectedIndex + 1].id);
    }
  };

  const flaggedBadgeCount = filteredDeliverables.filter(
    (d) => resultsById[d.id]?.verdict === 'MISSING_OR_FLAGGED'
  ).length;

  const navigate = (key: RouteKey, statusFilter?: Verdict | 'ALL') => {
    if (statusFilter) setQueueInitialFilter(statusFilter);
    else if (key === 'queue') setQueueInitialFilter('ALL');
    setRoute(key);
    setMobileMenuOpen(false);
  };

  const pageTitle = NAV_ITEMS.find((n) => n.key === route)?.label ?? 'Overview';

  return (
    <div className="flex min-h-screen bg-[#0B1117] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-[#1F2D3A] bg-[#0E151D] lg:flex">
        <div className="flex items-center gap-2.5 border-b border-[#1F2D3A] px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold tracking-tight text-white">
              LemTrack
            </p>
            <p className="font-mono text-[10px] text-slate-400">// Verification OS</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = route === key;
            return (
              <button
                key={key}
                onClick={() => navigate(key)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
                  active
                    ? 'border border-emerald-500/25 bg-emerald-500/15 text-emerald-300'
                    : 'border border-transparent text-slate-400 hover:bg-[#16222D] hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {label}
                </span>
                {key === 'queue' && flaggedBadgeCount > 0 && (
                  <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
                    {flaggedBadgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#1F2D3A] p-4 space-y-2">
          <p className="text-[11px] font-medium text-slate-400">LemTrack OS v2.1</p>
          <p className="text-[10px] text-slate-500">
            Execution · Hybrid Proof Checks · Audit Trail · Sponsor ROI
          </p>
          {IS_LIVE_CLOUD && (
            <button
              onClick={() => void handleSignOut()}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#1F2D3A] px-3 py-1.5 text-[11px] font-medium text-slate-300 hover:border-rose-500/40 hover:text-rose-300"
            >
              <LogOut className="h-3 w-3" /> Sign Out
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex bg-black/60 backdrop-blur-sm lg:hidden">
          <aside className="flex w-64 flex-col border-r border-[#1F2D3A] bg-[#0E151D]">
            <div className="flex items-center justify-between border-b border-[#1F2D3A] px-4 py-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
                <span className="text-sm font-extrabold text-white">LemTrack OS</span>
              </div>
              <button onClick={() => setMobileMenuOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => navigate(key)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-semibold ${
                    route === key
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'text-slate-400 hover:bg-[#16222D]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </nav>
          </aside>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-[#1F2D3A] bg-[#0B1117]/95 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-lg border border-[#1F2D3A] p-1.5 text-slate-300 lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <h1 className="text-base font-bold text-white sm:text-lg">{pageTitle}</h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {IS_LIVE_CLOUD ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wide text-emerald-300">
                  <Cloud className="h-3 w-3" />
                  LIVE CLOUD (SUPABASE)
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wide text-amber-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    DEMO SANDBOX — LOCAL MODE
                  </span>
                  <button
                    onClick={handleStartBlank}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#1F2D3A] bg-[#111A22] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
                  >
                    <Eraser className="h-3 w-3" />
                    Start Blank
                  </button>
                  <button
                    onClick={handleResetDemo}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#1F2D3A] bg-[#111A22] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Demo
                  </button>
                </>
              )}
            </div>
          </div>

          {route !== 'campaigns' && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#1F2D3A]/70 bg-[#0E151D]/70 px-4 py-2.5 sm:px-6">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
                <Filter className="h-3 w-3" /> Filters:
              </span>
              <select
                value={filters.campaignId}
                onChange={(e) => setFilters((f) => ({ ...f, campaignId: e.target.value }))}
                className="rounded-md border border-[#1F2D3A] bg-[#111A22] px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-emerald-500"
              >
                <option value="ALL">All Campaigns</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={filters.market}
                onChange={(e) => setFilters((f) => ({ ...f, market: e.target.value }))}
                className="rounded-md border border-[#1F2D3A] bg-[#111A22] px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-emerald-500"
              >
                <option value="ALL">All Markets</option>
                <option value="GH">Ghana (GH)</option>
                <option value="NG">Nigeria (NG)</option>
                <option value="LR">Liberia (LR)</option>
                <option value="ZA">South Africa (ZA)</option>
              </select>
              <select
                value={filters.subBrand}
                onChange={(e) => setFilters((f) => ({ ...f, subBrand: e.target.value }))}
                className="rounded-md border border-[#1F2D3A] bg-[#111A22] px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-emerald-500"
              >
                <option value="ALL">All Sub-brands</option>
                <option value="Influencer Africa">Influencer Africa</option>
                <option value="Kuulpeeps">Kuulpeeps</option>
                <option value="PRJKTS">PRJKTS</option>
              </select>
              <select
                value={filters.campus}
                onChange={(e) => setFilters((f) => ({ ...f, campus: e.target.value }))}
                className="rounded-md border border-[#1F2D3A] bg-[#111A22] px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-emerald-500"
              >
                <option value="ALL">All Campuses</option>
                <option value="UG Legon">UG Legon</option>
                <option value="KNUST">KNUST</option>
                <option value="UCC">UCC</option>
                <option value="UPSA">UPSA</option>
              </select>
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {dataError && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              {dataError}
            </div>
          )}

          {dataLoading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
            </div>
          ) : (
            <>
              {route === 'overview' && (
                <Overview
                  campaigns={filteredCampaigns}
                  creators={creators}
                  deliverables={filteredDeliverables}
                  allDeliverables={deliverables}
                  creatorsById={creatorsById}
                  resultsById={resultsById}
                  onJumpToFlagged={() => navigate('queue', 'MISSING_OR_FLAGGED')}
                  onSelectDeliverable={(id) => setSelectedDeliverableId(id)}
                />
              )}
              {route === 'campaigns' && (
                <CampaignsManager
                  campaigns={campaigns}
                  creators={creators}
                  deliverables={deliverables}
                  onSaveCampaign={handleSaveCampaign}
                  onDeleteCampaign={handleDeleteCampaign}
                  onNavigatePath={onNavigatePath}
                />
              )}
              {route === 'queue' && (
                <VerificationQueue
                  key={queueInitialFilter}
                  deliverables={filteredDeliverables}
                  allDeliverables={deliverables}
                  creators={creators}
                  creatorsById={creatorsById}
                  campaignsById={campaignsById}
                  resultsById={resultsById}
                  initialStatusFilter={queueInitialFilter}
                  onSelectDeliverable={(id) => setSelectedDeliverableId(id)}
                  onBulkAction={handleBulkAction}
                />
              )}
              {route === 'reps' && (
                <CampusReps
                  creators={creators}
                  deliverables={filteredDeliverables}
                  resultsById={resultsById}
                  onAddCreators={handleAddCreators}
                />
              )}
              {route === 'client' && (
                <ClientShareView
                  campaigns={filteredCampaigns}
                  deliverables={filteredDeliverables}
                  creatorsById={creatorsById}
                  resultsById={resultsById}
                />
              )}
              {route === 'audit' && (
                <AuditLogs
                  deliverables={filteredDeliverables}
                  creatorsById={creatorsById}
                  resultsById={resultsById}
                  onSelectDeliverable={(id) => setSelectedDeliverableId(id)}
                />
              )}
              {route === 'report' && (
                <ExecutiveReport
                  campaigns={filteredCampaigns}
                  deliverables={filteredDeliverables}
                  creatorsById={creatorsById}
                  resultsById={resultsById}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ReviewDrawer
        deliverable={selectedDeliverable}
        campaign={selectedDeliverable ? campaignsById[selectedDeliverable.campaign_id] : undefined}
        creator={selectedDeliverable ? creatorsById[selectedDeliverable.creator_id] : undefined}
        creators={creators}
        result={selectedDeliverable ? resultsById[selectedDeliverable.id] : undefined}
        resultsById={resultsById}
        allDeliverables={deliverables}
        onClose={() => setSelectedDeliverableId(null)}
        onPrev={goPrevDeliverable}
        onNext={goNextDeliverable}
        hasPrev={hasPrevDeliverable}
        hasNext={hasNextDeliverable}
        onRerunCheck={handleRerunCheck}
        onManualAction={(id, nextVerdict, label, reason) =>
          void handleManualAction(id, nextVerdict, label, reason)
        }
        onLinkRep={handleLinkRep}
      />
    </div>
  );
}

export default App;
