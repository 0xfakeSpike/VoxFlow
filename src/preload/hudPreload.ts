import { contextBridge, ipcRenderer } from 'electron';
import type { HudStatePayload, IPC, ProcessAudioPayload } from '../shared/types';

export interface HudBridgeApi {
  onHudState: (cb: (state: HudStatePayload) => void) => () => void;
  onStartRecording: (cb: (opts: { target: 'active_app' | 'playground' }) => void) => () => void;
  onStopRecording: (cb: () => void) => () => void;
  onCancelRecording: (cb: () => void) => () => void;
  onPlayEarcon: (cb: (kind: 'start' | 'stop' | 'success' | 'cancel' | 'error') => void) => () => void;
  submitAudio: (payload: ProcessAudioPayload) => void;
  reportAudioError: (message: string) => void;
  copyText: (text: string) => void;
  requestCancel: () => void;
  openDashboard: () => void;
}

type HudIpcChannels = Pick<
  typeof IPC,
  | 'HUD_STATE'
  | 'HUD_START_RECORDING'
  | 'HUD_STOP_RECORDING'
  | 'HUD_CANCEL_RECORDING'
  | 'HUD_PLAY_EARCON'
  | 'AUDIO_SUBMIT'
  | 'AUDIO_ERROR'
  | 'HUD_COPY_TEXT'
  | 'HUD_CANCEL_REQUEST'
  | 'HUD_OPEN_DASHBOARD'
>;

const CH: HudIpcChannels = {
  HUD_STATE: 'voxflow:hud:state',
  HUD_START_RECORDING: 'voxflow:hud:start-recording',
  HUD_STOP_RECORDING: 'voxflow:hud:stop-recording',
  HUD_CANCEL_RECORDING: 'voxflow:hud:cancel-recording',
  HUD_PLAY_EARCON: 'voxflow:hud:play-earcon',
  AUDIO_SUBMIT: 'voxflow:audio:submit',
  AUDIO_ERROR: 'voxflow:audio:error',
  HUD_COPY_TEXT: 'voxflow:hud:copy-text',
  HUD_CANCEL_REQUEST: 'voxflow:hud:cancel-request',
  HUD_OPEN_DASHBOARD: 'voxflow:hud:open-dashboard',
};

const api: HudBridgeApi = {
  onHudState: (cb) => {
    const listener = (_: unknown, payload: HudStatePayload) => cb(payload);
    ipcRenderer.on(CH.HUD_STATE, listener);
    return () => ipcRenderer.removeListener(CH.HUD_STATE, listener);
  },
  onStartRecording: (cb) => {
    const listener = (_: unknown, opts: { target: 'active_app' | 'playground' }) => cb(opts);
    ipcRenderer.on(CH.HUD_START_RECORDING, listener);
    return () => ipcRenderer.removeListener(CH.HUD_START_RECORDING, listener);
  },
  onStopRecording: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(CH.HUD_STOP_RECORDING, listener);
    return () => ipcRenderer.removeListener(CH.HUD_STOP_RECORDING, listener);
  },
  onCancelRecording: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(CH.HUD_CANCEL_RECORDING, listener);
    return () => ipcRenderer.removeListener(CH.HUD_CANCEL_RECORDING, listener);
  },
  onPlayEarcon: (cb) => {
    const listener = (_: unknown, kind: 'start' | 'stop' | 'success' | 'cancel' | 'error') => cb(kind);
    ipcRenderer.on(CH.HUD_PLAY_EARCON, listener);
    return () => ipcRenderer.removeListener(CH.HUD_PLAY_EARCON, listener);
  },
  submitAudio: (payload) => ipcRenderer.send(CH.AUDIO_SUBMIT, payload),
  reportAudioError: (message) => ipcRenderer.send(CH.AUDIO_ERROR, message),
  copyText: (text) => ipcRenderer.send(CH.HUD_COPY_TEXT, text),
  requestCancel: () => ipcRenderer.send(CH.HUD_CANCEL_REQUEST),
  openDashboard: () => ipcRenderer.send(CH.HUD_OPEN_DASHBOARD),
};

contextBridge.exposeInMainWorld('voxflowHud', api);
