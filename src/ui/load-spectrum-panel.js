/**
 * load-spectrum-panel.js — Project-Level Load Spectrum & Application Factor (K_A) Panel.
 *
 * Lives in the bottom split of the right-hand sidebar so it is completely independent
 * of adding/deleting motors or loads. Matches the Cylindrical Gear calculator format:
 *   - frequency [0..1.0], torqueFactor, speedFactor
 *   - tab-delimited .dat import/export
 *   - When unchecked: Application Factor (K_A) with ISO 6336-1:2019 Table 4 infotip
 */

const ISO_6336_KA_TABLE_HTML = `
  <div style="font-weight:700; font-size:0.82rem; color:#1b1f26; margin-bottom:10px; border-bottom:1px solid #aab2bd; padding-bottom:6px;">
    ISO 6336-1:2019 Table 4 — Application Factor K<sub style="font-size:0.7em;">A</sub>
  </div>
  <table style="width:100%; border-collapse:collapse; font-size:0.75rem; margin-bottom:10px;">
    <thead>
      <tr style="background:#d2d7df;">
        <th style="padding:5px 7px; border:1px solid #aab2bd; color:#4b5563; text-align:left;" rowspan="2">Working characteristic<br>of driving machine</th>
        <th style="padding:5px 7px; border:1px solid #aab2bd; color:#1b1f26; text-align:center;" colspan="4">Working characteristic of driven machine</th>
      </tr>
      <tr style="background:#d2d7df;">
        <th style="padding:4px 8px; border:1px solid #aab2bd; color:#1b1f26; text-align:center;">Uniform</th>
        <th style="padding:4px 8px; border:1px solid #aab2bd; color:#1b1f26; text-align:center;">Light shocks</th>
        <th style="padding:4px 8px; border:1px solid #aab2bd; color:#1b1f26; text-align:center;">Moderate shocks</th>
        <th style="padding:4px 8px; border:1px solid #aab2bd; color:#1b1f26; text-align:center;">Heavy shocks</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td style="padding:4px 7px; border:1px solid #aab2bd; color:#1b1f26;">Uniform</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center; color:#15803d; font-weight:600;">1.00</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.25</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.50</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.75</td>
      </tr>
      <tr style="background:#d7dce2;">
        <td style="padding:4px 7px; border:1px solid #aab2bd; color:#1b1f26;">Light shocks</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.10</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.35</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.60</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.85</td>
      </tr>
      <tr>
        <td style="padding:4px 7px; border:1px solid #aab2bd; color:#1b1f26;">Moderate shocks</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.25</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.50</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.75</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center; color:#b91c1c; font-weight:600;">2.00</td>
      </tr>
      <tr style="background:#d7dce2;">
        <td style="padding:4px 7px; border:1px solid #aab2bd; color:#1b1f26;">Heavy shocks</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.50</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center;">1.75</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center; color:#b91c1c; font-weight:600;">2.00</td>
        <td style="padding:4px 8px; border:1px solid #aab2bd; text-align:center; color:#b91c1c; font-weight:600;">&ge;2.25</td>
      </tr>
    </tbody>
  </table>
  <div style="font-size:0.72rem; color:#4b5563; border-top:1px solid #aab2bd; padding-top:8px; line-height:1.5;">
    <strong style="color:#1b1f26;">Note:</strong> Values are guide figures per ISO 6336-1.
    For precise determination, consider operating conditions, start-up frequency, and resonance speed range.
    K<sub>A</sub> &ge; 1.0 always.
  </div>
`;

let _kaTooltipEl = null;

function ensureKaTooltip() {
  if (_kaTooltipEl) return _kaTooltipEl;
  const el = document.createElement('div');
  el.id = 'gbx-ka-tooltip-popover';
  el.className = 'ka-tooltip-popover';
  el.innerHTML = ISO_6336_KA_TABLE_HTML;
  document.body.appendChild(el);
  _kaTooltipEl = el;
  return el;
}

