import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { clipboard, nativeImage, type Data, type NativeImage } from 'electron';
import type { ActiveAppContext, AsyncReplaceStrategy, InjectionResult } from '../shared/types';

const execFileAsync = promisify(execFile);

export interface ClipboardSnapshot {
  text: string;
  html: string;
  rtf: string;
  imageEmpty: boolean;
  image?: NativeImage;
  wasEmpty: boolean;
}

export interface ClipboardAdapter {
  snapshot(): ClipboardSnapshot;
  writeText(text: string): void;
  readText(): string;
  restore(snapshot: ClipboardSnapshot): void;
}

export interface PasteDriver {
  triggerPaste(appContext?: ActiveAppContext): Promise<void>;
  triggerReplacePaste?(
    strategy: AsyncReplaceStrategy,
    appContext?: ActiveAppContext,
  ): Promise<void>;
}

export class ElectronClipboardAdapter implements ClipboardAdapter {
  snapshot(): ClipboardSnapshot {
    const text = clipboard.readText();
    const html = clipboard.readHTML();
    const rtf = clipboard.readRTF();
    const image = clipboard.readImage();
    const imageEmpty = !image || image.isEmpty();
    const wasEmpty = !text && !html && !rtf && imageEmpty;

    return {
      text,
      html,
      rtf,
      imageEmpty,
      image: imageEmpty ? undefined : nativeImage.createFromBuffer(image.toPNG()),
      wasEmpty,
    };
  }

  writeText(text: string): void {
    clipboard.writeText(text);
  }

  readText(): string {
    return clipboard.readText();
  }

  restore(snapshot: ClipboardSnapshot): void {
    if (snapshot.wasEmpty) {
      clipboard.clear();
      return;
    }

    const data: Data = {};
    if (snapshot.text) data.text = snapshot.text;
    if (snapshot.html) data.html = snapshot.html;
    if (snapshot.rtf) data.rtf = snapshot.rtf;
    if (!snapshot.imageEmpty && snapshot.image) data.image = snapshot.image;
    clipboard.write(data);
  }
}

