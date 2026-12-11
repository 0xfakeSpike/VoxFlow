import React from 'react';
import { AlertCircle, Mic, Square } from 'lucide-react';
import { getEffectiveHotkeyLabel, POLISH_MODE_META } from '../../../shared/defaults';
import type { AppConfig, DictationPhase, HistoryItem, PermissionStatus, PolishMode } from '../../../shared/types';
import { DictationFeed } from './DictationFeed';

interface InputTabProps {
  config: AppConfig;
  phase: DictationPhase;
  permissions: PermissionStatus;
  history: HistoryItem[];
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
  onCopy: (text: string) => void;
  onOpenPermissionSettings: (target: 'microphone' | 'accessibility') => void;
  onToggleRecording: () => void;
}

export const InputTab: React.FC<InputTabProps> = ({
  config,
  phase,
  permissions,
  history,
  onDelete,
  onClearAll,
  onUpdateConfig,
  onCopy,
  onOpenPermissionSettings,
  onToggleRecording,
}) => {
  const hotkeyLabel = getEffectiveHotkeyLabel(
    config.hotkey,
    permissions.globalHookEngine,
    permissions.platform,
  );

  const isListening = phase === 'listening';
  const isProcessing = phase === 'processing';
  const missingMic = permissions.microphone !== 'granted';
  const missingAcc = !permissions.accessibility;

  return (
    <div className="flex h-full flex-col gap-3.5 min-h-0">
      {/* Show permission strip ONLY when a permission is actually missing */}
      {(missingMic || missingAcc) && (
        <div className="shrink-0 flex items-center justify-between gap-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              {missingMic && missingAcc
                ? '需要开启麦克风与辅助功能权限以自动上屏'
                : missingMic
                  ? '尚未开启麦克风权限'
                  : '尚未开启辅助功能权限（当前仅复制到剪贴板）'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {missingMic && (
              <button
                type="button"
                onClick={() => onOpenPermissionSettings('microphone')}
                className="rounded-md bg-amber-400/20 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-400/30 transition"
              >
                开启麦克风
              </button>
            )}
            {missingAcc && (
              <button
                type="button"
                onClick={() => onOpenPermissionSettings('accessibility')}
                className="rounded-md bg-amber-400/20 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-400/30 transition"
              >
                开启辅助功能
              </button>
            )}
          </div>
        </div>
      )}

      {/* Single Calm Action Row */}
      <div className="shrink-0 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm text-zinc-300">
          <span>任意应用按下</span>
          <kbd className="rounded-md border border-white/15 bg-white/[0.07] px-2 py-0.5 font-mono text-xs text-white">
            {hotkeyLabel}
          </kbd>
          <span>直接说话</span>
        </div>

        <button
          type="button"
          disabled={isProcessing || phase === 'cancelled'}
          onClick={onToggleRecording}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-60 ${
            isListening
              ? 'bg-rose-500 text-white hover:bg-rose-600'
              : 'bg-zinc-100 text-zinc-950 hover:bg-white'
          }`}
        >
          {isListening ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          <span>{isListening ? '结束说话' : isProcessing ? '识别中…' : '开始说话'}</span>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {(Object.keys(POLISH_MODE_META) as PolishMode[]).map((modeKey) => {
          const active = config.defaultMode === modeKey;
          return (
            <button
              key={modeKey}
              type="button"
              onClick={() => onUpdateConfig({ defaultMode: modeKey })}
              className={`rounded-md px-2.5 py-1 text-xs transition ${
                active
                  ? 'bg-white/[0.11] text-white font-medium'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {POLISH_MODE_META[modeKey].shortLabel}
            </button>
          );
        })}
      </div>

      <DictationFeed
        history={history}
        phase={phase}
        onCopy={onCopy}
        onDelete={onDelete}
        onClearAll={onClearAll}
      />
    </div>
  );
};
