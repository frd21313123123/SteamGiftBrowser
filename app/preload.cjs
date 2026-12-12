// Exposed only to the local UI. Web pages are separate, sandboxed WebContentsViews.
const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('desk',{
  invoke:(key,data)=>ipcRenderer.invoke('desktop',key,data),
  listen:fn=>{ipcRenderer.on('state',(_event,value)=>fn(value))},
  shortcut:fn=>{ipcRenderer.on('key',(_event,value)=>fn(value))}
})
