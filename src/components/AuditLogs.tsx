import React, { useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import type { AuditLogEntry, CreatorRep, Deliverable, VerificationResult } from '../types';
import { formatDateTime } from '../lib/format';

interface AuditLogsProps {
  deliverables: Deliverable[];
  creatorsById: Record<string, CreatorRep>;
  resultsById: Record<string, VerificationResult>;
  onSelectDeliverable: (id: string) => void;
}

interface FlatAuditRow extends AuditLogEntry {
  deliverable_id: string;
  creator_name: string;
  campus: string;
}

export const AuditLogs: React.FC<AuditLogsProps> = ({
  deliverables,
  creatorsById,
  resultsById,
  onSelectDeliverable,
}) => {
  const [search, setSearch] = useState('');

  const rows = useMemo<FlatAuditRow[]>(() => {
    const out: FlatAuditRow[] = [];
    for (const d of deliverables) {
      const res = resultsById[d.id];
      const creator = creatorsById[d.creator_id];
      if (!res) continue;
      for (const entry of res.audit_log) {
        out.push({
          ...entry,
          deliverable_id: d.id,
          creator_name: creator?.name ?? 'Unknown',
          campus: creator?.campus ?? 'N/A',
        });
      }
    }
    return out.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [deliverables, creatorsById, resultsById]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.deliverable_id.toLowerCase().includes(q) ||
        r.action.toLowerCase().includes(q) ||
        r.actor.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        r.creator_name.toLowerCase().includes(q)
    );
  }, [rows, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-slate-300">
          <History className="h-4 w-4 text-sky-400" />
          <span className="font-semibold text-white">{filtered.length}</span> audit events logged
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by ID, action, actor, reason..."
            className="w-full rounded-lg border border-[#1F2D3A] bg-[#111A22] py-1.5 pl-9 pr-3 text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#1F2D3A] bg-[#111A22]">
        <div className="divide-y divide-[#1F2D3A]">
          {filtered.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-slate-400">
              No audit log entries match your search.
            </p>
          ) : (
            filtered.map((row) => (
              <div
                key={row.id}
                className="flex flex-col gap-2 px-5 py-4 transition hover:bg-[#16222D]/60 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => onSelectDeliverable(row.deliverable_id)}
                      className="font-mono text-xs font-semibold text-sky-400 hover:underline"
                    >
                      {row.deliverable_id}
                    </button>
                    <span className="rounded bg-[#0B1117] border border-[#1F2D3A] px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                      {row.action}
                    </span>
                    <span className="text-xs text-slate-300">{row.creator_name}</span>
                    {row.campus !== 'N/A' && (
                      <span className="text-[11px] text-slate-500">· {row.campus}</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-200">{row.reason}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Actor: {row.actor}</p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-slate-400">
                  {formatDateTime(row.timestamp)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
