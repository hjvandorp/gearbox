/**
 * platform.js — Dual-target abstraction for Tauri Desktop & Browser (GitHub Pages / localhost).
 * All engineering code calls this module so the same build runs cleanly in both environments.
 */

export function isTauri() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);
}

export function getRuntimeLabel() {
  return isTauri() ? 'Tauri Desktop' : 'Web Browser';
}

let _currentTauriPath = null;
let _currentBrowserHandle = null;

export function clearCurrentFileHandle() {
  _currentTauriPath = null;
  _currentBrowserHandle = null;
}

export function getCurrentFileName() {
  if (_currentTauriPath) return _currentTauriPath.split(/[\\/]/).pop();
  if (_currentBrowserHandle) return _currentBrowserHandle.name;
  return null;
}

/**
 * Save a JSON string as a .gbx project file.
 *  - When forceSaveAs is false and a file is already open/saved, overwrites it directly.
 *  - When forceSaveAs is true (or no file handle exists yet), prompts for a file location.
 */
export async function saveProjectFile(jsonText, suggestedName = 'gearbox-project.gbx', { forceSaveAs = false } = {}) {
  if (isTauri() && window.__TAURI__?.dialog?.save && window.__TAURI__?.fs?.writeTextFile) {
    let filePath = !forceSaveAs ? _currentTauriPath : null;
    if (!filePath) {
      filePath = await window.__TAURI__.dialog.save({
        defaultPath: suggestedName,
        filters: [{ name: 'Gearbox Project', extensions: ['gbx', 'json'] }]
      });
      if (!filePath) return { cancelled: true };
    }
    await window.__TAURI__.fs.writeTextFile(filePath, jsonText);
    _currentTauriPath = filePath;
    return { cancelled: false, fileName: filePath.split(/[\\/]/).pop(), filePath };
  }

  if (typeof window.showSaveFilePicker === 'function') {
    try {
      let handle = !forceSaveAs ? _currentBrowserHandle : null;
      if (!handle) {
        handle = await window.showSaveFilePicker({
          suggestedName,
          types: [{
            description: 'Gearbox Project (.gbx)',
            accept: { 'application/json': ['.gbx', '.json'] }
          }]
        });
      }
      const writable = await handle.createWritable();
      await writable.write(jsonText);
      await writable.close();
      _currentBrowserHandle = handle;
      return { cancelled: false, fileName: handle.name };
    } catch (err) {
      if (err?.name === 'AbortError') return { cancelled: true };
      // Fall through to standard anchor download if picker is blocked
    }
  }

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { cancelled: false, fileName: suggestedName };
}

/**
 * Open a .gbx / .json project file and return its text contents.
 */
export async function openProjectFile() {
  if (isTauri() && window.__TAURI__?.dialog?.open && window.__TAURI__?.fs?.readTextFile) {
    const filePath = await window.__TAURI__.dialog.open({
      multiple: false,
      filters: [{ name: 'Gearbox Project', extensions: ['gbx', 'json'] }]
    });
    if (!filePath) return { cancelled: true };
    const text = await window.__TAURI__.fs.readTextFile(filePath);
    _currentTauriPath = filePath;
    return { cancelled: false, fileName: filePath.split(/[\\/]/).pop(), text };
  }

  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        types: [{
          description: 'Gearbox Project (.gbx)',
          accept: { 'application/json': ['.gbx', '.json'] }
        }]
      });
      const file = await handle.getFile();
      const text = await file.text();
      _currentBrowserHandle = handle;
      return { cancelled: false, fileName: file.name, text };
    } catch (err) {
      if (err?.name === 'AbortError') return { cancelled: true };
      // Fall through to file input
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gbx,.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        resolve({ cancelled: true });
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        _currentBrowserHandle = null;
        resolve({ cancelled: false, fileName: file.name, text: String(reader.result || '') });
      };
      reader.onerror = () => resolve({ cancelled: true, error: reader.error });
      reader.readAsText(file);
    });
    input.click();
  });
}

/**
 * Create a cross-window BroadcastChannel for live syncing between the main gearbox
 * workbench and detailed design child windows (Phase 2).
 */
export function createSyncChannel(channelName = 'gearbox-studio-sync-v1') {
  if (typeof BroadcastChannel !== 'undefined') {
    return new BroadcastChannel(channelName);
  }
  // Safe no-op fallback for non-browser / test environments
  return {
    postMessage() {},
    addEventListener() {},
    removeEventListener() {},
    close() {}
  };
}

/**
 * Open a child detailed-design window.
 *  - Tauri Desktop: spawns a native OS WebviewWindow (no browser address bar, auto-closed with main window).
 *  - Web Browser / GitHub Pages: opens a standard browser popup window.
 */
