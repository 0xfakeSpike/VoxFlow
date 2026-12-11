import React, { useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { HOTKEY_LABELS, PROVIDER_PRESETS } from '../../../shared/defaults';
import type { AppConfig, HotkeyPreset, PermissionStatus, ProviderPreset } from '../../../shared/types';
import { ModesTab } from './ModesTab';

interface SettingsTabProps {
  config: AppConfig;
  permissions: PermissionStatus;
  testConnection: () => Promise<{ ok: boolean; message: string; latencyMs: number }>;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
  onRefreshPermissions: () => void;
  onOpenPermissionSettings: (target: 'microphone' | 'accessibility') => void;
}

type SettingsSubTab = 'general' | 'model' | 'dictionary';

export const SettingsTab: React.FC<SettingsTabProps> = ({
  config,
  permissions,
  testConnection,
  onUpdateConfig,
  onRefreshPermissions,
  onOpenPermissionSettings,
}) => {
  const [subTab, setSubTab] = useState<SettingsSubTab>('general');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs: number } | null>(
    null,
  );

  const handleSelectProvider = (preset: ProviderPreset) => {
    const info = PROVIDER_PRESETS[preset];
    onUpdateConfig({
      providerPreset: preset,
      asrProtocol: info.asrProtocol,
      ...(preset !== 'demo'
        ? {
            asrBaseUrl: info.asrBaseUrl,
            asrModel: info.asrModel,
            llmBaseUrl: info.llmBaseUrl,
            llmModel: info.llmModel,
          }
        : {}),
    });
    setTestResult(null);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await testConnection());
    } finally {
      setTesting(false);
    }
  };

  const subTabs: Array<{ key: SettingsSubTab; label: string }> = [
    { key: 'general', label: '常规' },
    { key: 'model', label: '模型' },
    { key: 'dictionary', label: '词表与规则' },
  ];

  return (
    <div className="flex h-full flex-col gap-3.5 min-h-0">
      {/* Subtle Sub-Navigation */}
      <div className="shrink-0 flex items-center gap-1 border-b border-white/[0.07] pb-2">
        {subTabs.map((item) => {
          const active = subTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setSubTab(item.key)}
              className={`rounded-md px-3 py-1 text-xs transition ${
                active
                  ? 'bg-white/[0.1] text-white font-medium'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Pane 1: General (Clean Native macOS Toggle Rows) */}
      {subTab === 'general' && (
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] divide-y divide-white/[0.06]">
          {/* Hotkey */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-xs text-zinc-200 shrink-0">触发快捷键</span>
            <div className="flex items-center gap-1.5">
              {(Object.keys(HOTKEY_LABELS) as HotkeyPreset[]).map((preset) => {
                const meta = HOTKEY_LABELS[preset];
                const label = permissions.platform === 'darwin' ? meta.mac : meta.other;
                const active = config.hotkey === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onUpdateConfig({ hotkey: preset })}
                    className={`rounded-md border px-2 py-1 font-mono text-[11px] transition ${
                      active
                        ? 'border-white/25 bg-white/[0.12] text-white'
                        : 'border-white/[0.07] bg-black/20 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Async Polish */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-xs text-zinc-200">异步润色替换</span>
            <div className="flex items-center gap-3">
              {config.asyncLlmPolish && (
                <div className="inline-flex rounded-md bg-black/30 p-0.5 text-[11px]">
                  {(
                    [
                      { key: 'select_all_replace', label: '全选替换' },
                      { key: 'undo_replace', label: '撤销替换' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => onUpdateConfig({ asyncReplaceStrategy: opt.key })}
                      className={`rounded px-2 py-0.5 transition ${
                        config.asyncReplaceStrategy === opt.key
                          ? 'bg-white/[0.14] text-white'
                          : 'text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
              <input
                type="checkbox"
                checked={config.asyncLlmPolish}
                onChange={(e) => onUpdateConfig({ asyncLlmPolish: e.target.checked })}
                className="h-4 w-4 accent-zinc-200"
              />
            </div>
          </div>

          {/* Preserve Clipboard */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-xs text-zinc-200">粘贴后还原剪贴板</span>
            <input
              type="checkbox"
              checked={config.preserveClipboard}
              onChange={(e) => onUpdateConfig({ preserveClipboard: e.target.checked })}
              className="h-4 w-4 accent-zinc-200"
            />
          </div>

          {/* Earcons */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-xs text-zinc-200">提示音效</span>
            <input
              type="checkbox"
              checked={config.enableEarcons}
              onChange={(e) => onUpdateConfig({ enableEarcons: e.target.checked })}
              className="h-4 w-4 accent-zinc-200"
            />
          </div>

          {/* HUD Position */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-xs text-zinc-200">悬浮条位置</span>
            <div className="inline-flex rounded-md bg-black/30 p-0.5 text-[11px]">
              {(['bottom', 'top'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => onUpdateConfig({ hudPosition: pos })}
                  className={`rounded px-2.5 py-0.5 transition ${
                    config.hudPosition === pos
                      ? 'bg-white/[0.14] text-white'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {pos === 'bottom' ? '底部' : '顶部'}
                </button>
              ))}
            </div>
          </div>

          {/* System Permissions (Quiet Single Row) */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-xs text-zinc-200">系统权限</span>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-zinc-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    permissions.microphone === 'granted' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                麦克风
                {permissions.microphone !== 'granted' && (
                  <button
                    type="button"
                    onClick={() => onOpenPermissionSettings('microphone')}
                    className="text-amber-300 hover:underline"
                  >
                    去开启
                  </button>
                )}
              </span>

              <span className="inline-flex items-center gap-1.5 text-zinc-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    permissions.accessibility ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                辅助功能
                {!permissions.accessibility && (
                  <button
                    type="button"
                    onClick={() => onOpenPermissionSettings('accessibility')}
                    className="text-amber-300 hover:underline"
                  >
                    去开启
                  </button>
                )}
              </span>

              <button
                type="button"
                onClick={onRefreshPermissions}
                title="重新检测"
                className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 transition"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pane 2: AI Model (Simple by Default, Advanced Collapsible) */}
      {subTab === 'model' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto">
          {/* Provider Row */}
          <div className="shrink-0 inline-flex w-fit rounded-lg bg-white/[0.04] p-0.5">
            {(Object.keys(PROVIDER_PRESETS) as ProviderPreset[]).map((preset) => {
              const active = config.providerPreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSelectProvider(preset)}
                  className={`rounded-md px-3 py-1.5 text-xs transition ${
                    active
                      ? 'bg-white/[0.12] text-white font-medium'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {PROVIDER_PRESETS[preset].name}
                </button>
              );
            })}
          </div>

          {config.providerPreset === 'demo' ? (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-6 text-xs text-zinc-400">
              当前为免 Key 本地体验模式。切换到 OpenRouter、OpenAI 或 Groq 即可启用云端语音识别。
            </div>
          ) : (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] divide-y divide-white/[0.06]">
              {/* API Key */}
              <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                <span className="w-24 shrink-0 text-xs text-zinc-300">API Key</span>
                <input
                  type="password"
                  value={config.asrApiKey}
                  onChange={(e) => onUpdateConfig({ asrApiKey: e.target.value })}
                  placeholder="sk-..."
                  className="flex-1 rounded-lg border border-white/[0.08] bg-black/25 px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-white/25 focus:outline-none select-text"
                />
              </div>

              {/* ASR Model */}
              <div className="flex items-start justify-between gap-4 px-4 py-2.5">
                <span className="w-24 shrink-0 pt-1.5 text-xs text-zinc-300">语音模型</span>
                <div className="flex-1 space-y-1.5">
                  <input
                    type="text"
                    value={config.asrModel}
                    onChange={(e) => onUpdateConfig({ asrModel: e.target.value })}
                    className="w-full rounded-lg border border-white/[0.08] bg-black/25 px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-white/25 focus:outline-none select-text"
                  />
                  {config.providerPreset === 'openrouter' && (
                    <div className="flex gap-1.5">
                      {[
                        { id: 'mistralai/voxtral-small-24b-2507', label: 'Voxtral 24B' },
                        { id: 'openai/gpt-audio-mini', label: 'GPT Audio Mini' },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onUpdateConfig({ asrModel: m.id })}
                          className={`rounded px-2 py-0.5 text-[11px] transition ${
                            config.asrModel === m.id
                              ? 'bg-white/[0.12] text-white'
                              : 'text-zinc-500 hover:text-zinc-300'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* LLM Model */}
              <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                <div className="w-24 shrink-0 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={config.enableLlmPolish}
                    onChange={(e) => onUpdateConfig({ enableLlmPolish: e.target.checked })}
                    className="accent-zinc-200"
                  />
                  <span className="text-xs text-zinc-300">润色模型</span>
                </div>
                <input
                  type="text"
                  disabled={!config.enableLlmPolish}
                  value={config.llmModel}
                  onChange={(e) => onUpdateConfig({ llmModel: e.target.value })}
                  className="flex-1 rounded-lg border border-white/[0.08] bg-black/25 px-3 py-1.5 font-mono text-xs text-zinc-100 disabled:opacity-40 focus:border-white/25 focus:outline-none select-text"
                />
              </div>

              {/* Collapsible Advanced Section + Test Connection */}
              <div className="px-4 py-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 transition"
                  >
                    {showAdvanced ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <span>高级选项</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    {testResult && (
                      <span
                        className={`text-[11px] ${
                          testResult.ok ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {testResult.message} ({testResult.latencyMs}ms)
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={testing}
                      onClick={() => void handleTestConnection()}
                      className="rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1 text-xs text-zinc-200 hover:bg-white/[0.12] transition disabled:opacity-50"
                    >
                      {testing ? '检测中…' : '测试连接'}
                    </button>
                  </div>
                </div>

                {showAdvanced && (
                  <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">接口协议</label>
                      <select
                        value={config.asrProtocol}
                        onChange={(e) =>
                          onUpdateConfig({ asrProtocol: e.target.value as AppConfig['asrProtocol'] })
                        }
                        className="w-full rounded-lg border border-white/[0.08] bg-black/25 px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none"
                      >
                        <option value="chat_input_audio">Multimodal input_audio</option>
                        <option value="whisper_multipart">Whisper Multipart</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">API Base URL</label>
                      <input
                        type="text"
                        value={config.asrBaseUrl}
                        onChange={(e) =>
                          onUpdateConfig({ asrBaseUrl: e.target.value, llmBaseUrl: e.target.value })
                        }
                        className="w-full rounded-lg border border-white/[0.08] bg-black/25 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:outline-none select-text"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pane 3: Dictionary & App Rules */}
      {subTab === 'dictionary' && <ModesTab config={config} onUpdateConfig={onUpdateConfig} />}
    </div>
  );
};
