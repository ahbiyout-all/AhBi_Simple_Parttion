import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Copy,
  Download,
  Check,
  ArrowRight,
  DatabaseBackup,
  X,
  FileCode2,
  Layers
} from 'lucide-react';
import type { Language } from '@/types';
import type { DiskInfo } from '@/services/diskService';
import {
  applyPendingOpsToDisks,
  buildCombinedScript,
  computeDiskSegments,
  describePendingOp,
  type PendingPartitionOp,
  type PreviewDiskInfo
} from '@/services/partitionPendingEngine';
import {
  analyzePendingRisk,
  buildAutoBackupScript,
  formatBytesShort
} from '@/services/diskOperationsEngine';

interface PendingChangesDiffModalProps {
  isOpen: boolean;
  lang: Language;
  isLight?: boolean;
  isMock?: boolean;
  disks: DiskInfo[];
  pendingOps: PendingPartitionOp[];
  onClose: () => void;
  onConfirmApply: (options: { autoBackup: boolean }) => void;
}

type ScriptTab = 'summary' | 'ps' | 'diskpart' | 'cmd';

const PendingChangesDiffModal: React.FC<PendingChangesDiffModalProps> = ({
  isOpen,
  lang,
  isLight = false,
  isMock = false,
  disks,
  pendingOps,
  onClose,
  onConfirmApply
}) => {
  const [scriptTab, setScriptTab] = useState<ScriptTab>('summary');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [typedConfirm, setTypedConfirm] = useState('');

  const risk = useMemo(() => analyzePendingRisk(disks, pendingOps), [disks, pendingOps]);
  const [autoBackup, setAutoBackup] = useState<boolean>(true);

  const previewDisks = useMemo<PreviewDiskInfo[]>(
    () => applyPendingOpsToDisks(disks, pendingOps, true),
    [disks, pendingOps]
  );

  const affectedBeforeAfter = useMemo(() => {
    const affected = new Set(pendingOps.map((o) => o.disk));
    return disks
      .filter((d) => affected.has(d.Number))
      .map((before) => ({
        before: before as PreviewDiskInfo,
        after: previewDisks.find((p) => p.Number === before.Number) || (before as PreviewDiskInfo)
      }));
  }, [disks, previewDisks, pendingOps]);

  const combined = useMemo(
    () => buildCombinedScript(pendingOps, disks),
    [pendingOps, disks]
  );

  const backupScript = useMemo(
    () => buildAutoBackupScript(risk.affectedDisks),
    [risk.affectedDisks]
  );

  const diskpartFullText = useMemo(() => {
    if (combined.diskpartScripts.length === 0) {
      return 'rem No DiskPart script steps generated for these operations.';
    }
    return combined.diskpartScripts
      .map((s, idx) => `rem [${idx + 1}/${combined.diskpartScripts.length}] ${s.label}\n${s.commands.join('\n')}`)
      .join('\n\n');
  }, [combined.diskpartScripts]);

  const psFullText = useMemo(() => {
    if (!autoBackup) return combined.ps;
    return `# === STEP 0: AUTO-BACKUP BCD & PARTITION TABLE ===\n${backupScript.ps}\n\n# === STEP 1..N: PENDING OPERATIONS ===\n${combined.ps}`;
  }, [autoBackup, backupScript.ps, combined.ps]);

  const cmdFullText = useMemo(() => {
    if (!autoBackup) return combined.cmd;
    return `${backupScript.cmd} && ${combined.cmd}`;
  }, [autoBackup, backupScript.cmd, combined.cmd]);

  if (!isOpen) return null;

  const isConfirmMatch =
    !risk.requiresTypedConfirmation ||
    typedConfirm.trim().toUpperCase() === risk.confirmationPhrase.toUpperCase();

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const handleDownload = (filename: string, content: string) => {
    try {
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // Ignore download errors
    }
  };

  const riskBadgeClass =
    risk.tier === 'critical'
      ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
      : risk.tier === 'high'
        ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
        : risk.tier === 'medium'
          ? 'bg-sky-500/15 text-sky-500 border-sky-500/30'
          : 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30';

  const getSegmentColor = (part: any, isAfter: boolean) => {
    if (!part) return isLight ? 'bg-slate-200 border-slate-300 text-slate-600' : 'bg-slate-800/70 border-white/10 text-slate-500';
    if (isAfter && part.pendingStatus === 'created') return isLight ? 'bg-emerald-100 border-emerald-400 text-emerald-900' : 'bg-emerald-500/25 border-emerald-400 text-emerald-200';
    if (isAfter && part.pendingStatus === 'formatted') return isLight ? 'bg-amber-100 border-amber-400 text-amber-900' : 'bg-amber-500/25 border-amber-400 text-amber-200';
    if (isAfter && part.pendingStatus === 'resized') return isLight ? 'bg-sky-100 border-sky-400 text-sky-900' : 'bg-sky-500/25 border-sky-400 text-sky-200';
    if (isAfter && part.pendingStatus === 'batch') return isLight ? 'bg-indigo-100 border-indigo-400 text-indigo-900' : 'bg-indigo-500/25 border-indigo-400 text-indigo-200';
    if (part.IsBoot || part.IsSystem) return isLight ? 'bg-indigo-100 border-indigo-300 text-indigo-800' : 'bg-indigo-600/25 border-indigo-500/40 text-indigo-200';
    return isLight ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-slate-700/60 border-white/15 text-slate-200';
  };

  const renderDiskBar = (disk: PreviewDiskInfo, isAfter: boolean) => {
    const segments = computeDiskSegments(disk);
    const total = Math.max(1, disk.Size || 1);
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] font-mono">
          <span className={`font-bold ${isAfter ? 'text-indigo-400' : isLight ? 'text-slate-600' : 'text-slate-400'}`}>
            {isAfter ? (lang === 'KO' ? '적용 후 (AFTER)' : 'AFTER') : (lang === 'KO' ? '현재 (BEFORE)' : 'BEFORE')} · {disk.PartitionStyle}
          </span>
          <span className="text-slate-500">
            {formatBytesShort(disk.Size)} · {disk.partitions.length} {lang === 'KO' ? '파티션' : 'parts'}
          </span>
        </div>
        <div className={`flex h-9 w-full rounded-lg overflow-hidden border ${isLight ? 'border-slate-300 bg-slate-100' : 'border-white/10 bg-black/40'}`}>
          {segments.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[10px] text-slate-500 font-mono">
              {lang === 'KO' ? '비할당 (전체)' : 'Unallocated'}
            </div>
          ) : (
            segments.map((seg, idx) => {
              const weight = Math.max(6, (seg.size / total) * 100);
              const isUnalloc = seg.kind === 'unallocated';
              const p = seg.partition;
              const label = isUnalloc
                ? lang === 'KO' ? '비할당' : 'Free'
                : `${p?.DriveLetter ? `${p.DriveLetter.replace(':', '')}:` : `#${p?.PartitionNumber}`} ${p?.volume?.FileSystem || ''}`;
              return (
                <div
                  key={`${disk.Number}-${idx}-${isAfter ? 'a' : 'b'}`}
                  style={{ flex: `${weight} 1 0%`, minWidth: '42px' }}
                  title={`${label} (${formatBytesShort(seg.size)})`}
                  className={`flex flex-col items-center justify-center px-1 border-r last:border-r-0 text-[9px] font-bold overflow-hidden ${getSegmentColor(p, isAfter)}`}
                >
                  <span className="truncate max-w-full leading-tight">{label.trim()}</span>
                  <span className="opacity-75 font-mono text-[8px] leading-tight">{formatBytesShort(seg.size)}</span>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const activeScriptText =
    scriptTab === 'ps' ? psFullText : scriptTab === 'diskpart' ? diskpartFullText : scriptTab === 'cmd' ? cmdFullText : combined.summaryLines.join('\n');

  return (
    <div className={`flex flex-col h-full overflow-hidden ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-900 text-slate-100'}`}>
      {/* Header */}
      <div className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className={`p-2 rounded-xl border ${riskBadgeClass}`}>
            {risk.tier === 'low' ? <ShieldCheck className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-black tracking-tight truncate">
                {lang === 'KO' ? '변경 사항 비교 및 드라이런 미리보기' : 'Pending Changes Diff & Dry-Run Preview'}
              </h3>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${riskBadgeClass}`}>
                {risk.tier}
              </span>
              {isMock && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                  {lang === 'KO' ? '샌드박스' : 'SANDBOX'}
                </span>
              )}
            </div>
            <p className={`text-[11px] truncate ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {lang === 'KO'
                ? `대기 작업 ${pendingOps.length}건 · 대상 디스크: ${risk.affectedDisks.map((n) => `Disk ${n}`).join(', ') || '-'}`
                : `${pendingOps.length} staged operation(s) · Target: ${risk.affectedDisks.map((n) => `Disk ${n}`).join(', ') || '-'}`}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className={`p-2 rounded-lg transition-colors ${isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-white/10 text-slate-400'}`}
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
        {/* Risk Reasons */}
        <div className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
          risk.tier === 'critical'
            ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
            : risk.tier === 'high'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
              : isLight ? 'bg-white border-slate-200 text-slate-600' : 'bg-slate-800/40 border-white/10 text-slate-300'
        }`}>
          <p className="text-[10px] font-black uppercase tracking-widest opacity-80">
            {lang === 'KO' ? '안전성 분석 결과' : 'Safety Risk Assessment'}
          </p>
          {(lang === 'KO' ? risk.reasonsKo : risk.reasonsEn).map((r, i) => (
            <p key={i} className="leading-snug">• {r}</p>
          ))}
        </div>

        {/* Before vs After side-by-side */}
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider opacity-75">
            <Layers className="w-3.5 h-3.5 text-indigo-400" />
            <span>{lang === 'KO' ? '적용 전 / 후 파티션 맵 비교' : 'Before vs After Partition Map'}</span>
          </div>
          {affectedBeforeAfter.length === 0 ? (
            <div className={`p-6 rounded-xl border text-center text-xs ${isLight ? 'bg-white border-slate-200 text-slate-500' : 'bg-slate-800/30 border-white/10 text-slate-400'}`}>
              {lang === 'KO' ? '대기 중인 파티션 변경 작업이 없습니다.' : 'No staged partition operations.'}
            </div>
          ) : (
            <div className="space-y-3">
              {affectedBeforeAfter.map(({ before, after }) => (
                <div
                  key={before.Number}
                  className={`p-3.5 rounded-xl border space-y-2.5 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/40 border-white/10'}`}
                >
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-400 font-mono text-[10px]">
                        DISK {before.Number}
                      </span>
                      <span className="truncate">{before.FriendlyName}</span>
                      {before.IsSystemDisk && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 text-[9px] font-black">OS</span>
                      )}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 hidden sm:block" />
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {renderDiskBar(before, false)}
                    {renderDiskBar(after, true)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Live Script Preview Tabs */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl border bg-black/20 border-white/10">
              {(
                [
                  { id: 'summary', label: lang === 'KO' ? '요약' : 'Summary' },
                  { id: 'ps', label: 'PowerShell' },
                  { id: 'diskpart', label: 'DiskPart /s' },
                  { id: 'cmd', label: 'CMD' }
                ] as { id: ScriptTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setScriptTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                    scriptTab === t.id
                      ? 'bg-indigo-600 text-white shadow'
                      : isLight ? 'text-slate-600 hover:bg-slate-200' : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => handleCopy(activeScriptText, scriptTab)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                  isLight ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100' : 'bg-slate-800 border-white/10 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {copiedKey === scriptTab ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === scriptTab ? (lang === 'KO' ? '복사됨' : 'Copied') : (lang === 'KO' ? '복사' : 'Copy')}
              </button>
              <button
                onClick={() =>
                  handleDownload(
                    scriptTab === 'ps' ? 'ahbi_apply_plan.ps1' : scriptTab === 'diskpart' ? 'ahbi_diskpart_plan.txt' : 'ahbi_apply_plan.txt',
                    activeScriptText
                  )
                }
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                  isLight ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100' : 'bg-slate-800 border-white/10 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                {lang === 'KO' ? '저장' : 'Save'}
              </button>
            </div>
          </div>

          {scriptTab === 'summary' ? (
            <div className={`rounded-xl border divide-y ${isLight ? 'bg-white border-slate-200 divide-slate-100' : 'bg-slate-950/60 border-white/10 divide-white/5'}`}>
              {pendingOps.map((op, i) => {
                const desc = describePendingOp(op, lang);
                return (
                  <div key={op.id} className="px-3.5 py-2.5 flex items-center gap-3 text-xs">
                    <span className="w-5 h-5 rounded-full bg-indigo-500/20 text-indigo-400 font-mono text-[10px] font-black flex items-center justify-center shrink-0">
                      {i + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold truncate">{desc.title}</p>
                      <p className="text-[11px] opacity-70 truncate">{desc.detail}</p>
                    </div>
                    <span className="text-[10px] font-mono uppercase opacity-60 shrink-0">Disk {op.disk}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-slate-950 text-slate-100 overflow-hidden">
              <div className="px-3 py-1.5 border-b border-white/10 flex items-center gap-2 text-[10px] font-mono text-slate-400">
                {scriptTab === 'ps' ? <Terminal className="w-3 h-3 text-sky-400" /> : <FileCode2 className="w-3 h-3 text-amber-400" />}
                <span>
                  {scriptTab === 'ps' ? 'PowerShell Execution Plan (live preview)' : scriptTab === 'diskpart' ? 'DiskPart /s Script Blocks' : 'CMD Command Line'}
                </span>
              </div>
              <pre className="p-3.5 text-[11px] font-mono leading-relaxed overflow-x-auto max-h-56 whitespace-pre-wrap break-all">
                {activeScriptText}
              </pre>
            </div>
          )}
        </section>

        {/* Auto-backup toggle & Typed confirmation */}
        <section className={`p-4 rounded-xl border space-y-3 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoBackup}
              onChange={(e) => setAutoBackup(e.target.checked)}
              className="mt-0.5 rounded border-slate-500 text-indigo-600 focus:ring-indigo-500"
            />
            <div className="text-xs">
              <div className="font-bold flex items-center gap-1.5">
                <DatabaseBackup className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {lang === 'KO'
                    ? '적용 전 BCD 및 파티션 테이블 자동 백업 (권장)'
                    : 'Auto-backup BCD & partition table before apply (Recommended)'}
                </span>
              </div>
              <p className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                {lang === 'KO'
                  ? 'WinPE 환경에서는 X:\\Windows\\Temp\\AhBi_Simple_Parttion\\Backups 에, 일반 Windows에서는 %TEMP% 하위에 스냅샷을 저장합니다.'
                  : 'Saves snapshot to X:\\Windows\\Temp\\AhBi_Simple_Parttion\\Backups in WinPE or %TEMP% on live Windows.'}
              </p>
            </div>
          </label>

          {risk.requiresTypedConfirmation && (
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <label className="block text-[11px] font-bold text-rose-400">
                {lang === 'KO'
                  ? `고위험 작업 확인: 계속하려면 정확히 "${risk.confirmationPhrase}" 를 입력하세요`
                  : `High-risk action confirmation: type "${risk.confirmationPhrase}" to unlock Apply`}
              </label>
              <input
                type="text"
                value={typedConfirm}
                onChange={(e) => setTypedConfirm(e.target.value)}
                placeholder={risk.confirmationPhrase}
                autoComplete="off"
                className={`w-full px-3 py-2 rounded-lg border font-mono text-xs outline-none transition-colors ${
                  isConfirmMatch
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                    : isLight
                      ? 'border-rose-300 bg-rose-50 text-slate-900 focus:border-rose-500'
                      : 'border-rose-500/40 bg-black/30 text-white focus:border-rose-400'
                }`}
              />
            </div>
          )}
        </section>
      </div>

      {/* Footer */}
      <div className={`px-5 py-3.5 border-t flex items-center justify-end gap-2.5 shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <button
          onClick={onClose}
          className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors ${
            isLight ? 'border-slate-300 text-slate-700 hover:bg-slate-100' : 'border-white/10 text-slate-300 hover:bg-white/5'
          }`}
        >
          {lang === 'KO' ? '취소 (계속 편집)' : 'Cancel (Keep Editing)'}
        </button>
        <button
          disabled={!isConfirmMatch || pendingOps.length === 0}
          onClick={() => onConfirmApply({ autoBackup })}
          className={`px-5 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 ${
            !isConfirmMatch || pendingOps.length === 0
              ? 'bg-slate-600/40 text-slate-400 cursor-not-allowed'
              : risk.tier === 'critical'
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-500/20'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-500/20'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>
            {isMock
              ? lang === 'KO' ? '샌드박스에 적용' : 'Apply in Sandbox'
              : lang === 'KO' ? '변경 사항 최종 적용' : 'Confirm & Apply'}
          </span>
        </button>
      </div>
    </div>
  );
};

export default PendingChangesDiffModal;
