import React, { useMemo, useState } from 'react';
import { Thermometer, TrendingUp, AlertTriangle } from 'lucide-react';
import type { Language } from '@/types';
import {
  TEMP_CRIT_C,
  TEMP_WARN_C,
  WEAR_WARN_PCT,
  type SmartHistoryPoint
} from '@/services/nvmeSmartService';

interface SmartChartProps {
  history: SmartHistoryPoint[];
  lang: Language;
  isLight?: boolean;
}

const CHART_W = 640;
const CHART_H = 220;
const PAD_L = 44;
const PAD_R = 16;
const PAD_T = 18;
const PAD_B = 30;
const INNER_W = CHART_W - PAD_L - PAD_R;
const INNER_H = CHART_H - PAD_T - PAD_B;

function formatShortTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatAxisTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const TemperatureTrendChart: React.FC<SmartChartProps> = ({
  history,
  lang,
  isLight = false
}) => {
  const isKo = lang === 'KO';
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const validPoints = useMemo(
    () => history.filter((pt): pt is SmartHistoryPoint & { tempC: number } => typeof pt.tempC === 'number' && pt.tempC > 0),
    [history]
  );

  const stats = useMemo(() => {
    if (validPoints.length === 0) return null;
    const vals = validPoints.map((p) => p.tempC);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const latest = vals[vals.length - 1];
    return { min, max, avg: Math.round(avg * 10) / 10, latest };
  }, [validPoints]);

  const yMin = useMemo(() => {
    if (!stats) return 20;
    return Math.min(20, Math.floor((stats.min - 5) / 5) * 5);
  }, [stats]);

  const yMax = useMemo(() => {
    if (!stats) return 75;
    return Math.max(70, Math.ceil((Math.max(stats.max, TEMP_CRIT_C) + 5) / 5) * 5);
  }, [stats]);

  const yRange = Math.max(1, yMax - yMin);
  const toX = (idx: number, total: number) =>
    total <= 1 ? PAD_L + INNER_W / 2 : PAD_L + (idx / (total - 1)) * INNER_W;
  const toY = (val: number) => PAD_T + INNER_H - ((val - yMin) / yRange) * INNER_H;

  const linePath = useMemo(() => {
    if (validPoints.length === 0) return '';
    return validPoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i, validPoints.length).toFixed(1)} ${toY(p.tempC).toFixed(1)}`)
      .join(' ');
  }, [validPoints, yMin, yRange]);

  const areaPath = useMemo(() => {
    if (validPoints.length === 0) return '';
    const firstX = toX(0, validPoints.length).toFixed(1);
    const lastX = toX(validPoints.length - 1, validPoints.length).toFixed(1);
    const baseY = (PAD_T + INNER_H).toFixed(1);
    return `${linePath} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  }, [linePath, validPoints.length]);

  const yTicks = [yMin, Math.round(yMin + yRange * 0.25), Math.round(yMin + yRange * 0.5), Math.round(yMin + yRange * 0.75), yMax];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (validPoints.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * CHART_W;
    const clamped = Math.max(PAD_L, Math.min(PAD_L + INNER_W, relX));
    const ratio = (clamped - PAD_L) / INNER_W;
    const idx = Math.round(ratio * (validPoints.length - 1));
    setHoverIdx(Math.max(0, Math.min(validPoints.length - 1, idx)));
  };

  const activePoint = hoverIdx !== null && validPoints[hoverIdx] ? validPoints[hoverIdx] : null;
  const lineStroke = stats && stats.latest >= TEMP_CRIT_C
    ? '#f43f5e'
    : stats && stats.latest >= TEMP_WARN_C
      ? '#f59e0b'
      : '#0ea5e9';

  const cardCls = isLight
    ? 'bg-white border-slate-200 text-slate-900 shadow-sm'
    : 'bg-slate-900/60 border-white/10 text-slate-100';
  const gridStroke = isLight ? '#e2e8f0' : 'rgba(255,255,255,0.08)';
  const axisText = isLight ? '#64748b' : '#94a3b8';

  return (
    <div className={`rounded-2xl border p-4 flex flex-col gap-3 ${cardCls}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-sky-500/15 border border-sky-500/25">
            <Thermometer className="w-4 h-4 text-sky-400" />
          </div>
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider">
              {isKo ? '온도 추이 (°C)' : 'Temperature Trend (°C)'}
            </h3>
            <p className={`text-[10px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {isKo
                ? `주의 ${TEMP_WARN_C}°C · 위험 ${TEMP_CRIT_C}°C 임계선 표시`
                : `Thresholds: Warning ${TEMP_WARN_C}°C · Critical ${TEMP_CRIT_C}°C`}
            </p>
          </div>
        </div>

        {stats && (
          <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold">
            <span className={`px-2 py-0.5 rounded-md border ${isLight ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-slate-300'}`}>
              MIN {stats.min}°C
            </span>
            <span className={`px-2 py-0.5 rounded-md border ${isLight ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-slate-300'}`}>
              AVG {stats.avg}°C
            </span>
            <span
              className={`px-2 py-0.5 rounded-md border ${
                stats.max >= TEMP_CRIT_C
                  ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                  : stats.max >= TEMP_WARN_C
                    ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
              }`}
            >
              MAX {stats.max}°C
            </span>
          </div>
        )}
      </div>

      {validPoints.length === 0 ? (
        <div className={`h-[210px] rounded-xl border border-dashed flex items-center justify-center text-xs ${isLight ? 'border-slate-200 text-slate-500' : 'border-white/10 text-slate-400'}`}>
          {isKo ? '수집된 온도 데이터가 없습니다.' : 'No temperature samples recorded yet.'}
        </div>
      ) : (
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            className="w-full h-auto overflow-visible select-none"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            role="img"
            aria-label={isKo ? '드라이브 온도 추이 차트' : 'Drive temperature trend chart'}
          >
            <defs>
              <linearGradient id="tempAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={lineStroke} stopOpacity="0.35" />
                <stop offset="100%" stopColor={lineStroke} stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {yTicks.map((tick) => {
              const y = toY(tick);
              return (
                <g key={tick}>
                  <line x1={PAD_L} y1={y} x2={PAD_L + INNER_W} y2={y} stroke={gridStroke} strokeWidth="1" />
                  <text x={PAD_L - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill={axisText} className="font-mono">
                    {tick}°
                  </text>
                </g>
              );
            })}

            {/* Threshold lines */}
            <line
              x1={PAD_L}
              y1={toY(TEMP_WARN_C)}
              x2={PAD_L + INNER_W}
              y2={toY(TEMP_WARN_C)}
              stroke="#f59e0b"
              strokeWidth="1.2"
              strokeDasharray="5 4"
              opacity="0.75"
            />
            <text x={PAD_L + INNER_W - 2} y={toY(TEMP_WARN_C) - 4} textAnchor="end" fontSize="9" fill="#f59e0b" className="font-mono font-bold">
              {TEMP_WARN_C}°C
            </text>

            <line
              x1={PAD_L}
              y1={toY(TEMP_CRIT_C)}
              x2={PAD_L + INNER_W}
              y2={toY(TEMP_CRIT_C)}
              stroke="#f43f5e"
              strokeWidth="1.2"
              strokeDasharray="5 4"
              opacity="0.8"
            />
            <text x={PAD_L + INNER_W - 2} y={toY(TEMP_CRIT_C) - 4} textAnchor="end" fontSize="9" fill="#f43f5e" className="font-mono font-bold">
              {TEMP_CRIT_C}°C
            </text>

            {/* Area & line */}
            <path d={areaPath} fill="url(#tempAreaGrad)" />
            <path d={linePath} fill="none" stroke={lineStroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />

            {/* Latest point highlight */}
            {validPoints.length > 0 && (
              <circle
                cx={toX(validPoints.length - 1, validPoints.length)}
                cy={toY(validPoints[validPoints.length - 1].tempC)}
                r="4"
                fill={lineStroke}
                stroke={isLight ? '#ffffff' : '#0f172a'}
                strokeWidth="2"
              />
            )}

            {/* X-axis labels */}
            {validPoints.length >= 2 && (
              <>
                <text x={PAD_L} y={CHART_H - 8} textAnchor="start" fontSize="9.5" fill={axisText} className="font-mono">
                  {formatAxisTime(validPoints[0].ts)}
                </text>
                {validPoints.length >= 4 && (
                  <text
                    x={PAD_L + INNER_W / 2}
                    y={CHART_H - 8}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill={axisText}
                    className="font-mono"
                  >
                    {formatAxisTime(validPoints[Math.floor(validPoints.length / 2)].ts)}
                  </text>
                )}
                <text x={PAD_L + INNER_W} y={CHART_H - 8} textAnchor="end" fontSize="9.5" fill={axisText} className="font-mono">
                  {formatAxisTime(validPoints[validPoints.length - 1].ts)}
                </text>
              </>
            )}

            {/* Hover crosshair */}
            {activePoint && hoverIdx !== null && (
              <g>
                <line
                  x1={toX(hoverIdx, validPoints.length)}
                  y1={PAD_T}
                  x2={toX(hoverIdx, validPoints.length)}
                  y2={PAD_T + INNER_H}
                  stroke={lineStroke}
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  opacity="0.7"
                />
                <circle
                  cx={toX(hoverIdx, validPoints.length)}
                  cy={toY(activePoint.tempC)}
                  r="5"
                  fill={lineStroke}
                  stroke={isLight ? '#ffffff' : '#0f172a'}
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>

          {activePoint && hoverIdx !== null && (
            <div
              className={`absolute top-1 right-2 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono shadow-lg pointer-events-none ${
                isLight ? 'bg-white/95 border-slate-200 text-slate-800' : 'bg-slate-950/95 border-white/15 text-slate-100'
              }`}
            >
              <div className={isLight ? 'text-slate-500' : 'text-slate-400'}>{formatShortTime(activePoint.ts)}</div>
              <div className="font-black text-xs" style={{ color: lineStroke }}>
                {activePoint.tempC}°C
              </div>
              <div className={`text-[9px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                R:{activePoint.readLatencyMs}ms · W:{activePoint.writeLatencyMs}ms
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const WearLevelTrendChart: React.FC<SmartChartProps> = ({
  history,
  lang,
  isLight = false
}) => {
  const isKo = lang === 'KO';
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const validPoints = useMemo(
    () => history.filter((pt): pt is SmartHistoryPoint & { wearPct: number } => typeof pt.wearPct === 'number' && pt.wearPct >= 0),
    [history]
  );

  const stats = useMemo(() => {
    if (validPoints.length === 0) return null;
    const first = validPoints[0].wearPct;
    const latest = validPoints[validPoints.length - 1].wearPct;
    const remaining = Math.max(0, 100 - latest);
    const delta = Math.round((latest - first) * 10) / 10;
    return { first, latest, remaining, delta };
  }, [validPoints]);

  const toX = (idx: number, total: number) =>
    total <= 1 ? PAD_L + INNER_W / 2 : PAD_L + (idx / (total - 1)) * INNER_W;
  const toY = (pct: number) => PAD_T + INNER_H - (Math.max(0, Math.min(100, pct)) / 100) * INNER_H;

  const linePath = useMemo(() => {
    if (validPoints.length === 0) return '';
    return validPoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i, validPoints.length).toFixed(1)} ${toY(p.wearPct).toFixed(1)}`)
      .join(' ');
  }, [validPoints]);

  const areaPath = useMemo(() => {
    if (validPoints.length === 0) return '';
    const firstX = toX(0, validPoints.length).toFixed(1);
    const lastX = toX(validPoints.length - 1, validPoints.length).toFixed(1);
    const baseY = (PAD_T + INNER_H).toFixed(1);
    return `${linePath} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  }, [linePath, validPoints.length]);

  const yTicks = [0, 25, 50, 75, 100];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (validPoints.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * CHART_W;
    const clamped = Math.max(PAD_L, Math.min(PAD_L + INNER_W, relX));
    const ratio = (clamped - PAD_L) / INNER_W;
    const idx = Math.round(ratio * (validPoints.length - 1));
    setHoverIdx(Math.max(0, Math.min(validPoints.length - 1, idx)));
  };

  const activePoint = hoverIdx !== null && validPoints[hoverIdx] ? validPoints[hoverIdx] : null;
  const wearStroke = stats && stats.latest >= WEAR_WARN_PCT
    ? '#f43f5e'
    : stats && stats.latest >= 60
      ? '#f59e0b'
      : '#10b981';

  const cardCls = isLight
    ? 'bg-white border-slate-200 text-slate-900 shadow-sm'
    : 'bg-slate-900/60 border-white/10 text-slate-100';
  const gridStroke = isLight ? '#e2e8f0' : 'rgba(255,255,255,0.08)';
  const axisText = isLight ? '#64748b' : '#94a3b8';

  return (
    <div className={`rounded-2xl border p-4 flex flex-col gap-3 ${cardCls}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/25">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider">
              {isKo ? '웨어 레벨링 소모율 (%)' : 'Wear-Leveling Percentage (%)'}
            </h3>
            <p className={`text-[10px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {isKo
                ? `소모율 0%=신품 · 경고 임계선 ${WEAR_WARN_PCT}%`
                : `0% = pristine · Warning threshold at ${WEAR_WARN_PCT}% used`}
            </p>
          </div>
        </div>

        {stats && (
          <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold">
            <span
              className={`px-2 py-0.5 rounded-md border ${
                stats.latest >= WEAR_WARN_PCT
                  ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                  : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
              }`}
            >
              {isKo ? `소모 ${stats.latest}%` : `USED ${stats.latest}%`}
            </span>
            <span className={`px-2 py-0.5 rounded-md border ${isLight ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-slate-300'}`}>
              {isKo ? `잔여 ${stats.remaining}%` : `LEFT ${stats.remaining}%`}
            </span>
            <span className={`px-2 py-0.5 rounded-md border ${isLight ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-slate-300'}`}>
              Δ {stats.delta >= 0 ? `+${stats.delta}` : stats.delta}%
            </span>
          </div>
        )}
      </div>

      {validPoints.length === 0 ? (
        <div className={`h-[210px] rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs ${isLight ? 'border-slate-200 text-slate-500' : 'border-white/10 text-slate-400'}`}>
          <AlertTriangle className="w-4 h-4 opacity-60" />
          <span>{isKo ? '수집된 웨어 레벨링 데이터가 없습니다.' : 'No wear-leveling samples recorded yet.'}</span>
        </div>
      ) : (
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            className="w-full h-auto overflow-visible select-none"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            role="img"
            aria-label={isKo ? '드라이브 웨어 레벨링 추이 차트' : 'Drive wear-leveling percentage chart'}
          >
            <defs>
              <linearGradient id="wearAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={wearStroke} stopOpacity="0.35" />
                <stop offset="100%" stopColor={wearStroke} stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {yTicks.map((tick) => {
              const y = toY(tick);
              return (
                <g key={tick}>
                  <line x1={PAD_L} y1={y} x2={PAD_L + INNER_W} y2={y} stroke={gridStroke} strokeWidth="1" />
                  <text x={PAD_L - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill={axisText} className="font-mono">
                    {tick}%
                  </text>
                </g>
              );
            })}

            {/* Warning threshold line at 80% */}
            <line
              x1={PAD_L}
              y1={toY(WEAR_WARN_PCT)}
              x2={PAD_L + INNER_W}
              y2={toY(WEAR_WARN_PCT)}
              stroke="#f59e0b"
              strokeWidth="1.2"
              strokeDasharray="5 4"
              opacity="0.8"
            />
            <text x={PAD_L + INNER_W - 2} y={toY(WEAR_WARN_PCT) - 4} textAnchor="end" fontSize="9" fill="#f59e0b" className="font-mono font-bold">
              {WEAR_WARN_PCT}% {isKo ? '경고' : 'WARN'}
            </text>

            {/* Area & line */}
            <path d={areaPath} fill="url(#wearAreaGrad)" />
            <path d={linePath} fill="none" stroke={wearStroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />

            {/* Subtle bar ticks along points for quick visual reading */}
            {validPoints.map((pt, i) => (
              <circle
                key={`${pt.ts}-${i}`}
                cx={toX(i, validPoints.length)}
                cy={toY(pt.wearPct)}
                r={i === validPoints.length - 1 ? 4 : 2.1}
                fill={wearStroke}
                stroke={isLight ? '#ffffff' : '#0f172a'}
                strokeWidth={i === validPoints.length - 1 ? 2 : 0.8}
                opacity={i === validPoints.length - 1 ? 1 : 0.75}
              />
            ))}

            {/* X-axis labels */}
            {validPoints.length >= 2 && (
              <>
                <text x={PAD_L} y={CHART_H - 8} textAnchor="start" fontSize="9.5" fill={axisText} className="font-mono">
                  {formatAxisTime(validPoints[0].ts)}
                </text>
                {validPoints.length >= 4 && (
                  <text
                    x={PAD_L + INNER_W / 2}
                    y={CHART_H - 8}
                    textAnchor="middle"
                    fontSize="9.5"
                    fill={axisText}
                    className="font-mono"
                  >
                    {formatAxisTime(validPoints[Math.floor(validPoints.length / 2)].ts)}
                  </text>
                )}
                <text x={PAD_L + INNER_W} y={CHART_H - 8} textAnchor="end" fontSize="9.5" fill={axisText} className="font-mono">
                  {formatAxisTime(validPoints[validPoints.length - 1].ts)}
                </text>
              </>
            )}

            {/* Hover crosshair */}
            {activePoint && hoverIdx !== null && (
              <g>
                <line
                  x1={toX(hoverIdx, validPoints.length)}
                  y1={PAD_T}
                  x2={toX(hoverIdx, validPoints.length)}
                  y2={PAD_T + INNER_H}
                  stroke={wearStroke}
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  opacity="0.7"
                />
                <circle
                  cx={toX(hoverIdx, validPoints.length)}
                  cy={toY(activePoint.wearPct)}
                  r="5.2"
                  fill={wearStroke}
                  stroke={isLight ? '#ffffff' : '#0f172a'}
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>

          {activePoint && hoverIdx !== null && (
            <div
              className={`absolute top-1 right-2 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono shadow-lg pointer-events-none ${
                isLight ? 'bg-white/95 border-slate-200 text-slate-800' : 'bg-slate-950/95 border-white/15 text-slate-100'
              }`}
            >
              <div className={isLight ? 'text-slate-500' : 'text-slate-400'}>{formatShortTime(activePoint.ts)}</div>
              <div className="font-black text-xs" style={{ color: wearStroke }}>
                {activePoint.wearPct}% {isKo ? '소모' : 'used'}
              </div>
              <div className={`text-[9px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                {Math.max(0, 100 - activePoint.wearPct)}% {isKo ? '잔여 수명' : 'remaining'}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
