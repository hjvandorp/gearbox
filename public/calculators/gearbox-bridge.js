/**
 * gearbox-bridge.js — Live Two-Way Bridge between Gearbox Design Studio and Detailed Calculators.
 *
 * Activates ONLY when the calculator is opened with `?gbxTarget=...` query parameters.
 * In Standalone mode (no query params), this script stays completely inactive.
 */
(function () {
  'use strict';

  // Expose native Tauri report opener unconditionally (works in both Synced and Standalone windows)
  window.__gbxOpenReportHTML = function (html, title = 'Engineering Report') {
    const isTauri = Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);
    if (isTauri && window.__TAURI__?.webviewWindow?.WebviewWindow) {
      const WebviewWindow = window.__TAURI__.webviewWindow.WebviewWindow;
      const key = `gbx_rpt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const label = key.replace(/[^a-zA-Z0-9_-]/g, '_');

      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('gbx-report-viewer-v1');
        ch.addEventListener('message', (e) => {
          if (e.data?.type === 'report:ready' && e.data?.key === key) {
            ch.postMessage({ type: 'report:html', key, html });
            setTimeout(() => ch.close(), 1500);
          }
        });
        setTimeout(() => { try { ch.close(); } catch (_) {} }, 30000);
      }

      if (html.length < 2_000_000) {
        try { localStorage.setItem(key, html); } catch (_) {}
      }

      new WebviewWindow(label, {
        url: `/report-viewer.html?key=${encodeURIComponent(key)}`,
        title,
        width: 1120,
        height: 860,
        resizable: true,
        center: true
      });
      return true;
    }
    return false;
  };

  const params = new URLSearchParams(window.location.search);
  const targetId = params.get('gbxTarget');
  const targetKind = params.get('gbxKind') || 'element';
  const channelName = params.get('gbxChannel') || 'gearbox-studio-sync-v1';
  const initialUnits = params.get('gbxUnits');
  const autoRate = params.get('gbxAutoRate') === '1';

  const scriptEl = document.currentScript || document.querySelector('script[data-gbx-calc]');
  const calcType = scriptEl?.dataset?.gbxCalc || 'cylindrical';

  function applyUnitSystem(unitSystem) {
    if (!unitSystem) return;
    const targetSys = (unitSystem === 'imperial' || unitSystem === 'us') ? 'us' : 'metric';
    const curSys = window.Units?.getSystem?.() || null;
    if (curSys === targetSys) return;

    // Click the calculator's own unit toggle button so all inputs, labels, charts & reports sync cleanly
    const btn = calcType === 'cylindrical'
      ? document.getElementById(targetSys === 'us' ? 'unit-us-btn' : 'unit-metric-btn')
      : document.querySelector(`.unit-toggle-btn[data-unit="${targetSys}"]`);
    if (btn && !btn.classList.contains('active')) {
      btn.click();
    } else if (window.Units?.setSystem) {
      window.Units.setSystem(targetSys);
    }
  }

  // Apply initial unit system even in Standalone mode when opened from Gearbox Studio
  if (initialUnits) {
    const runInitUnits = () => setTimeout(() => applyUnitSystem(initialUnits), 40);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', runInitUnits);
    else runInitUnits();
  }

  if (!targetId) return; // Standalone mode — stay completely invisible

  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : null;
  let liveSyncEnabled = false;
  let suppressNextAutoSync = false;
  let lastInitData = null;

  function $(id) {
    return document.getElementById(id);
  }

  function setInputMetric(id, valSI) {
    const el = $(id);
    if (!el || valSI === undefined || valSI === null || Number.isNaN(Number(valSI))) return;
    if (el.dataset?.unitType && window.Units?.writeInputMetric) {
      window.Units.writeInputMetric(el, Number(valSI));
    } else {
      el.value = String(valSI);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function setSelectValue(id, val) {
    const el = $(id);
    if (!el || val === undefined || val === null) return;
    const hasOption = Array.from(el.options || []).some((o) => o.value === String(val));
    if (hasOption) {
      el.value = String(val);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function readInputMetric(id, fallback = NaN) {
    const el = $(id);
    if (!el) return fallback;
    if (el.dataset?.unitType && window.Units?.readInputMetric) {
      return window.Units.readInputMetric(el, fallback);
    }
    const v = parseFloat(el.value);
    return Number.isFinite(v) ? v : fallback;
  }

  function serializePersistFields() {
    const fields = {};
    const selector = document.querySelectorAll('[data-persist]').length > 0
      ? '[data-persist]'
      : 'input[id], select[id]';
    document.querySelectorAll(selector).forEach((el) => {
      if (!el.id || el.type === 'file' || el.id.startsWith('gbx-bridge-')) return;
      if (el.type === 'checkbox') {
        fields[el.id] = el.checked;
      } else if (el.dataset?.unitType && window.Units?.readInputMetric) {
        const mv = window.Units.readInputMetric(el, NaN);
        if (Number.isFinite(mv)) fields[el.id] = mv;
      } else {
        fields[el.id] = el.value;
      }
    });
    return fields;
  }

  function restorePersistFields(fields) {
    if (!fields || typeof fields !== 'object') return;
    for (const [id, val] of Object.entries(fields)) {
      const el = $(id);
      if (!el) continue;
      if (el.type === 'checkbox') {
        el.checked = Boolean(val);
      } else if (el.dataset?.unitType && window.Units?.writeInputMetric && typeof val === 'number') {
        window.Units.writeInputMetric(el, val);
      } else {
        el.value = String(val);
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function triggerCalculate() {
    suppressNextAutoSync = true;
    try {
      if (calcType === 'bevel' && window.BevelApp?.calculateAll) {
        window.BevelApp.calculateAll();
      } else if (calcType === 'bearing' && window.BearingApp?.calculateAll) {
        window.BearingApp.calculateAll();
      } else if (calcType === 'shaft' && window.ShaftApp?.calculateAll) {
        window.ShaftApp.calculateAll();
      } else if (calcType === 'joint' && window.JointApp?.calculateAll) {
        window.JointApp.calculateAll();
      } else {
        const btn = $('calc-all-btn');
        if (btn) btn.click();
      }
    } finally {
      setTimeout(() => { suppressNextAutoSync = false; }, 120);
    }
  }

  /**
   * Exact ISO 286-1 JS9 symmetric tolerance (±IT9/2 in mm) for center distances.
   */
  function iso286JS9Mm(dimMm) {
    const d = Math.max(0, Number(dimMm) || 0);
    const table = [
      [3, 25], [6, 30], [10, 36], [18, 43], [30, 52], [50, 62], [80, 74],
      [120, 87], [180, 100], [250, 115], [315, 130], [400, 140], [500, 155],
      [630, 175], [800, 200], [1000, 230], [Infinity, 260]
    ];
    for (const [maxD, it9Um] of table) {
      if (d <= maxD) return Math.round((it9Um / 2000) * 1000) / 1000;
    }
    return 0.05;
  }

  function applyIncomingData(msg) {
    lastInitData = msg;
    const { payload, geometry, loads, operating, label, unitSystem } = msg;

    // Sync child calculator unit system with Gearbox Studio BEFORE populating canonical metric values
    if (unitSystem) {
      applyUnitSystem(unitSystem);
    }

    if (payload?.fields) {
      restorePersistFields(payload.fields);
    }

    if (label && $('project-name')) {
      $('project-name').value = label;
    }

    if (calcType === 'cylindrical') {
      if (geometry) {
        if (geometry.isPlanetary) setSelectValue('gear-config', 'planetary');
        else setSelectValue('gear-config', 'pair');

        if (geometry.module) setInputMetric('module', geometry.module);
        if (geometry.pressureAngle) setInputMetric('pressure-angle', geometry.pressureAngle);
        if (geometry.helixAngle !== undefined) {
          const signedBeta = geometry.hand1 === 'LH' ? -Math.abs(geometry.helixAngle) : Math.abs(geometry.helixAngle);
          setInputMetric('helix-angle', signedBeta);
        }
        if (geometry.z1) setInputMetric('z1', geometry.z1);
        if (geometry.z2) setInputMetric('z2', geometry.z2);
        if (geometry.z3) setInputMetric('z3', geometry.z3);
        if (geometry.numPlanets) setInputMetric('num-planets', geometry.numPlanets);
        if (geometry.b1) setInputMetric('b1', geometry.b1);
        if (geometry.b2) setInputMetric('b2', geometry.b2);
        if (geometry.b3) setInputMetric('b3', geometry.b3);
        if (Number.isFinite(geometry.x1)) setInputMetric('x1', geometry.x1);
        if (Number.isFinite(geometry.workingCenterDistance) && geometry.workingCenterDistance > 0) {
          setInputMetric('aw1', geometry.workingCenterDistance);
        }
        if (geometry.materialQuality1) setSelectValue('mat-qual-1', geometry.materialQuality1);
        if (geometry.materialQuality2) setSelectValue('mat-qual-2', geometry.materialQuality2);
        if (geometry.materialQuality3) setSelectValue('mat-qual-3', geometry.materialQuality3);

        // Propagate Gearbox Studio multi-mesh train context (idler YM = 0.7 & multi-mesh contacts/rev)
        window.__gbxTrainContext = (!geometry.isPlanetary && geometry.trainContext) ? geometry.trainContext : null;

        // Always sync sketcher Mounting Geometry (d_i rim/bore dia, dsh, bearing span l, offset s, symmetric/cantilever)
        if (geometry.mounting) {
          [
            [1, geometry.mounting.g1],
            [2, geometry.mounting.g2],
            [3, geometry.mounting.g3]
          ].forEach(([idx, m]) => {
            if (!m) return;
            if (Number.isFinite(m.di) && m.di >= 0) setInputMetric(`di${idx}`, m.di);
            if (Number.isFinite(m.dsh) && m.dsh > 0) setInputMetric(`dsh-${idx}`, m.dsh);
            if (m.hasSpan) {
              if (Number.isFinite(m.bearingSpan) && m.bearingSpan > 0) setInputMetric(`l-span-${idx}`, m.bearingSpan);
              if (Number.isFinite(m.spanOffset) && m.spanOffset >= 0) setInputMetric(`s-offset-${idx}`, m.spanOffset);
              if (m.mountType) setSelectValue(`mount-type-${idx}`, m.mountType);
            } else {
              // Fall back to calculator defaults when no 2-bearing span is available
              const lEl = $(`l-span-${idx}`);
              const sEl = $(`s-offset-${idx}`);
              if (lEl && !payload?.fields?.[`l-span-${idx}`]) lEl.value = '';
              if (sEl && !payload?.fields?.[`s-offset-${idx}`]) sEl.value = '';
            }
          });
        }

        // Pre-populate ISO 53 Profile D, internal shaper defaults, & standard center distance aw1/aw2 when no saved detailedPayload exists yet
        if (!payload?.fields) {
          ['reference-profile-1', 'reference-profile-2', 'reference-profile-3', 'reference-profile-4'].forEach((id) => {
            setSelectValue(id, 'iso-53d');
          });
          // Internal gears must be shaped; default shaper cutter teeth = mating gear's tooth count
          if (geometry.z2 < 0 && geometry.z1) {
            setSelectValue('tool-type-2', 'shaper');
            setInputMetric('cutter-teeth-2', Math.abs(geometry.z1));
          }
          if (geometry.z3 < 0 && geometry.z2) {
            setSelectValue('tool-type-3', 'shaper');
            setInputMetric('cutter-teeth-3', Math.abs(geometry.z2));
          }
          if (geometry.module && geometry.z1 && geometry.z2) {
            const mn = Math.max(0.2, Number(geometry.module) || 3);
            const betaRad = ((Math.abs(geometry.helixAngle) || 0) * Math.PI) / 180;
            const cosB = Math.max(0.2, Math.cos(betaRad));
            const aStd = (mn * (Math.abs(geometry.z1) + Math.abs(geometry.z2))) / (2 * cosB);
            const awEff = (Number.isFinite(geometry.workingCenterDistance) && geometry.workingCenterDistance > 0)
              ? geometry.workingCenterDistance
              : aStd;
            if (!Number.isFinite(geometry.workingCenterDistance) || geometry.workingCenterDistance <= 0) {
              setInputMetric('aw1', Number(aStd.toFixed(3)));
            }
            if (geometry.isPlanetary) setInputMetric('aw2', Number(aStd.toFixed(3)));
            if ($('x1') && !$('x1').value) setInputMetric('x1', Number.isFinite(geometry.x1) ? geometry.x1 : 0);

            // Tab 3 first-open defaults: ISO 286 JS9 center distance tolerance, speed-based ISO 1328 quality grade,
            // diameter-scaled tip tolerance, facewidth tolerance, and module-scaled root allowance.
            const awTol = iso286JS9Mm(awEff);
            setInputMetric('aw-tol-1', awTol);
            if (geometry.isPlanetary) setInputMetric('aw-tol-2', awTol);

            const d1Nom = (Math.abs(geometry.z1) * mn) / cosB;
            const vt = (Math.PI * d1Nom * Math.abs(Number(loads?.speedRPM) || 0)) / 60000;
            const isoClass = vt > 15 ? 5 : vt >= 5 ? 6 : 7;
            const dfAllow = Math.round(Math.max(0.10, 0.04 * mn) * 100) / 100;
            const teethList = geometry.isPlanetary
              ? [geometry.z1, geometry.z2, geometry.z3]
              : [geometry.z1, geometry.z2];

            teethList.forEach((zVal, idx) => {
              if (!Number.isFinite(Number(zVal)) || Number(zVal) === 0) return;
              const gi = idx + 1;
              const dNom = (Math.abs(Number(zVal)) * mn) / cosB;
              const daTol = Math.round((0.05 + 0.001 * dNom) * 1000) / 1000;
              setInputMetric(`quality-grade-${gi}`, isoClass);
              setInputMetric(`tip-alteration-${gi}`, 0);
              setInputMetric(`da-tol-${gi}`, daTol);
              setInputMetric(`b-tol-${gi}`, 0.1);
              setInputMetric(`df-allowance-${gi}`, dfAllow);
            });
          }
        }
      }
      if (loads) {
        if (Number.isFinite(loads.speedRPM)) setInputMetric('speed-1', Math.abs(loads.speedRPM).toFixed(2));
        if (Number.isFinite(loads.torqueNm)) setInputMetric('torque-1', Math.abs(loads.torqueNm).toFixed(2));
        if (Number.isFinite(loads.powerKW)) setInputMetric('power-1', Math.abs(loads.powerKW).toFixed(3));
      }
      if (operating) {
        const useSpecEl = $('use-load-spectrum');
        const useSpec = Boolean(operating.useLoadSpectrum && Array.isArray(operating.loadSpectrum) && operating.loadSpectrum.length > 0);
        if (useSpecEl) {
          useSpecEl.checked = useSpec;
          useSpecEl.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (useSpec && typeof window.setLoadSpectrumBins === 'function') {
          window.setLoadSpectrumBins(operating.loadSpectrum);
        } else if (Number.isFinite(operating.applicationFactor)) {
          setInputMetric('ka-factor', Math.max(1.0, operating.applicationFactor).toFixed(2));
        }
        if (typeof window.syncSpectrumToggleUI === 'function') {
          window.syncSpectrumToggleUI();
        }
      }
    } else if (calcType === 'bevel') {
      if (geometry) {
        if (geometry.toothType) setSelectValue('gear-type', geometry.toothType);
        if (geometry.hand1) setSelectValue('pinion-hand', geometry.hand1 === 'RH' ? 'RH' : 'LH');
        if (geometry.z1) setInputMetric('z1', geometry.z1);
        if (geometry.z2) setInputMetric('z2', geometry.z2);
        if (geometry.shaftAngle) setInputMetric('sigma', geometry.shaftAngle);
        if (geometry.spiralAngle !== undefined) setInputMetric('beta-m2', geometry.spiralAngle);
        if (geometry.de2) setInputMetric('de2', geometry.de2);
        if (geometry.faceWidth) setInputMetric('b2', geometry.faceWidth);
        if (geometry.materialQuality1) setSelectValue('mat1-qual', geometry.materialQuality1);
        if (geometry.materialQuality2) setSelectValue('mat2-qual', geometry.materialQuality2);
        if (geometry.mounting?.bevelMountingType) {
          setSelectValue('mounting-type', geometry.mounting.bevelMountingType);
        }

        // Preload shaft-matched bores, saved blankOpts, & first-open ISO 23509 defaults
        if (!payload?.fields) {
          if (Number.isFinite(geometry.bore1) && geometry.bore1 > 0) setInputMetric('bore1', geometry.bore1);
          if (Number.isFinite(geometry.bore2) && geometry.bore2 > 0) setInputMetric('bore2', geometry.bore2);

          const z1v = Math.max(5, Number(geometry.z1) || 19);
          const z2v = Math.max(5, Number(geometry.z2) || 53);
          const de2v = Math.max(10, Number(geometry.de2) || 200);
          const mEt = de2v / z2v;
          const b2v = Math.max(4, Number(geometry.faceWidth) || 35);
          const sigRad = ((Number(geometry.shaftAngle) || 90) * Math.PI) / 180;
          const d1Est = Math.atan2(Math.sin(sigRad), (z2v / z1v) + Math.cos(sigRad));
          const d2Est = Math.max(0.05, sigRad - d1Est);
          const ReEst = de2v / (2 * Math.max(0.15, Math.sin(d2Est)));
          const Rm2Est = Math.max(10, ReEst - 0.5 * b2v);

          // Backing defaults matching 3D assembly (overridden if mesh.blankOpts has custom values)
          const defBack1 = Math.round(Math.min(12, Math.max(7, 2.1 * mEt)));
          const defBack2 = Math.round(Math.max(14, Math.min(26, 3.4 * mEt)));
          setInputMetric('backing1', defBack1);
          setInputMetric('backing2', defBack2);

          // Standard Gleason cutter radius rc0 (~1.0 * Rm2, >= 1.15 * b2)
          if (window.ISO23509?.CUTTER_PRESETS) {
            const pool = [
              ...(window.ISO23509.CUTTER_PRESETS.faceMillingInch || []),
              ...(window.ISO23509.CUTTER_PRESETS.faceMillingMetric || [])
            ];
            let bestCutter = pool[0];
            let bestScore = Infinity;
            for (const c of pool) {
              let sc = Math.abs(c.rc0 - Rm2Est) / Math.max(10, Rm2Est);
              if (c.rc0 < 1.15 * b2v) sc += 10;
              if (sc < bestScore) { bestScore = sc; bestCutter = c; }
            }
            if (bestCutter) setInputMetric('rc0', bestCutter.rc0);
          }

          // Speed-based ISO 17485 accuracy grade (5 / 6 / 7) & ISO 23509 Annex C.3 recommended backlash
          const dm1Est = (z1v * mEt) * (Rm2Est / Math.max(1, ReEst));
          const vtBevel = (Math.PI * dm1Est * Math.abs(Number(loads?.speedRPM) || 0)) / 60000;
          const isoGrade = vtBevel > 15 ? 5 : vtBevel >= 5 ? 6 : 7;
          setSelectValue('iso-grade-1', String(isoGrade));
          setSelectValue('iso-grade-2', String(isoGrade));
          if (window.ISO23509?.getRecommendedMinBacklashC3) {
            const jenRec = window.ISO23509.getRecommendedMinBacklashC3(mEt, isoGrade);
            if (Number.isFinite(jenRec) && jenRec > 0) setInputMetric('backlash-val', Number(jenRec.toFixed(3)));
          }

          const bo = geometry.blankOpts;
          if (bo) {
            if (Number.isFinite(Number(bo.backing1))) setInputMetric('backing1', Number(bo.backing1));
            if (Number.isFinite(Number(bo.backing2))) setInputMetric('backing2', Number(bo.backing2));
            if ($('cb-enable-2') && bo.cb2 !== undefined) $('cb-enable-2').checked = Boolean(bo.cb2);
            if (Number.isFinite(Number(bo.cbDia2))) setInputMetric('cb-dia-2', Number(bo.cbDia2));
            if (Number.isFinite(Number(bo.flangeThick2))) setInputMetric('flange-thick-2', Number(bo.flangeThick2));
            if ($('num-holes-2') && Number.isFinite(Number(bo.numHoles2))) $('num-holes-2').value = String(bo.numHoles2);
            if (Number.isFinite(Number(bo.bcd2))) setInputMetric('bcd-2', Number(bo.bcd2));
            if (Number.isFinite(Number(bo.holeDia2))) setInputMetric('hole-dia-2', Number(bo.holeDia2));
          }
        }
      }
      if (loads) {
        if (Number.isFinite(loads.speedRPM)) setInputMetric('pinion-rpm', Math.abs(loads.speedRPM).toFixed(2));
        if (Number.isFinite(loads.torqueNm)) setInputMetric('pinion-torque', Math.abs(loads.torqueNm).toFixed(2));
      }
      if (operating) {
        const specChk = $('spectrum-enable');
        const useSpec = Boolean(operating.useLoadSpectrum && Array.isArray(operating.loadSpectrum) && operating.loadSpectrum.length > 0);
        if (specChk) {
          specChk.checked = useSpec;
          specChk.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (useSpec && window.BevelApp?.setSpectrumBins) {
          const lifeH = Math.max(1, Number($('life-hours')?.value) || 10000);
          const nBase = Math.abs(Number(loads?.speedRPM) || 1500);
          const tBase = Math.abs(Number(loads?.torqueNm) || 250);
          const bins = operating.loadSpectrum.map((b) => ({
            hours: Number(((Number(b.frequency) || 0) * lifeH).toFixed(2)),
            n1: Number((nBase * (Number(b.speedFactor) || 1)).toFixed(2)),
            T1: Number((tBase * (Number(b.torqueFactor) || 1)).toFixed(2))
          }));
          window.BevelApp.setSpectrumBins(bins);
        }
      }
    } else if (calcType === 'bearing') {
      if (geometry) {
        const classMap = {
          deep_groove: ['radial_ball', 'deep_groove'],
          angular_contact: ['radial_ball', 'angular_contact'],
          tapered_roller: ['radial_roller', 'tapered'],
          cylindrical_roller: ['radial_roller', 'cylindrical'],
          spherical_roller: ['radial_roller', 'spherical']
        };
        const mapped = classMap[geometry.bearingType];
        if (mapped) {
          setSelectValue('bearing-class', mapped[0]);
          setTimeout(() => {
            setSelectValue('bearing-subtype', mapped[1]);
            if (!payload?.fields && window.BearingApp?.autoSizeInternalGeometry) {
              window.BearingApp.autoSizeInternalGeometry();
            }
          }, 15);
        }
        if (geometry.bore) setInputMetric('bore-d', geometry.bore);
        if (geometry.od) setInputMetric('od-D', geometry.od);
        if (geometry.width) setInputMetric('width-B', geometry.width);
        if (!mapped && !payload?.fields && window.BearingApp?.autoSizeInternalGeometry) {
          setTimeout(() => window.BearingApp.autoSizeInternalGeometry(), 20);
        }
      }
      if (loads) {
        if (Number.isFinite(loads.speedRPM)) setInputMetric('quick-speed', Math.abs(loads.speedRPM).toFixed(1));
        if (Number.isFinite(loads.Fr)) setInputMetric('quick-Fr', Math.abs(loads.Fr).toFixed(1));
        if (Number.isFinite(loads.Fa)) setInputMetric('quick-Fa', Math.abs(loads.Fa).toFixed(1));
      }
    } else if (calcType === 'shaft' && window.ShaftApp?.loadFromGearbox) {
      window.ShaftApp.loadFromGearbox(msg);
    } else if (calcType === 'joint' && window.JointApp?.loadFromGearbox) {
      window.JointApp.loadFromGearbox(msg);
    }

    updateBannerSummary(msg);
    setTimeout(() => {
      triggerCalculate();
      // For newly opened cylindrical gears/planetary stages, populate blank di1..di4,
      // module-scaled tooth thickness reductions (with >=0.03 mm measurable range),
      // and optimal measuring ball diameter (dM) & teeth spanned (k), then recalculate.
      if (calcType === 'cylindrical' && !payload?.fields) {
        setTimeout(() => {
          const mn = Math.max(0.2, Number(geometry?.module) || readInputMetric('module', 3));
          const gearCount = geometry?.isPlanetary ? 3 : 2;
          const readOutLen = (id) => (window.Units && typeof window.Units.readOutputMetric === 'function')
            ? window.Units.readOutputMetric(id, 'length')
            : parseFloat(String($(id)?.textContent || '').replace(/[^0-9.\-]/g, ''));

          let filledPhase1 = false;
          for (let i = 1; i <= 4; i += 1) {
            const inp = $(`di${i}`);
            const rec = $(`di-rec-${i}`);
            if (inp && rec && !inp.value) {
              const m = String(rec.textContent || '').match(/([0-9]+(?:\.[0-9]+)?)/);
              if (m) {
                inp.value = m[1];
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                inp.dispatchEvent(new Event('change', { bubbles: true }));
                filledPhase1 = true;
              }
            }
          }

          // Tooth thickness reductions: scale with module & respect sn-min-backlash, enforcing range >= 0.03 mm
          const snRange = Math.max(0.03, Math.round(0.015 * mn * 100) / 100);
          for (let i = 1; i <= gearCount; i += 1) {
            const upEl = $(`sn-tol-upper-${i}`);
            const loEl = $(`sn-tol-lower-${i}`);
            if (upEl && loEl && !upEl.value && !loEl.value) {
              const snMin = readOutLen(`sn-min-backlash-${i}`);
              const snUpper = Math.ceil(Math.max(Number.isFinite(snMin) ? snMin : 0, 0.025 * mn) * 100) / 100;
              const snLower = Number((snUpper + snRange).toFixed(3));
              setInputMetric(`sn-tol-upper-${i}`, snUpper);
              setInputMetric(`sn-tol-lower-${i}`, snLower);
              filledPhase1 = true;
            }
          }

          if (filledPhase1) triggerCalculate();

          // Phase 2: Iteratively pick valid measuring ball diameter (dM) and teeth spanned (k)
          setTimeout(() => {
            const betaDeg = Math.abs(readInputMetric('helix-angle', 0) || 0);
            const alphaNDeg = readInputMetric('pressure-angle', 20) || 20;
            const cosB = Math.max(0.2, Math.cos((betaDeg * Math.PI) / 180));
            const alphaT = Math.atan(Math.tan((alphaNDeg * Math.PI) / 180) / cosB);
            let filledPhase2 = false;

            for (let i = 1; i <= gearCount; i += 1) {
              const zVal = Math.round(readInputMetric(`z${i}`, 0) || 0);
              if (!zVal) continue;
              const isInternal = zVal < 0;
              const dNom = (Math.abs(zVal) * mn) / cosB;
              const daMax = readOutLen(`da-max-${i}-out`);
              const daMin = readOutLen(`da-min-${i}-out`);
              const stMin = readOutLen(`st-min-${i}-out`);
              const stMax = readOutLen(`st-max-${i}-out`);
              const dbVal = readOutLen(`db${i}-out`);
              const dFfVal = readOutLen(`dff-${i}-out`);
              const xeMin = parseFloat($(`xe-min-${i}-out`)?.textContent);
              const xeMax = parseFloat($(`xe-max-${i}-out`)?.textContent);

              if ($('dm-' + i) && !$('dm-' + i).value && typeof window.calculateDimensionOverBalls === 'function'
                && Number.isFinite(stMin) && Number.isFinite(stMax) && Number.isFinite(daMax) && Number.isFinite(daMin)) {
                let dM = Math.max(0.5, Math.round((1.7 * mn) * 2) / 2);
                let chosenDM = dM;
                for (let iter = 0; iter < 40; iter += 1) {
                  const md1 = window.calculateDimensionOverBalls(zVal, dNom, betaDeg, alphaNDeg, stMin, dM);
                  const md2 = window.calculateDimensionOverBalls(zVal, dNom, betaDeg, alphaNDeg, stMax, dM);
                  if (md1?.success && md2?.success) {
                    const mdMinVal = Math.min(md1.value, md2.value);
                    const mdMaxVal = Math.max(md1.value, md2.value);
                    const clearsTip = isInternal ? (mdMaxVal < daMin) : (mdMinVal > daMax);
                    if (clearsTip) { chosenDM = dM; break; }
                  }
                  dM = Math.round((dM + 0.5) * 100) / 100;
                  chosenDM = dM;
                }
                setInputMetric(`dm-${i}`, chosenDM);
                filledPhase2 = true;
              }

              if (!isInternal && $('k-spanned-' + i) && !$('k-spanned-' + i).value
                && typeof window.calculateSpanMeasurement === 'function'
                && typeof window.calculateSpanMeasurementDiameter === 'function'
                && Number.isFinite(dbVal) && Number.isFinite(dFfVal) && Number.isFinite(daMin)
                && Number.isFinite(xeMin) && Number.isFinite(xeMax)) {
                const bGear = Math.max(0, (readInputMetric(`b${i}`, 36) || 36) - 0.1);
                const kUpper = Math.max(2, Math.floor(0.5 * Math.abs(zVal)));
                let kValidMin = Infinity;
                let kValidMax = -Infinity;
                for (let k = 2; k <= kUpper; k += 1) {
                  const wk1 = window.calculateSpanMeasurement(mn, alphaNDeg, alphaT, zVal, xeMax, k);
                  const wk2 = window.calculateSpanMeasurement(mn, alphaNDeg, alphaT, zVal, xeMin, k);
                  if (wk1?.success && wk2?.success) {
                    const wkMaxVal = Math.max(wk1.value, wk2.value);
                    const Wkm = 0.5 * (wk1.value + wk2.value);
                    const faceOk = typeof window.checkSpanFacewidthFeasibility === 'function'
                      ? window.checkSpanFacewidthFeasibility(wkMaxVal, betaDeg, alphaT, bGear, 0).isPossible
                      : true;
                    if (!faceOk) break;
                    const dMSpan = window.calculateSpanMeasurementDiameter(dbVal, Wkm, betaDeg, alphaT);
                    if (dMSpan?.success) {
                      if (dMSpan.value >= dFfVal && dMSpan.value <= daMin) {
                        if (k < kValidMin) kValidMin = k;
                        if (k > kValidMax) kValidMax = k;
                      } else if (dMSpan.value > daMin) {
                        break;
                      }
                    }
                  }
                }
                if (Number.isFinite(kValidMin) && Number.isFinite(kValidMax) && kValidMin <= kValidMax) {
                  setInputMetric(`k-spanned-${i}`, Math.ceil(0.5 * (kValidMin + kValidMax)));
                  filledPhase2 = true;
                }
              }
            }
            if (filledPhase2) triggerCalculate();
          }, 80);
        }, 100);
      }
      // For newly opened bevel pairs, apply ISO 23509 Annex C tooth proportions & safe max root fillets
      if (calcType === 'bevel' && !payload?.fields) {
        setTimeout(() => {
          const g = window.BevelApp?.getState ? window.BevelApp.getState().geom : null;
          if (g && window.ISO23509?.getDefaultProportionsAnnexC) {
            const def = window.ISO23509.getDefaultProportionsAnnexC({
              gearType: g.inputs.gearType,
              z1: g.inputs.z1,
              z2: g.inputs.z2,
              delta1: g.delta1,
              delta2: g.delta2,
              zeta_m: g.zeta_m
            });
            if ($('cham')) $('cham').value = def.cham.toFixed(5);
            if ($('kd')) $('kd').value = def.kd.toFixed(4);
            if ($('kc')) $('kc').value = def.kc.toFixed(4);
            if ($('kt')) $('kt').value = def.kt.toFixed(5);
            if ($('xhm1')) $('xhm1').value = def.xhm1.toFixed(5);
            if ($('khap')) $('khap').value = def.khap.toFixed(4);
            if ($('khfp')) $('khfp').value = def.khfp.toFixed(4);
            if ($('xsmn')) $('xsmn').value = def.xsmn.toFixed(5);
            triggerCalculate();

            setTimeout(() => {
              const g2 = window.BevelApp?.getState ? window.BevelApp.getState().geom : null;
              if (g2?.rootFillet?.pinion && g2?.rootFillet?.wheel) {
                const safe1 = Math.max(0.05, Number((g2.rootFillet.pinion.maxRadiusRecommended * 0.95).toFixed(3)));
                const safe2 = Math.max(0.05, Number((g2.rootFillet.wheel.maxRadiusRecommended * 0.95).toFixed(3)));
                setInputMetric('rho-a01', safe1);
                setInputMetric('rho-a02', safe2);
                triggerCalculate();
              }
            }, 80);
          }
        }, 100);
      }
      // For headless batch "Run All Ratings" iframes, auto-commit once calculation & first-open defaults finish
      if (autoRate) {
        const isMultiPhaseFirstOpen = (calcType === 'cylindrical' || calcType === 'bevel') && !payload?.fields;
        const settleDelay = isMultiPhaseFirstOpen ? 280 : 90;
        setTimeout(() => {
          triggerCalculate();
          setTimeout(commitToGearbox, 70);
        }, settleDelay);
      }
    }, 60);
  }

  function extractRatingsAndGeometry() {
    const fields = serializePersistFields();
    let geometryOut = {};
    let ratings = { status: 'Synced', updatedAt: Date.now() };

    if (calcType === 'cylindrical') {
      const betaSigned = readInputMetric('helix-angle', 0);
      geometryOut = {
        module: readInputMetric('module', NaN),
        pressureAngle: readInputMetric('pressure-angle', 20),
        helixAngle: Math.abs(betaSigned),
        hand1: betaSigned < 0 ? 'LH' : betaSigned > 0 ? 'RH' : 'NONE',
        z1: Math.round(readInputMetric('z1', NaN)),
        z2: Math.round(readInputMetric('z2', NaN)),
        z3: Math.round(readInputMetric('z3', NaN)),
        numPlanets: Math.round(readInputMetric('num-planets', NaN)),
        b1: readInputMetric('b1', NaN),
        b2: readInputMetric('b2', NaN),
        b3: readInputMetric('b3', NaN),
        x1: readInputMetric('x1', NaN),
        x2: readInputMetric('x2', NaN),
        materialQuality1: $('mat-qual-1')?.value || undefined,
        materialQuality2: $('mat-qual-2')?.value || undefined,
        workingCenterDistance: readInputMetric('aw1', NaN)
      };

      // Extract exact governing minimum S_H and S_F directly from structured ISO 6336 results
      // (covers both gear pairs and multi-mesh planetary stages without fragile DOM regex scraping)
      const isoList = Array.isArray(window.isoRatingResults) ? window.isoRatingResults : [];
      if (isoList.length > 0) {
        const allSH = [];
        const allSF = [];
        for (const r of isoList) {
          if (Number.isFinite(r.SH1)) allSH.push(r.SH1);
          if (Number.isFinite(r.SH2)) allSH.push(r.SH2);
          if (Number.isFinite(r.SF1)) allSF.push(r.SF1);
          if (Number.isFinite(r.SF2)) allSF.push(r.SF2);
        }
        if (allSH.length > 0) ratings.SH = Math.min(...allSH);
        if (allSF.length > 0) ratings.SF = Math.min(...allSF);
        if (Number.isFinite(isoList[0].SH1)) ratings.SH1 = isoList[0].SH1;
        if (Number.isFinite(isoList[0].SH2)) ratings.SH2 = isoList[0].SH2;
        if (Number.isFinite(isoList[0].SF1)) ratings.SF1 = isoList[0].SF1;
        if (Number.isFinite(isoList[0].SF2)) ratings.SF2 = isoList[0].SF2;
      }
    } else if (calcType === 'bevel') {
      const z1 = Math.round(readInputMetric('z1', NaN));
      const z2 = Math.round(readInputMetric('z2', NaN));
      const de2 = readInputMetric('de2', NaN);
      const st = window.BevelApp?.getState ? window.BevelApp.getState() : null;
      const pinHandRaw = $('pinion-hand')?.value || 'LH';
      geometryOut = {
        z1,
        z2,
        module: Number.isFinite(de2) && z2 > 0 ? de2 / z2 : NaN,
        spiralAngle: readInputMetric('beta-m2', 0),
        faceWidth: readInputMetric('b2', NaN),
        shaftAngle: readInputMetric('sigma', 90),
        toothType: $('gear-type')?.value || 'spiral',
        hand1: (pinHandRaw === 'RH' || pinHandRaw === 'R') ? 'RH' : 'LH',
        blankOpts: st?.blankOpts ? { ...st.blankOpts } : null
      };

      if (st) {
        const sh1 = st.iso10300_2?.SH1 ?? st.pitting?.SH1;
        const sh2 = st.iso10300_2?.SH2 ?? st.pitting?.SH2;
        const sf1 = st.iso10300_3?.SF1 ?? st.bending?.SF1;
        const sf2 = st.iso10300_3?.SF2 ?? st.bending?.SF2;
        if (Number.isFinite(sh1) || Number.isFinite(sh2)) {
          ratings.SH = Math.min(sh1 ?? Infinity, sh2 ?? Infinity);
        }
        if (Number.isFinite(sf1) || Number.isFinite(sf2)) {
          ratings.SF = Math.min(sf1 ?? Infinity, sf2 ?? Infinity);
        }
      }
    } else if (calcType === 'bearing') {
      const sub = $('bearing-subtype')?.value || 'deep_groove';
      const revMap = {
        deep_groove: 'deep_groove',
        angular_contact: 'angular_contact',
        tapered: 'tapered_roller',
        cylindrical: 'cylindrical_roller',
        spherical: 'spherical_roller'
      };
      geometryOut = {
        bearingType: revMap[sub] || 'deep_groove',
        bore: readInputMetric('bore-d', NaN),
        od: readInputMetric('od-D', NaN),
        width: readInputMetric('width-B', NaN)
      };

      const st = window.BearingApp?.getState ? window.BearingApp.getState() : null;
      if (st) {
        if (st.iso281?.C) ratings.C_N = st.iso281.C;
        if (st.iso76?.C0) ratings.C0_N = st.iso76.C0;
        if (st.iso281?.fatigue?.Cu) ratings.Cu_N = st.iso281.fatigue.Cu;
        if (st.iso16281?.cP) ratings.cP = st.iso16281.cP;
        if (st.iso16281?.cL) ratings.cL = st.iso16281.cL;
        if (st.quickCheck) {
          if (Number.isFinite(st.quickCheck.S0)) ratings.S0 = st.quickCheck.S0;
          if (Number.isFinite(st.quickCheck.L10h)) ratings.L10h = st.quickCheck.L10h;
          if (Number.isFinite(st.quickCheck.L10mh)) ratings.L10mh = st.quickCheck.L10mh;
        }
      }
    } else if (calcType === 'shaft' && window.ShaftApp?.getState) {
      const st = window.ShaftApp.getState();
      const res = st.lastResult;
      const extracted = window.ShaftEngine?.extractBaseSegmentsAndIntegralEdges
        ? window.ShaftEngine.extractBaseSegmentsAndIntegralEdges(st.segments, st.integralEdgesById)
        : { baseSegments: res?.syncedSegments || st.segments, integralEdgesById: st.integralEdgesById || {} };
      geometryOut = {
        segments: extracted.baseSegments,
        bores: st.bores,
        centerDrills: st.centerDrills,
        material: res?.material
      };
      if (res) {
        ratings.Sy = res.minSy;
        ratings.SD = res.minSf;
        ratings.massKg = res.massKg;
        ratings.peakStressMPa = res.peakStressMPa;
      }
      return {
        payload: {
          calcType: 'shaft',
          shaftState: {
            materialId: st.materialId,
            baseSegments: extracted.baseSegments,
            segments: st.segments,
            integralEdgesById: extracted.integralEdgesById,
            bores: st.bores,
            centerDrills: st.centerDrills
          },
          savedAt: Date.now()
        },
        geometry: geometryOut,
        ratings
      };
    } else if (calcType === 'joint' && window.JointApp?.getState) {
      const st = window.JointApp.getState();
      const iface1 = st.interfaces[0];
      const iface2 = st.interfaces[1];
      const iface3 = st.interfaces[2];
      const r1 = st.lastResults?.[0];
      const r2 = st.hasSecondInterface ? st.lastResults?.[1] : null;
      const r3 = st.hasThirdInterface ? st.lastResults?.[2] : null;
      const minList = [r1?.minSF, r2?.minSF, r3?.minSF].filter((v) => Number.isFinite(v));
      const govMin = minList.length > 0 ? Math.min(...minList) : Infinity;

      geometryOut = {
        shaftConnection: iface1.mode,
        hasSecondInterface: Boolean(st.hasSecondInterface),
        secondConnection: iface2.mode,
        hasThirdInterface: Boolean(st.hasThirdInterface),
        thirdConnection: iface3?.mode || 'spline',
        engagedWidth1: Number(iface1.mode === 'spline' ? iface1.spline.length : iface1.keyway.length) || 18,
        engagedWidth2: Number(iface2.mode === 'spline' ? iface2.spline.length : iface2.keyway.length) || 18,
        engagedWidth3: iface3 ? (Number(iface3.mode === 'spline' ? iface3.spline.length : iface3.keyway.length) || 18) : 18
      };
      if (r1) {
        ratings.Smin = govMin;
        ratings.Smin1 = r1.minSF;
        ratings.Sbear = r1.sfBearing;
        ratings.Sshear = r1.sfShear;
        ratings.mode = iface1.mode;
      }
      if (r2) {
        ratings.Smin2 = r2.minSF;
        ratings.mode2 = iface2.mode;
      }
      if (r3) {
        ratings.Smin3 = r3.minSF;
        ratings.mode3 = iface3.mode;
      }
      return {
        payload: {
          calcType: 'joint',
          jointState: {
            hasSecondInterface: Boolean(st.hasSecondInterface),
            hasThirdInterface: Boolean(st.hasThirdInterface),
            interfaces: st.interfaces
          },
          savedAt: Date.now()
        },
        geometry: geometryOut,
        ratings
      };
    }

    return {
      payload: { calcType, fields, savedAt: Date.now() },
      geometry: geometryOut,
      ratings
    };
  }

  function commitToGearbox() {
    if (!channel) return;
    const data = extractRatingsAndGeometry();
    channel.postMessage({
      type: 'child:commit',
      targetId,
      targetKind,
      calcType,
      ...data
    });
    const statusEl = $('gbx-bridge-status');
    if (statusEl) {
      statusEl.textContent = 'Synced to Gearbox ✓';
      setTimeout(() => { statusEl.textContent = 'Connected'; }, 2200);
    }
  }

  function updateBannerSummary(msg) {
    const titleEl = $('gbx-bridge-title');
    const loadsEl = $('gbx-bridge-loads');
    if (titleEl && msg.label) titleEl.textContent = msg.label;
    if (loadsEl && msg.loads) {
      const parts = [];
      if (Number.isFinite(msg.loads.speedRPM)) parts.push(`${Math.abs(msg.loads.speedRPM).toFixed(0)} rpm`);
      if (Number.isFinite(msg.loads.powerKW)) parts.push(`${msg.loads.powerKW.toFixed(1)} kW`);
      if (Number.isFinite(msg.loads.torqueNm)) parts.push(`${Math.abs(msg.loads.torqueNm).toFixed(1)} N·m`);
      if (Number.isFinite(msg.loads.Fr)) parts.push(`Fr=${msg.loads.Fr.toFixed(0)} N`);
      if (Number.isFinite(msg.loads.Fa)) parts.push(`Fa=${msg.loads.Fa.toFixed(0)} N`);
      if (msg.operating) {
        if (msg.operating.useLoadSpectrum && msg.operating.loadSpectrum?.length > 0) {
          parts.push(`Spectrum (${msg.operating.loadSpectrum.length} bins)`);
        } else if (Number.isFinite(msg.operating.applicationFactor)) {
          parts.push(`K_A=${msg.operating.applicationFactor.toFixed(2)}`);
        }
      }
      loadsEl.textContent = parts.join(' · ');
    }
  }

  function injectBanner() {
    if ($('gbx-bridge-banner')) return;
    const BANNER_H = 38;
    const banner = document.createElement('div');
    banner.id = 'gbx-bridge-banner';
    banner.style.cssText = [
      'position:fixed', 'top:0', 'left:0', 'right:0', `height:${BANNER_H}px`,
      'z-index:99999', 'width:100%',
      'background:#1b1f26', 'color:#f8fafc', 'border-bottom:3px solid #ff800d',
      'padding:0 14px', 'display:flex', 'align-items:center', 'justify-content:space-between',
      'gap:12px', 'font-family:Roboto,Segoe UI,sans-serif', 'font-size:12px', 'box-sizing:border-box'
    ].join(';');

    // Push body content below fixed banner without interfering with flex-row body layouts
    document.body.style.boxSizing = 'border-box';
    const existingPadTop = parseFloat(window.getComputedStyle(document.body).paddingTop) || 0;
    document.body.style.paddingTop = `${existingPadTop + BANNER_H}px`;

    banner.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        <span style="background:#ff800d;color:#141517;font-weight:800;padding:2px 6px;border-radius:3px;font-size:10.5px;">GBX SYNC</span>
        <strong id="gbx-bridge-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Gearbox Element</strong>
        <span id="gbx-bridge-loads" style="color:#cbd5e1;font-family:monospace;font-size:11.5px;"></span>
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-shrink:0;">
        <span id="gbx-bridge-status" style="color:#4ade80;font-size:11px;font-weight:600;">Connected</span>
        <label style="display:flex;align-items:center;gap:4px;cursor:pointer;font-size:11.5px;color:#e2e8f0;">
          <input id="gbx-bridge-live" type="checkbox" style="accent-color:#ff800d;" />
          Live Sync
        </label>
        <button id="gbx-bridge-apply" type="button" style="background:#ff800d;color:#141517;border:none;border-radius:4px;padding:4px 11px;font-weight:700;cursor:pointer;font-size:12px;">
          Apply to Gearbox
        </button>
      </div>
    `;

    document.body.prepend(banner);

    $('gbx-bridge-apply').addEventListener('click', () => {
      triggerCalculate();
      setTimeout(commitToGearbox, 80);
    });

    $('gbx-bridge-live').addEventListener('change', (e) => {
      liveSyncEnabled = e.target.checked;
    });

    // Hook Calculate All button for optional Live Sync
    const calcBtn = $('calc-all-btn');
    if (calcBtn) {
      calcBtn.addEventListener('click', () => {
        if (liveSyncEnabled && !suppressNextAutoSync) {
          setTimeout(commitToGearbox, 90);
        }
      });
    }
  }

  function init() {
    injectBanner();
    if (!channel) return;

    channel.addEventListener('message', (e) => {
      const msg = e.data;
      if (!msg || msg.targetId !== targetId) return;
      if (msg.type === 'gbx:init' || msg.type === 'gbx:update-loads') {
        applyIncomingData(msg);
      }
    });

    // Announce readiness to main Gearbox Studio window
    channel.postMessage({
      type: 'child:ready',
      targetId,
      targetKind,
      calcType
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 60));
  } else {
    setTimeout(init, 60);
  }
})();
