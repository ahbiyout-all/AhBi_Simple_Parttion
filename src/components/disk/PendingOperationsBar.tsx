import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Play,
  Redo2,
  RotateCcw,
  Terminal,
  Trash2,
  Undo2,
  X
} from 'lucide-react';
import type { DiskInfo } from '@/services/diskService';
import {
  buildCombinedScript,
  describePendingOp,
  type PendingPartitionOp
} from '@/services/partitionPendingEngine';

interface PendingOperationsBarProps {
  pendingOps: PendingPartitionOp[];
  baseDisks: DiskInfo[];
  lang: 'KO' | 'EN';
  isLight?: boolean;
  isSandboxMode: boolean;
  isApplying: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  redoCount?: number;
  onUndoLast: () => void;
  onRedo?: () => void;
  onRemoveOp: (id: string) => void;
  onClearAll: () => void;
  onApplyAll: () => void;
}

export const PendingOperationsBar: React.FC<PendingOperationsBarProps> = ({
  pendingOps,
  baseDisks,
  lang,
  isLight = false,
  isSandboxMode,
  isApplying,
  canUndo,
  canRedo = false,
  redoCount = 0,
  onUndoLast,
  onRedo,
  onRemoveOp,
  onClearAll,
  onApplyAll
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [scriptTab, setScriptTab] = useState<'ps' | 'cmd'>('ps');

  const compiledScript = useMemo(() => {
    if (pendingOps.length === 0) return { ps: '', cmd: '', summaryLines: [] };
    return buildCombinedScript(pendingOps, baseDisks);
  }, [pendingOps, baseDisks]);

  if (pendingOps.length === 0) {
    if (!canRedo || !onRedo) return null;
    return (
      <div
        className={`rounded-2xl border px-4 py-2.5 flex items-center justify-between gap-3 ${
          isLight
            ? 'bg-slate-50 border-slate-200 text-slate-700'
            : 'bg-slate-900/50 border-white/10 text-slate-300'
        }`}
      >
        <span className="text-xs font-medium">
          {lang === 'KO'
            ? `되돌린 작업 ${redoCount}건을 다시 실행할 수 있습니다.`
            : `${redoCount} undone ${redoCount === 1 ? 'operation' : 'operations'} available to redo.`}
        </span>
        <button
          type="button"
          onClick={onRedo}
          disabled={isApplying}
          title={lang === 'KO' ? '다시 실행 (Ctrl+Y)' : 'Redo (Ctrl+Y)'}
          className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
            isLight
              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              : 'bg-slate-800 border-white/10 text-slate-200 hover:bg-slate-700'
          }`}
        >
          <Redo2 className="w-3.5 h-3.5" />
          <span>{lang === 'KO' ? '다시 실행' : 'Redo'}</span>
        </button>
      </div>
    );
  }

  const highRiskCount = pendingOps.filter(
    (op) => describePendingOp(op, lang).risk === 'high'
  ).length;

  return (
    <div
      className={`rounded-2xl border transition-colors ${
        isLight
          ? 'bg-amber-50/90 border-amber-300 text-slate-900'
          : 'bg-amber-950/25 border-amber-500/35 text-slate-100'
      }`}
    >
      {/* Top Action Summary Row */}
      <div className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-mono text-xs font-black tabular-nums border ${
              isLight
                ? 'bg-amber-600 text-white border-amber-700'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
            }`}
          >
            {pendingOps.length}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h4
                className={`text-xs sm:text-sm font-black tracking-tight ${
                  isLight ? 'text-slate-900' : 'text-white'
                }`}
              >
                {lang === 'KO'
                  ? `대기 중인 파티션 변경 작업 ${pendingOps.length}건`
                  : `${pendingOps.length} Pending Partition ${
                      pendingOps.length === 1 ? 'Operation' : 'Operations'
                    }`}
              </h4>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  isLight ? 'text-amber-800' : 'text-amber-300/90'
                }`}
              >
                {isSandboxMode
                  ? lang === 'KO'
                    ? '샌드박스 미리보기 활성'
                    : 'Sandbox Preview Active'
                  : lang === 'KO'
                  ? '일괄 실행 전 미리보기 상태'
                  : 'Staged Before Execution'}
                {highRiskCount > 0 &&
                  ` · ${
                    lang === 'KO'
                      ? `고위험 ${highRiskCount}건`
                      : `${highRiskCount} Destructive`
                  }`}
              </span>
            </div>
            <p
              className={`text-[11px] truncate mt-0.5 ${
                isLight ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              {(() => {
                const last = describePendingOp(
                  pendingOps[pendingOps.length - 1],
                  lang
                );
                return `${lang === 'KO' ? '최근 항목' : 'Latest'}: ${last.title} (${last.detail})`;
              })()}
            </p>
          </div>
        </div>

        {/* Queue Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
              isLight
                ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                : 'bg-slate-900/70 border-white/10 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? '작업 목록 & 스크립트' : 'Queue & Script'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onUndoLast}
            disabled={isApplying || canUndo === false}
            title={lang === 'KO' ? '실행 취소 (Ctrl+Z)' : 'Undo (Ctrl+Z)'}
            className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer ${
              isLight
                ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                : 'bg-slate-900/70 border-white/10 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? '실행 취소' : 'Undo'}</span>
          </button>

          {onRedo && (
            <button
              type="button"
              onClick={onRedo}
              disabled={isApplying || !canRedo}
              title={lang === 'KO' ? '다시 실행 (Ctrl+Y)' : 'Redo (Ctrl+Y)'}
              className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-colors disabled:opacity-35 cursor-pointer ${
                isLight
                  ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'bg-slate-900/70 border-white/10 text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>{lang === 'KO' ? '다시 실행' : 'Redo'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClearAll}
            disabled={isApplying}
            title={lang === 'KO' ? '대기열 모두 비우기' : 'Discard All Staged Changes'}
            className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
              isLight
                ? 'bg-white border-rose-200 text-rose-700 hover:bg-rose-50'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-300 hover:bg-rose-500/20'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? '전체 취소' : 'Discard'}</span>
          </button>

          <button
            type="button"
            onClick={onApplyAll}
            disabled={isApplying}
            className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors active:scale-95 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>
              {isApplying
                ? lang === 'KO'
                  ? '적용 중...'
                  : 'Applying...'
                : lang === 'KO'
                ? `변경 사항 적용 (${pendingOps.length})`
                : `Apply Changes (${pendingOps.length})`}
            </span>
          </button>
        </div>
      </div>

      {/* Expandable Step List + Generated Script Inspector */}
      {isExpanded && (
        <div
          className={`border-t px-4 py-4 grid grid-cols-1 lg:grid-cols-2 gap-4 ${
            isLight
              ? 'border-amber-200 bg-white/80'
              : 'border-white/10 bg-slate-950/50'
          }`}
        >
          {/* Left: Ordered Operation List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span
                className={`text-[11px] font-black uppercase tracking-wider ${
                  isLight ? 'text-slate-700' : 'text-slate-300'
                }`}
              >
                {lang === 'KO' ? '실행 순서 대기열' : 'Staged Execution Order'}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {pendingOps.length} {lang === 'KO' ? '단계' : 'steps'}
              </span>
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
              {pendingOps.map((op, index) => {
                const desc = describePendingOp(op, lang);
                return (
                  <div
                    key={op.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                      isLight
                        ? 'bg-slate-50 border-slate-200'
                        : 'bg-slate-900/70 border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                          desc.risk === 'high'
                            ? isLight
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-rose-500/20 text-rose-300'
                            : desc.risk === 'medium'
                            ? isLight
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-amber-500/20 text-amber-300'
                            : isLight
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-blue-500/20 text-blue-300'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`font-bold truncate ${
                            isLight ? 'text-slate-900' : 'text-white'
                          }`}
                        >
                          {desc.title}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {desc.detail}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveOp(op.id)}
                      disabled={isApplying}
                      title={lang === 'KO' ? '이 단계 제거' : 'Remove step'}
                      className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                        isLight
                          ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                          : 'text-slate-500 hover:text-rose-400 hover:bg-white/5'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Live PowerShell / DiskPart Script Preview */}
          <div className="space-y-2 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[11px] font-black uppercase tracking-wider ${
                  isLight ? 'text-slate-700' : 'text-slate-300'
                }`}
              >
                {lang === 'KO' ? '생성된 실행 스크립트 미리보기' : 'Generated Command Preview'}
              </span>
              <div
                className={`flex p-0.5 rounded-lg border text-[10px] font-bold ${
                  isLight
                    ? 'bg-slate-100 border-slate-200'
                    : 'bg-slate-900 border-white/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setScriptTab('ps')}
                  className={`px-2 py-0.5 rounded-md transition-colors ${
                    scriptTab === 'ps'
                      ? 'bg-indigo-600 text-white'
                      : isLight
                      ? 'text-slate-600 hover:text-slate-900'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  PowerShell
                </button>
                <button
                  type="button"
                  onClick={() => setScriptTab('cmd')}
                  className={`px-2 py-0.5 rounded-md transition-colors ${
                    scriptTab === 'cmd'
                      ? 'bg-indigo-600 text-white'
                      : isLight
                      ? 'text-slate-600 hover:text-slate-900'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  DiskPart / CMD
                </button>
              </div>
            </div>

            <pre
              className={`flex-1 max-h-56 overflow-auto rounded-xl border p-3 text-[11px] font-mono leading-relaxed whitespace-pre-wrap break-all custom-scrollbar ${
                isLight
                  ? 'bg-slate-900 text-slate-100 border-slate-300'
                  : 'bg-black/60 text-emerald-300/90 border-white/10'
              }`}
            >
              {scriptTab === 'ps' ? compiledScript.ps : compiledScript.cmd}
            </pre>

            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                {isSandboxMode
                  ? lang === 'KO'
                    ? '웹 샌드박스 모드: 브라우저 로컬 스토리지에 즉시 영구 반영됩니다.'
                    : 'Web Sandbox: Commits directly to browser local storage state.'
                  : lang === 'KO'
                  ? '적용 시 위 명령들이 순차적으로 관리자 권한으로 실행됩니다.'
                  : 'Executes commands sequentially with elevated privileges on apply.'}
              </span>
              <button
                type="button"
                onClick={onClearAll}
                className="text-rose-500 hover:underline flex items-center gap-1 font-bold"
              >
                <Trash2 className="w-3 h-3" />
                {lang === 'KO' ? '비우기' : 'Clear'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PendingOperationsBar;
