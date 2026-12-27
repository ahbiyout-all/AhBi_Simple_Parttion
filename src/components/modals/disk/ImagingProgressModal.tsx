import React, { useState, useEffect, useRef } from 'react';
import { Terminal, Copy, Download, Check, ArrowDownToLine } from 'lucide-react';
import { SYSTEM_ICONS } from '@/constants';
import { Language } from '@/types';
import { systemApi } from '@/services/systemApi';

interface ImagingProgressModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
  title: string;
  source: string;
  destination: string;
  command: { ps: string; cmd: string };
  runSystemAction: (
    action: string,
    payload?: any,
    description?: string,
    silence?: boolean,
    isHighRisk?: boolean
  ) => Promise<{ success: boolean; output?: string; error?: string }>;
  onComplete: (success: boolean) => void;
  isHighRisk?: boolean;
}

const KILLABLE_TOOLS = [
  { token: 'dism', exe: 'dism.exe' },
  { token: 'vssadmin', exe: 'vssadmin.exe' },
  { token: 'diskpart', exe: 'diskpart.exe' },
  { token: 'bcdboot', exe: 'bcdboot.exe' },
  { token: 'robocopy', exe: 'robocopy.exe' },
  { token: 'chkdsk', exe: 'chkdsk.exe' },
  { token: 'mbr2gpt', exe: 'mbr2gpt.exe' },
  { token: 'cipher', exe: 'cipher.exe' }
];

function extractLastPercent(text: string): number | null {
  const matches = text.match(/(\d{1,3}(?:\.\d+)?)\s*%/g);
  if (!matches || matches.length === 0) return null;
  const last = parseFloat(matches[matches.length - 1].replace('%', '').trim());
  if (!Number.isFinite(last)) return null;
  return Math.max(0, Math.min(100, last));
}

