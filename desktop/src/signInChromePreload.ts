import { contextBridge, ipcRenderer } from 'electron';

/**
 * The sign-in window's address bar (signInChrome.html). It only reads the
 * window's state and asks for the bar's four actions; the main process
 * answers only this bar, on its own file (windows.ts).
 */
export type SignInChromeAction = 'back' | 'reload' | 'close' | 'focus-page';

contextBridge.exposeInMainWorld('bitchordSignIn', {
  getState: () => ipcRenderer.invoke('bitchord-signin:get-state'),
  onState: (callback: (state: unknown) => void) => {
    const handler = (_event: unknown, state: unknown) => callback(state);
    ipcRenderer.on('bitchord-signin:state', handler);
    return () => ipcRenderer.removeListener('bitchord-signin:state', handler);
  },
  onFocus: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('bitchord-signin:focus', handler);
    return () => ipcRenderer.removeListener('bitchord-signin:focus', handler);
  },
  action: (action: SignInChromeAction) => ipcRenderer.send('bitchord-signin:action', action),
});
