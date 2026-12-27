import React from 'react';
import {
  ArrowLeftRight,
  AlignLeft,
  Copy,
  Eraser,
  ArchiveRestore,
  FileDiff
} from 'lucide-react';
import type { Language } from '@/types';
import { APP_VERSION } from '@/constants';
import type { RiskTier } from '@/services/diskOperationsEngine';

interface TechnicianSuiteBarProps {
  lang: Language;
  isLight?: boolean;
  pendingCount: number;
  pendingRiskTier?: RiskTier;
  onOpenDiffPreview: () => void;
  onOpenMbr2Gpt: () => void;
  onOpenAlignment: () => void;
  onOpenClone: () => void;
  onOpenSecureWipe: () => void;
  onOpenBareMetalBackup: () => void;
}

const TechnicianSuiteBar: React.FC<TechnicianSuiteBarProps> = ({
  lang,
  isLight = false,
  pendingCount,
  pendingRiskTier,
  onOpenDiffPreview,
  onOpenMbr2Gpt,
  onOpenAlignment,
  onOpenClone,
  onOpenSecureWipe,
  onOpenBareMetalBackup
}) => {
  const baseBtn = `flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all active:scale-95 whitespace-nowrap`;
  const neutralBtn = isLight
    ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
    : 'bg-slate-900/60 border-white/10 text-slate-200 hover:bg-slate-800 hover:border-white/20';

  const riskChip =
    pendingRiskTier === 'critical'
      ? 'bg-rose-500 text-white'
      : pendingRiskTier === 'high'
        ? 'bg-amber-500 text-slate-950'
        : 'bg-indigo-500 text-white';

  return (
    <div
      className={`flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl border ${
        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/40 border-white/10'
      }`}
    >
      <span className={`text-[10px] font-black uppercase tracking-wider mr-1 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
        {lang === 'KO' ? `엔지니어 도구 (v${APP_VERSION})` : `WinPE Suite (v${APP_VERSION})`}
      </span>

      <button onClick={onOpenMbr2Gpt} className={`${baseBtn} ${neutralBtn}`}>
        <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400" />
        <span>{lang === 'KO' ? 'MBR → GPT 무손실' : 'MBR → GPT'}</span>
      </button>

      <button onClick={onOpenAlignment} className={`${baseBtn} ${neutralBtn}`}>
        <AlignLeft className="w-3.5 h-3.5 text-emerald-400" />
        <span>{lang === 'KO' ? '4K 정렬 점검' : '4K Alignment'}</span>
      </button>

      <button onClick={onOpenClone} className={`${baseBtn} ${neutralBtn}`}>
        <Copy className="w-3.5 h-3.5 text-indigo-400" />
        <span>{lang === 'KO' ? 'OS 디스크 복제' : 'OS Clone'}</span>
      </button>

      <button onClick={onOpenBareMetalBackup} className={`${baseBtn} ${neutralBtn}`}>
        <ArchiveRestore className="w-3.5 h-3.5 text-amber-400" />
        <span>{lang === 'KO' ? '원클릭 백업/복원' : 'Bare-Metal Backup'}</span>
      </button>

      <button
        onClick={onOpenSecureWipe}
        className={`${baseBtn} ${
          isLight
            ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
            : 'bg-rose-950/30 border-rose-500/25 text-rose-300 hover:bg-rose-900/40'
        }`}
      >
        <Eraser className="w-3.5 h-3.5 text-rose-400" />
        <span>{lang === 'KO' ? '완전 삭제 (Zero-Fill)' : 'Secure Wipe'}</span>
      </button>

      {pendingCount > 0 && (
        <button
          onClick={onOpenDiffPreview}
          className={`${baseBtn} ml-auto ${
            isLight
              ? 'bg-indigo-50 border-indigo-300 text-indigo-700 hover:bg-indigo-100'
              : 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300 hover:bg-indigo-600/30'
          }`}
        >
          <FileDiff className="w-3.5 h-3.5" />
          <span>{lang === 'KO' ? '변경 비교/스크립트' : 'Diff & Preview'}</span>
          <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${riskChip}`}>
            {pendingCount}
          </span>
        </button>
      )}
    </div>
  );
};

export default TechnicianSuiteBar;
