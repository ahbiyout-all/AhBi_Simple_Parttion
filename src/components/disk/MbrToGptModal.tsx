import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, XCircle, Terminal, Copy, Check, Play, X, ShieldAlert } from 'lucide-react';
import type { Language } from '@/types';
import type { DiskInfo } from '@/services/diskService';
import { buildMbr2GptScript, formatBytesShort, validateMbr2Gpt } from '@/services/diskOperationsEngine';

interface MbrToGptModalProps {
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

const MbrToGptModal: React.FC<MbrToGptModalProps> = ({
  isOpen,
  lang,
  isLight = false,
  disks,
  onClose,
  onRunOperation
}) => {
  const mbrDisks = useMemo(() => disks.filter((d) => d.PartitionStyle === 'MBR'), [disks]);
  const [selectedDiskNum, setSelectedDiskNum] = useState<number>(
    mbrDisks[0]?.Number ?? disks[0]?.Number ?? 0
  );
  const [allowFullOs, setAllowFullOs] = useState(true);
  const [skipRecovery, setSkipRecovery] = useState(false);
  const [actionMode, setActionMode] = useState<'validate' | 'convert'>('validate');
  const [confirmText, setConfirmText] = useState('');
  const [copied, setCopied] = useState(false);

  const selectedDisk = useMemo(
    () => disks.find((d) => d.Number === selectedDiskNum) || disks[0],
    [disks, selectedDiskNum]
  );

  const validation = useMemo(() => validateMbr2Gpt(selectedDisk), [selectedDisk]);

  const script = useMemo(
    () =>
      buildMbr2GptScript({
        diskNumber: selectedDisk?.Number ?? selectedDiskNum,
        action: actionMode,
        allowFullOs,
        skipRecovery
      }),
    [selectedDisk, selectedDiskNum, actionMode, allowFullOs, skipRecovery]
  );

  if (!isOpen) return null;

  const phrase = `CONVERT DISK ${selectedDisk?.Number ?? selectedDiskNum}`;
  const isUnlocked =
    actionMode === 'validate' ||
    (validation.canConvert && confirmText.trim().toUpperCase() === phrase);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(script.ps);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore
    }
  };

  const handleExecute = () => {
    if (!selectedDisk) return;
    onRunOperation({
      title:
        actionMode === 'validate'
          ? `MBR2GPT Validate (Disk ${selectedDisk.Number})`
          : `MBR2GPT Convert (Disk ${selectedDisk.Number})`,
      source: `Disk ${selectedDisk.Number} (MBR)`,
      destination: actionMode === 'validate' ? 'Dry-Run Validation' : `Disk ${selectedDisk.Number} (GPT)`,
      command: { ps: script.ps, cmd: script.cmd },
      isHighRisk: actionMode === 'convert'
    });
  };

  return (
    <div className={`flex flex-col h-full overflow-hidden ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-900 text-slate-100'}`}>
      <div className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400">
            <ArrowLeftRight className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black">
              {lang === 'KO' ? '무손실 MBR → GPT 변환 마법사 (MBR2GPT)' : 'Non-Destructive MBR → GPT Conversion (MBR2GPT)'}
            </h3>
            <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {lang === 'KO'
                ? 'Windows 11 / UEFI 전환을 위해 데이터를 유지한 채 파티션 스타일을 검사·변환합니다.'
                : 'Validates and converts an OS disk from MBR to GPT without wiping user data.'}
            </p>
          </div>
        </div>
        <button onClick={onClose} className={`p-2 rounded-lg ${isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-white/10 text-slate-400'}`}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
        {/* Disk selector & Mode */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className={`p-3.5 rounded-xl border space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
            <label className="text-[10px] font-black uppercase tracking-wider opacity-70">
              {lang === 'KO' ? '대상 디스크 선택' : 'Select Target Disk'}
            </label>
            <select
              value={selectedDisk?.Number ?? 0}
              onChange={(e) => {
                setSelectedDiskNum(Number(e.target.value));
                setConfirmText('');
              }}
              className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-none ${
                isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-white/15 text-white'
              }`}
            >
              {disks.map((d) => (
                <option key={d.Number} value={d.Number}>
                  Disk {d.Number} — {d.FriendlyName} ({d.PartitionStyle}, {formatBytesShort(d.Size)})
                </option>
              ))}
            </select>
          </div>

          <div className={`p-3.5 rounded-xl border space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
            <label className="text-[10px] font-black uppercase tracking-wider opacity-70">
              {lang === 'KO' ? '실행 모드' : 'Execution Mode'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setActionMode('validate')}
                className={`py-2 px-3 rounded-lg text-xs font-bold border transition-colors ${
                  actionMode === 'validate'
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : isLight ? 'border-slate-300 text-slate-700' : 'border-white/15 text-slate-300'
                }`}
              >
                {lang === 'KO' ? '사전 검증 (/validate)' : 'Validate Only'}
              </button>
              <button
                onClick={() => setActionMode('convert')}
                className={`py-2 px-3 rounded-lg text-xs font-bold border transition-colors ${
                  actionMode === 'convert'
                    ? 'bg-amber-600 text-white border-amber-500'
                    : isLight ? 'border-slate-300 text-slate-700' : 'border-white/15 text-slate-300'
                }`}
              >
                {lang === 'KO' ? '실제 변환 (/convert)' : 'Convert to GPT'}
              </button>
            </div>
          </div>
        </div>

        {/* Options */}
        <div className={`p-3.5 rounded-xl border flex flex-wrap gap-5 text-xs ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/40 border-white/10'}`}>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={allowFullOs} onChange={(e) => setAllowFullOs(e.target.checked)} className="rounded text-sky-500" />
            <span>{lang === 'KO' ? '실행 중인 Windows에서 허용 (/allowFullOS)' : 'Allow Full OS (/allowFullOS)'}</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={skipRecovery} onChange={(e) => setSkipRecovery(e.target.checked)} className="rounded text-sky-500" />
            <span>{lang === 'KO' ? '복구 파티션 생성 건너뛰기 (/skipRecovery)' : 'Skip Recovery Partition (/skipRecovery)'}</span>
          </label>
        </div>

        {/* Pre-flight checklist */}
        <div className={`rounded-xl border divide-y ${isLight ? 'bg-white border-slate-200 divide-slate-100' : 'bg-slate-800/40 border-white/10 divide-white/5'}`}>
          <div className="px-4 py-2.5 text-[10px] font-black uppercase tracking-wider opacity-70">
            {lang === 'KO' ? '사전 호환성 체크리스트' : 'Pre-Flight Compatibility Checklist'}
          </div>
          {validation.checks.map((c) => (
            <div key={c.id} className="px-4 py-2.5 flex items-start gap-2.5 text-xs">
              {c.passed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="flex-1">
                <p className="font-bold">{lang === 'KO' ? c.labelKo : c.labelEn}</p>
                <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                  {lang === 'KO' ? c.detailKo : c.detailEn}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Real-world mbr2gpt.exe prerequisites */}
        <div className={`p-3.5 rounded-xl border text-[11px] leading-relaxed space-y-1 ${
          isLight ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-sky-500/10 border-sky-500/25 text-sky-200/90'
        }`}>
          <p className="font-bold text-sky-400">
            {lang === 'KO' ? 'mbr2gpt.exe 필수 사전 조건' : 'mbr2gpt.exe Prerequisites'}
          </p>
          <p>
            {lang === 'KO'
              ? '• Windows 10 1703+ 환경 필요 · BitLocker 해제/일시중지 필수 · 주 파티션 최대 3개 · 최소 100MB 여유(또는 축소 가능) 공간 필요 · 복구 파티션(WinRE) 구조 제약이 있으면 실패할 수 있습니다 · 변환 후 BIOS/UEFI 설정을 Legacy/CSM에서 UEFI로 전환해야 부팅됩니다.'
              : '• Requires Windows 10 1703+ · Suspend or disable BitLocker first · Max 3 primary partitions · At least 100MB free/shrinkable space · Non-standard Recovery partition layouts may fail · Switch BIOS/CSM to UEFI after conversion to boot.'}
          </p>
        </div>

        {/* Live Command Preview */}
        <div className="rounded-xl border border-white/10 bg-slate-950 text-slate-100 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-mono text-sky-400">
              <Terminal className="w-3.5 h-3.5" /> Live MBR2GPT Command
            </span>
            <button onClick={handleCopy} className="flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold">
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copied ? (lang === 'KO' ? '복사됨' : 'Copied') : (lang === 'KO' ? '복사' : 'Copy')}
            </button>
          </div>
          <div className="px-3.5 py-1.5 border-b border-white/10 bg-white/[0.03] text-[10px] font-mono text-slate-400">
            CMD: <span className="text-amber-300">{script.cmd}</span>
          </div>
          <pre className="p-3.5 text-[11px] font-mono leading-relaxed overflow-x-auto whitespace-pre-wrap">
            {script.ps}
          </pre>
        </div>

        {/* Typed confirmation for convert */}
        {actionMode === 'convert' && (
          <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
              <ShieldAlert className="w-4 h-4" />
              <span>
                {lang === 'KO'
                  ? `변환 후 펌웨어(BIOS)를 Legacy/CSM에서 UEFI로 변경해야 부팅됩니다. 계속하려면 "${phrase}" 입력:`
                  : `Switch BIOS/UEFI firmware to UEFI after conversion. Type "${phrase}" to unlock:`}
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
        )}
      </div>

      <div className={`px-5 py-3.5 border-t flex items-center justify-end gap-2.5 shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <button onClick={onClose} className={`px-4 py-2 rounded-xl text-xs font-bold border ${isLight ? 'border-slate-300' : 'border-white/10'}`}>
          {lang === 'KO' ? '닫기' : 'Close'}
        </button>
        <button
          disabled={!isUnlocked}
          onClick={handleExecute}
          className={`px-5 py-2 rounded-xl text-xs font-black flex items-center gap-2 ${
            !isUnlocked
              ? 'bg-slate-600/40 text-slate-400 cursor-not-allowed'
              : actionMode === 'validate'
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-amber-600 hover:bg-amber-500 text-white'
          }`}
        >
          <Play className="w-3.5 h-3.5" />
          <span>{actionMode === 'validate' ? (lang === 'KO' ? '드라이런 검증 실행' : 'Run Validation') : (lang === 'KO' ? 'GPT 변환 실행' : 'Run Convert')}</span>
        </button>
      </div>
    </div>
  );
};

export default MbrToGptModal;