export function openChildWindow(url, windowName, features = 'width=1360,height=880', title = 'Gearbox Detailed Designer') {
  if (typeof window === 'undefined') return null;

  if (isTauri() && window.__TAURI__?.webviewWindow?.WebviewWindow) {
    const WebviewWindow = window.__TAURI__.webviewWindow.WebviewWindow;
    const label = String(windowName || `gbx_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    // Resolve relative URLs like ./calculators/bearing/index.html?... to root-relative /calculators/...
    const cleanUrl = url.startsWith('./') ? url.slice(1) : url;

    const handle = {
      closed: false,
      _win: null,
      focus() {
        if (this._win?.setFocus) this._win.setFocus().catch(() => {});
      },
      close() {
        this.closed = true;
        if (this._win?.close) this._win.close().catch(() => {});
      }
    };

    const spawn = () => {
      const win = new WebviewWindow(label, {
        url: cleanUrl,
        title,
        width: 1360,
        height: 880,
        minWidth: 900,
        minHeight: 620,
        resizable: true,
        center: true
      });
      handle._win = win;
      if (win.once) {
        win.once('tauri://destroyed', () => { handle.closed = true; });
        win.once('tauri://error', () => { handle.closed = true; });
      }
    };

    if (typeof WebviewWindow.getByLabel === 'function') {
      WebviewWindow.getByLabel(label).then((existing) => {
        if (existing) {
          handle._win = existing;
          existing.setFocus?.().catch(() => {});
        } else {
          spawn();
        }
      }).catch(() => spawn());
    } else {
      spawn();
    }

    return handle;
  }

  return window.open(url, windowName, features);
}

/**
 * Open an HTML engineering report in a new window.
 *  - Tauri Desktop: spawns a native WebviewWindow loading /report-viewer.html and streams the
 *    HTML via BroadcastChannel (never blocked by WebView2 popup restrictions).
 *  - Browser: opens a Blob URL / popup tab.
 */
export function openReportWindow(html, title = 'Engineering Report') {
  if (typeof window === 'undefined') return null;

  if (isTauri() && window.__TAURI__?.webviewWindow?.WebviewWindow) {
    const WebviewWindow = window.__TAURI__.webviewWindow.WebviewWindow;
    const key = `gbx_rpt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const label = key.replace(/[^a-zA-Z0-9_-]/g, '_');

    // Keep HTML in BroadcastChannel responder (works for arbitrarily large reports with images)
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('gbx-report-viewer-v1');
      const onMsg = (e) => {
        if (e.data?.type === 'report:ready' && e.data?.key === key) {
          ch.postMessage({ type: 'report:html', key, html });
          setTimeout(() => ch.close(), 1500);
        }
      };
      ch.addEventListener('message', onMsg);
      setTimeout(() => { try { ch.close(); } catch (_) {} }, 30000);
    }

    // Also stash in localStorage if small enough (< 2 MB) for instant load
    if (html.length < 2_000_000) {
      try { localStorage.setItem(key, html); } catch (_) {}
    }

    return new WebviewWindow(label, {
      url: `/report-viewer.html?key=${encodeURIComponent(key)}`,
      title,
      width: 1120,
      height: 860,
      resizable: true,
      center: true
    });
  }

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  return win;
}

/**
 * Save a reusable sub-assembly Group (.gbxgroup) file.
 */
export async function saveGroupFile(jsonText, suggestedName = 'subassembly.gbxgroup') {
  if (isTauri() && window.__TAURI__?.dialog?.save && window.__TAURI__?.fs?.writeTextFile) {
    const filePath = await window.__TAURI__.dialog.save({
      defaultPath: suggestedName,
      filters: [{ name: 'Gearbox Sub-Assembly Group', extensions: ['gbxgroup', 'json'] }]
    });
    if (!filePath) return { cancelled: true };
    await window.__TAURI__.fs.writeTextFile(filePath, jsonText);
    return { cancelled: false, fileName: filePath.split(/[\\/]/).pop(), filePath };
  }

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { cancelled: false, fileName: suggestedName };
}

/**
 * Open a reusable sub-assembly Group (.gbxgroup) file.
 */
export async function openGroupFile() {
  if (isTauri() && window.__TAURI__?.dialog?.open && window.__TAURI__?.fs?.readTextFile) {
    const filePath = await window.__TAURI__.dialog.open({
      multiple: false,
      filters: [{ name: 'Gearbox Sub-Assembly Group', extensions: ['gbxgroup', 'json'] }]
    });
    if (!filePath) return { cancelled: true };
    const text = await window.__TAURI__.fs.readTextFile(filePath);
    return { cancelled: false, fileName: filePath.split(/[\\/]/).pop(), text };
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gbxgroup,.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) { resolve({ cancelled: true }); return; }
      const reader = new FileReader();
      reader.onload = () => resolve({ cancelled: false, fileName: file.name, text: String(reader.result || '') });
      reader.onerror = () => resolve({ cancelled: true, error: reader.error });
      reader.readAsText(file);
    });
    input.click();
  });
}
