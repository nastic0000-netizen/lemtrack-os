import React from 'react';
import {
  Camera,
  Instagram,
  MapPin,
  MessageCircle,
  Music2,
  Twitter,
  UserCheck,
  UserMinus,
  UserX,
} from 'lucide-react';
import type { Channel, IdentityStatus, Sentiment, Verdict } from '../types';
import { CHANNEL_LABELS, VERDICT_META } from '../lib/format';

export const VerdictBadge: React.FC<{ verdict: Verdict; compact?: boolean }> = ({
  verdict,
  compact = false,
}) => {
  const meta = VERDICT_META[verdict];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap ${meta.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
};

export const SentimentPill: React.FC<{ sentiment: Sentiment }> = ({ sentiment }) => {
  const styles: Record<Sentiment, string> = {
    positive: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
    neutral: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    negative: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  };
  const label = sentiment.charAt(0).toUpperCase() + sentiment.slice(1);
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${styles[sentiment]}`}
    >
      {label} Sentiment
    </span>
  );
};

export const ChannelPill: React.FC<{ channel: Channel }> = ({ channel }) => {
  const renderIcon = () => {
    switch (channel) {
      case 'instagram_reel':
        return <Instagram className="h-3.5 w-3.5 text-pink-400" />;
      case 'instagram_story':
        return <Camera className="h-3.5 w-3.5 text-fuchsia-400" />;
      case 'tiktok':
        return <Music2 className="h-3.5 w-3.5 text-cyan-400" />;
      case 'x':
        return <Twitter className="h-3.5 w-3.5 text-sky-400" />;
      case 'whatsapp_status':
        return <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />;
      case 'campus_activation':
        return <MapPin className="h-3.5 w-3.5 text-amber-400" />;
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#1F2D3A] bg-[#0B1117] px-2 py-0.5 text-[11px] font-medium text-slate-300 whitespace-nowrap">
      {renderIcon()}
      {CHANNEL_LABELS[channel]}
    </span>
  );
};

export const IdentityBadge: React.FC<{ status: IdentityStatus; compact?: boolean }> = ({
  status,
  compact = false,
}) => {
  if (status === 'roster_match') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 whitespace-nowrap">
        <UserCheck className="h-2.5 w-2.5" />
        {compact ? 'Roster' : 'Roster Match'}
      </span>
    );
  }
  if (status === 'handle_mismatch') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 whitespace-nowrap">
        <UserMinus className="h-2.5 w-2.5" />
        {compact ? 'Mismatch' : 'Handle Mismatch'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300 whitespace-nowrap">
      <UserX className="h-2.5 w-2.5" />
      {compact ? 'Unregistered' : 'Unregistered Handle'}
    </span>
  );
};
