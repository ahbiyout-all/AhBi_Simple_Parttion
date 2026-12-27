
import { systemApi } from '@/services/systemApi';
import { useAppStore } from '@/store/useAppStore';
import React, { useState, useEffect } from 'react';
import { SYSTEM_ICONS } from '@/constants';
import { Language } from '@/types';

interface BootRepairWizardModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
  targetDrive: string;
  runSystemAction: (action: string, payload?: any, description?: string, silence?: boolean, isHighRisk?: boolean) => Promise<{ success: boolean; output?: string; error?: string }>;
}

const BootRepairWizardModal: React.FC<BootRepairWizardModalProps> = ({
  isOpen,
  lang,
  onClose,
  targetDrive,
  runSystemAction
}) => {
  const [bootType, setBootType] = useState<'UEFI' | 'BIOS' | 'ALL'>('ALL');
  const [isProcessing, setIsProcessing] = useState(false);
  const [forceBcdRebuild, setForceBcdRebuild] = useState(false);
  const [detectedEfi, setDetectedEfi] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'error' | 'success' | 'info'; text: string } | null>(null);

  const fetchPartitions = async () => {
    const hasPs = useAppStore.getState().hasPowerShellEnv !== false;

    // 1. Prefer native C++ boot mode probe (works in WinPE without PowerShell)
    try {
      const info = await systemApi.nativeBcdBoot.queryBootMode();
      if (info && info.success && info.mountedLetter) {
        setDetectedEfi(String(info.mountedLetter).replace(':', '').trim().toUpperCase().slice(0, 1));
        return;
      }
    } catch {}

    // 2. PowerShell fallback only when available
    if (hasPs) {
      const psScript = `
        Get-Partition | Where-Object { $_.GptType -eq "{c12a7328-f81f-11d2-ba4b-00a0c93ec93b}" -or ($_.Type -eq "IFS" -and $_.Size -lt 600MB) } | Select-Object -First 1 -ExpandProperty DriveLetter
      `.trim();
      try {
        const res = await runSystemAction('boot-fetch-efi', { cmd: { ps: psScript, cmd: '' } }, 'FETCH_BOOT_PARTITION', true);
        if (res.success && res.output) {
          const ltr = res.output.trim().replace(':', '').toUpperCase();
          if (/^[A-Z]$/.test(ltr)) {
            setDetectedEfi(ltr);
            return;
          }
        }
      } catch {}
    }

    // 3. CMD/diskpart fallback for PowerShell-less WinPE
    try {
      const dpRes = await systemApi.runDiskpartScript(['list volume'], { label: 'LIST_VOL_EFI' });
      if (dpRes.success && dpRes.output) {
        for (const raw of dpRes.output.split(/\r?\n/)) {
          const line = raw.trim();
          const m = line.match(/^(?:Volume|볼륨)\s+\d+\s+([A-Z])\s+.*?\s+(FAT32|FAT)\s+.*?\s+([\d.,]+)\s*MB/i);
          if (m && parseFloat(m[3].replace(',', '.')) <= 650) {
            setDetectedEfi(m[1].toUpperCase());
            return;
          }
        }
      }
    } catch {}
  };

  useEffect(() => {
    if (isOpen) {
      setStatusMsg(null);
      fetchPartitions();
    }
  }, [isOpen]);

  const handleRepair = async () => {
    setIsProcessing(true);
    setStatusMsg(null);

    try {
      const osLetter = String(targetDrive || '').trim().replace(/[^a-zA-Z]/g, '').slice(0, 1).toUpperCase();
      let bootLetter = String(detectedEfi || '').trim().replace(/[^a-zA-Z]/g, '').slice(0, 1).toUpperCase();
      if (!osLetter) {
        setStatusMsg({
          type: 'error',
          text: lang === 'KO' ? '유효한 대상 OS 드라이브 문자가 지정되지 않았습니다.' : 'Invalid target OS drive letter.'
        });
        return;
      }

      // Avoid silently writing UEFI boot files onto C: (OS drive) when ESP is unmounted/missing
      if (!bootLetter && (bootType === 'UEFI' || bootType === 'ALL')) {
        try {
          const mountRes = await systemApi.nativeBcdBoot.mountEsp();
          if (mountRes.success && mountRes.output) {
            const parsed = JSON.parse(mountRes.output);
            if (parsed?.mountedLetter) {
              bootLetter = String(parsed.mountedLetter).replace(':', '').trim().toUpperCase();
              setDetectedEfi(bootLetter);
            }
          }
        } catch {}
      }

      if (!bootLetter && bootType === 'ALL') {
        try {
          const info = await systemApi.nativeBcdBoot.queryBootMode();
          if (info?.success && info.isUefi) {
            setStatusMsg({
              type: 'error',
              text: lang === 'KO'
                ? 'UEFI 시스템에서 EFI(FAT32) 파티션 문자가 감지되지 않았습니다. OS 드라이브 보호를 위해 중단되었습니다. EFI 문자를 입력하거나 BIOS 모드를 선택하세요.'
                : 'No EFI (FAT32) partition letter detected on UEFI system. Aborted to protect OS drive. Please enter the EFI letter or select BIOS mode.'
            });
            return;
          }
        } catch {}
      }

      if (!bootLetter && bootType === 'UEFI') {
        setStatusMsg({
          type: 'error',
          text: lang === 'KO'
            ? 'EFI(FAT32) 파티션 문자가 감지되지 않았습니다. OS 드라이브(C:) 보호를 위해 중단되었습니다. EFI 파티션에 문자를 할당한 뒤 직접 입력해 주세요.'
            : 'No EFI (FAT32) partition letter detected. Aborted to protect OS drive. Please assign and enter the EFI partition letter.'
        });
        return;
      }

      const source = `${osLetter}:\\Windows`;
      const target = bootLetter || osLetter;
      const cmd = `bcdboot ${source} /s ${target}: /f ${bootType}`.trim();
      const desc = lang === 'KO' ? '부팅 파일 복구 (bcdboot)' : 'Boot Repair (bcdboot)';

      const res = await runSystemAction('boot-repair-bcd', { cmd: { ps: cmd, cmd: cmd } }, desc, false, true);
      if (!res?.success) {
        setStatusMsg({
          type: 'error',
          text: res?.error || (lang === 'KO' ? 'bcdboot 복구 실행에 실패했습니다.' : 'bcdboot repair failed.')
        });
        return;
      }

      if (forceBcdRebuild && bootType !== 'UEFI') {
        // bootrec /rebuildbcd prompts interactively for [Y/N/A]; pipe "A" so hidden execution never hangs
        const rebuildPs = `'A' | bootrec /rebuildbcd`;
        const rebuildCmd = `echo A| bootrec /rebuildbcd`;
        const rebuildRes = await runSystemAction('boot-rebuild-bcd', { cmd: { ps: rebuildPs, cmd: rebuildCmd } }, 'BOOTREC_REBUILDBCD', false, true);
        if (!rebuildRes?.success) {
          setStatusMsg({
            type: 'error',
            text: lang === 'KO'
              ? `bcdboot 복구는 완료되었으나 bootrec /rebuildbcd 실행에 실패했습니다. (WinRE/복구 환경 전용): ${rebuildRes?.error || '알 수 없는 오류'}`
              : `bcdboot completed, but bootrec /rebuildbcd failed (WinRE only): ${rebuildRes?.error || 'Unknown error'}`
          });
          return;
        }
      }

      setStatusMsg({
        type: 'success',
        text: lang === 'KO'
          ? `부팅 파일 복구 요청을 완료했습니다. (${source} -> ${target}:, ${bootType})`
          : `Boot repair completed. (${source} -> ${target}:, ${bootType})`
      });
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-hidden">
      <div className="p-6 border-b border-white/5 bg-slate-800/50 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-600 rounded-xl">
            <SYSTEM_ICONS.Bolt className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="font-bold text-white tracking-tight text-lg">
              {lang === 'KO' ? '부팅 로더 복구 위저드' : 'Bootloader Repair Wizard'}
            </h3>
            <p className="text-[11px] text-slate-400 font-mono">BCDBOOT & BCD REBUILD ENGINE</p>
          </div>
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-white">
          <SYSTEM_ICONS.Close className="w-5 h-5" />
        </button>
      </div>

      <div className="p-8 space-y-8 overflow-y-auto custom-scrollbar flex-1 min-h-0 bg-black/20">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{lang === 'KO' ? '대상 OS 드라이브' : 'Target OS Drive'}</label>
            <div className="p-4 bg-slate-800 border border-white/10 rounded-2xl flex items-center gap-3">
               <SYSTEM_ICONS.Monitor className="w-4 h-4 text-indigo-400" />
               <span className="text-sm font-bold text-white">{targetDrive}:\\Windows</span>
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{lang === 'KO' ? '대상 부팅 드라이브' : 'Target Boot Drive'}</label>
            <div className="flex gap-2">
               <input 
                 value={detectedEfi}
                 maxLength={1}
                 onChange={(e) => setDetectedEfi(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 1))}
                 placeholder="S"
                 className="w-full bg-slate-800 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white font-bold outline-none focus:border-indigo-500 hover:border-indigo-500 transition-all uppercase"
               />
               <button
                 onClick={async () => {
                   if (systemApi?.showOpenDialog) {
                     const res = await systemApi.showOpenDialog({
                       title: lang === 'KO' ? '부팅 파티션(EFI/System) 선택' : 'Select Boot Partition (EFI/System)',
                       properties: ['openDirectory']
                     });
                     if (!res.canceled && res.filePaths.length > 0) {
                        const match = res.filePaths[0].match(/^([A-Za-z]):/);
                        if (match) {
                          setDetectedEfi(match[1].toUpperCase());
                        }
                     }
                   }
                 }}
                 className="px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl flex items-center justify-center transition-all shadow-lg shadow-indigo-600/20"
                 title={lang === 'KO' ? '드라이브 찾기' : 'Browse Drive'}
               >
                 <SYSTEM_ICONS.Search className="w-4 h-4" />
               </button>
            </div>
            <p className="text-[9px] text-slate-500 px-1 italic">
              {lang === 'KO' ? '주로 EFI(FAT32) 파티션의 문자를 입력합니다.' : 'Typically the drive letter of the EFI partition.'}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{lang === 'KO' ? '부팅 펌웨어 타입' : 'Boot Firmware Type'}</label>
          <div className="grid grid-cols-3 gap-3">
            {(['UEFI', 'BIOS', 'ALL'] as const).map(t => (
              <button
                key={t}
                onClick={() => setBootType(t)}
                className={`py-4 rounded-2xl border text-xs font-black transition-all ${
                  bootType === t 
                    ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg' 
                    : 'bg-white/5 border-white/5 text-slate-500 hover:bg-white/10'
                }`}
              >
                {t} {t === 'ALL' && '(Hybrid)'}
              </button>
            ))}
          </div>
        </div>

        {bootType !== 'UEFI' && (
          <label className="flex items-center gap-3 p-4 bg-slate-800/60 border border-white/10 rounded-2xl cursor-pointer hover:border-indigo-500/40 transition-all">
            <input
              type="checkbox"
              checked={forceBcdRebuild}
              onChange={(e) => setForceBcdRebuild(e.target.checked)}
              className="w-4 h-4 accent-indigo-600 rounded"
            />
            <span className="text-xs font-bold text-slate-200">
              {lang === 'KO'
                ? '추가로 레거시 BCD 저장소 재구성 실행 (bootrec /rebuildbcd)'
                : 'Also run legacy BCD store rebuild (bootrec /rebuildbcd)'}
            </span>
          </label>
        )}

        {statusMsg && (
          <div className={`p-4 rounded-2xl border text-xs font-bold ${
            statusMsg.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : statusMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300'
          }`}>
            {statusMsg.text}
          </div>
        )}

        <div className="p-4 bg-indigo-500/5 border border-indigo-500/20 rounded-2xl flex gap-3 text-indigo-200">
          <SYSTEM_ICONS.Warning className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-[11px] font-bold">
              {lang === 'KO' ? '부팅 파일 재생성 안내' : 'Boot File Regeneration Info'}
            </p>
            <p className="text-[10px] leading-relaxed text-slate-400 italic">
              {lang === 'KO' 
                ? 'BCDBOOT 명령어를 사용하여 부팅 구성 데이터(BCD)를 다시 만듭니다. 시스템이 부팅되지 않거나 "No bootable device" 오류가 발생할 때 유용합니다.' 
                : 'Regenerates Boot Configuration Data (BCD) using BCDBOOT. Useful for "No bootable device" errors.'}
            </p>
          </div>
        </div>
      </div>

      <div className="p-6 border-t border-white/5 bg-slate-800/30 shrink-0">
        <button 
          onClick={handleRepair}
          disabled={isProcessing || !targetDrive}
          className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black uppercase rounded-2xl transition-all shadow-xl shadow-indigo-600/20 flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50"
        >
          {isProcessing ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div> : <SYSTEM_ICONS.Success className="w-4 h-4" />}
          {lang === 'KO' ? '부팅 복구 시작' : 'START BOOT REPAIR'}
        </button>
      </div>
    </div>
  );
};

export default BootRepairWizardModal;