export class OsPasteDriver implements PasteDriver {
  async triggerPaste(appContext?: ActiveAppContext): Promise<void> {
    if (process.platform === 'darwin') {
      // Use physical key code 9 ("V") rather than keystroke "v" so it works reliably
      // even when Chinese Pinyin IME or non-Latin keyboard layouts are active.
      await execFileAsync(
        'osascript',
        ['-e', 'tell application "System Events" to key code 9 using command down'],
        { timeout: 2500 },
      );
      return;
    }

    if (process.platform === 'win32') {
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("^v")',
        ],
        { timeout: 2500 },
      );
      return;
    }

    if (process.platform === 'linux') {
      const isTerminal =
        appContext?.category === 'code_terminal' &&
        /(terminal|konsole|alacritty|kitty|wezterm|tilix|xterm|urxvt|ghostty)/i.test(
          appContext.appName,
        );
      const combo = isTerminal ? 'ctrl+shift+v' : 'ctrl+v';
      await execFileAsync('xdotool', ['key', '--clearmodifiers', combo], { timeout: 2500 });
      return;
    }

    throw new Error(`Unsupported platform: ${process.platform}`);
  }

  /**
   * Phase-2 asynchronous replacement driver:
   * - select_all_replace: Cmd+A (key code 0) -> Cmd+V (key code 9). Ideal for chat & single-field inputs.
   *   TODO(token-opt): Replace full-field Cmd+A with incremental span/diff replacement for long documents
   *   and optimize LLM token consumption during continuous multi-sentence dictation.
   * - undo_replace: Cmd+Z (key code 6) -> Cmd+V (key code 9). Safely replaces only the last pasted span in long docs.
   */
  async triggerReplacePaste(
    strategy: AsyncReplaceStrategy,
    appContext?: ActiveAppContext,
  ): Promise<void> {
    if (process.platform === 'darwin') {
      const firstKeyCode = strategy === 'undo_replace' ? 6 : 0; // 6 = 'Z', 0 = 'A' on macOS ANSI
      await execFileAsync(
        'osascript',
        [
          '-e',
          `tell application "System Events"
             key code ${firstKeyCode} using command down
             delay 0.045
             key code 9 using command down
           end tell`,
        ],
        { timeout: 3000 },
      );
      return;
    }

    if (process.platform === 'win32') {
      const seq = strategy === 'undo_replace' ? '^z^v' : '^a^v';
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("${seq}")`,
        ],
        { timeout: 3000 },
      );
      return;
    }

    if (process.platform === 'linux') {
      const firstKey = strategy === 'undo_replace' ? 'ctrl+z' : 'ctrl+a';
      const isTerminal =
        appContext?.category === 'code_terminal' &&
        /(terminal|konsole|alacritty|kitty|wezterm|tilix|xterm|urxvt|ghostty)/i.test(
          appContext.appName,
        );
      const pasteKey = isTerminal ? 'ctrl+shift+v' : 'ctrl+v';
      await execFileAsync('xdotool', ['key', '--clearmodifiers', firstKey], { timeout: 2000 });
      await execFileAsync('xdotool', ['key', '--clearmodifiers', pasteKey], { timeout: 2000 });
      return;
    }

    throw new Error(`Unsupported platform: ${process.platform}`);
  }
}

export interface InjectOptions {
  preserveClipboard: boolean;
  restoreDelayMs: number;
  appContext?: ActiveAppContext;
  canSimulatePaste?: boolean;
  replaceStrategy?: AsyncReplaceStrategy;
  /**
   * When false, clipboard restoration is scheduled asynchronously so latency-critical
   * callers (such as Phase-1 -> Phase-2 async polish) are not blocked by restoreDelayMs.
   * Defaults to true for deterministic synchronous completion.
   */
  awaitClipboardRestore?: boolean;
}

export class TextInjector {
  private clipboardAdapter: ClipboardAdapter;
  private pasteDriver: PasteDriver;
  private sleepFn: (ms: number) => Promise<void>;
  private pendingRestoreTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingOriginalSnapshot: ClipboardSnapshot | null = null;
  private simulatingPasteCount = 0;

  constructor(
    clipboardAdapter: ClipboardAdapter = new ElectronClipboardAdapter(),
    pasteDriver: PasteDriver = new OsPasteDriver(),
    sleepFn: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.clipboardAdapter = clipboardAdapter;
    this.pasteDriver = pasteDriver;
    this.sleepFn = sleepFn;
  }

  isPasting(): boolean {
    return this.simulatingPasteCount > 0;
  }

  dispose(): void {
    if (this.pendingRestoreTimer) {
      clearTimeout(this.pendingRestoreTimer);
      this.pendingRestoreTimer = null;
    }
    this.pendingOriginalSnapshot = null;
  }

  private captureOrReuseOriginalSnapshot(preserveClipboard: boolean): ClipboardSnapshot | null {
    if (!preserveClipboard) {
      this.dispose();
      return null;
    }
    if (this.pendingRestoreTimer) {
      // Cancel an in-flight Phase-1 restore and keep the user's true pre-dictation clipboard
      clearTimeout(this.pendingRestoreTimer);
      this.pendingRestoreTimer = null;
      if (this.pendingOriginalSnapshot) {
        return this.pendingOriginalSnapshot;
      }
    }
    const snap = this.clipboardAdapter.snapshot();
    this.pendingOriginalSnapshot = snap;
    return snap;
  }

  private async finalizeClipboardRestore(
    injectedText: string,
    snapshot: ClipboardSnapshot | null,
    options: InjectOptions,
  ): Promise<boolean> {
    if (!options.preserveClipboard || !snapshot) {
      this.pendingOriginalSnapshot = null;
      return false;
    }
    const delay = Math.max(120, Math.min(1000, options.restoreDelayMs));

    if (options.awaitClipboardRestore === false) {
      this.pendingRestoreTimer = setTimeout(() => {
        this.pendingRestoreTimer = null;
        const orig = this.pendingOriginalSnapshot;
        this.pendingOriginalSnapshot = null;
        if (orig && this.clipboardAdapter.readText() === injectedText) {
          this.clipboardAdapter.restore(orig);
        }
      }, delay);
      return true;
    }

    await this.sleepFn(delay);
    const orig = this.pendingOriginalSnapshot ?? snapshot;
    this.pendingOriginalSnapshot = null;
    if (this.clipboardAdapter.readText() === injectedText) {
      this.clipboardAdapter.restore(orig);
      return true;
    }
    return false;
  }

  async injectText(text: string, options: InjectOptions): Promise<InjectionResult> {
    const start = Date.now();
    if (!text) {
      return {
        success: false,
        method: 'clipboard_fallback',
        operation: 'insert',
        clipboardRestored: false,
        durationMs: 0,
        error: 'Empty text',
      };
    }

    const snapshot = this.captureOrReuseOriginalSnapshot(options.preserveClipboard);
    this.clipboardAdapter.writeText(text);

    if (options.canSimulatePaste === false) {
      this.pendingOriginalSnapshot = null;
      return {
        success: false,
        method: 'clipboard_fallback',
        operation: 'insert',
        clipboardRestored: false,
        durationMs: Date.now() - start,
        error: '缺少系统辅助功能权限，已为你复制到剪贴板，请按 ⌘V 粘贴',
      };
    }

    this.simulatingPasteCount += 1;
    try {
      await this.sleepFn(25);
      await this.pasteDriver.triggerPaste(options.appContext);

      const clipboardRestored = await this.finalizeClipboardRestore(text, snapshot, options);

      return {
        success: true,
        method: 'paste',
        operation: 'insert',
        clipboardRestored,
        durationMs: Date.now() - start,
      };
    } catch (err) {
      this.pendingOriginalSnapshot = null;
      return {
        success: false,
        method: 'clipboard_fallback',
        operation: 'insert',
        clipboardRestored: false,
        durationMs: Date.now() - start,
        error: err instanceof Error ? err.message : '自动粘贴失败，文本已保留在剪贴板',
      };
    } finally {
      this.simulatingPasteCount = Math.max(0, this.simulatingPasteCount - 1);
    }
  }

  /**
   * Phase-2 asynchronous replacement: swaps the previously inserted draft with the polished text
   * using either select_all_replace (Cmd+A -> Cmd+V) or undo_replace (Cmd+Z -> Cmd+V).
   */
  async replaceInjectedText(text: string, options: InjectOptions): Promise<InjectionResult> {
    const start = Date.now();
    const strategy: AsyncReplaceStrategy = options.replaceStrategy ?? 'select_all_replace';

    if (!text) {
      return {
        success: false,
        method: 'clipboard_fallback',
        operation: strategy,
        clipboardRestored: false,
        durationMs: 0,
        error: 'Empty replacement text',
      };
    }

    const snapshot = this.captureOrReuseOriginalSnapshot(options.preserveClipboard);
    this.clipboardAdapter.writeText(text);

    if (options.canSimulatePaste === false) {
      this.pendingOriginalSnapshot = null;
      return {
        success: false,
        method: 'clipboard_fallback',
        operation: strategy,
        clipboardRestored: false,
        durationMs: Date.now() - start,
        error: '润色已完成并复制到剪贴板，请按 ⌘V 替换',
      };
    }

    this.simulatingPasteCount += 1;
    try {
      await this.sleepFn(25);
      if (this.pasteDriver.triggerReplacePaste) {
        await this.pasteDriver.triggerReplacePaste(strategy, options.appContext);
      } else {
        await this.pasteDriver.triggerPaste(options.appContext);
      }

      const clipboardRestored = await this.finalizeClipboardRestore(text, snapshot, options);

      return {
        success: true,
        method: 'paste',
        operation: strategy,
        clipboardRestored,
        durationMs: Date.now() - start,
      };
    } catch (err) {
      this.pendingOriginalSnapshot = null;
      return {
        success: false,
        method: 'clipboard_fallback',
        operation: strategy,
        clipboardRestored: false,
        durationMs: Date.now() - start,
        error: err instanceof Error ? err.message : '异步替换失败，润色文本已复制到剪贴板',
      };
    } finally {
      this.simulatingPasteCount = Math.max(0, this.simulatingPasteCount - 1);
    }
  }
}
