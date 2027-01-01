/**
 * popout.js — Standalone 3x hi-res 2D canvas popout manager using postMessage (file:// safe).
 */
(function (root) {
    'use strict';

    const openWindows = new Map();
    const renderers = new Map();

    function registerRenderer(key, title, renderFn) {
        renderers.set(key, { title, renderFn });
    }

    function pushToPopout(key) {
        const win = openWindows.get(key);
        if (!win || win.closed) {
            openWindows.delete(key);
            return;
        }
        const entry = renderers.get(key);
        if (!entry) return;
        const off = document.createElement('canvas');
        off.width = 2400;
        off.height = 1500;
        try {
            entry.renderFn(off);
            const dataUrl = off.toDataURL('image/png');
            win.postMessage({ type: 'popout-data', title: entry.title, dataUrl }, '*');
        } catch (err) {
            console.error('Popout render failed:', err);
        }
    }

    function openPopout(key) {
        const existing = openWindows.get(key);
        if (existing && !existing.closed) {
            existing.focus();
            pushToPopout(key);
            return;
        }
        const win = window.open('popout-window.html', key, 'width=1180,height=780,resizable=yes');
        if (!win) {
            alert('Popout window was blocked by the browser popup blocker.');
            return;
        }
        openWindows.set(key, win);
    }

    function notifyAll() {
        for (const key of Array.from(openWindows.keys())) {
            pushToPopout(key);
        }
    }

    if (typeof window !== 'undefined') {
        window.addEventListener('message', e => {
            if (e.data && e.data.type === 'popout-ready' && e.data.key) {
                pushToPopout(e.data.key);
            }
        });
    }

    const PopoutManager = { registerRenderer, openPopout, notifyAll };
    if (typeof module !== 'undefined' && module.exports) module.exports = PopoutManager;
    root.PopoutManager = PopoutManager;
})(typeof window !== 'undefined' ? window : globalThis);
