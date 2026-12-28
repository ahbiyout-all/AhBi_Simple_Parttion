import React, { useMemo, useState } from 'react';
import { AlignLeft, CheckCircle2, AlertTriangle, Copy, Check, X, Info } from 'lucide-react';
import type { Language } from '@/types';
import type { DiskInfo } from '@/services/diskService';
import {
  auditDiskAlignment,
  buildAlignmentOptimizeScript,
  formatBytesShort,
  type PartitionAlignmentReport
} from '@/services/diskOperationsEngine';

interface DiskAlignmentModalProps {
  isOpen: boolean;
  lang: Language;
  isLight?: boolean;
  disks: DiskInfo[];
  onClose: () => void;
}

const DiskAlignmentModal: React.FC<DiskAlignmentModalProps> = ({
  isOpen,
  lang,
  isLight = false,
  disks,
  onClose
}) => {
  const report = useMemo(() => auditDiskAlignment(disks), [disks]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const selectedRow: PartitionAlignmentReport | null = useMemo(() => {
    if (!selectedKey) return null;
    return report.rows.find((r) => `${r.diskNumber}-${r.partitionNumber}` === selectedKey) || null;
  }, [report.rows, selectedKey]);

  if (!isOpen) return null;

  const activeScript = selectedRow ? buildAlignmentOptimizeScript(selectedRow) : null;

  const handleCopy = async () => {
    if (!activeScript) return;
    try {
      await navigator.clipboard.writeText(activeScript.ps);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className={`flex flex-col h-full overflow-hidden ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-900 text-slate-100'}`}>
      <div className={`px-5 py-4 border-b flex items-center justify-between shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
            <AlignLeft className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black">
              {lang === 'KO' ? '파티션 4K / 1MB 정렬 점검 (읽기 전용 진단)' : '4K / 1MB Alignment Audit (Read-Only)'}
            </h3>
            <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {lang === 'KO'
                ? '시작 오프셋 정렬을 읽기 전용으로 점검합니다. 파티션을 제자리에서 이동하지 않습니다.'
                : 'Read-only inspection of partition starting offsets. Does not move partitions in-place.'}
            </p>
          </div>
        </div>
        <button onClick={onClose} className={`p-2 rounded-lg ${isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-white/10 text-slate-400'}`}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className={`p-3 rounded-xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
            <p className="text-[10px] font-bold uppercase opacity-60">{lang === 'KO' ? '전체 파티션' : 'Total'}</p>
            <p className="text-xl font-black font-mono mt-0.5">{report.totalPartitions}</p>
          </div>
          <div className="p-3 rounded-xl border bg-emerald-500/10 border-emerald-500/25">
            <p className="text-[10px] font-bold uppercase text-emerald-400">1MB {lang === 'KO' ? '정렬 (최적)' : 'Optimal'}</p>
            <p className="text-xl font-black font-mono text-emerald-400 mt-0.5">{report.aligned1mCount}</p>
          </div>
          <div className="p-3 rounded-xl border bg-sky-500/10 border-sky-500/25">
            <p className="text-[10px] font-bold uppercase text-sky-400">4K {lang === 'KO' ? '정렬 (정상)' : 'Aligned'}</p>
            <p className="text-xl font-black font-mono text-sky-400 mt-0.5">{report.aligned4kCount}</p>
          </div>
          <div className={`p-3 rounded-xl border ${report.misalignedCount > 0 ? 'bg-rose-500/10 border-rose-500/30' : isLight ? 'bg-white border-slate-200' : 'bg-slate-800/50 border-white/10'}`}>
            <p className={`text-[10px] font-bold uppercase ${report.misalignedCount > 0 ? 'text-rose-400' : 'opacity-60'}`}>
              {lang === 'KO' ? '비정렬 (주의)' : 'Misaligned'}
            </p>
            <p className={`text-xl font-black font-mono mt-0.5 ${report.misalignedCount > 0 ? 'text-rose-400' : ''}`}>
              {report.misalignedCount}
            </p>
          </div>
        </div>

        {/* Table */}
        <div className={`rounded-xl border overflow-x-auto ${isLight ? 'bg-white border-slate-200' : 'bg-slate-950/50 border-white/10'}`}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className={`border-b text-[10px] uppercase tracking-wider ${isLight ? 'bg-slate-100 border-slate-200 text-slate-600' : 'bg-slate-800/70 border-white/10 text-slate-400'}`}>
                <th className="px-3 py-2.5">{lang === 'KO' ? '디스크 / 파티션' : 'Disk / Part'}</th>
                <th className="px-3 py-2.5">{lang === 'KO' ? '유형' : 'Media'}</th>
                <th className="px-3 py-2.5">{lang === 'KO' ? '크기' : 'Size'}</th>
                <th className="px-3 py-2.5">{lang === 'KO' ? '시작 오프셋 (B)' : 'Offset (Bytes)'}</th>
                <th className="px-3 py-2.5">mod 4K</th>
                <th className="px-3 py-2.5">{lang === 'KO' ? '정렬 상태' : 'Status'}</th>
                <th className="px-3 py-2.5 text-right">{lang === 'KO' ? '조치' : 'Action'}</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-white/5'}`}>
              {report.rows.map((r) => (
                <tr key={`${r.diskNumber}-${r.partitionNumber}`} className={isLight ? 'hover:bg-slate-50' : 'hover:bg-white/5'}>
                  <td className="px-3 py-2.5 font-mono font-bold whitespace-nowrap">
                    D{r.diskNumber}:P{r.partitionNumber}
                    {r.driveLetter && <span className="ml-1.5 text-indigo-400">({r.driveLetter.replace(':', '')}:)</span>}
                    {r.label && <span className="ml-1 font-sans font-normal opacity-70">{r.label}</span>}
                  </td>
                  <td className="px-3 py-2.5 opacity-80">{r.mediaType}</td>
                  <td className="px-3 py-2.5 font-mono">{formatBytesShort(r.sizeBytes)}</td>
                  <td className="px-3 py-2.5 font-mono">{r.offsetBytes.toLocaleString()}</td>
                  <td className={`px-3 py-2.5 font-mono ${r.mod4k === 0 ? 'text-emerald-400' : 'text-rose-400 font-bold'}`}>
                    {r.mod4k}
                  </td>
                  <td className="px-3 py-2.5">
                    {r.status === 'aligned-1m' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" /> 1MB OK
                      </span>
                    )}
                    {r.status === 'aligned-4k' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" /> 4K OK
                      </span>
                    )}
                    {r.status === 'misaligned' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 text-[10px] font-bold">
                        <AlertTriangle className="w-3 h-3" /> {lang === 'KO' ? '비정렬' : 'Misaligned'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      onClick={() => setSelectedKey(`${r.diskNumber}-${r.partitionNumber}`)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                        isLight ? 'border-slate-300 hover:bg-slate-100' : 'border-white/15 hover:bg-white/10'
                      }`}
                    >
                      {lang === 'KO' ? '스크립트' : 'Script'}
                    </button>
                  </td>
                </tr>
              ))}
              {report.rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                    {lang === 'KO' ? '점검할 파티션이 없습니다.' : 'No partitions detected.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Optimization script panel */}
        {selectedRow && activeScript && (
          <div className="rounded-xl border border-indigo-500/30 bg-slate-950 text-slate-100 overflow-hidden">
            <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[11px]">
              <span className="font-mono font-bold text-indigo-300">
                Disk {selectedRow.diskNumber} Partition {selectedRow.partitionNumber} — {lang === 'KO' ? '정렬 확인/최적화 스크립트' : 'Alignment Script'}
              </span>
              <button
                onClick={handleCopy}
                className="flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? (lang === 'KO' ? '복사됨' : 'Copied') : (lang === 'KO' ? '복사' : 'Copy')}
              </button>
            </div>
            <pre className="p-3.5 text-[11px] font-mono leading-relaxed overflow-x-auto whitespace-pre-wrap">
              {activeScript.ps}
            </pre>
          </div>
        )}

        <div className={`p-3 rounded-xl border flex items-start gap-2.5 text-[11px] ${isLight ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-sky-500/10 border-sky-500/20 text-sky-200'}`}>
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-400" />
          <p className="leading-relaxed">
            {lang === 'KO'
              ? 'Windows Vista 이상에서 생성된 파티션은 기본 1MB(1024KB) 정렬됩니다. 비정렬 파티션(mod 4K ≠ 0)은 이 도구에서 직접 이동할 수 없으므로 반드시 백업 후 align=1024 옵션으로 재생성하거나 원클릭 백업/복원을 활용하세요.'
              : 'Partitions created on Windows Vista+ default to 1MB alignment. Misaligned partitions (mod 4K ≠ 0) cannot be shifted in-place here—back up first and recreate with DiskPart align=1024 or use Bare-Metal Backup & Restore.'}
          </p>
        </div>
      </div>

      <div className={`px-5 py-3 border-t flex justify-end shrink-0 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-800/70 border-white/10'}`}>
        <button
          onClick={onClose}
          className={`px-4 py-2 rounded-xl text-xs font-bold border ${isLight ? 'border-slate-300 hover:bg-slate-100' : 'border-white/10 hover:bg-white/10'}`}
        >
          {lang === 'KO' ? '닫기' : 'Close'}
        </button>
      </div>
    </div>
  );
};

export default DiskAlignmentModal;