function showKaTooltip(triggerEl) {
  const tip = ensureKaTooltip();
  tip.style.display = 'block';
  const tr = triggerEl.getBoundingClientRect();
  const tw = tip.offsetWidth || 480;
  const th = tip.offsetHeight || 260;
  const pad = 10;

  let left = tr.left - tw - 10;
  if (left < pad) left = Math.max(pad, Math.min(window.innerWidth - tw - pad, tr.right + 10));
  let top = tr.top - th / 2 + tr.height / 2;
  if (top + th > window.innerHeight - pad) top = window.innerHeight - th - pad;
  if (top < pad) top = pad;

  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function hideKaTooltip() {
  if (_kaTooltipEl) _kaTooltipEl.style.display = 'none';
}

export function parseLoadSpectrumDat(text) {
  const lines = String(text || '').split(/\r?\n/);
  const bins = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const parts = line.includes('\t') ? line.split('\t') : line.split(/\s+/);
    if (parts.length < 3) continue;
    const f = parseFloat(parts[0].trim());
    const t = parseFloat(parts[1].trim());
    const s = parseFloat(parts[2].trim());
    if (!Number.isFinite(f) || !Number.isFinite(t) || !Number.isFinite(s)) continue;
    if (f < 0 || f > 1.0001 || t < 0 || s < 0) continue;
    bins.push({ frequency: f, torqueFactor: t, speedFactor: s });
  }
  return bins;
}

export function serializeLoadSpectrumDat(bins) {
  return (bins || [])
    .map((b) => `${b.frequency}\t${b.torqueFactor}\t${b.speedFactor}`)
    .join('\n') + '\n';
}

