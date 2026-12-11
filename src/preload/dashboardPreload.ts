import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppConfig,
  DashboardStateSnapshot,
  DictationPhase,
  HistoryItem,
  IPC,
  PermissionStatus,
} from '../shared/types';

export interface DashboardBridgeApi {
  getInitialState: () => Promise<DashboardStateSnapshot>;
  onStateUpdate: (cb: (snapshot: DashboardStateSnapshot) => void) => () => void;
  updateConfig: (patch: Partial<AppConfig>) => Promise<AppConfig>;
  deleteHistory: (id: string) => Promise<HistoryItem[]>;
  clearHistory: () => Promise<HistoryItem[]>;
  copyText: (text: string) => Promise<boolean>;
  checkPermissions: () => Promise<PermissionStatus>;
  openPermissionSettings: (target: 'microphone' | 'accessibility') => Promise<PermissionStatus>;
  triggerDictation: (target?: 'active_app' | 'playground') => Promise<DictationPhase>;
  testConnection: () => Promise<{ ok: boolean; message: string; latencyMs: number }>;
}

type DashboardIpcChannels = Pick<
  typeof IPC,
  | 'STATE_GET_INITIAL'
  | 'STATE_UPDATE_EVENT'
  | 'CONFIG_UPDATE'
  | 'HISTORY_DELETE'
  | 'HISTORY_CLEAR'
  | 'HISTORY_COPY'
  | 'PERMISSIONS_CHECK'
  | 'PERMISSIONS_OPEN_SETTINGS'
  | 'DICTATION_TRIGGER'
  | 'CONNECTION_TEST'
>;

const CH: DashboardIpcChannels = {
  STATE_GET_INITIAL: 'voxflow:state:get-initial',
  STATE_UPDATE_EVENT: 'voxflow:state:update-event',
  CONFIG_UPDATE: 'voxflow:config:update',
  HISTORY_DELETE: 'voxflow:history:delete',
  HISTORY_CLEAR: 'voxflow:history:clear',
  HISTORY_COPY: 'voxflow:history:copy',
  PERMISSIONS_CHECK: 'voxflow:permissions:check',
  PERMISSIONS_OPEN_SETTINGS: 'voxflow:permissions:open-settings',
  DICTATION_TRIGGER: 'voxflow:dictation:trigger',
  CONNECTION_TEST: 'voxflow:connection:test',
};

const api: DashboardBridgeApi = {
  getInitialState: () => ipcRenderer.invoke(CH.STATE_GET_INITIAL),
  onStateUpdate: (cb) => {
    const listener = (_: unknown, snapshot: DashboardStateSnapshot) => cb(snapshot);
    ipcRenderer.on(CH.STATE_UPDATE_EVENT, listener);
    return () => ipcRenderer.removeListener(CH.STATE_UPDATE_EVENT, listener);
  },
  updateConfig: (patch) => ipcRenderer.invoke(CH.CONFIG_UPDATE, patch),
  deleteHistory: (id) => ipcRenderer.invoke(CH.HISTORY_DELETE, id),
  clearHistory: () => ipcRenderer.invoke(CH.HISTORY_CLEAR),
  copyText: (text) => ipcRenderer.invoke(CH.HISTORY_COPY, text),
  checkPermissions: () => ipcRenderer.invoke(CH.PERMISSIONS_CHECK),
  openPermissionSettings: (target) => ipcRenderer.invoke(CH.PERMISSIONS_OPEN_SETTINGS, target),
  triggerDictation: (target = 'playground') => ipcRenderer.invoke(CH.DICTATION_TRIGGER, target),
  testConnection: () => ipcRenderer.invoke(CH.CONNECTION_TEST),
};

contextBridge.exposeInMainWorld('voxflow', api);
