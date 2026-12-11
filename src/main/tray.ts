import fs from 'node:fs';
import { app, clipboard, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import { getEffectiveHotkeyLabel, POLISH_MODE_META } from '../shared/defaults';
import type { AppConfig, DictationPhase, HistoryItem, PermissionStatus, PolishMode } from '../shared/types';
import { getAssetPath } from './windows';

export interface TrayCallbacks {
  onToggleDictation: () => void;
  onSelectMode: (mode: PolishMode) => void;
  onOpenDashboard: () => void;
  onQuit: () => void;
}

export class TrayController {
  private tray: Tray | null = null;
  private callbacks: TrayCallbacks;

  constructor(callbacks: TrayCallbacks) {
    this.callbacks = callbacks;
  }

  init(
    config: AppConfig,
    phase: DictationPhase,
    history: HistoryItem[],
    hookEngine: PermissionStatus['globalHookEngine'] = 'uiohook',
  ): void {
    const icon = this.loadIcon(false);
    this.tray = new Tray(icon);
    this.tray.setToolTip('VoxFlow — 桌面端语音输入');
    this.tray.on('double-click', () => this.callbacks.onOpenDashboard());
    this.refresh(config, phase, history, hookEngine);
  }

  refresh(
    config: AppConfig,
    phase: DictationPhase,
    history: HistoryItem[],
    hookEngine: PermissionStatus['globalHookEngine'] = 'uiohook',
  ): void {
    if (!this.tray) return;

    const isActive = phase === 'listening' || phase === 'processing';
    this.tray.setImage(this.loadIcon(isActive));

    const hotkeyLabel = getEffectiveHotkeyLabel(config.hotkey, hookEngine, process.platform);
    const modeItems: MenuItemConstructorOptions[] = (
      Object.keys(POLISH_MODE_META) as PolishMode[]
    ).map((modeKey) => ({
      label: `${POLISH_MODE_META[modeKey].label}`,
      type: 'radio',
      checked: config.defaultMode === modeKey,
      click: () => this.callbacks.onSelectMode(modeKey),
    }));

    const recentItems: MenuItemConstructorOptions[] =
      history.length === 0
        ? [{ label: '暂无语音输入记录', enabled: false }]
        : history.slice(0, 6).map((item) => {
            const snippet =
              item.polishedText.length > 34
                ? `${item.polishedText.slice(0, 34)}…`
                : item.polishedText;
            return {
              label: snippet,
              sublabel: item.appContext.appName,
              click: () => clipboard.writeText(item.polishedText),
            };
          });

    const statusLabel =
      phase === 'listening'
        ? '正在聆听…（点击结束）'
        : phase === 'processing'
          ? '正在转写与书面化…'
          : `开始语音输入（${hotkeyLabel}）`;

    const menu = Menu.buildFromTemplate([
      {
        label: statusLabel,
        click: () => this.callbacks.onToggleDictation(),
      },
      { type: 'separator' },
      {
        label: '书面化风格',
        submenu: modeItems,
      },
      {
        label: '最近输入（点击复制）',
        submenu: recentItems,
      },
      { type: 'separator' },
      {
        label: '打开控制台与设置…',
        click: () => this.callbacks.onOpenDashboard(),
      },
      {
        label: `退出 ${app.getName() || 'VoxFlow'}`,
        accelerator: 'CommandOrControl+Q',
        click: () => this.callbacks.onQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }

  private loadIcon(active: boolean) {
    const filename = active ? 'trayActive.png' : 'trayTemplate.png';
    const filePath = getAssetPath(filename);
    if (fs.existsSync(filePath)) {
      const img = nativeImage.createFromPath(filePath);
      if (!active && process.platform === 'darwin') {
        img.setTemplateImage(true);
      }
      return img;
    }
    return nativeImage.createEmpty();
  }
}
