import React, { useMemo, useState } from 'react';
import { Check, Copy, Search, Trash2 } from 'lucide-react';
import type { DictationPhase, HistoryItem } from '../../../shared/types';

interface DictationFeedProps {
  history: HistoryItem[];
  phase: DictationPhase;
  onCopy: (text: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

function formatTime(ts: number): string {
  const date = new Date(ts);
  const time = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString('zh-CN')} ${time}`;
}

export const DictationFeed: React.FC<DictationFeedProps> = ({
  history,
  phase,
  onCopy,
  onDelete,
  onClearAll,
}) => {
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (item) =>
        item.polishedText.toLowerCase().includes(q) ||
        item.rawText.toLowerCase().includes(q) ||
        item.appContext.appName.toLowerCase().includes(q),
    );
  }, [history, query]);

  const handleCopy = (item: HistoryItem) => {
    onCopy(item.polishedText);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1400);
  };

  let emptyMessage = '点击「开始说话」留下第一条输入记录';
  if (query.trim()) emptyMessage = '没有匹配的记录';
  else if (phase === 'listening') emptyMessage = '正在聆听…';
  else if (phase === 'processing') emptyMessage = '正在转写…';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="shrink-0 flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="搜索输入记录"
            placeholder="搜索输入记录…"
            className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-white/20 focus:outline-none select-text"
          />
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="rounded-lg px-2.5 py-1.5 text-xs text-zinc-500 hover:bg-white/[0.05] hover:text-rose-300 transition"
          >
            清空全部
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">
          {emptyMessage}
        </div>
      ) : (
        <ol aria-label="输入记录" className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
          {filtered.map((item) => {
            const isExpanded = expandedId === item.id;
            const hasDiff = Boolean(item.rawText && item.rawText !== item.polishedText);
            return (
              <li key={item.id} className="group flex items-start justify-between gap-3 px-4 py-3 hover:bg-white/[0.025]">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="break-words text-[14px] leading-relaxed text-zinc-100 whitespace-pre-wrap select-text">
                    {item.polishedText}
                  </p>

                  {isExpanded && hasDiff && (
                    <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-400 select-text">
                      原文：{item.rawText}
                    </p>
                  )}

                  <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                    {item.injectionMethod === 'playground' ? 'VoxFlow' : item.appContext.appName} · {formatTime(item.createdAt)}
                    {hasDiff && (
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedId(isExpanded ? null : item.id)}
                        className="text-zinc-400 hover:text-white"
                      >
                        {isExpanded ? '收起原文' : '查看原文'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition">
                  <button
                    type="button"
                    onClick={() => handleCopy(item)}
                    title="复制"
                    className="rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white transition"
                  >
                    {copiedId === item.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    title="删除"
                    className="rounded-md p-1.5 text-zinc-500 hover:bg-white/10 hover:text-rose-300 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};
