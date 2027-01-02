/**
 * main.js — Application Controller for Rolling Bearing Design & Rating Calculator.
 */
(function (root) {
    'use strict';

    const $ = id => document.getElementById(id);
    const numVal = (id, fb = 0) => {
        const el = $(id);
        if (!el) return fb;
        if (el.dataset.unitType && root.Units) {
            const mv = root.Units.readInputMetric(el, fb);
            return Number.isFinite(mv) ? mv : fb;
        }
        const v = parseFloat(el.value);
        return Number.isFinite(v) ? v : fb;
    };

    const SUBTYPES_BY_CLASS = {
        radial_ball: [
            { value: 'deep_groove', label: 'Deep Groove (Radial Contact)' },
            { value: 'angular_contact', label: 'Angular Contact Ball' },
            { value: 'self_aligning', label: 'Self-Aligning Ball' },
            { value: 'filling_slot', label: 'Filling-Slot Ball' },
            { value: 'insert', label: 'Insert Ball Bearing' },
            { value: 'magneto', label: 'Separable (Magneto) Ball' }
        ],
        thrust_ball: [
            { value: 'thrust_ball', label: 'Thrust Ball / Angular Contact Thrust' }
        ],
        radial_roller: [
            { value: 'cylindrical', label: 'Cylindrical Roller (CRB)' },
            { value: 'tapered', label: 'Tapered Roller (TRB)' },
            { value: 'spherical', label: 'Spherical Roller (SRB)' },
            { value: 'needle_machined', label: 'Needle Roller (Machined Rings)' },
            { value: 'needle_drawn', label: 'Needle Roller (Drawn Cup)' }
        ],
        thrust_roller: [
            { value: 'cylindrical', label: 'Cylindrical Thrust Roller' },
            { value: 'needle', label: 'Needle Thrust Roller' },
            { value: 'tapered', label: 'Tapered Thrust Roller' },
            { value: 'spherical', label: 'Spherical Thrust Roller' }
        ]
    };

    const ARRANGEMENTS_BY_CLASS = {
        radial_ball: [
            { value: 'single', label: 'Single-Row' },
            { value: 'double', label: 'Double-Row' },
            { value: 'db_df', label: 'Matched Pair (DB / DF)' },
            { value: 'tandem', label: 'Tandem Stack (N Bearings)' }
        ],
        thrust_ball: [
            { value: 'single_direction', label: 'Single-Direction' },
            { value: 'double_direction', label: 'Double-Direction' },
            { value: 'tandem', label: 'Tandem Stack (N Bearings)' }
        ],
        radial_roller: [
            { value: 'single', label: 'Single-Row' },
            { value: 'double', label: 'Double-Row' },
            { value: 'db_df', label: 'Matched Pair (DB / DF)' },
            { value: 'tandem', label: 'Tandem Stack (N Bearings)' }
        ],
        thrust_roller: [
            { value: 'single_direction', label: 'Single-Direction' },
            { value: 'double_direction', label: 'Double-Direction' },
            { value: 'tandem', label: 'Tandem Stack (N Bearings)' }
        ]
    };

    const appState = {
        projectName: '',
        params: null,
        hertz: null,
        iso76: null,
        iso281: null,
        iso1281: null,
        iso16281: null,
        quickCheck: null,
        warnings: [],
        graphics3DDirty: true
    };

    function populateSelect(sel, options, preferred) {
        const prev = preferred || sel.value;
        sel.innerHTML = '';
        options.forEach(o => {
            const opt = document.createElement('option');
            opt.value = o.value;
            opt.textContent = o.label;
            sel.appendChild(opt);
        });
        if (options.some(o => o.value === prev)) sel.value = prev;
        else if (options.length) sel.value = options[0].value;
    }

    function syncFormVisibility(preserveValues = true) {
        const cls = $('bearing-class').value;
        populateSelect($('bearing-subtype'), SUBTYPES_BY_CLASS[cls] || [], preserveValues ? $('bearing-subtype').value : null);
        populateSelect($('bearing-arrangement'), ARRANGEMENTS_BY_CLASS[cls] || [], preserveValues ? $('bearing-arrangement').value : null);

        const sub = $('bearing-subtype').value;
        const arr = $('bearing-arrangement').value;
        const isBall = cls === 'radial_ball' || cls === 'thrust_ball';
        const isThrust = cls === 'thrust_ball' || cls === 'thrust_roller';

        $('group-Dw').classList.toggle('hidden', !isBall);
        $('group-Dwe').classList.toggle('hidden', isBall);
        $('group-Lwe').classList.toggle('hidden', isBall);
        $('contact-ball-section').classList.toggle('hidden', !isBall);
        $('contact-roller-section').classList.toggle('hidden', isBall);
        $('group-tandem-n').classList.toggle('hidden', arr !== 'tandem');

        const rowsEl = $('rows-i');
        if (arr === 'double' || arr === 'db_df') {
            rowsEl.value = '2';
            rowsEl.disabled = true;
        } else if (arr === 'single' || arr === 'single_direction' || arr === 'double_direction' || arr === 'tandem') {
            rowsEl.value = '1';
            rowsEl.disabled = true;
        } else {
            rowsEl.disabled = false;
        }

        // Contact angle constraints by subtype
        const alphaEl = $('alpha-deg');
        if (cls === 'radial_ball' && (sub === 'deep_groove' || sub === 'filling_slot' || sub === 'insert' || sub === 'magneto')) {
            alphaEl.value = '0';
            alphaEl.disabled = true;
        } else if (cls === 'radial_roller' && (sub === 'cylindrical' || sub === 'needle_machined' || sub === 'needle_drawn')) {
            alphaEl.value = '0';
            alphaEl.disabled = true;
        } else if (cls === 'thrust_roller' && (sub === 'cylindrical' || sub === 'needle')) {
            alphaEl.value = '90';
            alphaEl.disabled = true;
        } else {
            alphaEl.disabled = false;
            const curA = parseFloat(alphaEl.value);
            if (isThrust && (!Number.isFinite(curA) || curA <= 45)) alphaEl.value = '90';
            if (!isThrust && Number.isFinite(curA) && curA > 45) alphaEl.value = '25';
        }

        // Custom drop visibility for roller profiles
        const prof = $('roller-profile').value;
        $('group-custom-drop').classList.toggle('hidden', prof !== 'custom_log');

        // Component-as-race checkboxes (applicable to radial bearings)
        const compWrap = $('group-comp-races');
        if (compWrap) compWrap.classList.toggle('hidden', isThrust);
        const compInner = !isThrust && $('comp-inner-race')?.checked;
        const compOuter = !isThrust && $('comp-outer-race')?.checked;
        $('bore-d').disabled = Boolean(compInner);
        $('od-D').disabled = Boolean(compOuter);
        $('est-dpw-btn').disabled = Boolean(compInner || compOuter);
    }

    function readParams() {
        const bearingClass = $('bearing-class').value;
        const subtype = $('bearing-subtype').value;
        const arrangement = $('bearing-arrangement').value;
        const isBall = bearingClass === 'radial_ball' || bearingClass === 'thrust_ball';

        const d = numVal('bore-d', 40);
        const D = numVal('od-D', 80);
        const B = numVal('width-B', 18);
        const Dw = numVal('Dw', 11.906);
        const Dwe = numVal('Dwe', 11);
        const Lwe = numVal('Lwe', 11.5);
        const Dpw = numVal('Dpw', 60);
        const Z = Math.max(3, Math.round(numVal('Z', 9)));
        const i = Math.max(1, Math.round(numVal('rows-i', 1)));
        const tandemN = Math.max(2, Math.round(numVal('tandem-n', 2)));
        const alphaDeg = numVal('alpha-deg', 0);
        const E = numVal('mat-E', 207000);
        const nu = numVal('mat-nu', 0.3);
        const bmRaw = parseFloat($('bm-override').value);
        const bmOverride = Number.isFinite(bmRaw) && bmRaw > 0 ? bmRaw : null;

        const fi = Math.max(0.501, numVal('fi-ratio', 0.52));
        const feRaw = numVal('fe-ratio', 0.53);
        const fe = (bearingClass === 'radial_ball' && subtype === 'magneto') ? Infinity : Math.max(0.501, feRaw);
        const ri = isBall ? fi * Dw : null;
        const re = isBall ? (Number.isFinite(fe) ? fe * Dw : Infinity) : null;
        const clearanceMm = numVal('clearance-mm', 0) * 1e-3; // µm -> mm

        const rollerProfile = $('roller-profile').value;
        const ns = Math.max(30, Math.round(numVal('lamina-ns', 31)));
        const customDropUm = numVal('custom-drop-um', 10);

        const isThrust = bearingClass === 'thrust_ball' || bearingClass === 'thrust_roller';
        const compInnerRace = !isThrust && Boolean($('comp-inner-race')?.checked);
        const compOuterRace = !isThrust && Boolean($('comp-outer-race')?.checked);
        const fullComplement = Boolean($('full-complement')?.checked);

        return {
            bearingClass, subtype, arrangement,
            d, D, B, Dw, Dwe, Lwe, Dpw, Z, i, tandemN, alphaDeg,
            E, nu, bmOverride,
            fi, fe, ri, re, clearanceMm,
            rollerProfile, ns, customDropUm,
            compInnerRace, compOuterRace, fullComplement
        };
    }

    function applyReferenceGeometry() {
        const p = readParams();
        const ref = root.ISOTS16281.getReferenceGeometry(p);
        if (p.bearingClass === 'radial_ball' || p.bearingClass === 'thrust_ball') {
            if (Number.isFinite(ref.fi)) $('fi-ratio').value = ref.fi.toFixed(4);
            if (Number.isFinite(ref.fe)) $('fe-ratio').value = ref.fe.toFixed(4);
        } else if (ref.profileType) {
            $('roller-profile').value = ref.profileType;
        }
        calculateAll();
    }

    function loadPreset(key) {
        const pr = root.BearingPresets && root.BearingPresets[key];
        if (!pr) return;
        const U = root.Units;

        $('project-name').value = pr.name;
        $('bearing-class').value = pr.bearingClass;
        syncFormVisibility(false);
        $('bearing-subtype').value = pr.subtype;
        $('bearing-arrangement').value = pr.arrangement;
        syncFormVisibility(true);

        U.writeInputMetric($('bore-d'), pr.d);
        U.writeInputMetric($('od-D'), pr.D);
        U.writeInputMetric($('width-B'), pr.B);
        U.writeInputMetric($('Dw'), pr.Dw);
        U.writeInputMetric($('Dwe'), pr.Dwe);
        U.writeInputMetric($('Lwe'), pr.Lwe);
        U.writeInputMetric($('Dpw'), pr.Dpw);
        $('Z').value = pr.Z;
        $('rows-i').value = pr.i;
        $('tandem-n').value = pr.tandemN || 2;
        $('alpha-deg').value = pr.alphaDeg;
        $('fi-ratio').value = pr.fi;
        $('fe-ratio').value = pr.fe;
        U.writeInputMetric($('clearance-mm'), (pr.clearanceMm || 0) * 1000);
        U.writeInputMetric($('mat-E'), pr.E);
        $('mat-nu').value = pr.nu;
        $('bm-override').value = pr.bmOverride || '';
        $('roller-profile').value = pr.rollerProfile || 'log_crb';
        $('lamina-ns').value = pr.ns || 31;
        U.writeInputMetric($('custom-drop-um'), pr.customDropUm || 10);
        if ($('comp-inner-race')) $('comp-inner-race').checked = Boolean(pr.compInnerRace);
        if ($('comp-outer-race')) $('comp-outer-race').checked = Boolean(pr.compOuterRace);
        if ($('full-complement')) $('full-complement').checked = Boolean(pr.fullComplement);

        U.writeInputMetric($('quick-Fr'), pr.quickFr || 0);
        U.writeInputMetric($('quick-Fa'), pr.quickFa || 0);
        $('quick-speed').value = pr.quickSpeed || 1500;

        syncFormVisibility(true);
        calculateAll();
    }

    function resultItemHTML(label, value, accent = false) {
        return `<div class="result-item"><span class="result-label">${label}</span><span class="result-value${accent ? ' accent' : ''}">${value}</span></div>`;
    }

    function calculateAll() {
        const U = root.Units;
        const p = readParams();
        const isBall = p.bearingClass === 'radial_ball' || p.bearingClass === 'thrust_ball';
        const isThrust = p.bearingClass === 'thrust_ball' || p.bearingClass === 'thrust_roller';
        const warnings = [];

        // Derived macrogeometry: element clearance, raceway diameters, ring wall thicknesses
        const elemD = isBall ? p.Dw : p.Dwe;
        const chordPitch = p.Dpw * Math.sin(Math.PI / p.Z);
        const elemClearance = chordPitch - elemD; // exact chordal gap between adjacent elements at pitch plane
        const totalElemClearance = p.Z * elemClearance; // sum of all Z chordal gaps
        const Fw = p.Dpw - elemD; // Inner race OD / max inscribed diameter (under rollers/balls)
        const Ew = p.Dpw + elemD; // Outer race ID / min circumscribed diameter (over rollers/balls)
        const innerWall = !isThrust && !p.compInnerRace ? (Fw - p.d) / 2 : null;
        const outerWall = !isThrust && !p.compOuterRace ? (p.D - Ew) / 2 : null;
        const washerThick = isThrust ? (p.B - elemD) / 2 : null;
        const fillRatio = (p.Z * elemD) / (Math.PI * p.Dpw);

        const macro = {
            elemD, chordPitch, elemClearance, totalElemClearance,
            Fw, Ew, innerWall, outerWall, washerThick, fillRatio
        };

        // Sanity checks on macrogeometry
        if (!p.compInnerRace && !p.compOuterRace && p.D <= p.d) {
            warnings.push('Outside diameter D must be greater than bore diameter d.');
        }
        if (elemClearance <= 0) {
            warnings.push(`Rolling element interference: clearance between adjacent elements is ${U.fmtWithUnit(elemClearance, 'length')} (Z·D exceeds pitch polygon).`);
        } else if (!p.fullComplement) {
            const minBridge = Math.max(0.8, 0.12 * elemD);
            if (elemClearance < minBridge || fillRatio > 0.85) {
                warnings.push(`Tight cage pocket clearance (${U.fmtWithUnit(elemClearance, 'length')}, fill ${(fillRatio * 100).toFixed(0)}%): reduce Z or element diameter, or select Full-Complement (uncaged).`);
            }
        } else {
            if (p.bearingClass === 'radial_ball' && p.subtype === 'deep_groove') {
                warnings.push('Standard Conrad deep-groove ball bearings require a cage (select Filling-Slot Ball or Roller for full-complement).');
            }
            if (totalElemClearance > elemD * 1.05) {
                warnings.push(`Full-complement total circumferential gap (${U.fmtWithUnit(totalElemClearance, 'length')}) exceeds one element diameter (${U.fmtWithUnit(elemD, 'length')}) — increase Z to prevent roller skew/bunching.`);
            }
        }
        if (!isThrust) {
            if (!p.compInnerRace) {
                if (innerWall <= 0) {
                    warnings.push(`Inner ring wall thickness is non-positive (${U.fmtWithUnit(innerWall, 'length')}): inner raceway OD (${U.fmtWithUnit(Fw, 'length')}) ≤ bore d (${U.fmtWithUnit(p.d, 'length')}).`);
                } else if (innerWall < Math.max(1.0, 0.08 * (p.D - p.d) / 2)) {
                    warnings.push(`Thin inner ring wall thickness (${U.fmtWithUnit(innerWall, 'length')}): verify hoop stress and interference fit distortion.`);
                }
            } else {
                warnings.push(`Component as inner race: ISO 76 / ISO 281 ratings require the mating shaft raceway (max inscribed dia Fw = ${U.fmtWithUnit(Fw, 'length')}) to be equivalent in hardness (~58–64 HRC), finish, and geometry to a bearing ring.`);
            }
            if (!p.compOuterRace) {
                if (outerWall <= 0) {
                    warnings.push(`Outer ring wall thickness is non-positive (${U.fmtWithUnit(outerWall, 'length')}): outer raceway ID (${U.fmtWithUnit(Ew, 'length')}) ≥ OD D (${U.fmtWithUnit(p.D, 'length')}).`);
                } else if (outerWall < Math.max(1.0, 0.08 * (p.D - p.d) / 2)) {
                    warnings.push(`Thin outer ring wall thickness (${U.fmtWithUnit(outerWall, 'length')}): verify housing support and ring stiffness.`);
                }
            } else {
                warnings.push(`Component as outer race: ISO 76 / ISO 281 ratings require the mating housing raceway (min circumscribed dia Ew = ${U.fmtWithUnit(Ew, 'length')}) to be equivalent in hardness (~58–64 HRC), finish, and geometry to a bearing ring.`);
            }
        } else if (washerThick <= 0) {
            warnings.push(`Thrust washer thickness is non-positive (${U.fmtWithUnit(washerThick, 'length')}): height B ≤ rolling element diameter.`);
        }

        // Groove conformity limit warnings (ISO 76 / ISO 281)
        if (isBall) {
            if (p.bearingClass === 'radial_ball' && p.subtype !== 'self_aligning' && p.subtype !== 'magneto') {
                if (p.fi > 0.5201) warnings.push(`Inner groove ratio fi = ${p.fi.toFixed(4)} > 0.52: ISO 76 A1:2017 analytical f0 & ISO/TR 1281-1 closed-form fc should be used instead of ISO 281 Table 2.`);
                if (p.fe > 0.5301) warnings.push(`Outer groove ratio fe = ${p.fe.toFixed(4)} > 0.53: ISO 76 A1:2017 analytical f0 & ISO/TR 1281-1 closed-form fc should be used.`);
            } else if (p.bearingClass === 'thrust_ball') {
                if (p.fi > 0.5401 || p.fe > 0.5401) warnings.push(`Thrust ball groove ratio exceeds 0.54: use analytical f0 & ISO/TR 1281-1 closed-form fc.`);
            }
        }

        // 1. Hertzian Point Contact (ball bearings)
        const hertz = isBall ? root.Hertz.analyzeBallContacts(p) : null;

        // 2. ISO 76:2006 + A1:2017
        const iso76 = root.ISO76.calculate(p, hertz);
        warnings.push(...iso76.warnings);

        // 3. ISO 281:2007
        const iso281 = root.ISO281.calculate(p, hertz, iso76);
        warnings.push(...iso281.warnings);

        // 4. ISO/TR 1281-1:2021
        const iso1281 = root.ISOTR1281.calculate(p, iso281.bm);

        // 5. ISO/TS 16281:2008 + Cor 1:2009
        const iso16281 = root.ISOTS16281.calculate(p, hertz, iso281.C);

        // 6. Quick Single-Bearing Check
        const qFr = numVal('quick-Fr', 0);
        const qFa = numVal('quick-Fa', 0);
        const qSpeed = numVal('quick-speed', 1500);
        const stEq = root.ISO76.calcStaticEquivalentLoad(p, qFr, qFa);
        const S0 = stEq.P0 > 0 ? iso76.C0 / stEq.P0 : Infinity;
        const ql = root.ISO281.calcQuickLife(p, iso281.C, iso76.C0, iso76.f0_used, iso76.C0_single, qFr, qFa, qSpeed);
        const quickCheck = { Fr: qFr, Fa: qFa, speed: qSpeed, P0: stEq.P0, S0, ...ql };

        appState.projectName = $('project-name').value || 'Bearing Rating Project';
        appState.params = p;
        appState.macro = macro;
        appState.hertz = hertz;
        appState.iso76 = iso76;
        appState.iso281 = iso281;
        appState.iso1281 = iso1281;
        appState.iso16281 = iso16281;
        appState.quickCheck = quickCheck;
        appState.warnings = warnings;
        appState.graphics3DDirty = true;

        renderAll();
    }

    function renderAll() {
        const U = root.Units;
        const { params: p, hertz, iso76, iso281, iso1281, iso16281, quickCheck: ql, warnings } = appState;
        const isBall = iso16281.isBall;

        // Header pills
        const clsLabel = $('bearing-class').selectedOptions[0]?.textContent.split('(')[0].trim() || p.bearingClass;
        const subLabel = $('bearing-subtype').selectedOptions[0]?.textContent || p.subtype;
        $('header-summary-pill').textContent = `${clsLabel} • ${subLabel}`;
        const wp = $('header-warning-pill');
        if (warnings.length === 0) {
            wp.className = 'status-pill ok';
            wp.textContent = '✓ All Checks OK';
        } else {
            wp.className = 'status-pill warn';
            wp.textContent = `⚠ ${warnings.length} Check${warnings.length > 1 ? 's' : ''}`;
        }

        // Tab 1 derived summary & macrogeometry clearances / raceway diameters
        const m = appState.macro;
        const isThrust = p.bearingClass === 'thrust_ball' || p.bearingClass === 'thrust_roller';
        const elemLabel = isBall ? 'Ball' : 'Roller';
        $('geom-derived-summary').textContent = `γ = ${iso281.gamma.toFixed(4)} • Pitch fill = ${(m.fillRatio * 100).toFixed(1)}%${!isBall ? ` • Lwe/Dwe = ${(p.Lwe / p.Dwe).toFixed(2)}` : ''}`;

        const macroItems = [
            resultItemHTML(`Clearance Between ${elemLabel}s (c<sub>elem</sub>)`, U.fmtWithUnit(m.elemClearance, 'length'), m.elemClearance <= 0),
            resultItemHTML(`Sum of All ${elemLabel} Clearances (Z·c)`, U.fmtWithUnit(m.totalElemClearance, 'length'))
        ];
        if (!isThrust) {
            macroItems.push(
                p.compInnerRace
                    ? resultItemHTML('Max Inscribed Dia (Shaft Raceway F<sub>w</sub>)', U.fmtWithUnit(m.Fw, 'length'), true)
                    : resultItemHTML('Inner Race OD (F<sub>w</sub>) / Wall t<sub>i</sub>', `${U.fmtWithUnit(m.Fw, 'length')} / ${U.fmtWithUnit(m.innerWall, 'length')}`)
            );
            macroItems.push(
                p.compOuterRace
                    ? resultItemHTML('Min Circumscribed Dia (Bore Raceway E<sub>w</sub>)', U.fmtWithUnit(m.Ew, 'length'), true)
                    : resultItemHTML('Outer Race ID (E<sub>w</sub>) / Wall t<sub>e</sub>', `${U.fmtWithUnit(m.Ew, 'length')} / ${U.fmtWithUnit(m.outerWall, 'length')}`)
            );
        } else {
            macroItems.push(resultItemHTML('Inner / Outer Pitch Bounds (F<sub>w</sub> / E<sub>w</sub>)', `${U.fmtWithUnit(m.Fw, 'length')} / ${U.fmtWithUnit(m.Ew, 'length')}`));
            macroItems.push(resultItemHTML('Est. Washer Thickness (B − D<sub>w</sub>)/2', U.fmtWithUnit(m.washerThick, 'length')));
        }
        $('tab1-macro-results').innerHTML = macroItems.join('');

        $('tab1-quick-summary').innerHTML = [
            resultItemHTML(`Basic Dynamic (${iso281.symbol})`, U.fmtWithUnit(iso281.C, 'forceKN'), true),
            resultItemHTML(`Basic Static (${iso76.symbol})`, U.fmtWithUnit(iso76.C0, 'forceKN'), true),
            resultItemHTML('Fatigue Limit (C<sub>u</sub>)', U.fmtWithUnit(iso281.fatigue.Cu, 'forceKN')),
            resultItemHTML('Factor b<sub>m</sub>', `${iso281.bm.toFixed(2)}${p.bmOverride ? ' (custom)' : ' (ISO)'}`)
        ].join('');

        // Tab 2: Internal Geometry & Contact
        $('ref-geom-note').textContent = iso16281.refGeom.note || '';
        if (isBall && hertz) {
            $('ball-stiffness-results').innerHTML = [
                resultItemHTML('Point-Contact Stiffness c<sub>P</sub>', U.fmtWithUnit(iso16281.cP, 'stiffnessPoint'), true),
                resultItemHTML('Groove Center Dist. A', iso16281.A != null ? U.fmtWithUnit(iso16281.A, 'length') : '∞'),
                resultItemHTML('Initial Contact Angle α<sub>0</sub>', `${iso16281.alpha0Deg.toFixed(2)}°`),
                resultItemHTML('Inner Curvature Radius R<sub>i</sub>', iso16281.Ri != null ? U.fmtWithUnit(iso16281.Ri, 'length') : '—')
            ].join('');

            const iC = hertz.inner, eC = hertz.outer;
            $('hertz-table-body').innerHTML = `
                <tr><td>Groove Radius r</td><td>${U.fmtWithUnit(iC.ri, 'length')} (f<sub>i</sub> = ${iC.fi.toFixed(4)})</td><td>${Number.isFinite(eC.re) ? `${U.fmtWithUnit(eC.re, 'length')} (f<sub>e</sub> = ${eC.fe.toFixed(4)})` : '∞ (Cylindrical)'}</td></tr>
                <tr><td>Curvature Sum Σρ</td><td>${U.fmtWithUnit(iC.sumRho, 'curvature', 4, true)}</td><td>${U.fmtWithUnit(eC.sumRho, 'curvature', 4, true)}</td></tr>
                <tr><td>Rel. Curvature Diff. F(ρ)</td><td>${iC.fRho.toFixed(5)}</td><td>${eC.fRho.toFixed(5)}</td></tr>
                <tr><td>Ellipse Axis Ratio κ = a/b</td><td>${iC.kappa.toFixed(4)}</td><td>${eC.kappa.toFixed(4)}</td></tr>
                <tr><td>Complete Elliptic Integral K(κ)</td><td>${iC.K.toFixed(5)}</td><td>${eC.K.toFixed(5)}</td></tr>
                <tr><td>Complete Elliptic Integral E(κ)</td><td>${iC.E_ell.toFixed(5)}</td><td>${eC.E_ell.toFixed(5)}</td></tr>
            `;
        } else {
            $('roller-stiffness-results').innerHTML = [
                resultItemHTML('Line-Contact Stiffness c<sub>L</sub>', U.fmtWithUnit(iso16281.cL, 'stiffnessLine'), true),
                resultItemHTML(`Lamina Stiffness c<sub>s</sub> (n<sub>s</sub>=${iso16281.ns})`, U.fmtWithUnit(iso16281.cs, 'stiffnessLine')),
                resultItemHTML('Max Profile Drop P<sub>max</sub>', U.fmtWithUnit(iso16281.maxProfileDropUm, 'micro')),
                resultItemHTML('Roller Aspect Ratio L<sub>we</sub>/D<sub>we</sub>', (p.Lwe / p.Dwe).toFixed(3))
            ].join('');
            if (root.BearingGraphics2D) {
                root.BearingGraphics2D.drawRollerProfile($('roller-profile-canvas'), iso16281.slices, p.Lwe);
            }
        }

        // Tab 3: Load Ratings
        $('ratings-kpi-strip').innerHTML = `
            <div class="kpi-card">
                <span class="kpi-label">Basic Dynamic (${iso281.symbol})</span>
                <span class="kpi-value">${U.fmtWithUnit(iso281.C, 'forceKN')}</span>
                <span class="kpi-sub">${U.fmtWithUnit(iso281.C, 'force')} &bull; ISO 281:2007</span>
            </div>
            <div class="kpi-card">
                <span class="kpi-label">Basic Static (${iso76.symbol})</span>
                <span class="kpi-value">${U.fmtWithUnit(iso76.C0, 'forceKN')}</span>
                <span class="kpi-sub">${U.fmtWithUnit(iso76.C0, 'force')} &bull; ISO 76+A1:2017</span>
            </div>
            <div class="kpi-card">
                <span class="kpi-label">Fatigue Load Limit (C<sub>u</sub>)</span>
                <span class="kpi-value">${U.fmtWithUnit(iso281.fatigue.Cu, 'forceKN')}</span>
                <span class="kpi-sub">Method: ${iso281.fatigue.methodUsed === 'advanced' ? 'Hertzian (Annex B)' : 'Simplified C0/8.2'}</span>
            </div>
            <div class="kpi-card">
                <span class="kpi-label">Dynamic / Static (C / C<sub>0</sub>)</span>
                <span class="kpi-value">${iso76.C0 > 0 ? (iso281.C / iso76.C0).toFixed(2) : '—'}</span>
                <span class="kpi-sub">C<sub>0</sub>/C<sub>u</sub> = ${iso281.fatigue.Cu > 0 ? (iso76.C0 / iso281.fatigue.Cu).toFixed(1) : '—'}</span>
            </div>
        `;

        $('iso76-formula-sub').textContent = iso76.formulaRef;
        $('iso76-results').innerHTML = [
            resultItemHTML(`Basic Static Rating (${iso76.symbol})`, U.fmtWithUnit(iso76.C0, 'forceKN'), true),
            ...(isBall ? [
                resultItemHTML('Analytical f<sub>0</sub> (A1:2017)', iso76.f0_analytical != null ? iso76.f0_analytical.toFixed(3) : '—'),
                resultItemHTML('Table 1 Guide f<sub>0</sub>', iso76.f0_table != null ? iso76.f0_table.toFixed(2) : '—'),
                resultItemHTML('Governing Raceway', iso76.f0_detail ? `${iso76.f0_detail.governing} (f0i=${iso76.f0_detail.f0i.toFixed(2)}, f0e=${iso76.f0_detail.f0e.toFixed(2)})` : '—'),
                resultItemHTML(`${iso76.symbol} (from Table 1 f<sub>0</sub>)`, U.fmtWithUnit(iso76.C0_table, 'forceKN'))
            ] : [
                resultItemHTML('Geometry Parameter γ', iso76.gamma.toFixed(4)),
                resultItemHTML('Single-Bearing C<sub>0</sub>', U.fmtWithUnit(iso76.C0_single, 'forceKN'))
            ]),
            ...(iso76.annexA ? [
                resultItemHTML('Annex A (α≈45° Radial Conf.)', U.fmtWithUnit(iso76.annexA.C0ar_radialConf ?? iso76.annexA.C0aa_radialConf, 'forceKN')),
                resultItemHTML('Annex A (α≈45° Thrust Conf.)', U.fmtWithUnit(iso76.annexA.C0ar_thrustConf ?? iso76.annexA.C0aa_thrustConf, 'forceKN'))
            ] : [])
        ].join('');

        $('iso281-formula-sub').textContent = iso281.dwBranch;
        $('iso281-results').innerHTML = [
            resultItemHTML(`ISO 281 Table ${iso281.symbol}`, U.fmtWithUnit(iso281.C, 'forceKN'), true),
            resultItemHTML('ISO 281 Table f<sub>c</sub>', `${iso281.fc_table.toFixed(2)} (${iso281.fc_tableRef})`),
            resultItemHTML('ISO/TR 1281-1 f<sub>c</sub> (Actual Conf.)', `${iso1281.fc_closedFormActual.toFixed(2)}`),
            resultItemHTML(`ISO/TR 1281-1 ${iso281.symbol} (Actual Conf.)`, `${U.fmtWithUnit(iso1281.C_closedFormActual, 'forceKN')} (${iso1281.conformityDeltaPct >= 0 ? '+' : ''}${iso1281.conformityDeltaPct.toFixed(2)}%)`),
            resultItemHTML('Material/Mfg Factor b<sub>m</sub>', iso281.bm.toFixed(2)),
            resultItemHTML('Single-Bearing Rating', U.fmtWithUnit(iso281.C_single, 'forceKN'))
        ].join('');

        const fat = iso281.fatigue;
        $('cu-results').innerHTML = [
            resultItemHTML('Fatigue Load Limit C<sub>u</sub>', U.fmtWithUnit(fat.Cu, 'forceKN'), true),
            resultItemHTML('Simplified Estimate (Annex B.3.3)', U.fmtWithUnit(fat.Cu_simplified, 'forceKN')),
            resultItemHTML('Size Factor (D<sub>pw</sub> &gt; 100 mm)', `${fat.sizeFactor.toFixed(4)}${fat.sizeReductionApplied ? ' (reduced)' : ' (1.000)'}`),
            ...(fat.Qu != null ? [
                resultItemHTML('Inner Contact Q<sub>ui</sub> (1500 MPa)', U.fmtWithUnit(fat.Qui, 'force')),
                resultItemHTML('Outer Contact Q<sub>ue</sub> (1500 MPa)', U.fmtWithUnit(fat.Que, 'force')),
                resultItemHTML('Governing Q<sub>u</sub>', U.fmtWithUnit(fat.Qu, 'force'))
            ] : [])
        ].join('');

        $('iso16281-formula-sub').textContent = iso16281.formula;
        $('iso16281-results').innerHTML = [
            resultItemHTML('Inner Element Rating Q<sub>ci</sub>', U.fmtWithUnit(iso16281.Qci, 'forceKN'), true),
            resultItemHTML('Outer Element Rating Q<sub>ce</sub>', U.fmtWithUnit(iso16281.Qce, 'forceKN'), true),
            ...(isBall
                ? [resultItemHTML('Point-Contact Stiffness c<sub>P</sub>', U.fmtWithUnit(iso16281.cP, 'stiffnessPoint'))]
                : [
                    resultItemHTML(`Inner Lamina q<sub>ci</sub> (n<sub>s</sub>=${iso16281.ns})`, U.fmtWithUnit(iso16281.qci, 'force')),
                    resultItemHTML(`Outer Lamina q<sub>ce</sub> (n<sub>s</sub>=${iso16281.ns})`, U.fmtWithUnit(iso16281.qce, 'force'))
                ]
            )
        ].join('');

        // Warnings list
        const wList = $('design-warnings-list');
        if (warnings.length === 0) {
            wList.innerHTML = `<li class="warning-item ok">✓ All ISO 76, ISO 281, ISO/TR 1281, and geometric fitment checks passed with no warnings.</li>`;
        } else {
            wList.innerHTML = warnings.map(w => `<li class="warning-item">⚠ ${w}</li>`).join('');
        }

        // Tab 4: Load Factors & Quick Check
        const df = iso281.dynFactors;
        const gS0 = iso76.s0Guidelines;
        $('factors-summary-results').innerHTML = [
            resultItemHTML('Static Factor X<sub>0</sub>', iso76.X0.toFixed(3)),
            resultItemHTML('Static Factor Y<sub>0</sub>', iso76.Y0.toFixed(3)),
            resultItemHTML('Min S<sub>0</sub> (Quiet / Normal / Shock)', `${gS0.quiet} / ${gS0.normal} / ${gS0.shock}`),
            resultItemHTML('Dynamic Limiting Ratio e', Number.isFinite(df.e) ? df.e.toFixed(3) : '∞ (Axial only)'),
            resultItemHTML('Dynamic (F<sub>a</sub>/F<sub>r</sub> ≤ e)', df.le.unsuitable ? 'Unsuitable' : `X = ${df.le.X.toFixed(3)}, Y = ${df.le.Y.toFixed(3)}`),
            resultItemHTML('Dynamic (F<sub>a</sub>/F<sub>r</sub> &gt; e)', `X = ${df.gt.X.toFixed(3)}, Y = ${df.gt.Y.toFixed(3)}`)
        ].join('');

        const hasRelCurve = Boolean(df.loadDependent && df.curve);
        $('rel-load-table-wrap').classList.toggle('hidden', !hasRelCurve);
        $('rel-load-chart-wrap').classList.toggle('hidden', !hasRelCurve);
        if (hasRelCurve) {
            $('rel-load-sym').textContent = df.relLoadFormula;
            $('rel-load-table-body').innerHTML = df.curve.map(r => `
                <tr>
                    <td>${r.relLoad}</td>
                    <td>${r.e.toFixed(2)}</td>
                    <td>${r.X_le.toFixed(2)}</td>
                    <td>${r.Y_le.toFixed(2)}</td>
                    <td>${r.X_gt.toFixed(2)}</td>
                    <td>${r.Y_gt.toFixed(2)}</td>
                </tr>
            `).join('');
            if (root.BearingGraphics2D) {
                root.BearingGraphics2D.drawFactorsChart($('factors-chart-canvas'), df.curve);
            }
        }

        // Quick Check results
        $('quick-check-results').innerHTML = [
            resultItemHTML('Static Equiv. Load P<sub>0</sub>', U.fmtWithUnit(ql.P0, 'force')),
            resultItemHTML('Static Safety Factor S<sub>0</sub>', Number.isFinite(ql.S0) ? ql.S0.toFixed(2) : '∞', true),
            resultItemHTML('Dynamic Equiv. Load P', `${U.fmtWithUnit(ql.P, 'force')} (X=${ql.X.toFixed(2)}, Y=${ql.Y.toFixed(2)})`),
            resultItemHTML('Load Regime', ql.regime),
            resultItemHTML(`Basic Rating Life L<sub>10</sub> (p=${ql.pExp === 3 ? '3' : '10/3'})`, Number.isFinite(ql.L10) ? `${ql.L10.toFixed(2)} Mrev` : '∞', true),
            resultItemHTML(`Basic Life Hours L<sub>10h</sub>`, ql.L10h != null ? `${ql.L10h.toFixed(0)} h` : '—', true)
        ].join('');
        const qw = $('quick-check-warning');
        if (ql.warning) {
            qw.textContent = `⚠ ${ql.warning}`;
            qw.classList.remove('hidden');
        } else {
            qw.classList.add('hidden');
        }

        // Tab 5: Graphics (if visible or ready)
        if (root.BearingGraphics2D) {
            root.BearingGraphics2D.drawCrossSection($('bearing-2d-canvas'), p);
        }
        if ($('tab-graphics').classList.contains('active') && root.BearingGraphics3D) {
            root.BearingGraphics3D.render($('bearing-3d-container'), p, {
                cutaway: $('toggle-3d-cutaway').checked,
                spin: $('toggle-3d-spin').checked
            });
            appState.graphics3DDirty = false;
        }
    }

    function autoSizeInternalGeometry() {
        const U = root.Units;
        const cls = $('bearing-class').value;
        const sub = $('bearing-subtype').value;
        const isBall = cls === 'radial_ball' || cls === 'thrust_ball';
        const isThrust = cls === 'thrust_ball' || cls === 'thrust_roller';
        const fullComp = Boolean($('full-complement')?.checked);
        const rows = Math.max(1, Math.round(numVal('rows-i', 1)));

        const d = Math.max(4, numVal('bore-d', 40));
        const D = Math.max(d + 8, numVal('od-D', 80));
        const B = Math.max(4, numVal('width-B', 18));
        const H = (D - d) / 2;
        const Dpw = Number((0.5 * (d + D)).toFixed(2));

        let elemD;
        if (isBall) {
            elemD = isThrust ? Math.min(0.62 * B, 0.56 * H) : Math.min(0.72 * B, 0.58 * H);
        } else if (sub === 'spherical') {
            elemD = Math.min(0.42 * B, 0.46 * H);
        } else if (sub === 'needle_machined' || sub === 'needle_drawn' || sub === 'needle') {
            elemD = Math.max(2.0, Math.min(5.0, 0.40 * H));
        } else {
            // Cylindrical or Tapered roller
            elemD = Math.min(0.76 * B, 0.52 * H);
        }
        elemD = Math.max(1.5, Math.round(elemD * 10) / 10);

        let Lwe = 0.65 * B;
        if (sub === 'tapered') Lwe = 0.70 * B;
        else if (sub === 'spherical' || rows >= 2) Lwe = 0.38 * B;
        else if (sub === 'needle_drawn' || sub === 'needle_machined') Lwe = 0.78 * B;
        else if (isThrust) Lwe = Math.max(2.0, 0.62 * H);
        Lwe = Math.max(Math.min(B * 0.85, Math.max(2.0, elemD * 0.75)), Math.round(Lwe * 10) / 10);

        // Contact angle default by subtype
        let alpha = 0;
        if (isThrust) alpha = 90;
        else if (cls === 'radial_ball' && sub === 'angular_contact') alpha = 40;
        else if (cls === 'radial_roller' && sub === 'tapered') alpha = 14;
        else if (cls === 'radial_roller' && sub === 'spherical') alpha = 11;

        // Rolling element count Z (respecting exact chordal polygon & caged vs full-complement clearance)
        const ratio = Math.min(0.92, elemD / Math.max(elemD * 1.1, Dpw));
        const zMax = Math.max(3, Math.floor(Math.PI / Math.asin(ratio)));
        let Z;
        if (fullComp) {
            const effSpan = Math.min(0.96, (elemD * 1.04) / Math.max(elemD * 1.08, Dpw));
            Z = Math.max(3, Math.min(zMax - 1, Math.floor(Math.PI / Math.asin(effSpan))));
        } else if (cls === 'radial_ball' && sub === 'deep_groove') {
            // Conrad assembly limit (~60% fill)
            Z = Math.max(5, Math.min(zMax - 2, Math.floor((0.60 * Math.PI * Dpw) / elemD)));
        } else {
            // Caged ACBB / CRB / TRB / SRB / Needle (~74% fill with real cage bridge)
            const bridge = Math.max(1.2, 0.24 * elemD);
            const effSpan = Math.min(0.95, (elemD + bridge) / Math.max(elemD + bridge + 0.5, Dpw));
            Z = Math.max(5, Math.min(zMax - 2, Math.floor(Math.PI / Math.asin(effSpan))));
        }

        U.writeInputMetric($('Dpw'), Dpw);
        if (isBall) U.writeInputMetric($('Dw'), elemD);
        else {
            U.writeInputMetric($('Dwe'), elemD);
            U.writeInputMetric($('Lwe'), Lwe);
        }
        $('Z').value = String(Z);
        if (!$('alpha-deg').disabled) $('alpha-deg').value = String(alpha);
        calculateAll();
    }

    function initEvents() {
        // Tab switching
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
                btn.classList.add('active');
                const target = $(btn.dataset.tab);
                if (target) target.classList.add('active');

                if (btn.dataset.tab === 'tab-graphics') {
                    if (root.BearingGraphics2D && appState.params) {
                        root.BearingGraphics2D.drawCrossSection($('bearing-2d-canvas'), appState.params);
                    }
                    if (root.BearingGraphics3D && appState.params) {
                        root.BearingGraphics3D.render($('bearing-3d-container'), appState.params, {
                            cutaway: $('toggle-3d-cutaway').checked,
                            spin: $('toggle-3d-spin').checked
                        });
                        appState.graphics3DDirty = false;
                    }
                } else if (btn.dataset.tab === 'tab-contact' && appState.iso16281 && !appState.iso16281.isBall) {
                    if (root.BearingGraphics2D) {
                        root.BearingGraphics2D.drawRollerProfile($('roller-profile-canvas'), appState.iso16281.slices, appState.params.Lwe);
                    }
                } else if (btn.dataset.tab === 'tab-factors' && appState.iso281?.dynFactors?.loadDependent) {
                    if (root.BearingGraphics2D) {
                        root.BearingGraphics2D.drawFactorsChart($('factors-chart-canvas'), appState.iso281.dynFactors.curve);
                    }
                }
            });
        });

        // Header warning pill jumps to Tab 3
        $('header-warning-pill').addEventListener('click', () => {
            document.querySelector('.tab-btn[data-tab="tab-ratings"]')?.click();
        });

        // Dynamic selects & race-less toggles
        $('bearing-class').addEventListener('change', () => { syncFormVisibility(false); applyReferenceGeometry(); });
        $('bearing-subtype').addEventListener('change', () => { syncFormVisibility(true); applyReferenceGeometry(); });
        $('bearing-arrangement').addEventListener('change', () => { syncFormVisibility(true); calculateAll(); });
        $('roller-profile').addEventListener('change', () => { syncFormVisibility(true); calculateAll(); });
        $('comp-inner-race').addEventListener('change', () => { syncFormVisibility(true); calculateAll(); });
        $('comp-outer-race').addEventListener('change', () => { syncFormVisibility(true); calculateAll(); });

        // Auto-recalculate on any persisted input change
        document.querySelectorAll('[data-persist]').forEach(el => {
            if (el.id === 'bearing-class' || el.id === 'bearing-subtype' || el.id === 'bearing-arrangement' ||
                el.id === 'roller-profile' || el.id === 'comp-inner-race' || el.id === 'comp-outer-race') return;
            el.addEventListener('input', calculateAll);
            el.addEventListener('change', calculateAll);
        });

        $('auto-size-geom-btn')?.addEventListener('click', autoSizeInternalGeometry);
        $('est-dpw-btn').addEventListener('click', () => {
            const d = numVal('bore-d', 40), D = numVal('od-D', 80);
            root.Units.writeInputMetric($('Dpw'), 0.5 * (d + D));
            calculateAll();
        });
        $('apply-ref-geom-btn').addEventListener('click', applyReferenceGeometry);

        // Presets
        $('preset-select').addEventListener('change', e => {
            if (e.target.value) loadPreset(e.target.value);
        });

        // Unit toggle
        document.querySelectorAll('.unit-toggle-btn').forEach(btn => {
            btn.addEventListener('click', () => root.Units.setSystem(btn.dataset.unit));
        });
        root.Units.onChange(() => calculateAll());

        // Toolbar buttons
        $('calc-all-btn').addEventListener('click', calculateAll);
        $('export-custom-json-btn').addEventListener('click', () => {
            root.BearingIO.exportCustomBearingsFile();
        });
        const handleExportSTEP = () => {
            if (!appState.params) calculateAll();
            if (root.BearingSTEP && appState.params) {
                root.BearingSTEP.exportBearingSTEP(appState.params, appState.projectName || 'Rolling_Bearing');
            }
        };
        $('export-step-3d-btn')?.addEventListener('click', handleExportSTEP);
        $('report-btn').addEventListener('click', () => root.BearingReport.openReport(appState));

        // custom-bearings.json Drop zone
        const dz = $('custom-json-drop-zone');
        const fi = $('custom-json-file-input');
        dz.addEventListener('click', () => fi.click());
        dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('dragover'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
        dz.addEventListener('drop', e => {
            e.preventDefault();
            dz.classList.remove('dragover');
            const file = e.dataTransfer.files[0];
            if (file) readCustomJSONFile(file);
        });
        fi.addEventListener('change', e => {
            if (e.target.files[0]) readCustomJSONFile(e.target.files[0]);
            fi.value = '';
        });

        // 3D controls
        $('toggle-3d-cutaway').addEventListener('change', () => {
            if (root.BearingGraphics3D && appState.params) {
                root.BearingGraphics3D.render($('bearing-3d-container'), appState.params, {
                    cutaway: $('toggle-3d-cutaway').checked,
                    spin: $('toggle-3d-spin').checked
                });
            }
        });
        $('toggle-3d-spin').addEventListener('change', () => {
            if (root.BearingGraphics3D) root.BearingGraphics3D.setSpin($('toggle-3d-spin').checked);
        });
        $('reset-3d-cam-btn').addEventListener('click', () => {
            if (root.BearingGraphics3D) root.BearingGraphics3D.resetCamera();
        });

        // About modal
        $('open-about-btn').addEventListener('click', () => $('about-modal').classList.remove('hidden'));
        $('close-about-btn').addEventListener('click', () => $('about-modal').classList.add('hidden'));
        $('about-modal').addEventListener('click', e => {
            if (e.target === $('about-modal')) $('about-modal').classList.add('hidden');
        });

        window.addEventListener('resize', () => {
            if ($('tab-graphics').classList.contains('active') && appState.params) {
                if (root.BearingGraphics2D) root.BearingGraphics2D.drawCrossSection($('bearing-2d-canvas'), appState.params);
                if (root.BearingGraphics3D) root.BearingGraphics3D.resize();
            }
        });
    }

    function readCustomJSONFile(file) {
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const res = await root.BearingIO.importCustomBearingsJSON(reader.result);
                const s = res.stats;
                const summary = `Custom Catalog loaded (${res.total} total): ${s.added} added` +
                    (s.overwritten ? `, ${s.overwritten} updated` : '') +
                    (s.skippedIdentical ? `, ${s.skippedIdentical} identical skipped` : '') +
                    (s.skippedConflict ? `, ${s.skippedConflict} conflicts skipped` : '') + '.';
                if (res.incoming.length === 1) {
                    root.BearingIO.applyCustomBearingToForm(res.incoming[0]);
                } else if (root.StandardBearings?.openModal) {
                    root.StandardBearings.openModal('custom');
                }
                const pill = $('header-warning-pill');
                if (pill) {
                    pill.textContent = `✓ ${summary}`;
                    setTimeout(() => calculateAll(), 3500);
                }
            } catch (err) {
                alert(`Failed to import custom-bearings.json:\n${err.message}`);
            }
        };
        reader.readAsText(file);
    }

    document.addEventListener('DOMContentLoaded', () => {
        root.Units.updateAllLabels();
        initEvents();
        $('preset-select').value = 'dgbb_6208';
        loadPreset('dgbb_6208');
    });

    root.BearingApp = {
        getState: () => appState,
        calculateAll,
        loadPreset,
        autoSizeInternalGeometry
    };
})(typeof window !== 'undefined' ? window : globalThis);
