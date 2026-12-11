import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { POLISH_MODE_META } from '../../../shared/defaults';
import type { AppConfig, AppStyleRule, DictionaryEntry, PolishMode } from '../../../shared/types';

interface ModesTabProps {
  config: AppConfig;
  onUpdateConfig: (patch: Partial<AppConfig>) => void;
}

export const ModesTab: React.FC<ModesTabProps> = ({ config, onUpdateConfig }) => {
  const [newAppMatch, setNewAppMatch] = useState('');
  const [newAppMode, setNewAppMode] = useState<PolishMode>('concise');
  const [newTerm, setNewTerm] = useState('');

  const handleAddRule = () => {
    const match = newAppMatch.trim();
    if (!match) return;
    const rule: AppStyleRule = {
      id: `rule-${Date.now()}`,
      match,
      mode: newAppMode,
      enabled: true,
    };
    onUpdateConfig({ appStyleRules: [rule, ...config.appStyleRules] });
    setNewAppMatch('');
  };

  const handleToggleRule = (id: string) => {
    onUpdateConfig({
      appStyleRules: config.appStyleRules.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r,
      ),
    });
  };

  const handleDeleteRule = (id: string) => {
    onUpdateConfig({
      appStyleRules: config.appStyleRules.filter((r) => r.id !== id),
    });
  };

  const handleAddDict = () => {
    const term = newTerm.trim();
    if (!term) return;
    const entry: DictionaryEntry = {
      id: `dict-${Date.now()}`,
      term,
    };
    onUpdateConfig({ dictionary: [entry, ...config.dictionary] });
    setNewTerm('');
  };

  const handleDeleteDict = (id: string) => {
    onUpdateConfig({
      dictionary: config.dictionary.filter((d) => d.id !== id),
    });
  };

  return (
    <div className="flex-1 min-h-0 grid grid-cols-2 gap-3.5">
      {/* Left: App Auto-Style Rules */}
      <section className="flex flex-col min-h-0 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
        <div className="flex items-center justify-between mb-2.5 shrink-0">
          <span className="text-xs font-medium text-zinc-200">应用自动风格</span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400">
            <input
              type="checkbox"
              checked={config.autoAdaptAppContext}
              onChange={(e) => onUpdateConfig({ autoAdaptAppContext: e.target.checked })}
              className="accent-zinc-200"
            />
            <span>启用</span>
          </label>
        </div>

        <div className="flex gap-1.5 mb-2.5 shrink-0">
          <input
            type="text"
            value={newAppMatch}
            onChange={(e) => setNewAppMatch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddRule()}
            placeholder="应用名（如 Cursor）"
            className="flex-1 min-w-0 rounded-lg border border-white/[0.08] bg-black/25 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-white/20 focus:outline-none select-text"
          />
          <select
            value={newAppMode}
            onChange={(e) => setNewAppMode(e.target.value as PolishMode)}
            className="rounded-lg border border-white/[0.08] bg-black/25 px-2 py-1.5 text-xs text-zinc-200 focus:outline-none"
          >
            {(Object.keys(POLISH_MODE_META) as PolishMode[]).map((m) => (
              <option key={m} value={m}>
                {POLISH_MODE_META[m].shortLabel}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleAddRule}
            className="rounded-lg bg-white/[0.08] px-2 text-zinc-200 hover:bg-white/[0.14] transition shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.05]">
          {config.appStyleRules.map((rule) => (
            <div key={rule.id} className="flex items-center justify-between py-1.5 text-xs">
              <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={() => handleToggleRule(rule.id)}
                  className="accent-zinc-200"
                />
                <span className="text-zinc-200 truncate">{rule.match}</span>
              </label>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] text-zinc-500">
                  {POLISH_MODE_META[rule.mode].shortLabel}
                </span>
                <button
                  type="button"
                  onClick={() => handleDeleteRule(rule.id)}
                  className="text-zinc-600 hover:text-rose-300 transition"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Right: Personal Dictionary */}
      <section className="flex flex-col min-h-0 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
        <div className="flex items-center justify-between mb-2.5 shrink-0">
          <span className="text-xs font-medium text-zinc-200">专有名词词表</span>
          <span className="text-[11px] text-zinc-500">{config.dictionary.length}</span>
        </div>

        <div className="flex gap-1.5 mb-2.5 shrink-0">
          <input
            type="text"
            value={newTerm}
            onChange={(e) => setNewTerm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAddDict()}
            placeholder="添加专有名词（如 Manus）"
            className="flex-1 min-w-0 rounded-lg border border-white/[0.08] bg-black/25 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-white/20 focus:outline-none select-text"
          />
          <button
            type="button"
            onClick={handleAddDict}
            className="rounded-lg bg-white/[0.08] px-2 text-zinc-200 hover:bg-white/[0.14] transition shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto content-start flex flex-wrap gap-1.5">
          {config.dictionary.map((entry) => (
            <span
              key={entry.id}
              className="inline-flex h-fit items-center gap-1 rounded-md border border-white/[0.08] bg-black/20 pl-2.5 pr-1.5 py-1 text-xs text-zinc-300"
            >
              <span>{entry.term}</span>
              <button
                type="button"
                onClick={() => handleDeleteDict(entry.id)}
                className="text-zinc-500 hover:text-rose-300 transition"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      </section>
    </div>
  );
};
