/**
 * standard-bearings.js — Dual-Tab Rolling Bearings Catalog Modal:
 *   Tab 1: Standard (ISO / DIN / ABMA) boundary dimensions (read-only)
 *   Tab 2: Custom Catalog (custom-bearings.json) with Select + Remove from Catalog
 */
(function (root) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  let stdCache = null;
  let stdLoadPromise = null;
  let activeTab = 'standard'; // 'standard' | 'custom'
  const MAX_RENDER_ROWS = 150;

  const CATEGORY_LABELS = {
    all: 'All Categories',
    'radial_ball:deep_groove': 'Deep Groove Ball Bearings (ISO 15 / DIN 625)',
    'radial_ball:angular_contact': 'Angular Contact Ball Bearings (DIN 628)',
    'radial_ball:self_aligning': 'Self-Aligning Ball Bearings (DIN 630)',
    'thrust_ball:thrust_ball': 'Thrust Ball Bearings (ISO 104 / DIN 711)',
    'radial_roller:cylindrical': 'Cylindrical Roller Bearings (DIN 5412)',
    'radial_roller:needle_machined': 'Needle Roller Bearings (ISO 1206 / DIN 617)',
    'radial_roller:tapered': 'Tapered Roller Bearings (ISO 355 / ABMA)',
    'radial_roller:spherical': 'Spherical Roller Bearings (DIN 635)',
    'thrust_roller:cylindrical': 'Cylindrical Roller Thrust (DIN 722)',
    'thrust_roller:needle': 'Needle Roller Thrust (DIN 5405-2)',
    'thrust_roller:spherical': 'Spherical Roller Thrust (DIN 728)'
  };

  async function ensureStandardLoaded() {
    if (stdCache) return stdCache;
    if (!stdLoadPromise) {
      stdLoadPromise = fetch('./data/standard-bearings.json')
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((json) => {
          stdCache = json.bearings || [];
          return stdCache;
        });
    }
    return stdLoadPromise;
  }

  function formatSubLabel(b) {
    return `${String(b.sub || '').replace(/_/g, ' ')} (${String(b.arr || '').replace(/_/g, ' ')})`;
  }

  function setMetricInput(id, val) {
    const el = $(id);
    if (!el || !Number.isFinite(Number(val))) return;
    if (el.dataset?.unitType && root.Units?.writeInputMetric) {
      root.Units.writeInputMetric(el, Number(val));
    } else {
      el.value = String(val);
    }
  }

  function applyStandardBearing(b) {
    if ($('project-name')) $('project-name').value = `${b.des} — ${b.sub.replace(/_/g, ' ')}`;

    const clsEl = $('bearing-class');
    if (clsEl) {
      clsEl.value = b.cls;
      clsEl.dispatchEvent(new Event('change', { bubbles: true }));
    }

    setTimeout(() => {
      const subEl = $('bearing-subtype');
      if (subEl && Array.from(subEl.options).some((o) => o.value === b.sub)) {
        subEl.value = b.sub;
        subEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const arrEl = $('bearing-arrangement');
      if (arrEl && Array.from(arrEl.options).some((o) => o.value === b.arr)) {
        arrEl.value = b.arr;
        arrEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if ($('rows-i')) {
        $('rows-i').value = (b.arr === 'double' || b.arr === 'double_direction') ? '2' : '1';
      }

      setMetricInput('bore-d', b.d);
      setMetricInput('od-D', b.D);
      setMetricInput('width-B', b.B);

      const isBall = b.cls === 'radial_ball' || b.cls === 'thrust_ball';
      const isThrust = b.cls === 'thrust_ball' || b.cls === 'thrust_roller';
      const Dpw = (b.d + b.D) / 2;
      const radialSec = Math.max(2, (b.D - b.d) / 2);
      setMetricInput('Dpw', Number(Dpw.toFixed(2)));

      if (isBall) {
        const Dw = Math.max(1.5, Math.min(b.B * 0.72, radialSec * 0.58));
        const Z = Math.max(6, Math.min(40, Math.round((Math.PI * Dpw * 0.62) / Dw)));
        setMetricInput('Dw', Number(Dw.toFixed(2)));
        if ($('Z')) $('Z').value = String(Z);
        const alpha = Number.isFinite(b.alphaDeg)
          ? b.alphaDeg
          : (isThrust ? 90 : (b.sub === 'angular_contact' ? 40 : b.sub === 'self_aligning' ? 10 : 0));
        if ($('alpha-deg')) $('alpha-deg').value = String(alpha);
      } else {
        const Dwe = Math.max(1.5, Math.min(radialSec * 0.45, b.B * 0.65));
        const Lwe = Math.max(Dwe, isThrust ? radialSec * 0.6 : b.B * (b.arr === 'double' ? 0.34 : 0.68));
        const Z = Math.max(8, Math.min(60, Math.round((Math.PI * Dpw * 0.72) / Dwe)));
        setMetricInput('Dwe', Number(Dwe.toFixed(2)));
        setMetricInput('Lwe', Number(Lwe.toFixed(2)));
        if ($('Z')) $('Z').value = String(Z);
        const alpha = Number.isFinite(b.alphaDeg)
          ? b.alphaDeg
          : (isThrust ? (b.sub === 'spherical' ? 50 : 90) : (b.sub === 'tapered' ? 14 : b.sub === 'spherical' ? 10 : 0));
        if ($('alpha-deg')) $('alpha-deg').value = String(alpha);
      }

      if (root.BearingApp?.calculateAll) {
        root.BearingApp.calculateAll();
      }
    }, 30);
  }

  function updateCustomCountBadge() {
    const count = root.BearingIO?.getCatalog ? root.BearingIO.getCatalog().length : 0;
    const el = $('std-custom-count');
    if (el) el.textContent = String(count);
  }

  function setActiveTab(tab) {
    activeTab = tab === 'custom' ? 'custom' : 'standard';
    $('std-tab-standard')?.classList.toggle('active', activeTab === 'standard');
    $('std-tab-custom')?.classList.toggle('active', activeTab === 'custom');
    $('std-tab-standard')?.setAttribute('aria-selected', String(activeTab === 'standard'));
    $('std-tab-custom')?.setAttribute('aria-selected', String(activeTab === 'custom'));
    $('std-custom-actions')?.classList.toggle('hidden', activeTab !== 'custom');

    const modeEl = $('std-storage-mode');
    if (modeEl && root.BearingIO) {
      modeEl.textContent = root.BearingIO.isTauriDesktop()
        ? 'Desktop: auto-saved to custom-bearings.json'
        : 'Browser: export custom-bearings.json to Downloads';
    }
    renderFilteredRows();
  }

  function renderFilteredRows() {
    const tbody = $('std-brg-tbody');
    const countEl = $('std-brg-count');
    if (!tbody) return;

    const sourceList = activeTab === 'custom'
      ? (root.BearingIO?.getCatalog ? root.BearingIO.getCatalog() : [])
      : (stdCache || []);

    const catVal = $('std-flt-cat')?.value || 'all';
    const search = ($('std-flt-search')?.value || '').trim().toLowerCase();
    const dMin = parseFloat($('std-flt-dmin')?.value);
    const dMax = parseFloat($('std-flt-dmax')?.value);
    const DMin = parseFloat($('std-flt-Dmin')?.value);
    const DMax = parseFloat($('std-flt-Dmax')?.value);
    const BMin = parseFloat($('std-flt-Bmin')?.value);
    const BMax = parseFloat($('std-flt-Bmax')?.value);

    const matches = [];
    for (let i = 0; i < sourceList.length; i += 1) {
      const b = sourceList[i];
      if (catVal !== 'all' && `${b.cls}:${b.sub}` !== catVal) continue;
      if (search && !String(b.des || '').toLowerCase().includes(search)) continue;
      if (Number.isFinite(dMin) && b.d < dMin - 1e-6) continue;
      if (Number.isFinite(dMax) && b.d > dMax + 1e-6) continue;
      if (Number.isFinite(DMin) && b.D < DMin - 1e-6) continue;
      if (Number.isFinite(DMax) && b.D > DMax + 1e-6) continue;
      if (Number.isFinite(BMin) && b.B < BMin - 1e-6) continue;
      if (Number.isFinite(BMax) && b.B > BMax + 1e-6) continue;
      matches.push(b);
    }

    const shown = matches.slice(0, MAX_RENDER_ROWS);
    const labelWord = activeTab === 'custom' ? 'custom' : 'standard';
    countEl.textContent = matches.length > MAX_RENDER_ROWS
      ? `Showing first ${MAX_RENDER_ROWS} of ${matches.length.toLocaleString()} ${labelWord} bearings (narrow filters to refine)`
      : `${matches.length.toLocaleString()} matching ${labelWord} bearing${matches.length === 1 ? '' : 's'}`;

    if (shown.length === 0) {
      const emptyMsg = activeTab === 'custom' && sourceList.length === 0
        ? 'Your Custom Catalog is empty. Click "+ Save to Custom Catalog" on Tab 1 or drop/import a custom-bearings.json file.'
        : `No ${labelWord} bearings match your current filter bounds.`;
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:22px;color:#4b5563;">${emptyMsg}</td></tr>`;
      return;
    }

    const isCustom = activeTab === 'custom';
    tbody.innerHTML = shown.map((b, idx) => `
      <tr class="std-row" data-m-idx="${idx}">
        <td><strong>${b.des}</strong></td>
        <td style="font-family:inherit;font-size:11px;">${formatSubLabel(b)}</td>
        <td>${b.d}</td>
        <td>${b.D}</td>
        <td>${b.B}</td>
        <td>${b.alphaDeg != null ? `${b.alphaDeg}°` : '0°'}</td>
        <td class="std-row-actions">
          <button type="button" class="primary-btn small-btn std-select-btn" data-m-idx="${idx}">Select</button>
          ${isCustom ? `<button type="button" class="action-btn small-btn std-remove-btn" data-rm-idx="${idx}" title="Remove from custom catalog">Remove</button>` : ''}
        </td>
      </tr>
    `).join('');

    const pickEntry = (picked) => {
      if (!picked) return;
      if (activeTab === 'custom' && root.BearingIO?.applyCustomBearingToForm) {
        root.BearingIO.applyCustomBearingToForm(picked);
      } else {
        applyStandardBearing(picked);
      }
      closeModal();
    };

    tbody.querySelectorAll('.std-select-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        pickEntry(shown[Number(btn.dataset.mIdx)]);
      });
    });

    tbody.querySelectorAll('.std-remove-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const item = shown[Number(btn.dataset.rmIdx)];
        if (!item || !root.BearingIO) return;
        if (!confirm(`Remove "${item.des}" from your Custom Catalog?`)) return;
        await root.BearingIO.removeFromCatalog(item.des);
        updateCustomCountBadge();
        renderFilteredRows();
      });
    });

    tbody.querySelectorAll('.std-row').forEach((tr) => {
      tr.addEventListener('dblclick', () => {
        pickEntry(shown[Number(tr.dataset.mIdx)]);
      });
    });
  }

  async function openModal(initialTab = 'standard') {
    const backdrop = $('std-brg-modal');
    if (!backdrop) return;
    backdrop.classList.remove('hidden');

    if (root.BearingIO?.ensureLoaded) {
      await root.BearingIO.ensureLoaded();
      updateCustomCountBadge();
    }

    if (initialTab === 'standard') {
      const curCls = $('bearing-class')?.value;
      const curSub = $('bearing-subtype')?.value;
      const key = `${curCls}:${curSub}`;
      if ($('std-flt-cat') && CATEGORY_LABELS[key]) {
        $('std-flt-cat').value = key;
      }
    } else if ($('std-flt-cat')) {
      $('std-flt-cat').value = 'all';
    }

    setActiveTab(initialTab);

    if (activeTab === 'standard') {
      $('std-brg-count').textContent = 'Loading standard bearing dimensions…';
      try {
        await ensureStandardLoaded();
        renderFilteredRows();
      } catch (err) {
        $('std-brg-count').textContent = `Failed to load standard bearings database: ${err.message}`;
      }
    }
  }

  function closeModal() {
    $('std-brg-modal')?.classList.add('hidden');
  }

  function init() {
    const catSelect = $('std-flt-cat');
    if (catSelect) {
      catSelect.innerHTML = Object.entries(CATEGORY_LABELS)
        .map(([k, v]) => `<option value="${k}">${v}</option>`)
        .join('');
    }

    if (root.BearingIO?.ensureLoaded) {
      root.BearingIO.ensureLoaded().then(updateCustomCountBadge);
      root.BearingIO.onChange(() => {
        updateCustomCountBadge();
        if (!$('std-brg-modal')?.classList.contains('hidden')) {
          renderFilteredRows();
        }
      });
    }

    $('btn-open-std-bearings')?.addEventListener('click', () => openModal('standard'));
    $('std-brg-close')?.addEventListener('click', closeModal);
    $('std-brg-modal')?.addEventListener('click', (e) => {
      if (e.target === $('std-brg-modal')) closeModal();
    });

    $('std-tab-standard')?.addEventListener('click', () => {
      setActiveTab('standard');
      if (!stdCache) {
        ensureStandardLoaded().then(renderFilteredRows);
      }
    });
    $('std-tab-custom')?.addEventListener('click', () => setActiveTab('custom'));

    $('std-modal-import-btn')?.addEventListener('click', () => {
      $('custom-json-file-input')?.click();
    });
    $('std-modal-export-btn')?.addEventListener('click', () => {
      const list = root.BearingIO?.getCatalog ? root.BearingIO.getCatalog() : [];
      if (list.length === 0) {
        alert('Your Custom Catalog is empty.');
        return;
      }
      root.BearingIO.downloadCustomCatalogJSON(list, 'custom-bearings.json');
    });

    // Save current bearing to Custom Catalog button on Tab 1
    const saveBtn = $('btn-save-custom-bearing');
    saveBtn?.addEventListener('click', async () => {
      if (!root.BearingIO?.saveCurrentBearingToCatalog) return;
      const res = await root.BearingIO.saveCurrentBearingToCatalog();
      if (!res) return;
      updateCustomCountBadge();
      const orig = saveBtn.textContent;
      saveBtn.textContent = res.action === 'updated'
        ? '✓ Updated in Custom'
        : res.action === 'unchanged'
          ? '✓ Already Saved'
          : '✓ Saved to Custom';
      setTimeout(() => { saveBtn.textContent = orig; }, 2000);
    });

    $('std-flt-clear')?.addEventListener('click', () => {
      ['std-flt-search', 'std-flt-dmin', 'std-flt-dmax', 'std-flt-Dmin', 'std-flt-Dmax', 'std-flt-Bmin', 'std-flt-Bmax'].forEach((id) => {
        if ($(id)) $(id).value = '';
      });
      if ($('std-flt-cat')) $('std-flt-cat').value = 'all';
      renderFilteredRows();
    });

    ['std-flt-cat', 'std-flt-search', 'std-flt-dmin', 'std-flt-dmax', 'std-flt-Dmin', 'std-flt-Dmax', 'std-flt-Bmin', 'std-flt-Bmax'].forEach((id) => {
      $(id)?.addEventListener('input', renderFilteredRows);
      $(id)?.addEventListener('change', renderFilteredRows);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  root.StandardBearings = {
    openModal,
    closeModal,
    ensureDatabaseLoaded: ensureStandardLoaded,
    applyStandardBearing
  };
})(window);
