import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Loader2, Mic, Sparkles, X } from 'lucide-react';
import { POLISH_MODE_META } from '../../shared/defaults';
import type { HudStatePayload } from '../../shared/types';
import { playEarcon } from '../audio/earcons';
import { VoiceRecorder } from '../audio/recorder';

const IDLE_BARS = Array.from({ length: 16 }, () => 0.14);

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

export const HudApp: React.FC = () => {
  const [hudState, setHudState] = useState<HudStatePayload>({
    phase: 'idle',
    mode: 'standard',
    hotkeyLabel: '',
  });
  const [bars, setBars] = useState<number[]>(IDLE_BARS);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [copiedNotice, setCopiedNotice] = useState(false);

  useEffect(() => {
    const bridge = window.voxflowHud;
    if (!bridge) return;
    const recorder = new VoiceRecorder();
    let activeTarget: 'active_app' | 'playground' = 'active_app';

    const unsubState = bridge.onHudState((next) => {
      setHudState(next);
      setCopiedNotice(false);
      if (next.phase !== 'listening') {
        setBars(IDLE_BARS);
      }
    });

    const unsubStart = bridge.onStartRecording(({ target }) => {
      activeTarget = target;
      void recorder.start(setBars).catch((err) => {
        bridge.reportAudioError(err instanceof Error ? err.message : '无法启动麦克风录音');
      });
    });

    const unsubStop = bridge.onStopRecording(() => {
      bridge.submitAudio({ ...recorder.stop(), target: activeTarget });
    });

    const unsubCancel = bridge.onCancelRecording(() => {
      recorder.cancel();
      setBars(IDLE_BARS);
    });

    const unsubEarcon = bridge.onPlayEarcon((kind) => {
      playEarcon(kind);
    });

    return () => {
      unsubState();
      unsubStart();
      unsubStop();
      unsubCancel();
      unsubEarcon();
      recorder.cancel();
    };
  }, []);

  useEffect(() => {
    if (hudState.phase !== 'listening' || !hudState.startedAt) return;
    const startedAt = hudState.startedAt;
    setElapsedMs(Math.max(0, Date.now() - startedAt));
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 200);
    return () => {
      clearInterval(timer);
      setElapsedMs(0);
    };
  }, [hudState.phase, hudState.startedAt]);

  if (hudState.phase === 'idle') {
    return null;
  }

  const modeMeta = POLISH_MODE_META[hudState.mode];
  const appBadge = hudState.appContext?.appName
    ? `${hudState.appContext.appName} · ${modeMeta.shortLabel}`
    : modeMeta.shortLabel;

  const handleCopyFallback = () => {
    if (!hudState.previewText) return;
    window.voxflowHud?.copyText(hudState.previewText);
    setCopiedNotice(true);
  };

  const handleCopyError = () => {
    if (!hudState.errorMessage) return;
    window.voxflowHud?.copyText(hudState.errorMessage);
    setCopiedNotice(true);
  };

  return (
    <div className="w-full h-screen flex items-center justify-center p-2 bg-transparent">
      <div
        className={`relative overflow-hidden border backdrop-blur-2xl shadow-[0_14px_40px_rgba(0,0,0,0.55)] transition-all duration-200 ${
          hudState.phase === 'error' ? 'rounded-2xl' : 'rounded-full'
        } ${
          hudState.phase === 'listening'
            ? 'bg-[#0E111A]/92 border-indigo-400/40 px-4 py-2.5 min-w-[350px]'
            : hudState.phase === 'processing' || hudState.phase === 'polishing_async'
              ? 'bg-[#0E111A]/92 border-sky-400/35 px-4 py-2.5 min-w-[310px]'
              : hudState.phase === 'inserted'
                ? 'bg-[#0B1612]/94 border-emerald-400/40 px-4 py-2.5 max-w-[396px]'
                : hudState.phase === 'copied_fallback'
                  ? 'bg-[#19140B]/94 border-amber-400/45 px-4 py-2.5 max-w-[404px]'
                  : hudState.phase === 'error'
                    ? 'bg-[#1A0D10]/96 border-rose-400/50 px-4 py-3 w-[496px] max-w-[496px]'
                    : 'bg-[#11131B]/90 border-slate-600/35 px-4 py-2'
        }`}
      >
        {/* Processing luminous shimmer bar */}
        {(hudState.phase === 'processing' || hudState.phase === 'polishing_async') && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
            <div className="h-full w-1/2 bg-gradient-to-r from-transparent via-indigo-400/15 to-transparent animate-hud-shimmer" />
          </div>
        )}

        {/* LISTENING STATE */}
        {hudState.phase === 'listening' && (
          <div className="flex items-center gap-3.5">
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-rose-500/30 animate-pulse-ring" />
              <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-rose-500 to-indigo-500 text-white shadow-inner">
                <Mic className="h-3.5 w-3.5" />
              </span>
            </div>

            <div className="flex flex-col gap-1 min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 h-6">
                  {bars.map((level, idx) => (
                    <span
                      key={idx}
                      className="w-[3px] rounded-full bg-gradient-to-t from-indigo-400 via-sky-300 to-white transition-all duration-75"
                      style={{ height: `${Math.round(5 + level * 18)}px` }}
                    />
                  ))}
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-300/90">
                  {formatElapsed(elapsedMs)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                <span className="truncate max-w-[155px] text-indigo-300/90 font-medium">
                  {appBadge}
                </span>
                <span className="shrink-0">
                  {hudState.triggerMode === 'toggle'
                    ? `再按 ${hudState.hotkeyLabel} 结束 · Esc 取消`
                    : '松开上屏 · Esc 取消'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => window.voxflowHud?.requestCancel()}
              title="取消"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white transition"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* PROCESSING STATE */}
        {hudState.phase === 'processing' && (
          <div className="relative flex items-center gap-3">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
            <div className="flex flex-col min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                <span>实时语音识别中…</span>
              </div>
              <span className="text-[10px] text-slate-400 truncate">{appBadge}</span>
            </div>
          </div>
        )}

        {/* ASYNC POLISHING STATE (Phase 1 draft already inserted, Phase 2 running non-blocking) */}
        {hudState.phase === 'polishing_async' && (
          <div className="relative flex items-center gap-2.5 max-w-[396px]">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-sky-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-100 truncate font-medium">
                {hudState.previewText || '原文已上屏'}
              </p>
              <div className="flex items-center gap-2 text-[10px] text-sky-300/85">
                <span>已先上屏 · 后台异步书面化替换中…</span>
                {typeof hudState.latencyMs === 'number' && (
                  <span className="font-mono text-emerald-300/85">ASR {hudState.latencyMs}ms</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* INSERTED SUCCESS STATE */}
        {hudState.phase === 'inserted' && (
          <div className="flex items-center gap-2.5">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
              <Check className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-100 truncate font-medium">
                {hudState.previewText || '已插入光标处'}
              </p>
              <div className="flex items-center gap-2 text-[10px] text-emerald-300/80">
                <span>已写入 {hudState.appContext?.appName || '当前输入框'}</span>
                {typeof hudState.latencyMs === 'number' && (
                  <span className="font-mono">{hudState.latencyMs}ms</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* CLIPBOARD FALLBACK STATE */}
        {hudState.phase === 'copied_fallback' && (
          <div className="flex items-center gap-2.5">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-300">
              <Copy className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-amber-100 truncate font-medium">
                {hudState.previewText || hudState.errorMessage}
              </p>
              <p className="text-[10px] text-amber-300/85 truncate">
                {copiedNotice ? '已重新复制到剪贴板' : hudState.errorMessage || '已复制到剪贴板，按 ⌘V 粘贴'}
              </p>
            </div>
            {hudState.previewText && (
              <button
                type="button"
                onClick={handleCopyFallback}
                className="shrink-0 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-400/30 transition"
              >
                {copiedNotice ? '已复制' : '复制'}
              </button>
            )}
          </div>
        )}

        {/* CANCELLED STATE */}
        {hudState.phase === 'cancelled' && (
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <X className="h-3.5 w-3.5 text-slate-400" />
            <span>{hudState.errorMessage || '已取消'}</span>
          </div>
        )}

        {/* ERROR STATE */}
        {hudState.phase === 'error' && (
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-xs leading-relaxed text-rose-100 whitespace-pre-wrap break-words max-h-[112px] overflow-y-auto select-text">
                {hudState.errorMessage || '语音处理失败，请检查设置'}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyError}
                  className="inline-flex items-center gap-1 rounded-md bg-rose-400/20 px-2 py-0.5 text-[10px] font-medium text-rose-100 hover:bg-rose-400/30 transition"
                >
                  <Copy className="h-3 w-3" />
                  <span>{copiedNotice ? '已复制完整错误' : '复制完整错误'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.voxflowHud?.openDashboard()}
                  className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-white/20 transition"
                >
                  打开设置切换模型
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.voxflowHud?.requestCancel()}
              title="关闭"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-rose-200/70 hover:bg-white/10 hover:text-white transition"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
