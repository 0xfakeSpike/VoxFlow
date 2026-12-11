import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { categorizeApp } from '../shared/prompts';
import type { ActiveAppContext } from '../shared/types';

const execFileAsync = promisify(execFile);

const FALLBACK_CONTEXT: ActiveAppContext = {
  appName: 'Active Application',
  bundleId: '',
  windowTitle: '',
  category: 'general',
};

/**
 * Inspects the currently focused desktop application without stealing focus.
 * Runs asynchronously in parallel with audio recording so it adds 0ms end-to-end latency.
 */
export async function detectActiveAppContext(): Promise<ActiveAppContext> {
  try {
    if (process.platform === 'darwin') {
      return await detectMacFrontmostApp();
    }
    if (process.platform === 'win32') {
      return await detectWindowsFrontmostApp();
    }
    if (process.platform === 'linux') {
      return await detectLinuxFrontmostApp();
    }
  } catch {
    // Non-fatal: return generic context if OS query fails or times out
  }
  return { ...FALLBACK_CONTEXT };
}

async function detectMacFrontmostApp(): Promise<ActiveAppContext> {
  const jxa = `
    ObjC.import('AppKit');
    const app = $.NSWorkspace.sharedWorkspace.frontmostApplication;
    const name = app ? ObjC.unwrap(app.localizedName) : '';
    const bundle = app ? ObjC.unwrap(app.bundleIdentifier) : '';
    let winTitle = '';
    try {
      const se = Application('System Events');
      const front = se.applicationProcesses.whose({ frontmost: true })[0];
      if (front && front.windows.length > 0) {
        winTitle = front.windows[0].name() || '';
      }
    } catch (e) {}
    JSON.stringify({ appName: name || 'Active App', bundleId: bundle || '', windowTitle: winTitle });
  `;

  const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', jxa], {
    timeout: 450,
  });

  const parsed = JSON.parse(stdout.trim()) as {
    appName?: string;
    bundleId?: string;
    windowTitle?: string;
  };
  const appName = parsed.appName?.trim() || 'Active App';
  const bundleId = parsed.bundleId?.trim() || '';
  const windowTitle = parsed.windowTitle?.trim() || '';

  return {
    appName,
    bundleId,
    windowTitle,
    category: categorizeApp(appName, bundleId, windowTitle),
  };
}

async function detectWindowsFrontmostApp(): Promise<ActiveAppContext> {
  const ps = `
    Add-Type @"
      using System;
      using System.Text;
      using System.Runtime.InteropServices;
      public class WinInfo {
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
      }
"@
    $hwnd = [WinInfo]::GetForegroundWindow()
    $sb = New-Object System.Text.StringBuilder 256
    [void][WinInfo]::GetWindowText($hwnd, $sb, 256)
    $pidOut = 0
    [void][WinInfo]::GetWindowThreadProcessId($hwnd, [ref]$pidOut)
    $proc = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
    @{ appName = ($proc.ProcessName); windowTitle = $sb.ToString() } | ConvertTo-Json -Compress
  `;

  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], {
    timeout: 600,
  });
  const parsed = JSON.parse(stdout.trim()) as { appName?: string; windowTitle?: string };
  const appName = parsed.appName?.trim() || 'Active App';
  const windowTitle = parsed.windowTitle?.trim() || '';

  return {
    appName,
    bundleId: '',
    windowTitle,
    category: categorizeApp(appName, '', windowTitle),
  };
}

async function detectLinuxFrontmostApp(): Promise<ActiveAppContext> {
  const { stdout: winIdRaw } = await execFileAsync('xdotool', ['getactivewindow'], { timeout: 300 });
  const winId = winIdRaw.trim();
  if (!winId) return { ...FALLBACK_CONTEXT };

  const [classRes, titleRes] = await Promise.allSettled([
    execFileAsync('xdotool', ['getwindowclassname', winId], { timeout: 300 }),
    execFileAsync('xdotool', ['getwindowname', winId], { timeout: 300 }),
  ]);

  const appName =
    classRes.status === 'fulfilled' && classRes.value.stdout.trim()
      ? classRes.value.stdout.trim()
      : 'Active App';
  const windowTitle =
    titleRes.status === 'fulfilled' ? titleRes.value.stdout.trim() : '';

  return {
    appName,
    bundleId: '',
    windowTitle,
    category: categorizeApp(appName, '', windowTitle),
  };
}
