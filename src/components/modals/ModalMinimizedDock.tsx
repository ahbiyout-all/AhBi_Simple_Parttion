import React from 'react';
import { useModalStore } from '@/store/useModalStore';
import {
  Maximize2,
  X,
  Layers,
  HardDrive,
  Wrench,
  RotateCcw,
  Activity,
  Sliders,
  ArrowLeftRight,
  AlignLeft,
  Copy,
  Eraser,
  ArchiveRestore,
  Eye,
  HelpCircle
} from 'lucide-react';

interface ModalMinimizedDockProps {
  lang: 'KO' | 'EN';
}

const MODAL_INFO: Record<string, { titleKo: string; titleEn: string; icon: React.ReactNode; color: string }> = {
  CHKDSK: { titleKo: 'CHKDSK 디스크 복구', titleEn: 'CHKDSK Recovery', icon: <HardDrive className="w-3.5 h-3.5" />, color: 'text-amber-400 border-amber-500/40 bg-amber-500/10' },
  BOOT_REPAIR: { titleKo: '부팅 BCD 수리 위저드', titleEn: 'Boot BCD Repair', icon: <Wrench className="w-3.5 h-3.5" />, color: 'text-orange-400 border-orange-500/40 bg-orange-500/10' },
  IMAGING_PROGRESS: { titleKo: '디스크 이미징 백업', titleEn: 'Disk Imaging Progress', icon: <Activity className="w-3.5 h-3.5" />, color: 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10' },
  DISK_BATCH_CREATE: { titleKo: '디스크 일괄 생성기', titleEn: 'Batch Disk Creator', icon: <HardDrive className="w-3.5 h-3.5" />, color: 'text-indigo-400 border-indigo-500/40 bg-indigo-500/10' },
  ISO_MANAGER: { titleKo: 'ISO 마운트 & 추출', titleEn: 'ISO Manager', icon: <Layers className="w-3.5 h-3.5" />, color: 'text-teal-400 border-teal-500/40 bg-teal-500/10' },
  VSS_MANAGER: { titleKo: 'VSS 섀도 볼륨 관리', titleEn: 'VSS Shadow Manager', icon: <RotateCcw className="w-3.5 h-3.5" />, color: 'text-cyan-400 border-cyan-500/40 bg-cyan-500/10' },
  VSS_STATUS_MONITOR: { titleKo: 'VSS 섀도 진단 모니터', titleEn: 'VSS Status Monitor', icon: <Activity className="w-3.5 h-3.5" />, color: 'text-cyan-400 border-cyan-500/40 bg-cyan-500/10' },
  DISK_RESIZE: { titleKo: '파티션 용량 조절', titleEn: 'Resize Partition', icon: <Sliders className="w-3.5 h-3.5" />, color: 'text-amber-400 border-amber-500/40 bg-amber-500/10' },
  DISK_CREATE: { titleKo: '새 파티션 생성', titleEn: 'Create Partition', icon: <HardDrive className="w-3.5 h-3.5" />, color: 'text-indigo-400 border-indigo-500/40 bg-indigo-500/10' },
  DISK_CHANGE_LETTER: { titleKo: '드라이브 문자 변경', titleEn: 'Change Drive Letter', icon: <HardDrive className="w-3.5 h-3.5" />, color: 'text-purple-400 border-purple-500/40 bg-purple-500/10' },
  DISK_FORMAT: { titleKo: '파티션 포맷', titleEn: 'Format Partition', icon: <HardDrive className="w-3.5 h-3.5" />, color: 'text-rose-400 border-rose-500/40 bg-rose-500/10' },
  DISK_DELETE: { titleKo: '파티션 삭제', titleEn: 'Delete Partition', icon: <HardDrive className="w-3.5 h-3.5" />, color: 'text-rose-500 border-rose-500/40 bg-rose-500/10' },
  DISK_SMART_DIAGNOSTIC: { titleKo: '디스크 SMART 진단', titleEn: 'Disk SMART Scan', icon: <Activity className="w-3.5 h-3.5" />, color: 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10' },
  PENDING_DIFF_PREVIEW: { titleKo: '변경 사항 비교 및 드라이런', titleEn: 'Pending Diff & Dry-Run', icon: <Eye className="w-3.5 h-3.5" />, color: 'text-sky-400 border-sky-500/40 bg-sky-500/10' },
  DISK_MBR2GPT: { titleKo: '무손실 MBR → GPT 변환', titleEn: 'MBR → GPT Conversion', icon: <ArrowLeftRight className="w-3.5 h-3.5" />, color: 'text-sky-400 border-sky-500/40 bg-sky-500/10' },
  DISK_ALIGNMENT: { titleKo: '파티션 4K / 1MB 정렬 점검', titleEn: '4K / 1MB Alignment Audit', icon: <AlignLeft className="w-3.5 h-3.5" />, color: 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10' },
  DISK_CLONE: { titleKo: 'OS 디스크 복제 및 마이그레이션', titleEn: 'OS Disk Clone & Migration', icon: <Copy className="w-3.5 h-3.5" />, color: 'text-indigo-400 border-indigo-500/40 bg-indigo-500/10' },
  DISK_SECURE_WIPE: { titleKo: '디스크 완전 삭제 (Zero-Fill)', titleEn: 'Secure Disk Wipe', icon: <Eraser className="w-3.5 h-3.5" />, color: 'text-rose-400 border-rose-500/40 bg-rose-500/10' },
  BAREMETAL_BACKUP: { titleKo: '원클릭 백업 및 베어메탈 복원', titleEn: 'Bare-Metal Backup/Restore', icon: <ArchiveRestore className="w-3.5 h-3.5" />, color: 'text-amber-400 border-amber-500/40 bg-amber-500/10' },
  HELP_DETAIL: { titleKo: '기술 가이드', titleEn: 'Technical Guide', icon: <HelpCircle className="w-3.5 h-3.5" />, color: 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10' }
};

export const ModalMinimizedDock: React.FC<ModalMinimizedDockProps> = ({ lang }) => {
  const { minimizedModals, restoreModal, closeSpecificModal } = useModalStore();
  const isKo = lang === 'KO';

  if (!minimizedModals || minimizedModals.length === 0) {
    return null;
  }

  const handleRestoreAll = () => {
    if (minimizedModals.length > 0) {
      restoreModal(minimizedModals[0]);
    }
  };

  const handleCloseAll = () => {
    [...minimizedModals].forEach(type => closeSpecificModal(type));
  };

  return (
    <div className="fixed bottom-14 right-6 z-[9990] flex flex-col items-end gap-2 animate-in slide-in-from-bottom-4 duration-200">
      <div className="bg-slate-900/95 dark:bg-black/95 backdrop-blur-xl border border-slate-700/80 shadow-2xl rounded-2xl p-2.5 max-w-sm sm:max-w-md w-full flex flex-col gap-2">
        <div className="flex items-center justify-between px-2 pb-1.5 border-b border-white/5 text-[11px] font-mono">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span className="font-bold text-slate-300">
              {isKo ? `백그라운드 활성 도구 (${minimizedModals.length})` : `Background Tasks (${minimizedModals.length})`}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[10px]">
            <button
              onClick={handleRestoreAll}
              className="text-indigo-400 hover:text-indigo-300 font-bold transition-colors cursor-pointer"
            >
              {isKo ? '복원' : 'Restore'}
            </button>
            <span className="text-slate-600">·</span>
            <button
              onClick={handleCloseAll}
              className="text-slate-400 hover:text-rose-400 font-bold transition-colors cursor-pointer"
            >
              {isKo ? '모두 닫기' : 'Close All'}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto custom-scrollbar pr-1">
          {minimizedModals.map((modalType) => {
            const info = MODAL_INFO[modalType] || {
              titleKo: modalType,
              titleEn: modalType,
              icon: <Wrench className="w-3.5 h-3.5" />,
              color: 'text-slate-300 border-slate-700 bg-slate-800/60'
            };

            return (
              <div
                key={modalType}
                className="flex items-center justify-between gap-2 p-1.5 rounded-xl bg-slate-950/70 border border-white/5 hover:border-slate-600/80 transition-all group"
              >
                <button
                  type="button"
                  onClick={() => restoreModal(modalType)}
                  className="flex-1 flex items-center gap-2 text-left cursor-pointer min-w-0"
                  title={isKo ? '클릭하여 화면 복원' : 'Click to restore window'}
                >
                  <div className={`p-1.5 rounded-lg border shrink-0 ${info.color}`}>
                    {info.icon}
                  </div>
                  <div className="truncate min-w-0">
                    <div className="text-xs font-bold text-slate-200 group-hover:text-indigo-300 transition-colors truncate">
                      {isKo ? info.titleKo : info.titleEn}
                    </div>
                    <div className="text-[9.5px] font-mono text-slate-500 uppercase">
                      {modalType}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => restoreModal(modalType)}
                    className="p-1 hover:bg-indigo-600/20 text-slate-400 hover:text-indigo-300 rounded-lg transition-colors cursor-pointer"
                    title={isKo ? '복원' : 'Restore'}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => closeSpecificModal(modalType)}
                    className="p-1 hover:bg-rose-600/20 text-slate-400 hover:text-rose-400 rounded-lg transition-colors cursor-pointer"
                    title={isKo ? '닫기' : 'Close'}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
