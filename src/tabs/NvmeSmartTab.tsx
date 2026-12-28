import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  HeartPulse,
  RefreshCw,
  Thermometer,
  Timer,
  Trash2,
  TrendingUp
} from 'lucide-react';
import { THEMES } from '@/constants';
import { useAppStore } from '@/store/useAppStore';
import type { Language, LogEntry } from '@/types';
import { diskService, type DiskInfo } from '@/services/diskService';
import { formatBytesShort } from '@/services/diskOperationsEngine';
import {
  TEMP_CRIT_C,
  TEMP_WARN_C,
  WEAR_WARN_PCT,
  clearSmartHistory,
  exportSmartHistoryCsv,
  isNvmeDrive,
  loadSmartHistory,
  prefetchRawDrivesList,
  probeDriveSmart,
  resolveHistoryKey,
  type SmartHistoryPoint,
  type SmartSnapshot
} from '@/services/nvmeSmartService';
import { safeStorage } from '@/utils/safeStorage';
import { TemperatureTrendChart, WearLevelTrendChart } from '@/components/smart/SmartTrendCharts';
import { WinpeDialog } from '@/lib/winpeDialog';

interface NvmeSmartTabProps {
  lang: Language;
  addLog?: (msg: string, type?: LogEntry['type']) => void;
}

const DEFAULT_POLL_INTERVAL_MS = 10000;
const POLL_STORAGE_KEY = 'ahbi_nvme_smart_poll_ms_v1';

const POLL_OPTIONS = [
  { labelKo: '수동', labelEn: 'Off', value: 0 },
  { labelKo: '5초', labelEn: '5s', value: 5000 },
  { labelKo: '10초', labelEn: '10s', value: 10000 },
  { labelKo: '15초', labelEn: '15s', value: 15000 },
  { labelKo: '30초', labelEn: '30s', value: 30000 },
  { labelKo: '60초', labelEn: '60s', value: 60000 }
];

const getInitialPollInterval = (): number => {
  const raw = safeStorage.getItem(POLL_STORAGE_KEY);
  if (raw !== null) {
    const parsed = Number(raw);
    if (POLL_OPTIONS.some((opt) => opt.value === parsed)) {
      return parsed;
    }
  }
  return DEFAULT_POLL_INTERVAL_MS;
};

