import React, { useEffect, useState } from 'react';
import { AlertTriangle, AudioWaveform, Copy, X } from 'lucide-react';
import type { DashboardBridgeApi } from '../../preload/dashboardPreload';
import { DEFAULT_CONFIG } from '../../shared/defaults';
import type { AppConfig, DashboardStateSnapshot, DictationPhase, HistoryItem, PermissionStatus } from '../../shared/types';
import { InputTab } from './components/InputTab';
import { SettingsTab } from './components/SettingsTab';

type TabKey = 'input' | 'settings';

export const DashboardApp: React.FC<{ bridge: DashboardBridgeApi }> = ({ bridge }) => {
  const [tab, setTab] = useState<TabKey>('input');
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [phase, setPhase] = useState<DictationPhase>('idle');
  const [permissions, setPermissions] = useState<PermissionStatus | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [copiedError, setCopiedError] = useState(false);

  useEffect(() => {
    const applySnapshot = (snapshot: DashboardStateSnapshot) => {
      setConfig(snapshot.config);
      setHistory(snapshot.history);
      setPhase(snapshot.phase);
      setPermissions(snapshot.permissions);
      setLastError(snapshot.lastError);
      setCopiedError(false);
    };

    let waitingForInitial = true;
    const unsubscribe = bridge.onStateUpdate((snapshot) => {
      waitingForInitial = false;
      applySnapshot(snapshot);
    });
    void bridge.getInitialState().then((snapshot) => {
      if (waitingForInitial) applySnapshot(snapshot);
    });
    return () => {
      waitingForInitial = false;
      unsubscribe();
    };
  }, [bridge]);

  const handleUpdateConfig = async (patch: Partial<AppConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
    setConfig(await bridge.updateConfig(patch));
  };

  const handleRefreshPermissions = async () => {
    setPermissions(await bridge.checkPermissions());
  };

  const handleOpenPermSettings = async (target: 'microphone' | 'accessibility') => {
    setPermissions(await bridge.openPermissionSettings(target));
  };

  const handleCopy = (text: string) => {
    void bridge.copyText(text);
  };

  if (!permissions) return null;

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'input', label: '输入' },
    { key: 'settings', label: '设置' },
  ];

  const statusText =
    phase === 'listening'
      ? '录音中'
      : phase === 'processing'
        ? '识别中'
        : phase === 'polishing_async'
          ? '润色中'
          : '就绪';

  const statusDot =
    phase === 'listening'
      ? 'bg-rose-400 animate-pulse'
      : phase === 'processing' || phase === 'polishing_async'
        ? 'bg-sky-400 animate-pulse'
        : 'bg-emerald-400';

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#111216] text-zinc-100 select-none">
      {/* Minimal macOS-style Unified Titlebar */}
      <header
        className={`app-drag flex h-12 shrink-0 items-center justify-between border-b border-white/[0.07] pr-4 ${
          permissions.platform === 'darwin' ? 'pl-[84px]' : 'pl-4'
        }`}
      >
        {/* Brand */}
        <div className="flex items-center gap-2">
          <AudioWaveform className="h-4 w-4 text-zinc-200" />
          <span className="text-[13px] font-medium tracking-tight text-zinc-100">VoxFlow</span>
        </div>

        <nav className="app-no-drag inline-flex items-center rounded-lg bg-white/[0.05] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setTab(item.key)}
                className={`rounded-md px-4 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-white/[0.12] text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Subtle Live Status */}
        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} />
          <span>{statusText}</span>
        </div>
      </header>

      {/* Main Single-Viewport Content */}
      <main className="flex-1 min-h-0 flex flex-col px-5 py-4 overflow-hidden">
        {lastError && (
          <div className="mb-3 shrink-0 rounded-lg border border-rose-500/35 bg-rose-950/40 px-3.5 py-2.5 text-rose-100">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-rose-100 select-text max-h-20 overflow-y-auto">
                  {lastError}
                </pre>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleCopy(lastError);
                      setCopiedError(true);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-0.5 text-[11px] text-rose-100 hover:bg-white/15 transition"
                  >
                    <Copy className="h-3 w-3" />
                    <span>{copiedError ? '已复制' : '复制'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('settings')}
                    className="rounded bg-white/10 px-2 py-0.5 text-[11px] text-white hover:bg-white/15 transition"
                  >
                    去设置
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLastError(null)}
                className="rounded p-0.5 text-rose-200/70 hover:text-white transition"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col">
          {tab === 'input' && (
            <InputTab
              config={config}
              phase={phase}
              permissions={permissions}
              history={history}
              onUpdateConfig={(p) => void handleUpdateConfig(p)}
              onCopy={handleCopy}
              onOpenPermissionSettings={(t) => void handleOpenPermSettings(t)}
              onToggleRecording={() => void bridge.triggerDictation('playground')}
              onDelete={(id) => void bridge.deleteHistory(id)}
              onClearAll={() => void bridge.clearHistory()}
            />
          )}
          {tab === 'settings' && (
            <SettingsTab
              testConnection={bridge.testConnection}
              config={config}
              permissions={permissions}
              onUpdateConfig={(p) => void handleUpdateConfig(p)}
              onRefreshPermissions={() => void handleRefreshPermissions()}
              onOpenPermissionSettings={(t) => void handleOpenPermSettings(t)}
            />
          )}
        </div>
      </main>
    </div>
  );
};
