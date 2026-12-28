import React, { useMemo, useState } from 'react';
import { Eraser, ShieldAlert, Lock, Terminal, Copy, Check, Play, X } from 'lucide-react';
import type { Language } from '@/types';
import type { DiskInfo } from '@/services/diskService';
import {
  buildSecureWipeScript,
  extractUsedDriveLetters,
  formatBytesShort,
  type WipeMethod
} from '@/services/diskOperationsEngine';

interface SecureWipeModalProps {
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

const SecureWipeModal: React.FC<SecureWipeModalProps> = ({
  isOpen,
  lang,
  isLight = false,
  disks,
  onClose,
  onRunOperation
}) => {
  const safeDefault = disks.find((d) => !d.IsSystemDisk)?.Number ?? disks[0]?.Number ?? 0;
  const [targetDiskNum, setTargetDiskNum] = useState<number>(safeDefault);
  const [method, setMethod] = useState<WipeMethod>('zero-fill-1pass');
  const [initAs, setInitAs] = useState<'none' | 'GPT' | 'MBR'>('none');
  const [confirmText, setConfirmText] = useState('');
  const [copied, setCopied] = useState(false);

  const selectedDisk = disks.find((d) => d.Number === targetDiskNum);
  const isSystemLocked = !!selectedDisk?.IsSystemDisk;
  const isSsdOrNvme = Boolean(
    selectedDisk &&
      /ssd|nvme|pcie|m\.2/i.test(
        `${selectedDisk.MediaType || ''} ${selectedDisk.BusType || ''} ${selectedDisk.FriendlyName || ''}`
      )
  );
  const phrase = `WIPE DISK ${targetDiskNum}`;
  const isUnlocked = !isSystemLocked && !!selectedDisk && confirmText.trim().toUpperCase() === phrase;

  const etaMinutes = useMemo(() => {
    const gb = (selectedDisk?.Size || 0) / (1024 * 1024 * 1024);
    if (method === 'quick-clean') return '< 1 min';
    const base = Math.max(1, Math.round(gb / 12)); // ~200MB/s sustained estimate
    return method === 'dod-3pass' ? `~${base * 3} min` : `~${base} min`;
  }, [selectedDisk, method]);

  const usedLetters = useMemo(() => extractUsedDriveLetters(disks), [disks]);

  const script = useMemo(
    () => buildSecureWipeScript({ diskNumber: targetDiskNum, method, initializeAs: initAs, usedLetters }),
    [targetDiskNum, method, initAs, usedLetters]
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

  const handleExecute = () => {
    if (!selectedDisk || isSystemLocked) return;
    onRunOperation({
      title: `Secure Wipe (${method}) — Disk ${targetDiskNum}`,
      source: `Disk ${targetDiskNum} (${selectedDisk.FriendlyName})`,
      destination: method === 'quick-clean' ? 'Partition Table Cleared' : 'Zero-Filled / Destroyed',
      command: { ps: script.ps, cmd: script.cmd },
      isHighRisk: true
    });
  };

  return (
    <div className={`flex flex-col h-full overflow-hidden ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-900 text-slate-100'}`}>
      <div className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${isLight ? 'bg-rose-50 border-rose-200' : 'bg-rose-950/30 border-rose-500/20'}`}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-400">
            <Eraser className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-rose-400">
              {lang === 'KO' ? '디스크 완전 삭제 및 Zero-Fill 유틸리티' : 'Secure Disk Wipe & Zero-Fill Utility'}
            </h3>
            <p className={`text-[11px] ${isLight ? 'text-rose-700' : 'text-rose-200/70'}`}>
              {lang === 'KO'
                ? '폐기·반납·재배포 전 디스크의 모든 섹터를 복구 불가능하게 덮어씁니다.'
                : 'Irreversibly erases disk sectors prior to decommissioning or redeployment.'}
            </p>
          </div>
        </div>
        <button onClick={onClose} className={`p-2 rounded-lg ${isLight ? 'hover:bg-rose-100 text-rose-600' : 'hover:bg-white/10 text-slate-400'}`}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className={`p-3.5 rounded-xl border space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
            <label className="text-[10px] font-black uppercase opacity-70">{lang === 'KO' ? '삭제할 디스크' : 'Target Disk'}</label>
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
                  Disk {d.Number} — {d.FriendlyName} ({formatBytesShort(d.Size)}){d.IsSystemDisk ? ' [LOCKED OS]' : ''}
                </option>
              ))}
            </select>
            {isSystemLocked && (
              <p className="flex items-center gap-1.5 text-[11px] text-rose-400 font-bold">
                <Lock className="w-3.5 h-3.5" />
                {lang === 'KO' ? '시스템(OS) 디스크는 안전 잠금되어 삭제할 수 없습니다.' : 'System/OS disk is safety-locked.'}
              </p>
            )}
          </div>