const NvmeSmartTab: React.FC<NvmeSmartTabProps> = ({ lang, addLog }) => {
  const isKo = lang === 'KO';
  const { themeId, hasPowerShellEnv } = useAppStore();
  const isLight = Boolean(THEMES[themeId]?.isLight);

  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [nvmeOnly, setNvmeOnly] = useState<boolean>(false);
  const [selectedDiskNum, setSelectedDiskNum] = useState<number | null>(null);
  const [snapshots, setSnapshots] = useState<Record<number, SmartSnapshot>>({});
  const [histories, setHistories] = useState<Record<string, SmartHistoryPoint[]>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [loadingDisks, setLoadingDisks] = useState<boolean>(true);
  const [scanning, setScanning] = useState<boolean>(false);
  const [bgRefreshing, setBgRefreshing] = useState<boolean>(false);
  const [pollIntervalMs, setPollIntervalMsState] = useState<number>(getInitialPollInterval);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [diskLoadError, setDiskLoadError] = useState<string | null>(null);

  const isScanningRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastUpdatedRef = useRef<number>(0);
  const pollTimerRef = useRef<number | null>(null);
  const hasPowerShellEnvRef = useRef<boolean | null>(hasPowerShellEnv);

  useEffect(() => {
    hasPowerShellEnvRef.current = hasPowerShellEnv;
  }, [hasPowerShellEnv]);

  const setPollIntervalMs = useCallback((value: number) => {
    setPollIntervalMsState(value);
    safeStorage.setItem(POLL_STORAGE_KEY, String(value));
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  const visibleDisks = useMemo(() => {
    const filtered = nvmeOnly ? disks.filter(isNvmeDrive) : disks;
    return filtered;
  }, [disks, nvmeOnly]);

  const activeDisk = useMemo(() => {
    if (visibleDisks.length === 0) return null;
    if (selectedDiskNum !== null) {
      const found = visibleDisks.find((d) => d.Number === selectedDiskNum);
      if (found) return found;
    }
    const firstNvme = visibleDisks.find(isNvmeDrive);
    return firstNvme || visibleDisks[0];
  }, [visibleDisks, selectedDiskNum]);

  const activeKey = activeDisk ? resolveHistoryKey(activeDisk) : null;
  const activeSnapshot = activeDisk ? snapshots[activeDisk.Number] || null : null;
  const activeHistory = activeKey ? histories[activeKey] || [] : [];
  const activeError = activeDisk ? errors[activeDisk.Number] || null : null;

  const scanDrivesTelemetry = useCallback(
    async (targetDisks: DiskInfo[], silent = false) => {
      if (targetDisks.length === 0 || isScanningRef.current) return;
      isScanningRef.current = true;
      if (silent) {
        setBgRefreshing(true);
      } else {
        setScanning(true);
      }

      try {
        // Fetch raw IOCTL drive list once per cycle instead of once per drive
        const prefetchedRawDrives = await prefetchRawDrivesList();
        const nextSnapshots: Record<number, SmartSnapshot> = {};
        const nextErrors: Record<number, string> = {};
        const nextHistories: Record<string, SmartHistoryPoint[]> = {};

        await Promise.all(
          targetDisks.map(async (disk) => {
            const res = await probeDriveSmart(disk, hasPowerShellEnvRef.current, {
              prefetchedRawDrives,
              fastBackground: silent
            });
            const key = resolveHistoryKey(disk);
            nextHistories[key] = loadSmartHistory(key);
            if (res.snapshot) {
              nextSnapshots[disk.Number] = res.snapshot;
            } else if (res.error) {
              nextErrors[disk.Number] = res.error;
            }
          })
        );

        if (!isMountedRef.current) return;

        const hasFreshSnapshot = Object.keys(nextSnapshots).length > 0;
        if (hasFreshSnapshot) {
          setSnapshots((prev) => ({ ...prev, ...nextSnapshots }));
        }
        setErrors((prev) => {
          const merged = { ...prev };
          let changed = false;
          for (const d of targetDisks) {
            if (nextSnapshots[d.Number] && d.Number in merged) {
              delete merged[d.Number];
              changed = true;
            } else if (nextErrors[d.Number] && merged[d.Number] !== nextErrors[d.Number]) {
              merged[d.Number] = nextErrors[d.Number];
              changed = true;
            }
          }
          return changed ? merged : prev;
        });
        setHistories((prev) => ({ ...prev, ...nextHistories }));
        const now = Date.now();
        lastUpdatedRef.current = now;
        if (hasFreshSnapshot) {
          setLastUpdated(now);
        }
      } finally {
        isScanningRef.current = false;
        if (isMountedRef.current) {
          if (silent) {
            setBgRefreshing(false);
          } else {
            setScanning(false);
          }
        }
      }
    },
    []
  );

  const loadDiskListAndScan = useCallback(async () => {
    setLoadingDisks(true);
    setDiskLoadError(null);
    try {
      const res = await diskService.getDiskDetails();
      if (!isMountedRef.current) return;
      if (res.source === 'Error' && res.disks.length === 0) {
        setDisks([]);
        setDiskLoadError(res.error || (isKo ? '물리 디스크 목록을 불러오지 못했습니다.' : 'Failed to enumerate physical disks.'));
        return;
      }
      setDisks(res.disks);
      const initialHist: Record<string, SmartHistoryPoint[]> = {};
      for (const d of res.disks) {
        const k = resolveHistoryKey(d);
        initialHist[k] = loadSmartHistory(k);
      }
      setHistories(initialHist);

      const defaultTarget = res.disks.find(isNvmeDrive) || res.disks[0];
      if (defaultTarget) {
        setSelectedDiskNum((prev) => (prev !== null && res.disks.some((d) => d.Number === prev) ? prev : defaultTarget.Number));
      }
      setLoadingDisks(false);
      await scanDrivesTelemetry(res.disks, false);
    } catch (e: any) {
      if (isMountedRef.current) {
        setDiskLoadError(e?.message || String(e));
      }
    } finally {
      if (isMountedRef.current) {
        setLoadingDisks(false);
      }
    }
  }, [isKo, scanDrivesTelemetry]);

  useEffect(() => {
    loadDiskListAndScan();
  }, [loadDiskListAndScan]);

  // Self-scheduling background refresh (prevents overlapping scans on slow hardware)
  // Pauses when the window is hidden and catches up immediately on visibility restore.
  useEffect(() => {
    if (pollIntervalMs <= 0 || disks.length === 0) {
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const scheduleNext = () => {
      if (cancelled) return;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
      pollTimerRef.current = window.setTimeout(async () => {
        if (cancelled) return;
        if (!document.hidden) {
          await scanDrivesTelemetry(disks, true);
        }
        scheduleNext();
      }, pollIntervalMs);
    };

    const handleVisibilityChange = () => {
      if (cancelled || document.hidden) return;
      if (Date.now() - lastUpdatedRef.current >= pollIntervalMs) {
        void scanDrivesTelemetry(disks, true).finally(() => scheduleNext());
      }
    };

    scheduleNext();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [pollIntervalMs, disks, scanDrivesTelemetry]);

  const handleClearHistory = async () => {
    if (!activeDisk || !activeKey) return;
    const ok = await WinpeDialog.confirm(
      isKo
        ? `Disk ${activeDisk.Number} (${activeDisk.FriendlyName})의 저장된 SMART 추이 기록을 모두 삭제하시겠습니까?`
        : `Clear all saved S.M.A.R.T. trend history for Disk ${activeDisk.Number} (${activeDisk.FriendlyName})?`,
      isKo ? '추이 기록 초기화' : 'Clear Trend History'
    );
    if (!ok) return;
    clearSmartHistory(activeKey);
    setHistories((prev) => ({ ...prev, [activeKey]: [] }));
    addLog?.(
      isKo
        ? `[SMART] Disk ${activeDisk.Number} 추이 기록이 초기화되었습니다.`
        : `[SMART] Cleared trend history for Disk ${activeDisk.Number}.`,
      'info'
    );
  };

  const handleExportCsv = () => {
    if (!activeDisk || activeHistory.length === 0) return;
    exportSmartHistoryCsv(activeDisk.Number, activeDisk.FriendlyName, activeHistory);
    addLog?.(
      isKo
        ? `[SMART] Disk ${activeDisk.Number} 추이 CSV 내보내기 완료 (${activeHistory.length}건)`
        : `[SMART] Exported ${activeHistory.length} samples to CSV for Disk ${activeDisk.Number}.`,
      'success'
    );
  };

  const anyPreview = useMemo(
    () => Object.values(snapshots).some((s) => s.source === 'preview'),
    [snapshots]
  );

  const cardSurface = isLight
    ? 'bg-white border-slate-200 text-slate-900 shadow-sm'
    : 'bg-slate-900/60 border-white/10 text-slate-100';
  const mutedText = isLight ? 'text-slate-500' : 'text-slate-400';

  const healthMeta = (snap: SmartSnapshot | null) => {
    if (!snap) return { label: isKo ? '대기 중' : 'PENDING', cls: 'text-slate-400 bg-slate-500/10 border-slate-500/20', icon: <Activity className="w-5 h-5 text-slate-400" /> };
    if (snap.predictFailure || snap.healthStatus === 'Unhealthy') {
      return { label: isKo ? '위험' : 'CRITICAL', cls: 'text-rose-400 bg-rose-500/15 border-rose-500/30', icon: <AlertOctagon className="w-5 h-5 text-rose-400" /> };
    }
    if (snap.healthStatus === 'Warning' || (snap.temperature ?? 0) >= TEMP_WARN_C || (snap.wearPercent ?? 0) >= WEAR_WARN_PCT) {
      return { label: isKo ? '주의' : 'WARNING', cls: 'text-amber-400 bg-amber-500/15 border-amber-500/30', icon: <AlertTriangle className="w-5 h-5 text-amber-400" /> };
    }
    return { label: isKo ? '정상' : 'HEALTHY', cls: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30', icon: <CheckCircle2 className="w-5 h-5 text-emerald-400" /> };
  };

  const activeHealth = healthMeta(activeSnapshot);
  const nvmeCount = useMemo(() => disks.filter(isNvmeDrive).length, [disks]);

  const activeTempColor =
    activeSnapshot?.temperature == null
      ? 'bg-slate-500'
      : activeSnapshot.temperature >= TEMP_CRIT_C
        ? 'bg-rose-500'
        : activeSnapshot.temperature >= TEMP_WARN_C
          ? 'bg-amber-500'
          : 'bg-sky-500';

  const activeWearBarColor =
    activeSnapshot?.wearPercent == null
      ? 'bg-slate-500'
      : activeSnapshot.wearPercent >= WEAR_WARN_PCT
        ? 'bg-rose-500'
        : activeSnapshot.wearPercent >= 60
          ? 'bg-amber-500'
          : 'bg-emerald-500';

  const advisoryAlerts = useMemo(() => {
    if (!activeSnapshot) return [];
    const list: { level: 'crit' | 'warn'; msg: string }[] = [];
    if (activeSnapshot.predictFailure) {
      list.push({
        level: 'crit',
        msg: isKo
          ? '컨트롤러가 드라이브 고장 예측(PredictFailure) 신호를 보고했습니다. 즉시 데이터를 백업하고 교체하세요.'
          : 'Controller reports predictive failure active. Back up all data and replace the drive immediately.'
      });
    }
    if ((activeSnapshot.temperature ?? 0) >= TEMP_CRIT_C) {
      list.push({
        level: 'crit',
        msg: isKo
          ? `현재 온도(${activeSnapshot.temperature}°C)가 위험 임계값(${TEMP_CRIT_C}°C) 이상입니다. 방열판 및 공기 흐름을 점검하세요.`
          : `Temperature (${activeSnapshot.temperature}°C) exceeds critical threshold (${TEMP_CRIT_C}°C). Check heatsink and airflow.`
      });
    } else if ((activeSnapshot.temperature ?? 0) >= TEMP_WARN_C) {
      list.push({
        level: 'warn',
        msg: isKo
          ? `현재 온도(${activeSnapshot.temperature}°C)가 주의 임계값(${TEMP_WARN_C}°C) 이상입니다. 장시간 고부하 작업 시 스로틀링이 발생할 수 있습니다.`
          : `Temperature (${activeSnapshot.temperature}°C) exceeds warning threshold (${TEMP_WARN_C}°C). Sustained loads may throttle.`
      });
    }
    if ((activeSnapshot.wearPercent ?? 0) >= WEAR_WARN_PCT) {
      list.push({
        level: 'warn',
        msg: isKo
          ? `웨어 레벨링 소모율(${activeSnapshot.wearPercent}%)이 높습니다. 잔여 수명이 ${activeSnapshot.remainingLifePercent}% 남았으므로 백업을 권장합니다.`
          : `Wear level (${activeSnapshot.wearPercent}%) is elevated with ${activeSnapshot.remainingLifePercent}% endurance remaining. Plan a replacement backup.`
      });
    }
    if (activeSnapshot.readErrorsUncorrected > 0 || activeSnapshot.writeErrorsUncorrected > 0) {
      list.push({
        level: 'crit',
        msg: isKo
          ? `미교정 섹터 오류(Read: ${activeSnapshot.readErrorsUncorrected}, Write: ${activeSnapshot.writeErrorsUncorrected})가 감지되었습니다.`
          : `Uncorrected sector errors detected (Read: ${activeSnapshot.readErrorsUncorrected}, Write: ${activeSnapshot.writeErrorsUncorrected}).`
      });
    }
    return list;
  }, [activeSnapshot, isKo]);

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className={`rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${cardSurface}`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/25 shrink-0">
            <Activity className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-black tracking-tight">
                {isKo ? 'NVMe S.M.A.R.T. 헬스 모니터' : 'NVMe S.M.A.R.T. Health Monitor'}
              </h2>
              {activeSnapshot?.source === 'ioctl' && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                  IOCTL
                </span>
              )}
              {activeSnapshot?.source === 'powershell' && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-sky-500/15 border border-sky-500/30 text-sky-400">
                  PowerShell / WMI
                </span>
              )}
              {anyPreview && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-500/15 border border-amber-500/30 text-amber-400">
                  {isKo ? '미리보기 (시뮬레이션)' : 'PREVIEW / SIMULATED'}
                </span>
              )}
            </div>
            <p className={`text-[11px] ${mutedText}`}>
              {isKo
                ? '웨어 레벨링 소모율(%) 및 온도 추이를 로컬에 기록하고 실시간으로 감시합니다.'
                : 'Track NVMe wear-leveling percentage and temperature trends with local history.'}
              {lastUpdated && (
                <span className="ml-2 font-mono opacity-80 inline-flex items-center gap-1.5">
                  · {new Date(lastUpdated).toLocaleTimeString()}
                  {pollIntervalMs > 0 && (
                    <span
                      className={`inline-block w-1.5 h-1.5 rounded-full ${
                        bgRefreshing ? 'bg-sky-400 animate-ping' : 'bg-emerald-400'
                      }`}
                      title={isKo ? `${pollIntervalMs / 1000}초마다 백그라운드 자동 갱신 중` : `Auto-refreshing every ${pollIntervalMs / 1000}s in background`}
                    />
                  )}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* NVMe filter toggle */}
          <button
            type="button"
            onClick={() => setNvmeOnly((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
              nvmeOnly
                ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-400'
                : isLight
                  ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
            }`}
          >
            {nvmeOnly
              ? isKo
                ? `NVMe만 (${nvmeCount})`
                : `NVMe Only (${nvmeCount})`
              : isKo
                ? `전체 드라이브 (${disks.length})`
                : `All Drives (${disks.length})`}
          </button>

          {/* Auto-poll selector */}
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
              isLight ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-slate-300'
            }`}
          >
            <Timer className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <select
              value={pollIntervalMs}
              onChange={(e) => setPollIntervalMs(Number(e.target.value))}
              aria-label={isKo ? '자동 갱신 주기' : 'Auto refresh interval'}
              className="bg-transparent outline-none cursor-pointer text-[11px] font-bold"
            >
              {POLL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-slate-900 text-slate-100">
                  {isKo ? opt.labelKo : opt.labelEn}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => scanDrivesTelemetry(disks, false)}
            disabled={scanning || disks.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            <span>{isKo ? '즉시 스캔' : 'Scan Now'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={activeHistory.length === 0}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold disabled:opacity-40 transition-colors cursor-pointer ${
              isLight
                ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
            }`}
            title={isKo ? 'CSV 내보내기' : 'Export CSV'}
          >
            <Download className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">CSV</span>
          </button>

          <button
            type="button"
            onClick={handleClearHistory}
            disabled={activeHistory.length === 0}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold disabled:opacity-40 transition-colors cursor-pointer ${
              isLight
                ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-300 hover:bg-rose-500/20'
            }`}
            title={isKo ? '추이 기록 삭제' : 'Clear History'}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Web Preview Notice */}
      {anyPreview && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {isKo
              ? '웹 미리보기 모드입니다. 실제 NVMe S.M.A.R.T. 하드웨어 수치는 Windows 데스크톱(Electron/Tauri) 또는 WinPE 환경에서 C++ IOCTL / PowerShell로 수집됩니다.'
              : 'Web Preview mode is active. Live NVMe S.M.A.R.T. telemetry is collected via C++ IOCTL or PowerShell on Windows/WinPE.'}
          </span>
        </div>
      )}

      {/* Loading / Disk Enum Error */}
      {loadingDisks ? (
        <div className={`rounded-2xl border p-12 flex flex-col items-center justify-center gap-3 ${cardSurface}`}>
          <RefreshCw className="w-7 h-7 text-emerald-400 animate-spin" />
          <p className={`text-xs font-bold ${mutedText}`}>
            {isKo ? '물리 드라이브 및 S.M.A.R.T. 인터페이스 탐색 중...' : 'Enumerating physical drives and S.M.A.R.T. interfaces...'}
          </p>
        </div>
      ) : diskLoadError ? (
        <div className={`rounded-2xl border border-rose-500/30 p-10 text-center space-y-3 ${cardSurface}`}>
          <AlertOctagon className="w-8 h-8 text-rose-400 mx-auto" />
          <p className="text-sm font-black">{isKo ? '디스크 탐색 실패' : 'Drive Enumeration Failed'}</p>
          <p className={`text-xs font-mono max-w-xl mx-auto ${mutedText}`}>{diskLoadError}</p>
          <button
            type="button"
            onClick={loadDiskListAndScan}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
          >
            {isKo ? '다시 시도' : 'Retry'}
          </button>
        </div>
      ) : visibleDisks.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center space-y-2 ${cardSurface}`}>
          <HardDrive className="w-8 h-8 text-slate-400 mx-auto opacity-60" />
          <p className="text-sm font-bold">
            {nvmeOnly
              ? isKo
                ? '감지된 NVMe 드라이브가 없습니다.'
                : 'No NVMe drives detected.'
              : isKo
                ? '감지된 물리 드라이브가 없습니다.'
                : 'No physical drives detected.'}
          </p>
          {nvmeOnly && disks.length > 0 && (
            <button
              type="button"
              onClick={() => setNvmeOnly(false)}
              className="mt-2 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
            >
              {isKo ? '전체 드라이브 보기' : 'Show All Drives'}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Drive Selector Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleDisks.map((disk) => {
              const snap = snapshots[disk.Number] || null;
              const isSelected = activeDisk?.Number === disk.Number;
              const nvme = isNvmeDrive(disk);
              const hm = healthMeta(snap);
              const wear = snap?.wearPercent ?? null;
              return (
                <button
                  key={disk.Number}
                  type="button"
                  onClick={() => setSelectedDiskNum(disk.Number)}
                  className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer flex flex-col gap-2.5 ${
                    isSelected
                      ? isLight
                        ? 'bg-indigo-50/70 border-indigo-400 ring-2 ring-indigo-500/20'
                        : 'bg-indigo-600/15 border-indigo-500/60 ring-2 ring-indigo-500/20'
                      : isLight
                        ? 'bg-white border-slate-200 hover:border-slate-300'
                        : 'bg-slate-900/50 border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <HardDrive className={`w-4 h-4 shrink-0 ${nvme ? 'text-emerald-400' : 'text-sky-400'}`} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-mono font-black opacity-70">Disk {disk.Number}</span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-bold border ${
                              nvme
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                                : 'bg-sky-500/15 border-sky-500/30 text-sky-400'
                            }`}
                          >
                            {disk.BusType || (nvme ? 'NVMe' : 'SATA')}
                          </span>
                        </div>
                        <p className="text-xs font-bold truncate">{disk.FriendlyName}</p>
                      </div>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-black border shrink-0 ${hm.cls}`}>
                      {hm.label}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[10.5px] font-mono">
                    <span className={mutedText}>{formatBytesShort(disk.Size)}</span>
                    <span
                      className={
                        snap?.temperature == null
                          ? mutedText
                          : snap.temperature >= TEMP_CRIT_C
                            ? 'text-rose-400 font-bold'
                            : snap.temperature >= TEMP_WARN_C
                              ? 'text-amber-400 font-bold'
                              : 'text-sky-400 font-bold'
                      }
                    >
                      {snap?.temperature != null ? `${snap.temperature}°C` : 'N/A'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[9.5px] font-mono">
                      <span className={mutedText}>{isKo ? '웨어 소모' : 'Wear Used'}</span>
                      <span className="font-bold">{wear !== null ? `${wear}%` : '—'}</span>
                    </div>
                    <div className={`h-1.5 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          wear === null
                            ? 'bg-slate-500/40'
                            : wear >= WEAR_WARN_PCT
                              ? 'bg-rose-500'
                              : wear >= 60
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                        }`}
                        style={{ width: `${wear !== null ? Math.max(2, Math.min(100, wear)) : 0}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Drive Live Error (desktop failure transparency) */}
          {activeError && !activeSnapshot && (
            <div className={`rounded-2xl border border-rose-500/30 p-5 flex items-start gap-3 ${cardSurface}`}>
              <AlertOctagon className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-black text-rose-400">
                  {isKo
                    ? `Disk ${activeDisk?.Number} 실제 S.M.A.R.T. 데이터 수집 실패`
                    : `Unable to read live S.M.A.R.T. telemetry for Disk ${activeDisk?.Number}`}
                </p>
                <p className={`text-[11px] font-mono break-all ${mutedText}`}>{activeError}</p>
              </div>
            </div>
          )}

          {/* KPI Summary Row */}
          {activeSnapshot && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Health */}
              <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${cardSurface}`}>
                <span className={`text-[10px] font-black uppercase tracking-wider ${mutedText}`}>
                  {isKo ? '종합 건강 상태' : 'Health Status'}
                </span>
                <div className="flex items-center gap-2.5">
                  {activeHealth.icon}
                  <span className="text-xl font-mono font-black">{activeHealth.label}</span>
                </div>
                <span className={`text-[10px] font-mono ${mutedText}`}>
                  {activeSnapshot.operationalStatus} · {activeSnapshot.predictFailure ? 'PREDICT FAIL' : `0x${activeSnapshot.reasonCode.toString(16).toUpperCase().padStart(2, '0')}`}
                </span>
              </div>

              {/* Temperature */}
              <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${cardSurface}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-[10px] font-black uppercase tracking-wider ${mutedText}`}>
                    {isKo ? '실시간 온도' : 'Live Temperature'}
                  </span>
                  <Thermometer className="w-4 h-4 text-sky-400" />
                </div>
                <div className="text-xl font-mono font-black">
                  {activeSnapshot.temperature !== null ? `${activeSnapshot.temperature}°C` : 'N/A'}
                </div>
                <div className="space-y-1">
                  <div className={`h-1.5 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${activeTempColor}`}
                      style={{ width: `${activeSnapshot.temperature !== null ? Math.min(100, Math.max(8, (activeSnapshot.temperature / 80) * 100)) : 0}%` }}
                    />
                  </div>
                  <div className={`flex justify-between text-[9px] font-mono ${mutedText}`}>
                    <span>20°C</span>
                    <span>{TEMP_WARN_C}°C / {TEMP_CRIT_C}°C</span>
                  </div>
                </div>
              </div>

              {/* Wear Leveling */}
              <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${cardSurface}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-[10px] font-black uppercase tracking-wider ${mutedText}`}>
                    {isKo ? '웨어 레벨링 소모율' : 'Wear-Leveling Used'}
                  </span>
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-xl font-mono font-black">
                    {activeSnapshot.wearPercent !== null ? `${activeSnapshot.wearPercent}%` : 'N/A'}
                  </span>
                  {activeSnapshot.remainingLifePercent !== null && (
                    <span className={`text-[11px] font-mono font-bold ${mutedText}`}>
                      ({activeSnapshot.remainingLifePercent}% {isKo ? '잔여' : 'left'})
                    </span>
                  )}
                </div>
                <div className="space-y-1">
                  <div className={`h-1.5 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${activeWearBarColor}`}
                      style={{ width: `${activeSnapshot.wearPercent !== null ? Math.min(100, Math.max(2, activeSnapshot.wearPercent)) : 0}%` }}
                    />
                  </div>
                  <div className={`flex justify-between text-[9px] font-mono ${mutedText}`}>
                    <span>
                      {activeSnapshot.powerOnHours !== null ? `POH ${activeSnapshot.powerOnHours.toLocaleString()}h` : isKo ? '신품 0%' : '0% new'}
                    </span>
                    <span>
                      {activeSnapshot.dataUnitsWrittenTB !== null ? `${activeSnapshot.dataUnitsWrittenTB} TBW` : `WARN ${WEAR_WARN_PCT}%`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Peak Latency */}
              <div className={`rounded-2xl border p-4 flex flex-col justify-between gap-2 ${cardSurface}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-[10px] font-black uppercase tracking-wider ${mutedText}`}>
                    {isKo ? '최대 I/O 지연' : 'Peak I/O Latency'}
                  </span>
                  <Cpu className="w-4 h-4 text-indigo-400" />
                </div>
                <div className="flex items-baseline gap-3 font-mono text-sm font-black">
                  <span>
                    <span className={`text-[10px] mr-1 ${mutedText}`}>R</span>
                    {activeSnapshot.readLatencyMax}ms
                  </span>
                  <span>
                    <span className={`text-[10px] mr-1 ${mutedText}`}>W</span>
                    {activeSnapshot.writeLatencyMax}ms
                  </span>
                  <span>
                    <span className={`text-[10px] mr-1 ${mutedText}`}>F</span>
                    {activeSnapshot.flushLatencyMax}ms
                  </span>
                </div>
                <span className={`text-[10px] font-mono ${mutedText}`}>
                  {isKo ? `누적 샘플 ${activeHistory.length}건` : `${activeHistory.length} recorded samples`}
                </span>
              </div>
            </div>
          )}

          {/* Trend Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TemperatureTrendChart history={activeHistory} lang={lang} isLight={isLight} />
            <WearLevelTrendChart history={activeHistory} lang={lang} isLight={isLight} />
          </div>

          {/* Advisory Alerts */}
          {advisoryAlerts.length > 0 && (
            <div className="space-y-2">
              {advisoryAlerts.map((alert, idx) => (
                <div
                  key={idx}
                  className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2.5 ${
                    alert.level === 'crit'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                  }`}
                >
                  {alert.level === 'crit' ? (
                    <AlertOctagon className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{alert.msg}</span>
                </div>
              ))}
            </div>
          )}

          {/* Detailed Sector Error Matrix */}
          {activeSnapshot && (
            <div className={`rounded-2xl border p-4 space-y-3 ${cardSurface}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider flex items-center gap-2">
                  <HeartPulse className="w-4 h-4 text-indigo-400" />
                  {isKo ? '섹터 무결성 오류 카운터' : 'Sector Integrity Error Counters'}
                </h3>
                <span className={`text-[10px] font-mono ${mutedText}`}>
                  S/N: {activeSnapshot.serialNumber}
                </span>
              </div>

              <div className={`overflow-x-auto rounded-xl border ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                <table className="w-full text-xs font-mono text-left border-collapse">
                  <thead>
                    <tr className={`border-b uppercase text-[10px] font-black ${isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-950/70 border-white/10 text-slate-400'}`}>
                      <th className="py-2.5 px-3.5">{isKo ? '항목' : 'Category'}</th>
                      <th className="py-2.5 px-3.5 text-center">{isKo ? '교정됨' : 'Corrected'}</th>
                      <th className="py-2.5 px-3.5 text-center">{isKo ? '미교정' : 'Uncorrected'}</th>
                      <th className="py-2.5 px-3.5 text-right">{isKo ? '총계' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-white/5'}`}>
                    <tr>
                      <td className="py-2.5 px-3.5 font-bold">{isKo ? '읽기 오류 (Read)' : 'Read Errors'}</td>
                      <td className="py-2.5 px-3.5 text-center text-emerald-400 font-bold">{activeSnapshot.readErrorsCorrected}</td>
                      <td className={`py-2.5 px-3.5 text-center font-bold ${activeSnapshot.readErrorsUncorrected > 0 ? 'text-rose-400' : mutedText}`}>
                        {activeSnapshot.readErrorsUncorrected}
                      </td>
                      <td className="py-2.5 px-3.5 text-right">{activeSnapshot.readErrorsTotal}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-bold">{isKo ? '쓰기 오류 (Write)' : 'Write Errors'}</td>
                      <td className="py-2.5 px-3.5 text-center text-emerald-400 font-bold">{activeSnapshot.writeErrorsCorrected}</td>
                      <td className={`py-2.5 px-3.5 text-center font-bold ${activeSnapshot.writeErrorsUncorrected > 0 ? 'text-rose-400' : mutedText}`}>
                        {activeSnapshot.writeErrorsUncorrected}
                      </td>
                      <td className="py-2.5 px-3.5 text-right">{activeSnapshot.writeErrorsTotal}</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-bold">{isKo ? '플러시 오류 (Flush)' : 'Flush Errors'}</td>
                      <td className={`py-2.5 px-3.5 text-center ${mutedText}`}>—</td>
                      <td className={`py-2.5 px-3.5 text-center ${mutedText}`}>—</td>
                      <td className={`py-2.5 px-3.5 text-right font-bold ${activeSnapshot.flushErrorsTotal > 0 ? 'text-rose-400' : ''}`}>
                        {activeSnapshot.flushErrorsTotal}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default NvmeSmartTab;
