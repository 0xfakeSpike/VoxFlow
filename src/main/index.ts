import crypto from 'node:crypto';
import { app, BrowserWindow, clipboard, ipcMain } from 'electron';
import { isSameActiveTarget, sanitizeConfigPatch } from '../shared/contextGuard';
import { getEffectiveHotkeyLabel } from '../shared/defaults';
import { resolveEffectiveMode } from '../shared/prompts';
import {
  IPC,
  type ActiveAppContext,
  type AppConfig,
  type DashboardStateSnapshot,
  type DictationPhase,
  type HistoryItem,
  type HudStatePayload,
  type PolishMode,
  type ProcessAudioPayload,
  type TriggerMode,
} from '../shared/types';
import { detectActiveAppContext } from './contextInspector';
import { GlobalHotkeyMonitor } from './hotkeyMonitor';
import { checkPermissions, openPermissionSettings } from './permissions';
import { SpeechPipeline } from './speechPipeline';
import { AppStore } from './store';
import { TextInjector } from './textInjector';
import { TrayController } from './tray';
import { createDashboardWindow, createHudWindow, positionAndShowHud } from './windows';

class VoxFlowApp {
  private store!: AppStore;
  private hudWindow: BrowserWindow | null = null;
  private dashboardWindow: BrowserWindow | null = null;
  private tray!: TrayController;
  private hotkeyMonitor!: GlobalHotkeyMonitor;
  private pipeline = new SpeechPipeline();
  private injector = new TextInjector();

  private phase: DictationPhase = 'idle';
  private activeTriggerMode: TriggerMode = 'hold';
  private activeTarget: 'active_app' | 'playground' = 'active_app';
  private activeAppContext: ActiveAppContext | undefined;
  private activeMode: PolishMode = 'standard';
  private activeStartedAt = 0;
  private dismissTimer: NodeJS.Timeout | null = null;
  private isQuitting = false;
  private sessionGeneration = 0;
  private activeAsyncPolishController: AbortController | null = null;
  private lastError: string | null = null;
  private userEditedDuringAsyncPolish = false;

