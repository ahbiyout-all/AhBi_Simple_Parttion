import React, { useMemo, useState } from 'react';
import { ArchiveRestore, Save, RotateCcw, Terminal, Copy, Check, ShieldAlert, Play, X } from 'lucide-react';
import type { Language } from '@/types';
import type { DiskInfo } from '@/services/diskService';
import { useAppStore } from '@/store/useAppStore';
import {
  buildBareMetalBackupScript,
  buildBareMetalRestoreScript,
  extractUsedDriveLetters,
  formatBytesShort,
  sanitizeBackupName
} from '@/services/diskOperationsEngine';

interface BareMetalBackupModalProps {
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

const BareMetalBackupModal: React.FC<BareMetalBackupModalProps> = ({
  isOpen,
  lang,
  isLight = false,
  disks,
  onClose,
  onRunOperation
}) => {
  const [tab, setTab] = useState<'backup' | 'restore'>('backup');

  // Backup state
  const [srcDrive, setSrcDrive] = useState('C');
  const [dstDir, setDstDir] = useState('D:\\AhBiBackups');
  const [backupName, setBackupName] = useState(() => `WinBackup_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`);
  const [compress, setCompress] = useState<'fast' | 'max'>('fast');
  const [includeBcd, setIncludeBcd] = useState(true);

  // Restore state
  const [wimPath, setWimPath] = useState('D:\\AhBiBackups\\WinBackup.wim');
  const [imageIndex, setImageIndex] = useState(1);
  const [targetDisk, setTargetDisk] = useState<number>(disks.find((d) => !d.IsSystemDisk)?.Number ?? disks[0]?.Number ?? 0);
  const [firmwareMode, setFirmwareMode] = useState<'UEFI' | 'BIOS'>('UEFI');
  const [repartitionDisk, setRepartitionDisk] = useState(true);
  const [targetOsLetter, setTargetOsLetter] = useState('W');
  const [confirmText, setConfirmText] = useState('');
  const [copied, setCopied] = useState(false);

  const isWinPE = useAppStore((s) => s.isWinPE);
  const usedLetters = useMemo(() => extractUsedDriveLetters(disks), [disks]);
  const isLiveOsBackup = tab === 'backup' && !isWinPE && srcDrive.toUpperCase() === 'C';
  const sanitizedFileBase = sanitizeBackupName(backupName, 'Windows_Backup');
  const trimmedDst = dstDir.trim();
  const hasAbsoluteDstDrive = /^[A-Za-z]:\\/.test(trimmedDst) || /^[A-Za-z]:$/.test(trimmedDst);
  const dstDrivePrefix = hasAbsoluteDstDrive ? trimmedDst[0].toUpperCase() : '';
  const sameDriveConflict =
    tab === 'backup' &&
    Boolean(srcDrive) &&
    Boolean(dstDrivePrefix) &&
    dstDrivePrefix === srcDrive.toUpperCase();

  const backupScript = useMemo(
    () =>
      buildBareMetalBackupScript({
        sourceDrive: srcDrive,
        destinationDir: dstDir,
        backupName,
        compress,
        includeBcd
      }),
    [srcDrive, dstDir, backupName, compress, includeBcd]
  );

  const restoreScript = useMemo(
    () =>
      buildBareMetalRestoreScript({
        wimFilePath: wimPath,
        imageIndex,
        targetDisk,
        firmwareMode,
        repartitionDisk,
        targetOsLetter,
        usedLetters
      }),
    [wimPath, imageIndex, targetDisk, firmwareMode, repartitionDisk, targetOsLetter, usedLetters]
  );

  const activeScript = tab === 'backup' ? backupScript : restoreScript;
  const restorePhrase = `RESTORE DISK ${targetDisk}`;
  const targetDiskObj = disks.find((d) => d.Number === targetDisk);
  const isRestoreLocked = tab === 'restore' && repartitionDisk && !!targetDiskObj?.IsSystemDisk;

  const isUnlocked =
    tab === 'backup'
      ? Boolean(srcDrive) && hasAbsoluteDstDrive && !sameDriveConflict
      : !isRestoreLocked &&
        Boolean(targetOsLetter) &&
        wimPath.trim().length > 4 &&
        (!repartitionDisk || confirmText.trim().toUpperCase() === restorePhrase);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeScript.ps);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore
    }
  };

  const handleRun = () => {
    if (tab === 'backup') {
      onRunOperation({
        title: `Bare-Metal Backup (${sanitizedFileBase})`,
        source: `${srcDrive}:\\`,
        destination: `${trimmedDst.replace(/\\+$/, '')}\\${sanitizedFileBase}.wim`,
        command: { ps: backupScript.ps, cmd: backupScript.cmd },
        isHighRisk: false
      });
    } else {
      onRunOperation({
        title: `Bare-Metal Restore (Disk ${targetDisk})`,
        source: `${wimPath} [Index ${imageIndex}]`,
        destination: `Disk ${targetDisk} (${targetOsLetter}:\\ · ${firmwareMode})`,
        command: { ps: restoreScript.ps, cmd: restoreScript.cmd },
        isHighRisk: true
      });
    }
  };

  return (
    <div className={`flex flex-col h-full overflow-hidden ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-900 text-slate-100'}`}>
      <div className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
            <ArchiveRestore className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black">
              {lang === 'KO' ? '원클릭 Windows 백업 및 베어메탈 복원' : 'One-Click Windows Backup & Bare-Metal Restore'}
            </h3>
            <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {lang === 'KO'
                ? 'DISM WIM 이미지 캡처/적용과 BCD 부트로더 백업·재구성을 원클릭으로 처리합니다.'
                : 'Captures/applies DISM WIM images with manifest JSON and automated BCD rebuild.'}
            </p>
          </div>
        </div>
        <button onClick={onClose} className={`p-2 rounded-lg ${isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-white/10 text-slate-400'}`}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl border border-white/10 bg-black/20">
          <button
            onClick={() => setTab('backup')}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
              tab === 'backup' ? 'bg-amber-600 text-white shadow' : isLight ? 'text-slate-600' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? 'OS 백업 (Capture)' : 'Backup OS'}</span>
          </button>
          <button
            onClick={() => setTab('restore')}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
              tab === 'restore' ? 'bg-indigo-600 text-white shadow' : isLight ? 'text-slate-600' : 'text-slate-400 hover:text-white'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? '베어메탈 복원 (Restore)' : 'Bare-Metal Restore'}</span>
          </button>
        </div>

        {tab === 'backup' ? (
          <div className={`p-4 rounded-xl border space-y-3 text-xs ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/40 border-white/10'}`}>
            {isLiveOsBackup && (
              <div className={`p-3 rounded-xl border text-[11px] leading-relaxed space-y-1 ${
                isLight ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
              }`}>
                <p className="font-bold flex items-center gap-1.5 text-amber-400">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  {lang === 'KO'
                    ? '실행 중인 Windows(C:) 캡처 경고 (WinPE 권장)'
                    : 'Running Windows (C:) Capture Warning (Use WinPE)'}
                </p>
                <p>
                  {lang === 'KO'
                    ? '라이브 OS에서 VSS 없이 dism /Capture-Image를 실행하면 잠긴 파일로 인해 실패하거나 불완전한 백업이 생성됩니다. 반드시 WinPE 환경에서 부팅 후 캡처하세요. (내부적으로 WIM 캡처 마법사와 동일한 DISM 엔진을 사용합니다.)'
                    : 'Running dism /Capture-Image on a live OS without VSS fails on locked files or yields inconsistent images. Boot into WinPE to capture reliably. (Uses the same DISM engine as WIM Capture.)'}
                </p>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase opacity-70 mb-1">{lang === 'KO' ? '원본 OS 드라이브' : 'Source OS Drive'}</label>
                <input
                  value={srcDrive}
                  onChange={(e) => setSrcDrive(e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1))}
                  className={`w-full px-3 py-2 rounded-lg border font-mono ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase opacity-70 mb-1">{lang === 'KO' ? '백업 파일 이름' : 'Backup Name'}</label>
                <input
                  value={backupName}
                  onChange={(e) => setBackupName(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border font-mono ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase opacity-70 mb-1">{lang === 'KO' ? '저장 폴더 (다른 드라이브 필수)' : 'Destination Folder (Different Drive)'}</label>
              <input
                value={dstDir}
                onChange={(e) => setDstDir(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg border font-mono ${sameDriveConflict ? 'border-rose-500 bg-rose-500/10' : isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
              />
              {sameDriveConflict && (
                <p className="text-[11px] text-rose-400 font-bold mt-1">
                  {lang === 'KO' ? '원본 드라이브와 동일한 드라이브에는 백업할 수 없습니다.' : 'Destination must be on a different drive than source.'}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-5 pt-1">
              <div className="flex items-center gap-2">
                <span className="opacity-70">{lang === 'KO' ? '압축:' : 'Compression:'}</span>
                <select
                  value={compress}
                  onChange={(e) => setCompress(e.target.value as 'fast' | 'max')}
                  className={`px-2.5 py-1 rounded border text-xs ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
                >
                  <option value="fast">Fast (XPRESS)</option>
                  <option value="max">Max (LZX)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={includeBcd} onChange={(e) => setIncludeBcd(e.target.checked)} className="rounded text-amber-500" />
                <span>{lang === 'KO' ? 'BCD 부트 구성 함께 백업' : 'Include BCD export'}</span>
              </label>
            </div>
          </div>
        ) : (
          <div className={`p-4 rounded-xl border space-y-3 text-xs ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/40 border-white/10'}`}>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_100px] gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase opacity-70 mb-1">{lang === 'KO' ? 'WIM 백업 이미지 경로' : 'WIM Backup Path'}</label>
                <input
                  value={wimPath}
                  onChange={(e) => setWimPath(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border font-mono ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase opacity-70 mb-1">Index</label>
                <input
                  type="number"
                  min={1}
                  value={imageIndex}
                  onChange={(e) => setImageIndex(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className={`w-full px-3 py-2 rounded-lg border font-mono ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase opacity-70 mb-1">{lang === 'KO' ? '대상 디스크' : 'Target Disk'}</label>
                <select
                  value={targetDisk}
                  onChange={(e) => {
                    setTargetDisk(Number(e.target.value));
                    setConfirmText('');
                  }}
                  className={`w-full px-3 py-2 rounded-lg border font-mono ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
                >
                  {disks.map((d) => (
                    <option key={d.Number} value={d.Number}>
                      Disk {d.Number} ({formatBytesShort(d.Size)}){d.IsSystemDisk ? ' [OS]' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase opacity-70 mb-1">{lang === 'KO' ? '부팅 방식' : 'Firmware'}</label>
                <select
                  value={firmwareMode}
                  onChange={(e) => setFirmwareMode(e.target.value as 'UEFI' | 'BIOS')}
                  className={`w-full px-3 py-2 rounded-lg border ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
                >
                  <option value="UEFI">UEFI (GPT)</option>
                  <option value="BIOS">Legacy BIOS (MBR)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase opacity-70 mb-1">{lang === 'KO' ? 'OS 문자' : 'OS Letter'}</label>
                <input
                  value={targetOsLetter}
                  onChange={(e) => setTargetOsLetter(e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1))}
                  className={`w-full px-3 py-2 rounded-lg border font-mono ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={repartitionDisk} onChange={(e) => setRepartitionDisk(e.target.checked)} className="rounded text-indigo-500" />
              <span>{lang === 'KO' ? '복원 전 대상 디스크 자동 초기화 및 표준 파티션 구성' : 'Clean & rebuild standard partition layout before restore'}</span>
            </label>

            {isRestoreLocked && (
              <p className="text-[11px] font-bold text-rose-400">
                {lang === 'KO' ? '실행 중인 OS 디스크는 자동 초기화 복원 대상으로 잠금되어 있습니다. WinPE에서 부팅하세요.' : 'Active OS disk cannot be repartitioned live. Boot into WinPE first.'}
              </p>
            )}

            {repartitionDisk && !isRestoreLocked && (
              <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 space-y-1.5">
                <p className="flex items-center gap-1.5 font-bold text-amber-400">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{lang === 'KO' ? `확인: "${restorePhrase}" 입력` : `Type "${restorePhrase}" to unlock`}</span>
                </p>
                <input
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder={restorePhrase}
                  className="w-full px-3 py-1.5 rounded border border-amber-500/40 bg-black/30 text-white font-mono text-xs outline-none"
                />
              </div>
            )}
          </div>
        )}

        {/* Live script */}
        <div className="rounded-xl border border-white/10 bg-slate-950 text-slate-100 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-mono text-amber-400">
              <Terminal className="w-3.5 h-3.5" /> {tab === 'backup' ? 'DISM Capture Script' : 'Bare-Metal Restore Script'}
            </span>
            <button onClick={handleCopy} className="flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold">
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copied ? (lang === 'KO' ? '복사됨' : 'Copied') : (lang === 'KO' ? '복사' : 'Copy')}
            </button>
          </div>
          <pre className="p-3.5 text-[11px] font-mono leading-relaxed overflow-x-auto max-h-48 whitespace-pre-wrap">
            {activeScript.ps}
          </pre>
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
            !isUnlocked
              ? 'bg-slate-600/40 text-slate-400 cursor-not-allowed'
              : tab === 'backup'
                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white'
          }`}
        >
          <Play className="w-3.5 h-3.5" />
          <span>{tab === 'backup' ? (lang === 'KO' ? '원클릭 백업 시작' : 'Start Backup') : (lang === 'KO' ? '베어메탈 복원 시작' : 'Start Restore')}</span>
        </button>
      </div>
    </div>
  );
};

export default BareMetalBackupModal;
