import path from 'node:path';
import { BrowserWindow, screen } from 'electron';

const HUD_WIDTH = 520;
const HUD_HEIGHT = 184;

export function getAssetPath(...segments: string[]): string {
  return path.join(__dirname, '../../assets', ...segments);
}

function getRendererEntryUrl(htmlFile: 'index.html' | 'hud.html'): string | null {
  const devServer = process.env.VITE_DEV_SERVER_URL;
  if (devServer) {
    return `${devServer.replace(/\/$/, '')}/${htmlFile}`;
  }
  return null;
}

function applyWindowSecurityGuards(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devServer = process.env.VITE_DEV_SERVER_URL?.replace(/\/$/, '');
    const allowed =
      targetUrl.startsWith('file://') || (Boolean(devServer) && targetUrl.startsWith(devServer!));
    if (!allowed) {
      event.preventDefault();
    }
  });
}

export function createHudWindow(): BrowserWindow {
  const hud = new BrowserWindow({
    width: HUD_WIDTH,
    height: HUD_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    alwaysOnTop: true,
    // On macOS, type: 'panel' creates an NSPanel that floats above fullscreen apps without activating
    ...(process.platform === 'darwin' ? { type: 'panel' as const } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/hudPreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  applyWindowSecurityGuards(hud);
  hud.setAlwaysOnTop(true, 'screen-saver');
  hud.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  const devUrl = getRendererEntryUrl('hud.html');
  if (devUrl) {
    void hud.loadURL(devUrl);
  } else {
    void hud.loadFile(path.resolve(__dirname, '../../dist/hud.html'));
  }

  return hud;
}

export function positionAndShowHud(hud: BrowserWindow, position: 'bottom' | 'top'): void {
  if (hud.isDestroyed()) return;

  // Multi-monitor aware: always appear on the display where the user's cursor currently is
  const cursorPoint = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursorPoint);
  const { x, y, width, height } = display.workArea;

  const targetX = Math.round(x + (width - HUD_WIDTH) / 2);
  const targetY =
    position === 'top' ? Math.round(y + 18) : Math.round(y + height - HUD_HEIGHT - 22);

  hud.setBounds({ x: targetX, y: targetY, width: HUD_WIDTH, height: HUD_HEIGHT }, false);

  if (!hud.isVisible()) {
    // showInactive NEVER steals focus from the active desktop application
    hud.showInactive();
  }
}

export function createDashboardWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 780,
    height: 560,
    minWidth: 700,
    minHeight: 500,
    show: false,
    backgroundColor: '#111216',
    title: 'VoxFlow',
    icon: getAssetPath('icon.png'),
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 16, y: 17 },
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/dashboardPreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  applyWindowSecurityGuards(win);
  const devUrl = getRendererEntryUrl('index.html');
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.resolve(__dirname, '../../dist/index.html'));
  }

  return win;
}