          <div className={`p-3.5 rounded-xl border space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
            <label className="text-[10px] font-black uppercase opacity-70">{lang === 'KO' ? '완료 후 초기화' : 'Post-Wipe Initialization'}</label>
            <select
              value={initAs}
              onChange={(e) => setInitAs(e.target.value as 'none' | 'GPT' | 'MBR')}
              className={`w-full px-3 py-2 rounded-lg border text-xs ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-white/15'}`}
            >
              <option value="none">{lang === 'KO' ? 'RAW 상태 유지 (미초기화)' : 'Leave Uninitialized (RAW)'}</option>
              <option value="GPT">{lang === 'KO' ? 'GPT로 초기화' : 'Initialize as GPT'}</option>
              <option value="MBR">{lang === 'KO' ? 'MBR로 초기화' : 'Initialize as MBR'}</option>
            </select>
            <p className="text-[10px] font-mono opacity-70">
              {lang === 'KO' ? '예상 소요 시간(SSD 기준):' : 'Est. time (SSD ~200MB/s):'} <strong className="text-amber-400">{etaMinutes}</strong>
            </p>
          </div>
        </div>

        {/* Methods */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {(
            [
              { id: 'quick-clean', title: lang === 'KO' ? '빠른 초기화 (clean)' : 'Quick Clean', desc: lang === 'KO' ? '파티션 테이블만 삭제 (<1분)' : 'Clears partition table only' },
              { id: 'zero-fill-1pass', title: lang === 'KO' ? '1-Pass Zero-Fill (clean all)' : '1-Pass Zero-Fill', desc: lang === 'KO' ? '전 섹터 0x00 덮어쓰기' : 'Writes zeros to every sector' },
              { id: 'dod-3pass', title: lang === 'KO' ? '3-Pass (HDD 전용 / 최선 노력)' : '3-Pass (HDD Only / Best-Effort)', desc: lang === 'KO' ? 'Zero → cipher /w* → Zero' : 'Zero → cipher /w* → Zero' }
            ] as { id: WipeMethod; title: string; desc: string }[]
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => setMethod(m.id)}
              className={`p-3 rounded-xl border text-left transition-all ${
                method === m.id
                  ? 'border-rose-500 bg-rose-500/15'
                  : isLight ? 'bg-white border-slate-200 hover:bg-slate-50' : 'bg-slate-800/40 border-white/10 hover:bg-slate-800/70'
              }`}
            >
              <p className="text-xs font-bold">{m.title}</p>
              <p className="text-[10px] opacity-70 mt-0.5">{m.desc}</p>
            </button>
          ))}
        </div>

