import { contextBridge, ipcRenderer } from 'electron';
import type { TrayPlaybackAction } from './tray';

contextBridge.exposeInMainWorld('bitchordWidget', {
  getState: () => ipcRenderer.invoke('bitchord-widget:get-state'),
  onState: (callback: (state: unknown) => void) => {
    const handler = (_event: unknown, state: unknown) => callback(state);
    ipcRenderer.on('bitchord-widget:state', handler);
    return () => ipcRenderer.removeListener('bitchord-widget:state', handler);
  },
  expand: () => ipcRenderer.send('bitchord-widget:expand'),
  collapse: () => ipcRenderer.send('bitchord-widget:collapse'),
  toggleEdge: () => ipcRenderer.send('bitchord-widget:toggle-edge'),
  toggleMode: () => ipcRenderer.send('bitchord-widget:toggle-mode'),
  cycleTheme: () => ipcRenderer.send('bitchord-widget:cycle-theme'),
  moveY: (deltaY: number) => ipcRenderer.send('bitchord-widget:move-y', deltaY),
  sendAction: (action: TrayPlaybackAction | 'show') => ipcRenderer.send('bitchord-widget:action', action),
});
