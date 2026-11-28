import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api } from '../shared/bridge'

const api: Api = {
  years: () => ipcRenderer.invoke('years'),
  read: year => ipcRenderer.invoke('read', year),
  save: (year, revision, data) => ipcRenderer.invoke('save', year, revision, data),
  create: (label, demo) => ipcRenderer.invoke('create', label, demo),
  createFormalYear: year => ipcRenderer.invoke('create-formal-year', year),
  inherit: year => ipcRenderer.invoke('inherit', year),
  deleteYear: year => ipcRenderer.invoke('delete-year', year),
  snapshots: year => ipcRenderer.invoke('snapshots', year),
  snapshot: (year, name) => ipcRenderer.invoke('snapshot', year, name),
  snapshotData: (year, snapshot) => ipcRenderer.invoke('snapshot-data', year, snapshot),
  backup: () => ipcRenderer.invoke('backup'),
  restore: () => ipcRenderer.invoke('restore'),
  importBook: kind => ipcRenderer.invoke('import-book', kind),
  readRosterBook: () => ipcRenderer.invoke('read-roster-book'),
  importRoster: (year, revision, target, rows) => ipcRenderer.invoke('import-roster', year, revision, target, rows),
  applyImport: (year, revision, group) => ipcRenderer.invoke('apply-import', year, revision, group),
  exportBook: (year, request) => ipcRenderer.invoke('export-book', year, request),
  photos: (year, group) => ipcRenderer.invoke('photos', year, group),
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  selectFile: () => ipcRenderer.invoke('select-file'),
  selectPhoto: (year, group) => ipcRenderer.invoke('select-photo', year, group),
  droppedPath: file => webUtils.getPathForFile(file),
  openFile: (year, record, folder) => ipcRenderer.invoke('open-file', year, record, folder),
  openManual: () => ipcRenderer.invoke('open-manual'),
  solve: (year, term, sections, key) => ipcRenderer.invoke('solve', year, term, sections, key),
  schedule: (year, term, mode, resetRooms) => ipcRenderer.invoke('schedule', year, term, mode, resetRooms),
}
contextBridge.exposeInMainWorld('api', api)
