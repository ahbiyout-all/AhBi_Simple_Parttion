import React, { useMemo, useState } from 'react';
import { Copy as CopyIcon, ArrowRight, Terminal, Check, ShieldAlert, Play, X } from 'lucide-react';
import type { Language } from '@/types';
import type { DiskInfo } from '@/services/diskService';
import { useAppStore } from '@/store/useAppStore';
import {
  buildDiskCloneScript,
  extractUsedDriveLetters,
  formatBytesShort,
  pickFreeDriveLetter,
  sanitizeDriveLetterSimple,
  type CloneMode
} from '@/services/diskOperationsEngine';

interface DiskCloneModalProps {
  isOpen: boolean;
  lang: Language;
  isLight?: boolean;
  disks: DiskInfo[];
  onClose: () => void;
  onRunOperation: (opts: {
    title: string;
    source: string;
    destination: string;
    command: { ps: string; cmd: string };
    isHighRisk: boolean;
  }) => void;
}

const DiskCloneModal: React.FC<DiskCloneModalProps> = ({
  isOpen,
  lang,
  isLight = false,
  disks,
  onClose,
  onRunOperation
}) => {
  const defaultSrc = disks.find((d) => d.IsSystemDisk)?.Number ?? disks[0]?.Number ?? 0;
  const defaultDst = disks.find((d) => d.Number !== defaultSrc)?.Number ?? defaultSrc;

  const usedLetters = useMemo(() => extractUsedDriveLetters(disks), [disks]);
  const firstLetterOfDisk = (diskNum: number) => {
    const d = disks.find((x) => x.Number === diskNum);
    const bootOrC = d?.partitions.find((p) => p.IsBoot || (p.DriveLetter || '').toUpperCase().startsWith('C'));
    const any = d?.partitions.find((p) => sanitizeDriveLetterSimple(p.DriveLetter || p.volume?.DriveLetter));
    return sanitizeDriveLetterSimple(bootOrC?.DriveLetter || any?.DriveLetter || any?.volume?.DriveLetter) || 'C';
  };

  const [sourceDiskNum, setSourceDiskNum] = useState<number>(defaultSrc);
  const [targetDiskNum, setTargetDiskNum] = useState<number>(defaultDst);
  const [sourceLetter, setSourceLetter] = useState<string>(() => firstLetterOfDisk(defaultSrc));
  const [targetLetter, setTargetLetter] = useState<string>(() => pickFreeDriveLetter(usedLetters, ['W', 'V', 'Y']));
  const [mode, setMode] = useState<CloneMode>('os-uefi-clone');
  const [verifyAfterCopy, setVerifyAfterCopy] = useState(true);
  const [confirmText, setConfirmText] = useState('');
  const [copied, setCopied] = useState(false);

  const isWinPE = useAppStore((s) => s.isWinPE);
  const srcDisk = disks.find((d) => d.Number === sourceDiskNum);
  const dstDisk = disks.find((d) => d.Number === targetDiskNum);

  const isSameDisk = sourceDiskNum === targetDiskNum;
  const isSameLetter =
    Boolean(sourceLetter && targetLetter) &&
    sourceLetter.toUpperCase() === targetLetter.toUpperCase();
  const isTargetSystem = !!dstDisk?.IsSystemDisk;
  const isLiveOsClone =
    !isWinPE &&
    mode !== 'data-mirror' &&
    (!!srcDisk?.IsSystemDisk || sourceLetter.toUpperCase() === 'C');
  const srcUsedBytes = useMemo(() => {
    if (!srcDisk) return 0;
    return srcDisk.partitions.reduce((sum, p) => {
      if (p.volume && p.volume.Size > 0) {
        return sum + Math.max(0, p.volume.Size - p.volume.SizeRemaining);
      }
      return sum + (p.Size || 0) * 0.4;
    }, 0);
  }, [srcDisk]);

  const capacityFit = !dstDisk || dstDisk.Size >= srcUsedBytes * 1.05;
  const phrase = `CLONE TO DISK ${targetDiskNum}`;
  const isUnlocked =
    !isSameDisk &&
    !isSameLetter &&
    !isTargetSystem &&
    Boolean(sourceLetter) &&
    Boolean(targetLetter) &&
    capacityFit &&
    confirmText.trim().toUpperCase() === phrase;

  const script = useMemo(
    () =>
      buildDiskCloneScript({
        sourceDisk: sourceDiskNum,
        targetDisk: targetDiskNum,
        sourceLetter,
        targetLetter,
        mode,
        verifyAfterCopy,
        usedLetters
      }),
    [sourceDiskNum, targetDiskNum, sourceLetter, targetLetter, mode, verifyAfterCopy, usedLetters]
  );

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(script.ps);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore
    }
  };

  const handleRun = () => {
    onRunOperation({
      title: `OS Disk Clone (Disk ${sourceDiskNum} → Disk ${targetDiskNum})`,
      source: `Disk ${sourceDiskNum} (${sourceLetter}:\\)`,
      destination: `Disk ${targetDiskNum} (${targetLetter}:\\)`,
      command: { ps: script.ps, cmd: script.cmd },
      isHighRisk: true
    });
  };

  return (
    <div className={`flex flex-col h-full overflow-hidden ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-900 text-slate-100'}`}>
      <div className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
            <CopyIcon className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black">
              {lang === 'KO' ? 'OS 디스크 복제 및 마이그레이션 마법사' : 'OS Disk Clone & Migration Wizard'}
            </h3>
            <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {lang === 'KO'
                ? '대상 디스크 파티션 구성, 볼륨 복제(Robocopy), BCDBoot 부트로더 재구성을 한 번에 수행합니다.'
                : 'Automates target layout, OS volume copy (Robocopy), and BCDBoot rebuild.'}
            </p>
          </div>
        </div>
        <button onClick={onClose} className={`p-2 rounded-lg ${isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-white/10 text-slate-400'}`}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
        {/* Source -> Target Pickers */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-center">
          <div className={`p-3.5 rounded-xl border space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
            <p className="text-[10px] font-black uppercase text-sky-400">{lang === 'KO' ? '원본 디스크 (SOURCE)' : 'SOURCE DISK'}</p>
            <select
              value={sourceDiskNum}
              onChange={(e) => {
                const next = Number(e.target.value);
                setSourceDiskNum(next);
                setSourceLetter(firstLetterOfDisk(next));
              }}
              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
            >
              {disks.map((d) => (
                <option key={d.Number} value={d.Number}>
                  Disk {d.Number} — {d.FriendlyName} ({formatBytesShort(d.Size)})
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2 text-xs">
              <span className="opacity-70">{lang === 'KO' ? '원본 문자:' : 'Source letter:'}</span>
              <input
                value={sourceLetter}
                onChange={(e) => setSourceLetter(e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1))}
                className={`w-12 px-2 py-1 rounded border font-mono text-center ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
              />
              <span className="ml-auto text-[10px] font-mono opacity-70">
                {lang === 'KO' ? '추정 사용량:' : 'Est. used:'} {formatBytesShort(srcUsedBytes)}
              </span>
            </div>
          </div>

          <ArrowRight className="w-5 h-5 text-indigo-400 mx-auto hidden md:block" />

          <div className={`p-3.5 rounded-xl border space-y-2 ${isTargetSystem ? 'border-rose-500/50 bg-rose-500/10' : isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
            <p className="text-[10px] font-black uppercase text-amber-400">{lang === 'KO' ? '대상 디스크 (TARGET · 초기화됨)' : 'TARGET DISK (WIPED)'}</p>
            <select
              value={targetDiskNum}
              onChange={(e) => {
                setTargetDiskNum(Number(e.target.value));
                setConfirmText('');
              }}
              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
            >
              {disks.map((d) => (
                <option key={d.Number} value={d.Number}>
                  Disk {d.Number} — {d.FriendlyName} ({formatBytesShort(d.Size)}){d.IsSystemDisk ? ' [OS]' : ''}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2 text-xs">
              <span className="opacity-70">{lang === 'KO' ? '임시 문자:' : 'Target letter:'}</span>
              <input
                value={targetLetter}
                onChange={(e) => setTargetLetter(e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1))}
                className={`w-12 px-2 py-1 rounded border font-mono text-center ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
              />
              <span className={`ml-auto text-[10px] font-mono ${capacityFit ? 'text-emerald-400' : 'text-rose-400 font-bold'}`}>
                {capacityFit ? (lang === 'KO' ? '용량 충분' : 'Space OK') : (lang === 'KO' ? '용량 부족!' : 'Too small!')}
              </span>
            </div>
          </div>
        </div>

        {/* Mode Selection */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {(
            [
              { id: 'os-uefi-clone', title: lang === 'KO' ? 'UEFI OS 복제 (GPT)' : 'UEFI OS Clone (GPT)', desc: lang === 'KO' ? 'EFI+MSR+Windows+BCDBoot' : 'EFI+MSR+OS+BCDBoot' },
              { id: 'os-mbr-clone', title: lang === 'KO' ? 'Legacy OS 복제 (MBR)' : 'Legacy OS Clone (MBR)', desc: lang === 'KO' ? 'Active System+OS+BCDBoot' : 'Active System+OS+BCDBoot' },
              { id: 'data-mirror', title: lang === 'KO' ? '데이터 미러링 (/MIR)' : 'Data Mirror (/MIR)', desc: lang === 'KO' ? '파티션 유지, 파일 동기화' : 'Keep layout, sync files' }
            ] as { id: CloneMode; title: string; desc: string }[]
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => setMode(m.id)}
              className={`p-3 rounded-xl border text-left transition-all ${
                mode === m.id
                  ? 'border-indigo-500 bg-indigo-500/15'
                  : isLight ? 'bg-white border-slate-200 hover:bg-slate-50' : 'bg-slate-800/40 border-white/10 hover:bg-slate-800/70'
              }`}
            >
              <p className="text-xs font-bold">{m.title}</p>
              <p className="text-[10px] opacity-70 mt-0.5">{m.desc}</p>
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input type="checkbox" checked={verifyAfterCopy} onChange={(e) => setVerifyAfterCopy(e.target.checked)} className="rounded text-indigo-500" />
          <span>{lang === 'KO' ? '복제 후 chkdsk /scan 무결성 검사 실행' : 'Run chkdsk /scan after cloning'}</span>
        </label>

        {/* Live OS Warning when not in WinPE */}
        {isLiveOsClone && (
          <div className={`p-3.5 rounded-xl border text-[11px] leading-relaxed space-y-1 ${
            isLight ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
          }`}>
            <p className="font-bold flex items-center gap-1.5 text-amber-400">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              {lang === 'KO'
                ? '라이브 Windows OS 복제 경고 (VSS 미사용)'
                : 'Live Windows OS Clone Warning (No VSS Snapshot)'}
            </p>
            <p>
              {lang === 'KO'
                ? '현재 실행 중인 OS 볼륨을 Robocopy로 직접 복제하면 잠긴 레지스트리·시스템 파일이 누락되거나 불일치할 수 있습니다. 안정적인 OS 마이그레이션을 위해 WinPE 부팅 후 실행하는 것을 강력히 권장합니다.'
                : 'Cloning a running OS drive with Robocopy without VSS can skip locked registry hives and system files, causing an unbootable target. Boot into WinPE for reliable OS cloning.'}
            </p>
          </div>
        )}

        {/* Live warnings */}
        {(isSameDisk || isSameLetter || isTargetSystem || !capacityFit) && (
          <div className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-400 space-y-1">
            {isSameDisk && <p>• {lang === 'KO' ? '원본과 대상 디스크가 동일할 수 없습니다.' : 'Source and target disks cannot be the same.'}</p>}
            {isSameLetter && <p>• {lang === 'KO' ? '원본과 대상 드라이브 문자가 동일할 수 없습니다.' : 'Source and target drive letters cannot match.'}</p>}
            {isTargetSystem && <p>• {lang === 'KO' ? '현재 실행 중인 OS(시스템) 디스크는 대상 디스크로 잠금 보호됩니다.' : 'System/OS disk is safety-locked as a clone target.'}</p>}
            {!capacityFit && <p>• {lang === 'KO' ? '대상 디스크 용량이 원본 추정 사용량보다 작습니다.' : 'Target disk capacity is smaller than estimated source usage.'}</p>}
          </div>
        )}

        {/* Live Script Preview */}
        <div className="rounded-xl border border-white/10 bg-slate-950 text-slate-100 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-mono text-indigo-300">
              <Terminal className="w-3.5 h-3.5" /> PowerShell Migration Script
            </span>
            <button onClick={handleCopy} className="flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold">
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <CopyIcon className="w-3 h-3" />}
              {copied ? (lang === 'KO' ? '복사됨' : 'Copied') : (lang === 'KO' ? '복사' : 'Copy')}
            </button>
          </div>
          <pre className="p-3.5 text-[11px] font-mono leading-relaxed overflow-x-auto max-h-48 whitespace-pre-wrap">
            {script.ps}
          </pre>
        </div>

        {/* Typed confirmation */}
        <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
            <ShieldAlert className="w-4 h-4" />
            <span>
              {mode === 'data-mirror'
                ? lang === 'KO'
                  ? `대상 ${targetLetter}:\\ 의 여분 파일이 /MIR 로 삭제됩니다. 진행하려면 "${phrase}" 입력:`
                  : `Extra files on ${targetLetter}:\\ will be deleted by /MIR. Type "${phrase}" to unlock:`
                : lang === 'KO'
                  ? `대상 Disk ${targetDiskNum} 데이터가 덮어씌워집니다. 진행하려면 "${phrase}" 입력:`
                  : `Target Disk ${targetDiskNum} will be overwritten. Type "${phrase}" to unlock:`}
            </span>
          </div>
          <input
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={phrase}
            className={`w-full px-3 py-2 rounded-lg border font-mono text-xs outline-none ${
              confirmText.trim().toUpperCase() === phrase
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                : 'border-amber-500/40 bg-black/30 text-white'
            }`}
          />
        </div>
      </div>

      <div className={`px-5 py-3.5 border-t flex justify-end gap-2.5 shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <button onClick={onClose} className={`px-4 py-2 rounded-xl text-xs font-bold border ${isLight ? 'border-slate-300' : 'border-white/10'}`}>
          {lang === 'KO' ? '닫기' : 'Close'}
        </button>
        <button
          disabled={!isUnlocked}
          onClick={handleRun}
          className={`px-5 py-2 rounded-xl text-xs font-black flex items-center gap-2 ${
            !isUnlocked ? 'bg-slate-600/40 text-slate-400 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-500 text-white'
          }`}
        >
          <Play className="w-3.5 h-3.5" />
          <span>{lang === 'KO' ? '디스크 복제 시작' : 'Start Clone'}</span>
        </button>
      </div>
    </div>
  );
};

export default DiskCloneModal;