  async start(): Promise<void> {
    if (process.platform === 'darwin' && app.dock) {
      app.dock.hide();
    }

    this.store = new AppStore();
    const config = this.store.getConfig();
    this.activeMode = config.defaultMode;

    this.hudWindow = createHudWindow();
    this.dashboardWindow = createDashboardWindow();

    this.dashboardWindow.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        this.dashboardWindow?.hide();
        if (process.platform === 'darwin' && app.dock) {
          app.dock.hide();
        }
      }
    });

    this.tray = new TrayController({
      onToggleDictation: () => this.toggleDictation('active_app'),
      onSelectMode: (mode) => this.updateConfig({ defaultMode: mode }),
      onOpenDashboard: () => this.showDashboard(),
      onQuit: () => this.quit(),
    });

    this.hotkeyMonitor = new GlobalHotkeyMonitor(config.hotkey, config.holdThresholdMs, {
      onAction: (action) => {
        if (action.type === 'start') {
          void this.beginListening(action.triggerMode, 'active_app');
        } else if (action.type === 'switch_to_toggle') {
          this.activeTriggerMode = 'toggle';
          this.pushHudState();
        } else if (action.type === 'stop') {
          this.finishListening();
        } else if (action.type === 'cancel') {
          this.cancelListening();
        }
      },
      onUserKeyActivity: () => {
        if (this.phase === 'polishing_async' && !this.injector.isPasting()) {
          this.userEditedDuringAsyncPolish = true;
        }
      },
    });
    this.hotkeyMonitor.start();
    this.tray.init(config, this.phase, this.store.getHistory(), this.hotkeyMonitor.getEngine());

    this.registerIpcHandlers();

    if (config.launchDashboardOnStart) {
      this.dashboardWindow.once('ready-to-show', () => {
        this.showDashboard();
      });
    }
  }

  showDashboard(): void {
    if (!this.dashboardWindow || this.dashboardWindow.isDestroyed()) {
      this.dashboardWindow = createDashboardWindow();
    }
    if (process.platform === 'darwin' && app.dock) {
      void app.dock.show();
    }
    this.dashboardWindow.show();
    this.dashboardWindow.focus();
    this.broadcastDashboardState();
  }

  prepareForQuit(): void {
    if (this.isQuitting) return;
    this.isQuitting = true;
    this.clearDismissTimer();
    this.activeAsyncPolishController?.abort();
    this.activeAsyncPolishController = null;
    this.injector.dispose();
    this.hotkeyMonitor?.stop();
    this.tray?.destroy();
  }

  private quit(): void {
    this.prepareForQuit();
    app.quit();
  }

  private clearDismissTimer(): void {
    if (this.dismissTimer) {
      clearTimeout(this.dismissTimer);
      this.dismissTimer = null;
    }
  }

  private scheduleHudDismiss(delayMs: number): void {
    this.clearDismissTimer();
    this.dismissTimer = setTimeout(() => {
      this.phase = 'idle';
      this.pushHudState();
      if (this.hudWindow && !this.hudWindow.isDestroyed()) {
        this.hudWindow.hide();
      }
      this.refreshTrayAndDashboard();
    }, delayMs);
  }

  private toggleDictation(target: 'active_app' | 'playground'): void {
    if (this.phase === 'listening') {
      this.hotkeyMonitor.resetState();
      this.finishListening();
    } else if (
      this.phase === 'idle' ||
      this.phase === 'polishing_async' ||
      this.phase === 'inserted' ||
      this.phase === 'error' ||
      this.phase === 'copied_fallback'
    ) {
      this.hotkeyMonitor.resetState();
      void this.beginListening('toggle', target);
    }
  }

  private async beginListening(
    triggerMode: TriggerMode,
    target: 'active_app' | 'playground',
  ): Promise<void> {
    // Background async LLM polishing NEVER blocks starting a new voice utterance
    if (this.phase === 'listening' || this.phase === 'processing') return;

    this.sessionGeneration += 1;
    this.activeAsyncPolishController?.abort();
    this.activeAsyncPolishController = null;

    this.clearDismissTimer();
    const config = this.store.getConfig();
    this.phase = 'listening';
    this.lastError = null;
    this.userEditedDuringAsyncPolish = false;
    this.activeTriggerMode = triggerMode;
    this.hotkeyMonitor.setFallbackEscapeEnabled(true);
    if (this.dashboardWindow?.isFocused()) target = 'playground';
    this.activeTarget = target;
    this.activeStartedAt = Date.now();
    this.activeMode = config.defaultMode;
    this.activeAppContext =
      target === 'playground'
        ? {
            appName: 'VoxFlow',
            bundleId: 'com.voxflow.playground',
            windowTitle: '输入',
            category: 'general',
          }
        : undefined;

    if (this.hudWindow && !this.hudWindow.isDestroyed()) {
      positionAndShowHud(this.hudWindow, config.hudPosition);
      this.pushHudState();
      if (config.enableEarcons) {
        this.hudWindow.webContents.send(IPC.HUD_PLAY_EARCON, 'start');
      }
      this.hudWindow.webContents.send(IPC.HUD_START_RECORDING, { target });
    }
    this.refreshTrayAndDashboard();

    if (target === 'active_app') {
      const ctx = await detectActiveAppContext();
      if (this.phase === 'listening') {
        this.activeAppContext = ctx;
        this.activeMode = resolveEffectiveMode(
          config.defaultMode,
          config.autoAdaptAppContext,
          config.appStyleRules,
          ctx,
        );
        this.pushHudState();
      }
    }
  }

  private finishListening(): void {
    if (this.phase !== 'listening') return;
    const config = this.store.getConfig();
    this.phase = 'processing';
    this.hotkeyMonitor.setFallbackEscapeEnabled(false);
    this.pushHudState();
    if (this.hudWindow && !this.hudWindow.isDestroyed()) {
      if (config.enableEarcons) {
        this.hudWindow.webContents.send(IPC.HUD_PLAY_EARCON, 'stop');
      }
      this.hudWindow.webContents.send(IPC.HUD_STOP_RECORDING);
    }
    this.refreshTrayAndDashboard();
  }

  private cancelListening(): void {
    if (
      this.phase !== 'listening' &&
      this.phase !== 'processing' &&
      this.phase !== 'polishing_async'
    ) {
      if (this.phase === 'error' || this.phase === 'copied_fallback') {
        this.scheduleHudDismiss(0);
      }
      return;
    }
    const config = this.store.getConfig();
    this.hotkeyMonitor.resetState();
    this.sessionGeneration += 1;
    this.activeAsyncPolishController?.abort();
    this.activeAsyncPolishController = null;

    this.phase = 'cancelled';
    if (this.hudWindow && !this.hudWindow.isDestroyed()) {
      if (config.enableEarcons) {
        this.hudWindow.webContents.send(IPC.HUD_PLAY_EARCON, 'cancel');
      }
      this.hudWindow.webContents.send(IPC.HUD_CANCEL_RECORDING);
    }
    this.pushHudState({ errorMessage: '已取消本次语音输入' });
    this.refreshTrayAndDashboard();
    this.scheduleHudDismiss(800);
  }

  private async handleSubmittedAudio(payload: ProcessAudioPayload): Promise<void> {
    if (this.phase !== 'processing') return;

    const generation = this.sessionGeneration;
    const totalStart = Date.now();
    const config = this.store.getConfig();
    const target = payload.target ?? this.activeTarget;
    const appCtx: ActiveAppContext = this.activeAppContext ?? {
      appName: target === 'playground' ? 'VoxFlow' : 'Active Application',
      bundleId: '',
      windowTitle: '',
      category: 'general',
    };

    // Two-Phase Async Mode (default):
    // Phase 1 injects ASR draft immediately; Phase 2 polishes and replaces in-place asynchronously.
    if (config.enableLlmPolish && config.asyncLlmPolish) {
      await this.handleTwoPhaseAsyncAudio(payload, generation, totalStart, config, target, appCtx);
      return;
    }

    // Synchronous Mode (when asyncLlmPolish is turned off)
    try {
      const result = await this.pipeline.run(
        payload.wavBytes,
        payload.durationMs,
        payload.rms,
        payload.peak,
        config,
        this.activeMode,
        appCtx,
      );
      if (generation !== this.sessionGeneration) return;

      if (result.skipped) {
        this.phase = 'cancelled';
        this.pushHudState({ errorMessage: result.skipReason ?? '未检测到有效语音' });
        this.refreshTrayAndDashboard();
        this.scheduleHudDismiss(1100);
        return;
      }

      let injectMs = 0;
      let injectionMethod: HistoryItem['injectionMethod'] = 'playground';

      if (target === 'playground') {
        this.phase = 'inserted';
      } else {
        const perms = checkPermissions(this.hotkeyMonitor.getEngine());
        const injectRes = await this.injector.injectText(result.polishedText, {
          preserveClipboard: config.preserveClipboard,
          restoreDelayMs: config.clipboardRestoreDelayMs,
          appContext: appCtx,
          canSimulatePaste: perms.accessibility,
        });
        injectMs = injectRes.durationMs;
        injectionMethod = injectRes.method;
        this.phase = injectRes.success ? 'inserted' : 'copied_fallback';

        if (!injectRes.success) {
          this.pushHudState({
            previewText: result.polishedText,
            errorMessage: injectRes.error ?? '已复制到剪贴板，请按 ⌘V 粘贴',
            latencyMs: Date.now() - totalStart,
          });
        }
      }

      const totalMs = Date.now() - totalStart;
      const historyItem: HistoryItem = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        rawText: result.rawText,
        polishedText: result.polishedText,
        mode: this.activeMode,
        appContext: appCtx,
        injectionMethod,
        isDemo: result.isDemo,
        latency: {
          audioDurationMs: payload.durationMs,
          asrMs: result.asrMs,
          polishMs: result.polishMs,
          injectMs,
          totalMs,
        },
      };
      this.store.addHistory(historyItem);

      if (this.phase === 'inserted') {
        if (config.enableEarcons && this.hudWindow && !this.hudWindow.isDestroyed()) {
          this.hudWindow.webContents.send(IPC.HUD_PLAY_EARCON, 'success');
        }
        this.pushHudState({
          previewText: result.polishedText,
          latencyMs: totalMs,
        });
        this.scheduleHudDismiss(1600);
      } else {
        this.scheduleHudDismiss(3600);
      }

      this.refreshTrayAndDashboard();
    } catch (err) {
      if (generation !== this.sessionGeneration) return;
      const msg = err instanceof Error ? err.message : '语音处理失败，请检查网络或 API 配置';
      this.phase = 'error';
      this.lastError = msg;
      if (config.enableEarcons && this.hudWindow && !this.hudWindow.isDestroyed()) {
        this.hudWindow.webContents.send(IPC.HUD_PLAY_EARCON, 'error');
      }
      this.pushHudState({ errorMessage: msg });
      this.refreshTrayAndDashboard();
      this.scheduleHudDismiss(12000);
    }
  }

  private async handleTwoPhaseAsyncAudio(
    payload: ProcessAudioPayload,
    generation: number,
    totalStart: number,
    config: AppConfig,
    target: 'active_app' | 'playground',
    appCtx: ActiveAppContext,
  ): Promise<void> {
    try {
      const asr = await this.pipeline.transcribeOnly(
        payload.wavBytes,
        payload.durationMs,
        payload.rms,
        payload.peak,
        config,
        appCtx,
      );
      if (generation !== this.sessionGeneration) return;

      if (asr.skipped) {
        this.phase = 'cancelled';
        this.pushHudState({ errorMessage: asr.skipReason ?? '未检测到有效语音' });
        this.refreshTrayAndDashboard();
        this.scheduleHudDismiss(1100);
        return;
      }

      // Phase 1: Immediate optimistic insertion of raw ASR text
      let injectMs = 0;
      let injectionMethod: HistoryItem['injectionMethod'] = 'playground';
      let canPastePhase2 = target === 'playground';

      if (target === 'active_app') {
        const perms = checkPermissions(this.hotkeyMonitor.getEngine());
        const injectRes = await this.injector.injectText(asr.rawText, {
          preserveClipboard: config.preserveClipboard,
          restoreDelayMs: config.clipboardRestoreDelayMs,
          appContext: appCtx,
          canSimulatePaste: perms.accessibility,
          // Non-blocking restore so Phase-2 async LLM polish fires immediately without 320ms wait
          awaitClipboardRestore: false,
        });
        injectMs = injectRes.durationMs;
        injectionMethod = injectRes.method;
        canPastePhase2 = injectRes.success;
      }

      const phase1Ms = Date.now() - totalStart;
      const historyId = crypto.randomUUID();
      const draftItem: HistoryItem = {
        id: historyId,
        createdAt: Date.now(),
        rawText: asr.rawText,
        polishedText: asr.rawText,
        mode: this.activeMode,
        appContext: appCtx,
        injectionMethod,
        asyncReplaced: false,
        isDemo: asr.isDemo,
        latency: {
          audioDurationMs: payload.durationMs,
          asrMs: asr.asrMs,
          polishMs: 0,
          injectMs,
          totalMs: phase1Ms,
        },
      };
      this.store.addHistory(draftItem);

      this.phase = 'polishing_async';
      if (config.enableEarcons && this.hudWindow && !this.hudWindow.isDestroyed()) {
        this.hudWindow.webContents.send(IPC.HUD_PLAY_EARCON, 'success');
      }
      this.pushHudState({
        previewText: asr.rawText,
        latencyMs: phase1Ms,
      });
      this.refreshTrayAndDashboard();

      // Phase 2: Fire-and-forget non-blocking async LLM polish & in-place replacement
      const controller = new AbortController();
      this.activeAsyncPolishController = controller;

      void this.runAsyncPolishAndReplace({
        generation,
        historyId,
        rawText: asr.rawText,
        asrMs: asr.asrMs,
        phase1InjectMs: injectMs,
        audioDurationMs: payload.durationMs,
        totalStart,
        config,
        mode: this.activeMode,
        target,
        appCtx,
        canPastePhase2,
        signal: controller.signal,
      });
    } catch (err) {
      if (generation !== this.sessionGeneration) return;
      const msg = err instanceof Error ? err.message : '语音识别失败，请检查网络或 API 配置';
      this.phase = 'error';
      this.lastError = msg;
      if (config.enableEarcons && this.hudWindow && !this.hudWindow.isDestroyed()) {
        this.hudWindow.webContents.send(IPC.HUD_PLAY_EARCON, 'error');
      }
      this.pushHudState({ errorMessage: msg });
      this.refreshTrayAndDashboard();
      this.scheduleHudDismiss(12000);
    }
  }

  private async runAsyncPolishAndReplace(params: {
    generation: number;
    historyId: string;
    rawText: string;
    asrMs: number;
    phase1InjectMs: number;
    audioDurationMs: number;
    totalStart: number;
    config: AppConfig;
    mode: PolishMode;
    target: 'active_app' | 'playground';
    appCtx: ActiveAppContext;
    canPastePhase2: boolean;
    signal: AbortSignal;
  }): Promise<void> {
    try {
      const polish = await this.pipeline.polishOnly(
        params.rawText,
        params.config,
        params.mode,
        params.appCtx,
        params.signal,
      );

      if (params.generation !== this.sessionGeneration || params.signal.aborted) {
        return;
      }

      const changed = polish.polishedText.trim() !== params.rawText.trim();
      let replaceInjectMs = 0;
      let asyncReplaced = false;
      let switchedAway = false;
      let userEdited = false;

      if (changed) {
        if (params.target === 'playground') {
          asyncReplaced = true;
        } else if (params.canPastePhase2) {
          if (this.userEditedDuringAsyncPolish) {
            // User already resumed manual typing — never clobber their edits with Cmd+A / Cmd+Z
            userEdited = true;
            clipboard.writeText(polish.polishedText);
          } else {
            // Strict focus & window-title safety guard before destructive replacement
            const currentCtx = await detectActiveAppContext();
            if (params.generation !== this.sessionGeneration || params.signal.aborted) return;

            if (isSameActiveTarget(params.appCtx, currentCtx)) {
              const perms = checkPermissions(this.hotkeyMonitor.getEngine());
              const replaceRes = await this.injector.replaceInjectedText(polish.polishedText, {
                preserveClipboard: params.config.preserveClipboard,
                restoreDelayMs: params.config.clipboardRestoreDelayMs,
                appContext: params.appCtx,
                canSimulatePaste: perms.accessibility,
                replaceStrategy: params.config.asyncReplaceStrategy,
              });
              replaceInjectMs = replaceRes.durationMs;
              asyncReplaced = replaceRes.success;
            } else {
              switchedAway = true;
              clipboard.writeText(polish.polishedText);
            }
          }
        }
      }

      const totalMs = Date.now() - params.totalStart;
      this.store.updateHistory(params.historyId, {
        polishedText: polish.polishedText,
        asyncReplaced,
        latency: {
          audioDurationMs: params.audioDurationMs,
          asrMs: params.asrMs,
          polishMs: polish.polishMs,
          injectMs: params.phase1InjectMs + replaceInjectMs,
          totalMs,
        },
      });

      if (params.generation !== this.sessionGeneration) return;

      if (switchedAway || userEdited) {
        this.phase = 'copied_fallback';
        this.pushHudState({
          previewText: polish.polishedText,
          errorMessage: userEdited
            ? '书面润色完成（检测到你已手动继续输入，未覆盖原文，结果已复制）'
            : '书面润色完成（你已切换窗口或标签页，结果已复制可随时 ⌘V）',
          latencyMs: totalMs,
        });
        this.refreshTrayAndDashboard();
        this.scheduleHudDismiss(3200);
      } else {
        this.phase = 'inserted';
        this.pushHudState({
          previewText: polish.polishedText,
          latencyMs: totalMs,
        });
        this.refreshTrayAndDashboard();
        this.scheduleHudDismiss(1500);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (params.generation !== this.sessionGeneration) return;
      // Phase 1 raw text is already safely in the input box — fail silently without disturbing user
      this.phase = 'inserted';
      this.pushHudState({
        previewText: params.rawText,
        latencyMs: Date.now() - params.totalStart,
      });
      this.refreshTrayAndDashboard();
      this.scheduleHudDismiss(1200);
    } finally {
      if (this.activeAsyncPolishController?.signal === params.signal) {
        this.activeAsyncPolishController = null;
      }
    }
  }

  private updateConfig(patch: Partial<AppConfig>): AppConfig {
    const updated = this.store.updateConfig(patch);
    this.hotkeyMonitor.updateConfig(updated.hotkey, updated.holdThresholdMs);
    this.refreshTrayAndDashboard();
    return updated;
  }

  private pushHudState(extra?: Partial<HudStatePayload>): void {
    if (!this.hudWindow || this.hudWindow.isDestroyed()) return;
    const config = this.store.getConfig();
    const payload: HudStatePayload = {
      phase: this.phase,
      triggerMode: this.activeTriggerMode,
      mode: this.activeMode,
      appContext: this.activeAppContext,
      startedAt: this.activeStartedAt,
      hotkeyLabel: getEffectiveHotkeyLabel(
        config.hotkey,
        this.hotkeyMonitor.getEngine(),
        process.platform,
      ),
      ...extra,
    };
    this.hudWindow.webContents.send(IPC.HUD_STATE, payload);
  }

  private refreshTrayAndDashboard(): void {
    const config = this.store.getConfig();
    const history = this.store.getHistory();
    this.tray.refresh(config, this.phase, history, this.hotkeyMonitor.getEngine());
    this.broadcastDashboardState();
  }

  private getDashboardState(): DashboardStateSnapshot {
    return {
      config: this.store.getConfig(),
      history: this.store.getHistory(),
      phase: this.phase,
      permissions: checkPermissions(this.hotkeyMonitor.getEngine()),
      lastError: this.lastError,
    };
  }

  private broadcastDashboardState(): void {
    if (!this.dashboardWindow || this.dashboardWindow.isDestroyed()) return;
    this.dashboardWindow.webContents.send(IPC.STATE_UPDATE_EVENT, this.getDashboardState());
  }

  private registerIpcHandlers(): void {
    ipcMain.handle(IPC.STATE_GET_INITIAL, () => this.getDashboardState());

    ipcMain.handle(IPC.CONFIG_UPDATE, (_event, patch: Partial<AppConfig>) => {
      const safePatch = sanitizeConfigPatch(patch);
      return this.updateConfig(safePatch);
    });

    ipcMain.handle(IPC.HISTORY_DELETE, (_event, id: string) => {
      if (typeof id !== 'string' || !id) return this.store.getHistory();
      const next = this.store.deleteHistory(id);
      this.refreshTrayAndDashboard();
      return next;
    });

    ipcMain.handle(IPC.HISTORY_CLEAR, () => {
      const next = this.store.clearHistory();
      this.refreshTrayAndDashboard();
      return next;
    });

    ipcMain.handle(IPC.HISTORY_COPY, (_event, text: string) => {
      if (typeof text !== 'string') return false;
      clipboard.writeText(text);
      return true;
    });

    ipcMain.handle(IPC.PERMISSIONS_CHECK, () => {
      const perms = checkPermissions(this.hotkeyMonitor.getEngine());
      if (perms.accessibility && this.hotkeyMonitor.getEngine() !== 'uiohook') {
        this.hotkeyMonitor.stop();
        this.hotkeyMonitor.start();
        this.refreshTrayAndDashboard();
        return checkPermissions(this.hotkeyMonitor.getEngine());
      }
      return perms;
    });

    ipcMain.handle(
      IPC.PERMISSIONS_OPEN_SETTINGS,
      async (_event, target: 'microphone' | 'accessibility') => {
        if (target !== 'microphone' && target !== 'accessibility') {
          return checkPermissions(this.hotkeyMonitor.getEngine());
        }
        await openPermissionSettings(target);
        return checkPermissions(this.hotkeyMonitor.getEngine());
      },
    );

    ipcMain.handle(
      IPC.DICTATION_TRIGGER,
      (_event, target: 'active_app' | 'playground' = 'playground') => {
        const safeTarget = target === 'active_app' ? 'active_app' : 'playground';
        this.toggleDictation(safeTarget);
        return this.phase;
      },
    );

    ipcMain.handle(IPC.CONNECTION_TEST, async () => {
      return this.pipeline.testConnection(this.store.getConfig());
    });

    ipcMain.on(IPC.AUDIO_SUBMIT, (_event, payload: ProcessAudioPayload) => {
      if (
        !payload ||
        !(payload.wavBytes instanceof Uint8Array) ||
        payload.wavBytes.byteLength === 0 ||
        payload.wavBytes.byteLength > 25 * 1024 * 1024 ||
        !Number.isFinite(payload.durationMs)
      ) {
        return;
      }
      void this.handleSubmittedAudio(payload);
    });

    ipcMain.on(IPC.AUDIO_ERROR, (_event, message: string) => {
      const safeMessage =
        typeof message === 'string' && message.trim() ? message.slice(0, 600) : '麦克风采集异常';
      this.phase = 'error';
      this.lastError = safeMessage;
      this.pushHudState({ errorMessage: safeMessage });
      this.refreshTrayAndDashboard();
      this.scheduleHudDismiss(12000);
    });

    ipcMain.on(IPC.HUD_COPY_TEXT, (_event, text: string) => {
      clipboard.writeText(text);
    });

    ipcMain.on(IPC.HUD_CANCEL_REQUEST, () => {
      this.cancelListening();
    });

    ipcMain.on(IPC.HUD_OPEN_DASHBOARD, () => {
      this.showDashboard();
    });
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  const voxFlow = new VoxFlowApp();

  app.whenReady().then(() => {
    void voxFlow.start();
  });

  app.on('second-instance', () => {
    voxFlow.showDashboard();
  });

  app.on('activate', () => {
    voxFlow.showDashboard();
  });

  app.on('window-all-closed', () => {
    // Keep menu bar / tray app running in background across all platforms
  });

  app.on('before-quit', () => {
    voxFlow.prepareForQuit();
  });

  app.on('will-quit', () => {
    voxFlow.prepareForQuit();
  });
}
