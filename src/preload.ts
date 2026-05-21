import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  // IPC Invokes
  sendMessage: (threadId: string, messageContent: string) => 
    ipcRenderer.invoke('ai:send-message', { threadId, messageContent }),
  
  getThreads: () => 
    ipcRenderer.invoke('thread:list'),
  
  loadThread: (id: string) => 
    ipcRenderer.invoke('thread:load', id),
  
  saveThread: (thread: any) => 
    ipcRenderer.invoke('thread:save', thread),
  
  deleteThread: (id: string) => 
    ipcRenderer.invoke('thread:delete', id),
  
  hideWindow: () => 
    ipcRenderer.invoke('window:hide'),

  // Listeners
  onChunk: (callback: (chunk: string) => void) => {
    const subscription = (_event: any, chunk: string) => callback(chunk);
    ipcRenderer.on('ai:chunk', subscription);
    return () => ipcRenderer.off('ai:chunk', subscription);
  },
  
  onThinkingChunk: (callback: (chunk: string) => void) => {
    const subscription = (_event: any, chunk: string) => callback(chunk);
    ipcRenderer.on('ai:thinking-chunk', subscription);
    return () => ipcRenderer.off('ai:thinking-chunk', subscription);
  },
  
  onDone: (callback: (data: { thread: any; fullText: string }) => void) => {
    const subscription = (_event: any, data: { thread: any; fullText: string }) => callback(data);
    ipcRenderer.on('ai:done', subscription);
    return () => ipcRenderer.off('ai:done', subscription);
  },
  
  onError: (callback: (error: string) => void) => {
    const subscription = (_event: any, error: string) => callback(error);
    ipcRenderer.on('ai:error', subscription);
    return () => ipcRenderer.off('ai:error', subscription);
  },

  onThreadUpdated: (callback: (thread: any) => void) => {
    const subscription = (_event: any, thread: any) => callback(thread);
    ipcRenderer.on('thread:updated', subscription);
    return () => ipcRenderer.off('thread:updated', subscription);
  }
});

