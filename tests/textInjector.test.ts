import { describe, expect, it, vi } from 'vitest';
import {
  TextInjector,
  type ClipboardAdapter,
  type ClipboardSnapshot,
  type PasteDriver,
} from '../src/main/textInjector';

class MemoryClipboard implements ClipboardAdapter {
  public currentText = '';
  public currentHtml = '';
  public restoreCalls = 0;

  constructor(initialText = '', initialHtml = '') {
    this.currentText = initialText;
    this.currentHtml = initialHtml;
  }

  snapshot(): ClipboardSnapshot {
    return {
      text: this.currentText,
      html: this.currentHtml,
      rtf: '',
      imageEmpty: true,
      wasEmpty: !this.currentText && !this.currentHtml,
    };
  }

  writeText(text: string): void {
    this.currentText = text;
    this.currentHtml = '';
  }

  readText(): string {
    return this.currentText;
  }

  restore(snapshot: ClipboardSnapshot): void {
    this.restoreCalls += 1;
    this.currentText = snapshot.wasEmpty ? '' : snapshot.text;
    this.currentHtml = snapshot.wasEmpty ? '' : snapshot.html;
  }
}

describe('TextInjector', () => {
  it('snapshots clipboard, pastes text, and restores original rich clipboard afterwards', async () => {
    const cb = new MemoryClipboard('original secret', '<b>original secret</b>');
    const pastedValues: string[] = [];
    const driver: PasteDriver = {
      triggerPaste: async () => {
        pastedValues.push(cb.readText());
      },
    };

    const injector = new TextInjector(cb, driver, async () => {});
    const res = await injector.injectText('润色后的书面文本。', {
      preserveClipboard: true,
      restoreDelayMs: 250,
      canSimulatePaste: true,
    });

    expect(res.success).toBe(true);
    expect(res.method).toBe('paste');
    expect(res.clipboardRestored).toBe(true);
    expect(pastedValues).toEqual(['润色后的书面文本。']);
    expect(cb.currentText).toBe('original secret');
    expect(cb.currentHtml).toBe('<b>original secret</b>');
    expect(cb.restoreCalls).toBe(1);
  });

  it('does NOT overwrite clipboard if user manually copied something else before restore delay', async () => {
    const cb = new MemoryClipboard('old item');
    const driver: PasteDriver = {
      triggerPaste: async () => {
        // Simulate user copying something new right after paste
        cb.writeText('user new copy');
      },
    };

    const injector = new TextInjector(cb, driver, async () => {});
    const res = await injector.injectText('spoken text', {
      preserveClipboard: true,
      restoreDelayMs: 250,
      canSimulatePaste: true,
    });

    expect(res.success).toBe(true);
    expect(res.clipboardRestored).toBe(false);
    expect(cb.currentText).toBe('user new copy');
    expect(cb.restoreCalls).toBe(0);
  });

  it('falls back gracefully to clipboard copy when Accessibility permission is missing', async () => {
    const cb = new MemoryClipboard('old');
    const triggerPaste = vi.fn();
    const injector = new TextInjector(cb, { triggerPaste }, async () => {});

    const res = await injector.injectText('需要粘贴的文本', {
      preserveClipboard: true,
      restoreDelayMs: 250,
      canSimulatePaste: false,
    });

    expect(res.success).toBe(false);
    expect(res.method).toBe('clipboard_fallback');
    expect(triggerPaste).not.toHaveBeenCalled();
    expect(cb.currentText).toBe('需要粘贴的文本');
  });

  it('falls back safely when OS paste driver throws an error', async () => {
    const cb = new MemoryClipboard('old');
    const driver: PasteDriver = {
      triggerPaste: async () => {
        throw new Error('System Events permission denied');
      },
    };

    const injector = new TextInjector(cb, driver, async () => {});
    const res = await injector.injectText('重要口述内容', {
      preserveClipboard: true,
      restoreDelayMs: 250,
      canSimulatePaste: true,
    });

    expect(res.success).toBe(false);
    expect(res.method).toBe('clipboard_fallback');
    expect(cb.currentText).toBe('重要口述内容');
  });

  it('replaces previously inserted draft using select_all_replace (Cmd+A+V) and restores clipboard', async () => {
    const cb = new MemoryClipboard('prior clipboard item');
    const ops: Array<{ strategy: string; pasted: string }> = [];
    const driver: PasteDriver = {
      triggerPaste: async () => {},
      triggerReplacePaste: async (strategy) => {
        ops.push({ strategy, pasted: cb.readText() });
      },
    };

    const injector = new TextInjector(cb, driver, async () => {});
    const res = await injector.replaceInjectedText('异步润色后的最终文本。', {
      preserveClipboard: true,
      restoreDelayMs: 250,
      canSimulatePaste: true,
      replaceStrategy: 'select_all_replace',
    });

    expect(res.success).toBe(true);
    expect(res.operation).toBe('select_all_replace');
    expect(res.clipboardRestored).toBe(true);
    expect(ops).toEqual([{ strategy: 'select_all_replace', pasted: '异步润色后的最终文本。' }]);
    expect(cb.currentText).toBe('prior clipboard item');
  });

  it('supports undo_replace (Cmd+Z+V) strategy for long-document preservation', async () => {
    const cb = new MemoryClipboard('doc snippet');
    const strategies: string[] = [];
    const driver: PasteDriver = {
      triggerPaste: async () => {},
      triggerReplacePaste: async (strategy) => {
        strategies.push(strategy);
      },
    };

    const injector = new TextInjector(cb, driver, async () => {});
    const res = await injector.replaceInjectedText('长文档原地更新。', {
      preserveClipboard: true,
      restoreDelayMs: 250,
      canSimulatePaste: true,
      replaceStrategy: 'undo_replace',
    });

    expect(res.success).toBe(true);
    expect(res.operation).toBe('undo_replace');
    expect(strategies).toEqual(['undo_replace']);
  });

  it('chains original clipboard snapshot across non-blocking Phase-1 insert and Phase-2 replace', async () => {
    const cb = new MemoryClipboard('user-precious-clipboard');
    const driver: PasteDriver = {
      triggerPaste: async () => {},
      triggerReplacePaste: async () => {},
    };

    const injector = new TextInjector(cb, driver, async () => {});
    // Phase 1 returns immediately without blocking on restoreDelayMs
    const p1 = await injector.injectText('初稿文本', {
      preserveClipboard: true,
      restoreDelayMs: 500,
      canSimulatePaste: true,
      awaitClipboardRestore: false,
    });
    expect(p1.success).toBe(true);
    expect(cb.currentText).toBe('初稿文本');

    // Phase 2 fires before Phase 1's 500ms timer expires: must cancel Phase 1 timer & restore ORIGINAL user clipboard!
    const p2 = await injector.replaceInjectedText('润色后最终文本。', {
      preserveClipboard: true,
      restoreDelayMs: 200,
      canSimulatePaste: true,
      replaceStrategy: 'select_all_replace',
    });
    expect(p2.success).toBe(true);
    expect(cb.currentText).toBe('user-precious-clipboard');
    injector.dispose();
  });
});