        {/* SSD/NVMe & WinPE real-world limitation warning */}
        {(isSsdOrNvme || method !== 'quick-clean') && (
          <div className={`p-3.5 rounded-xl border text-[11px] leading-relaxed space-y-1 ${
            isSsdOrNvme && method !== 'quick-clean'
              ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
              : isLight ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-amber-500/25 bg-amber-500/10 text-amber-200/90'
          }`}>
            <p className="font-bold flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              {isSsdOrNvme
                ? (lang === 'KO' ? 'SSD / NVMe 감지 — 완전 삭제 보증 불가' : 'SSD / NVMe Detected — Erasure Not Guaranteed')
                : (lang === 'KO' ? '실무 주의사항 (SSD/NVMe · WinPE)' : 'Real-World Caveats (SSD/NVMe · WinPE)')}
            </p>
            <p>
              {lang === 'KO'
                ? '• SSD/NVMe는 웨어레벨링·오버프로비저닝 영역 때문에 clean all / cipher /w로 완전 삭제가 보장되지 않으며, 수명(TBW)만 소모합니다. 보안 폐기 시 제조사 NVMe Sanitize / ATA Secure Erase 또는 암호화 키 폐기를 권장합니다.'
                : '• Due to wear-leveling and over-provisioning, clean all / cipher /w cannot guarantee erasure on SSD/NVMe drives and consumes TBW endurance. Use vendor NVMe Sanitize, ATA Secure Erase, or crypto-erase instead.'}
            </p>
            {method === 'dod-3pass' && (
              <p>
                {lang === 'KO'
                  ? '• *WinPE 기본 이미지에는 cipher.exe가 포함되지 않는 경우가 많아 Pass 2가 자동 건너뛰기될 수 있습니다.'
                  : '• *Standard WinPE images often omit cipher.exe, so Pass 2 may be skipped automatically.'}
              </p>
            )}
          </div>
        )}

        {/* Live script */}
        <div className="rounded-xl border border-white/10 bg-slate-950 text-slate-100 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-mono text-rose-400">
              <Terminal className="w-3.5 h-3.5" /> Live Wipe Script
            </span>
            <button onClick={handleCopy} className="flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold">
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copied ? (lang === 'KO' ? '복사됨' : 'Copied') : (lang === 'KO' ? '복사' : 'Copy')}
            </button>
          </div>
          <pre className="p-3.5 text-[11px] font-mono leading-relaxed overflow-x-auto max-h-44 whitespace-pre-wrap">
            {script.ps}
          </pre>
        </div>

        {/* Mandatory typed confirmation */}
        <div className="p-4 rounded-xl border border-rose-500/40 bg-rose-500/10 space-y-2">
          <div className="flex items-center gap-2 text-xs font-black text-rose-400">
            <ShieldAlert className="w-4 h-4" />
            <span>
              {lang === 'KO'
                ? `복구 불가 경고: Disk ${targetDiskNum} 전체 삭제를 승인하려면 "${phrase}" 를 입력하세요`
                : `IRREVERSIBLE ACTION: Type "${phrase}" to unlock Secure Wipe`}
            </span>
          </div>
          <input
            type="text"
            disabled={isSystemLocked}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={phrase}
            className={`w-full px-3 py-2 rounded-lg border font-mono text-xs outline-none ${
              confirmText.trim().toUpperCase() === phrase && !isSystemLocked
                ? 'border-rose-500 bg-rose-500/20 text-white'
                : 'border-rose-500/40 bg-black/40 text-white disabled:opacity-40'
            }`}
          />
        </div>
      </div>

      <div className={`px-5 py-3.5 border-t flex justify-end gap-2.5 shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <button onClick={onClose} className={`px-4 py-2 rounded-xl text-xs font-bold border ${isLight ? 'border-slate-300' : 'border-white/10'}`}>
          {lang === 'KO' ? '취소' : 'Cancel'}
        </button>
        <button
          disabled={!isUnlocked}
          onClick={handleExecute}
          className={`px-5 py-2 rounded-xl text-xs font-black flex items-center gap-2 ${
            !isUnlocked ? 'bg-slate-600/40 text-slate-400 cursor-not-allowed' : 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-500/25'
          }`}
        >
          <Play className="w-3.5 h-3.5" />
          <span>{lang === 'KO' ? '완전 삭제 실행' : 'Execute Wipe'}</span>
        </button>
      </div>
    </div>
  );
};

export default SecureWipeModal;
