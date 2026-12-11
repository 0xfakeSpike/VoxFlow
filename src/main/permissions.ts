import { shell, systemPreferences } from 'electron';
import type { PermissionStatus } from '../shared/types';

export function checkPermissions(
  globalHookEngine: PermissionStatus['globalHookEngine'],
): PermissionStatus {
  const platform = process.platform;

  if (platform === 'darwin') {
    const micStatus = systemPreferences.getMediaAccessStatus('microphone');
    const normalizedMic: PermissionStatus['microphone'] =
      micStatus === 'granted' || micStatus === 'denied' || micStatus === 'not-determined'
        ? micStatus
        : 'unknown';

    const accessibility = systemPreferences.isTrustedAccessibilityClient(false);

    return {
      platform,
      microphone: normalizedMic,
      accessibility,
      globalHookEngine,
    };
  }

  // On Windows & Linux, desktop apps do not require macOS-style Accessibility prompts
  return {
    platform,
    microphone: 'granted',
    accessibility: true,
    globalHookEngine,
  };
}

export async function requestMicrophonePermission(): Promise<boolean> {
  if (process.platform === 'darwin') {
    try {
      return await systemPreferences.askForMediaAccess('microphone');
    } catch {
      return false;
    }
  }
  return true;
}

export async function openPermissionSettings(target: 'microphone' | 'accessibility'): Promise<void> {
  if (process.platform === 'darwin') {
    if (target === 'accessibility') {
      // Prompt macOS to add VoxFlow to the Accessibility list if not yet present
      systemPreferences.isTrustedAccessibilityClient(true);
      await shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
      );
      return;
    }
    await requestMicrophonePermission();
    await shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
    );
    return;
  }

  if (process.platform === 'win32' && target === 'microphone') {
    await shell.openExternal('ms-settings:privacy-microphone');
  }
}