export function renderLoadSpectrumPanel(containerEl, store, { onNotify } = {}) {
  const notify = onNotify || (() => {});
  const proj = store.project;
  const useSpectrum = Boolean(proj.useLoadSpectrum);
  const ka = Math.max(1.0, Number(proj.applicationFactor ?? 1.0) || 1.0);
  const bins = Array.isArray(proj.loadSpectrum) ? proj.loadSpectrum : [];

  const freqSum = bins.reduce((s, b) => s + Math.max(0, Number(b.frequency) || 0), 0);
  const sumOk = bins.length > 0 && Math.abs(freqSum - 1.0) <= 0.005;

  containerEl.innerHTML = `
    <div class="ls-top-row">
      <label class="ls-toggle-label">
        <input type="checkbox" id="gbx-use-load-spectrum" ${useSpectrum ? 'checked' : ''} />
        <span>Use Load Spectrum (ISO 6336-6)</span>
      </label>
    </div>

    ${!useSpectrum ? `
      <div class="insp-card ls-ka-card">
        <div class="field-row">
          <label for="gbx-ka-factor" class="ls-ka-label">
            <span>Application Factor (K<sub>A</sub>)</span>
            <span id="gbx-ka-info-trigger" class="ka-info-badge" tabindex="0" aria-label="ISO 6336-1:2019 Table 4">ℹ</span>
          </label>
          <input type="number" id="gbx-ka-factor" min="1.0" step="0.05" value="${ka.toFixed(2)}"
            title="Application factor K_A for nominal overload/shock (>= 1.0). See ISO 6336-1:2019 Table 4." />
        </div>
        <div class="ls-hint">
          Constant nominal load scaled by <strong>K<sub>A</sub> = ${ka.toFixed(2)}</strong>.
          Synced to Cylindrical Gear ratings and ISO 281 Weibull system life.
        </div>
      </div>
    ` : `
      <div class="ls-spectrum-wrap">
        <div class="ls-hint" style="margin-bottom:6px;">
          Multipliers of nominal torque &amp; speed. Per ISO 6336-6 Clause 5.2, <strong>K<sub>A</sub> = 1.0</strong> automatically when Load Spectrum is active.
        </div>

        <div class="ls-table-scroll">
          <table class="ls-table">
            <thead>
              <tr>
                <th style="width:24px;">#</th>
                <th>Frequency (0–1)</th>
                <th>Torque Factor</th>
                <th>Speed Factor</th>
                <th style="width:24px;"></th>
              </tr>
            </thead>
            <tbody>
              ${bins.map((b, i) => `
                <tr>
                  <td class="ls-bin-idx">${i + 1}</td>
                  <td><input type="number" class="ls-in" data-bin-idx="${i}" data-bin-field="frequency" min="0" max="1" step="0.01" value="${b.frequency}" /></td>
                  <td><input type="number" class="ls-in" data-bin-idx="${i}" data-bin-field="torqueFactor" min="0" step="0.05" value="${b.torqueFactor}" /></td>
                  <td><input type="number" class="ls-in" data-bin-idx="${i}" data-bin-field="speedFactor" min="0" step="0.05" value="${b.speedFactor}" /></td>
                  <td><button type="button" class="btn btn-xs btn-danger ls-del-bin" data-del-bin="${i}" title="Delete bin">×</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="ls-actions-row">
          <div class="ls-btn-group">
            <button type="button" id="gbx-ls-add" class="btn btn-xs">+ Bin</button>
            <button type="button" id="gbx-ls-import" class="btn btn-xs" title="Import tab-delimited .dat file (Frequency, Torque Factor, Speed Factor)">Import .dat</button>
            <button type="button" id="gbx-ls-export" class="btn btn-xs" title="Export load spectrum as tab-delimited .dat">Export .dat</button>
            <input type="file" id="gbx-ls-file" accept=".dat,.txt" style="display:none;" />
          </div>
          <div class="ls-sum-wrap">
            <span class="ls-sum-badge ${sumOk ? 'ok' : 'warn'}" title="Sum of all bin frequencies must equal 1.0000">
              Σ = ${freqSum.toFixed(4)}
            </span>
            ${!sumOk && freqSum > 1e-6 ? `<button type="button" id="gbx-ls-norm" class="btn btn-xs" title="Normalize frequencies so they sum to 1.0">Normalize</button>` : ''}
          </div>
        </div>
      </div>
    `}
  `;

  // Toggle Use Load Spectrum
  const chk = containerEl.querySelector('#gbx-use-load-spectrum');
  chk?.addEventListener('change', (e) => {
    hideKaTooltip();
    const checked = e.target.checked;
    store.commit((p) => {
      p.useLoadSpectrum = checked;
      if (checked && (!Array.isArray(p.loadSpectrum) || p.loadSpectrum.length === 0)) {
        p.loadSpectrum = [{ frequency: 1.0, torqueFactor: 1.0, speedFactor: 1.0 }];
      }
    });
  });

  // Application Factor K_A input + ISO 6336-1:2019 Table 4 tooltip
  const kaInput = containerEl.querySelector('#gbx-ka-factor');
  kaInput?.addEventListener('change', (e) => {
    const val = Math.max(1.0, parseFloat(e.target.value) || 1.0);
    store.commit((p) => {
      p.applicationFactor = Number(val.toFixed(3));
    });
  });

  const infoTrigger = containerEl.querySelector('#gbx-ka-info-trigger');
  if (infoTrigger) {
    infoTrigger.addEventListener('mouseenter', () => showKaTooltip(infoTrigger));
    infoTrigger.addEventListener('mouseleave', () => hideKaTooltip());
    infoTrigger.addEventListener('focus', () => showKaTooltip(infoTrigger));
    infoTrigger.addEventListener('blur', () => hideKaTooltip());
  }

  // Spectrum bin edits
  containerEl.querySelectorAll('.ls-in').forEach((inp) => {
    inp.addEventListener('change', () => {
      const idx = parseInt(inp.dataset.binIdx, 10);
      const field = inp.dataset.binField;
      let val = parseFloat(inp.value);
      if (!Number.isFinite(val) || val < 0) val = 0;
      if (field === 'frequency' && val > 1) val = 1;
      store.commit((p) => {
        if (p.loadSpectrum?.[idx]) {
          p.loadSpectrum[idx][field] = val;
        }
      });
    });
  });

  // Delete bin
  containerEl.querySelectorAll('.ls-del-bin').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.delBin, 10);
      store.commit((p) => {
        if (Array.isArray(p.loadSpectrum)) {
          p.loadSpectrum.splice(idx, 1);
        }
      });
    });
  });

  // Add bin
  containerEl.querySelector('#gbx-ls-add')?.addEventListener('click', () => {
    store.commit((p) => {
      if (!Array.isArray(p.loadSpectrum)) p.loadSpectrum = [];
      const curSum = p.loadSpectrum.reduce((s, b) => s + (Number(b.frequency) || 0), 0);
      const rem = Math.max(0, Number((1.0 - curSum).toFixed(4)));
      p.loadSpectrum.push({ frequency: rem, torqueFactor: 1.0, speedFactor: 1.0 });
    });
  });

  // Normalize frequencies to sum to 1.0
  containerEl.querySelector('#gbx-ls-norm')?.addEventListener('click', () => {
    store.commit((p) => {
      const list = p.loadSpectrum || [];
      const total = list.reduce((s, b) => s + Math.max(0, Number(b.frequency) || 0), 0);
      if (total <= 1e-9) return;
      let acc = 0;
      list.forEach((b, i) => {
        if (i === list.length - 1) {
          b.frequency = Math.max(0, Number((1.0 - acc).toFixed(4)));
        } else {
          const norm = Number(((Math.max(0, Number(b.frequency) || 0)) / total).toFixed(4));
          b.frequency = norm;
          acc += norm;
        }
      });
    });
  });

  // Export .dat
  containerEl.querySelector('#gbx-ls-export')?.addEventListener('click', () => {
    const list = store.project.loadSpectrum || [];
    if (list.length === 0) {
      notify('No load spectrum bins to export.');
      return;
    }
    const content = serializeLoadSpectrumDat(list);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = (store.project.meta?.name || 'gearbox').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
    link.href = url;
    link.download = `${safeName}_load_spectrum.dat`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    notify(`Exported ${list.length} load spectrum bin(s) to .dat`);
  });

  // Import .dat (button + drag-and-drop onto panel)
  const fileInput = containerEl.querySelector('#gbx-ls-file');
  containerEl.querySelector('#gbx-ls-import')?.addEventListener('click', () => fileInput?.click());

  function importFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const parsed = parseLoadSpectrumDat(ev.target?.result || '');
      if (parsed.length === 0) {
        notify('Could not parse valid bins from .dat (expected 3 columns: Frequency, Torque Factor, Speed Factor).');
        return;
      }
      store.commit((p) => {
        p.useLoadSpectrum = true;
        p.loadSpectrum = parsed;
      });
      notify(`Imported ${parsed.length} load spectrum bin(s) from ${file.name}`);
    };
    reader.readAsText(file);
  }

  fileInput?.addEventListener('change', (e) => {
    if (e.target.files?.[0]) importFile(e.target.files[0]);
    e.target.value = '';
  });

  const wrap = containerEl.querySelector('.ls-spectrum-wrap');
  if (wrap) {
    wrap.addEventListener('dragover', (e) => {
      e.preventDefault();
      wrap.classList.add('is-dragover');
    });
    wrap.addEventListener('dragleave', () => wrap.classList.remove('is-dragover'));
    wrap.addEventListener('drop', (e) => {
      e.preventDefault();
      wrap.classList.remove('is-dragover');
      if (e.dataTransfer?.files?.[0]) importFile(e.dataTransfer.files[0]);
    });
  }
}
