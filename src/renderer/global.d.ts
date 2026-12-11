import type { DashboardBridgeApi } from '../preload/dashboardPreload';
import type { HudBridgeApi } from '../preload/hudPreload';

declare global {
  interface Window {
    voxflow?: DashboardBridgeApi;
    voxflowHud?: HudBridgeApi;
  }
}

export {};
