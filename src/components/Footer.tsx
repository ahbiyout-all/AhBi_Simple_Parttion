import React from 'react';
import { ThemeConfig } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { APP_VERSION } from '@/constants';

interface FooterProps {
  theme: ThemeConfig;
}

const Footer: React.FC<FooterProps> = ({ theme }) => {
  const { lang, isAdmin, isWinPE, activeDiskSource, hasPowerShellEnv, isReadOnlyMedia } = useAppStore();

  const sourceLabel =
    activeDiskSource === 'Native'
      ? 'IOCTL'
      : activeDiskSource === 'DiskPart'
      ? 'DiskPart'
      : activeDiskSource === 'StorageAPI'
      ? 'StorageAPI'
      : activeDiskSource === 'WMI'
      ? 'WMI'
      : activeDiskSource === 'Error'
      ? lang === 'KO' ? '스캔 오류' : 'Error'
      : '';

  return (
    <footer
      className={`h-8 shrink-0 px-4 sm:px-6 border-t flex items-center justify-between text-[11px] font-mono select-none relative z-40 transition-colors ${
        theme.isLight
          ? 'bg-white/95 border-slate-200 text-slate-500'
          : 'bg-slate-950/90 border-white/10 text-slate-400'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className={`font-bold tracking-tight ${
            theme.isLight ? 'text-slate-800' : 'text-slate-200'
          }`}
        >
          AhBi_Simple_Parttion
        </span>
        <span className="tabular-nums opacity-75">v{APP_VERSION}</span>
        {isWinPE && (
          <span
            className={`hidden sm:inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold border ${
              theme.isLight
                ? 'bg-amber-50 border-amber-200 text-amber-700'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
            }`}
          >
            WinPE · RAM
          </span>
        )}
        {hasPowerShellEnv === false && (
          <span
            className={`hidden md:inline text-[10px] opacity-70 ${
              theme.isLight ? 'text-slate-600' : 'text-slate-400'
            }`}
          >
            CMD/DiskPart
          </span>
        )}
        {isReadOnlyMedia && (
          <span
            className={`hidden md:inline text-[10px] opacity-70 ${
              theme.isLight ? 'text-slate-600' : 'text-slate-400'
            }`}
          >
            RO
          </span>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {sourceLabel && (
          <span
            className={`hidden sm:inline text-[10px] font-bold uppercase tracking-wider ${
              activeDiskSource === 'Error'
                ? theme.isLight ? 'text-rose-600' : 'text-rose-400'
                : theme.isLight ? 'text-slate-500' : 'text-slate-400'
            }`}
          >
            {sourceLabel}
          </span>
        )}
        {isAdmin !== null && (
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
              isAdmin
                ? theme.isLight
                  ? 'text-emerald-700'
                  : 'text-emerald-400'
                : theme.isLight
                ? 'text-rose-700'
                : 'text-rose-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isAdmin ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
            {isAdmin
              ? lang === 'KO'
                ? '관리자 권한'
                : 'ADMIN'
              : lang === 'KO'
              ? '일반 권한'
              : 'USER'}
          </span>
        )}
        <span className="text-[10px] opacity-65">
          © 1998-2026 CISNET · AhBiYout
        </span>
      </div>
    </footer>
  );
};

export default Footer;