function nowStamp(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

const ImagingProgressModal: React.FC<ImagingProgressModalProps> = ({
  isOpen,
  lang,
  onClose,
  title,
  source,
  destination,
  command,
  runSystemAction,
  onComplete,
  isHighRisk
}) => {
  const [elapsed, setElapsed] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isDone, setIsDone] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isAborting, setIsAborting] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [sawRealPercent, setSawRealPercent] = useState(false);

  const startTimeRef = useRef<number>(Date.now());
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const hasStartedRef = useRef(false);
  const isAbortedRef = useRef(false);
  const completedRef = useRef(false);
  const sawRealPercentRef = useRef(false);

  const appendLog = (line: string) => {
    const clean = line.replace(/\r/g, '').trimEnd();
    if (!clean) return;
    setLogs((prev) => {
      const next = [...prev, `[${nowStamp()}] ${clean}`];
      return next.length > 400 ? next.slice(next.length - 400) : next;
    });
    const pct = extractLastPercent(clean);
    if (pct !== null) {
      sawRealPercentRef.current = true;
      setSawRealPercent(true);
      setProgress(pct);
    }
  };

  useEffect(() => {
    if (autoScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const notifyCompleteOnce = (ok: boolean) => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete(ok);
  };

  const isMock =
    !window.electron && !((window as any).__TAURI__ || (window as any).__TAURI_INTERNALS__);

  const handleAbort = async () => {
    if (isAborting || isDone) return;
    setIsAborting(true);
    isAbortedRef.current = true;
    const cancelMsg = lang === 'KO' ? '작업 취소 요청됨 — 프로세스 트리 종료 중...' : 'Cancel requested — terminating process tree...';
    setError(cancelMsg);
    appendLog(`[CANCEL] ${cancelMsg}`);

    if (isMock) {
      setTimeout(() => {
        if (timerRef.current) clearInterval(timerRef.current);
        if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
        setIsAborting(false);
        setIsDone(true);
        setSuccess(false);
        const abortedMsg =
          lang === 'KO' ? '사용자에 의해 작업이 취소(중단)되었습니다.' : 'Operation cancelled by user.';
        setError(abortedMsg);
        appendLog(`[ABORTED] ${abortedMsg}`);
        notifyCompleteOnce(false);
      }, 650);
    } else {
      if (abortFallbackRef.current) clearTimeout(abortFallbackRef.current);
      abortFallbackRef.current = setTimeout(() => {
        if (!completedRef.current && isAbortedRef.current) {
          setIsAborting(false);
          setIsDone(true);
          setSuccess(false);
          appendLog('[WARN] Process termination signal sent; you may close this window.');
          notifyCompleteOnce(false);
        }
      }, 8000);
      try {
        const targetText = (command?.cmd || command?.ps || '').toLowerCase();
        for (const tool of KILLABLE_TOOLS) {
          const rx = new RegExp(`\\b${tool.token}(?:\\.exe)?\\b`, 'i');
          if (rx.test(targetText)) {
            appendLog(`> taskkill /T /F /IM ${tool.exe}`);
            await systemApi.runCmd(`taskkill /T /F /IM ${tool.exe}`);
          }
        }
      } catch (e: any) {
        appendLog(`[WARN] taskkill error: ${e?.message || e}`);
      }
    }
  };

  const handleCopyLog = async () => {
    try {
      await navigator.clipboard.writeText(logs.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore
    }
  };

  const handleDownloadLog = () => {
    try {
      const blob = new Blob([logs.join('\n')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ahbi_stream_${title.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32)}.log`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (isOpen && !hasStartedRef.current) {
      hasStartedRef.current = true;
      startTimeRef.current = Date.now();
      setElapsed(0);
      setProgress(0);
      setIsDone(false);
      setSuccess(false);
      setError(null);
      setIsAborting(false);
      setLogs([]);
      setSawRealPercent(false);
      isAbortedRef.current = false;
      completedRef.current = false;
      sawRealPercentRef.current = false;

      appendLog(`[START] ${title}`);
      appendLog(`[SRC] ${source}  ->  [DST] ${destination}`);
      if (command?.cmd) {
        appendLog(`[CMD] ${command.cmd.slice(0, 220)}${command.cmd.length > 220 ? ' ...' : ''}`);
      }

      timerRef.current = setInterval(() => {
        setElapsed(Math.floor((Date.now() - startTimeRef.current) / 1000));
      }, 1000);

      if (isMock) {
        appendLog('[SANDBOX] Web preview mode — simulating live stream output...');
        const lowerTitle = `${title} ${command?.cmd || ''}`.toLowerCase();
        const stageLabel = lowerTitle.includes('chkdsk')
          ? 'CHKDSK'
          : lowerTitle.includes('mbr2gpt')
            ? 'MBR2GPT'
            : lowerTitle.includes('wipe')
              ? 'DISKPART'
              : lowerTitle.includes('clone')
                ? 'ROBOCOPY'
                : 'DISM';

        const totalDurationMs = 7000;
        const intervalMs = 250;
        const totalSteps = totalDurationMs / intervalMs;
        let currentStep = 0;

        progressIntervalRef.current = setInterval(() => {
          if (isAbortedRef.current) {
            if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
            return;
          }
          currentStep++;
          const pct = Math.min(100, Math.round((currentStep / totalSteps) * 100));
          setProgress(pct);

          if (currentStep % 3 === 0 || pct === 100) {
            const bar = '='.repeat(Math.floor(pct / 5)).padEnd(20, '.');
            if (stageLabel === 'CHKDSK') {
              appendLog(`Stage ${pct < 40 ? 1 : pct < 80 ? 2 : 3}: [${bar}] ${pct}.0% complete.`);
            } else if (stageLabel === 'MBR2GPT') {
              appendLog(`MBR2GPT: ${pct < 50 ? 'Validating layout geometry' : 'Preparing EFI structures'}... ${pct}.0%`);
            } else {
              appendLog(`${stageLabel}: [${bar}] ${pct}.0%`);
            }
          }

          if (currentStep >= totalSteps) {
            if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
            if (timerRef.current) clearInterval(timerRef.current);
            setProgress(100);
            setIsDone(true);
            setSuccess(true);
            appendLog('[DONE] Sandbox simulation completed successfully (0 errors).');
            notifyCompleteOnce(true);
          }
        }, intervalMs);
      } else {
        // Real mode: gentle indeterminate creep only until real output emits percentages
        progressIntervalRef.current = setInterval(() => {
          if (isAbortedRef.current || sawRealPercentRef.current) return;
          setProgress((prev) => {
            if (prev >= 92) return 92;
            const remaining = 92 - prev;
            return prev + Math.max(0.15, remaining * 0.025);
          });
        }, 1000);

        const execute = async () => {
          try {
            const res = await runSystemAction(
              'disk-imaging-op',
              { cmd: command },
              title.replace(/\s+/g, '_').toUpperCase(),
              false,
              isHighRisk !== undefined ? isHighRisk : true
            );

            if (res.output) {
              res.output.split(/\r?\n/).slice(-120).forEach((ln) => appendLog(ln));
            }

            if (isAbortedRef.current) {
              setSuccess(false);
              const msg =
                lang === 'KO' ? '사용자에 의해 작업이 취소(중단)되었습니다.' : 'Operation cancelled by user.';
              setError(msg);
              appendLog(`[ABORTED] ${msg}`);
              notifyCompleteOnce(false);
            } else if (res.success) {
              setProgress(100);
              setSuccess(true);
              appendLog('[DONE] Process completed with exit code 0.');
              notifyCompleteOnce(true);
            } else {
              setSuccess(false);
              const errMsg = res.error || 'Unknown error occurred';
              setError(errMsg);
              appendLog(`[ERROR] ${errMsg}`);
              notifyCompleteOnce(false);
            }
          } catch (err: any) {
            if (isAbortedRef.current) {
              setSuccess(false);
              const msg =
                lang === 'KO' ? '사용자에 의해 작업이 취소(중단)되었습니다.' : 'Operation cancelled by user.';
              setError(msg);
              appendLog(`[ABORTED] ${msg}`);
              notifyCompleteOnce(false);
            } else {
              const errMsg = err?.message || 'Execution failed';
              setSuccess(false);
              setError(errMsg);
              appendLog(`[EXCEPTION] ${errMsg}`);
              notifyCompleteOnce(false);
            }
          } finally {
            setIsDone(true);
            if (timerRef.current) clearInterval(timerRef.current);
            if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
          }
        };

        execute();
      }
    }

    return () => {
      if (!isOpen) {
        hasStartedRef.current = false;
        if (timerRef.current) clearInterval(timerRef.current);
        if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
        if (abortFallbackRef.current) clearTimeout(abortFallbackRef.current);
      }
    };
    // Intentionally keyed only on isOpen so parent re-renders never reset active execution
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
      if (abortFallbackRef.current) clearTimeout(abortFallbackRef.current);
    };
  }, []);

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  if (!isOpen) return null;

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-white/10 bg-slate-800/60 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`p-2 rounded-xl ${isDone ? (success ? 'bg-emerald-600' : 'bg-rose-600') : 'bg-amber-600 animate-pulse'}`}>
            <SYSTEM_ICONS.HardDrive className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-white tracking-tight text-base truncate">{title}</h3>
            <p className="text-[11px] text-slate-400 font-mono uppercase tracking-tight">
              {isDone
                ? success
                  ? lang === 'KO' ? '작업 완료' : 'Task Completed'
                  : lang === 'KO' ? '작업 실패 / 중단됨' : 'Task Failed / Aborted'
                : isMock
                  ? lang === 'KO' ? '샌드박스 스트리밍 시뮬레이션 중...' : 'Sandbox Streaming Simulation...'
                  : lang === 'KO' ? '실시간 실행 및 로그 스트리밍 중...' : 'Streaming execution in progress...'}
            </p>
          </div>
        </div>
        <div className="text-right shrink-0 ml-3">
          <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">
            {lang === 'KO' ? '경과 시간' : 'ELAPSED'}
          </p>
          <p className="text-lg font-black text-white font-mono leading-tight">{formatTime(elapsed)}</p>
        </div>
      </div>

      <div className="p-5 flex-1 min-h-0 flex flex-col gap-4 bg-black/20 overflow-hidden">
        {/* Source / Destination */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 shrink-0">
          <div className="p-3 bg-slate-800/50 border border-white/5 rounded-xl">
            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-0.5">{lang === 'KO' ? '소스' : 'SOURCE'}</p>
            <p className="text-xs font-bold text-white font-mono truncate">{source}</p>
          </div>
          <div className="p-3 bg-slate-800/50 border border-white/5 rounded-xl">
            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-0.5">{lang === 'KO' ? '대상' : 'DESTINATION'}</p>
            <p className="text-xs font-bold text-white font-mono truncate">{destination}</p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="flex flex-col gap-1.5 shrink-0">
          <div className="flex justify-between items-end">
            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
              {lang === 'KO' ? '진행률' : 'PROGRESS'}
              {sawRealPercent && (
                <span className="ml-2 text-emerald-400 font-mono lowercase">(live parsed)</span>
              )}
            </span>
            <span className="text-lg font-black text-white font-mono">
              {isDone ? (success ? '100%' : 'STOPPED') : `${Math.floor(progress)}%`}
            </span>
          </div>
          <div className="h-3.5 w-full bg-slate-800 rounded-full overflow-hidden border border-white/5">
            <div
              className={`h-full transition-all duration-300 rounded-full ${
                isDone
                  ? success
                    ? 'bg-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.35)]'
                    : 'bg-rose-500 shadow-[0_0_15px_rgba(239,68,68,0.35)]'
                  : 'bg-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.35)]'
              }`}
              style={{ width: isDone ? (success ? '100%' : `${Math.max(4, progress)}%`) : `${progress}%` }}
            />
          </div>
        </div>

        {/* Live Console Stream */}
        <div className="flex-1 min-h-[160px] flex flex-col rounded-xl border border-white/10 bg-slate-950 overflow-hidden">
          <div className="px-3 py-1.5 border-b border-white/10 bg-slate-900/90 flex items-center justify-between gap-2 shrink-0">
            <span className="flex items-center gap-1.5 text-[10px] font-mono text-emerald-400 font-bold">
              <Terminal className="w-3.5 h-3.5" />
              {lang === 'KO' ? `실시간 콘솔 로그 (${logs.length}줄)` : `Live Console Stream (${logs.length} lines)`}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setAutoScroll((v) => !v)}
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                  autoScroll
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'border-white/10 text-slate-400'
                }`}
              >
                <ArrowDownToLine className="w-3 h-3" />
                {lang === 'KO' ? '자동 스크롤' : 'Auto'}
              </button>
              <button
                onClick={handleCopyLog}
                className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border border-white/10 text-slate-300 hover:bg-white/10"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? (lang === 'KO' ? '복사됨' : 'Copied') : (lang === 'KO' ? '복사' : 'Copy')}
              </button>
              <button
                onClick={handleDownloadLog}
                className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border border-white/10 text-slate-300 hover:bg-white/10"
              >
                <Download className="w-3 h-3" />
                .log
              </button>
            </div>
          </div>
          <div
            ref={logContainerRef}
            className="flex-1 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed text-slate-200 space-y-0.5"
          >
            {logs.map((line, idx) => (
              <div
                key={idx}
                className={
                  line.includes('[ERROR]') || line.includes('[EXCEPTION]') || line.includes('[ABORTED]')
                    ? 'text-rose-400'
                    : line.includes('[DONE]')
                      ? 'text-emerald-400 font-bold'
                      : line.includes('[CANCEL]') || line.includes('[WARN]')
                        ? 'text-amber-400'
                        : 'text-slate-300'
                }
              >
                {line}
              </div>
            ))}
          </div>
        </div>

        {error && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl flex items-start gap-2.5 shrink-0">
            <SYSTEM_ICONS.Warning className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <p className="text-xs text-rose-300 leading-relaxed">{error}</p>
          </div>
        )}
      </div>

      <div className="px-5 py-3.5 border-t border-white/10 bg-slate-800/50 flex gap-3 shrink-0">
        {!isDone ? (
          <button
            onClick={handleAbort}
            disabled={isAborting}
            className={`w-full py-3 rounded-xl text-[11px] font-black uppercase tracking-widest transition-all border ${
              isAborting
                ? 'bg-rose-950/20 border-rose-900/30 text-rose-400 cursor-not-allowed'
                : 'bg-rose-600/15 border-rose-500/40 hover:bg-rose-600 hover:text-white text-rose-300 active:scale-[0.99]'
            }`}
          >
            {isAborting
              ? lang === 'KO' ? '프로세스 트리 종료 중...' : 'ABORTING PROCESS TREE...'
              : lang === 'KO' ? '작업 취소 (taskkill /T /F)' : 'CANCEL OPERATION (taskkill /T /F)'}
          </button>
        ) : (
          <button
            onClick={() => {
              notifyCompleteOnce(success);
              onClose();
            }}
            className="w-full py-3 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-[11px] font-black uppercase tracking-widest active:scale-[0.99] transition-all"
          >
            {lang === 'KO' ? '확인 및 닫기' : 'CONFIRM & CLOSE'}
          </button>
        )}
      </div>
    </div>
  );
};

export default ImagingProgressModal;
