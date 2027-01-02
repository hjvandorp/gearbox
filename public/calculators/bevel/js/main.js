/**
 * main.js — Application Controller for Bevel & Hypoid Gear Design Calculator.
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

    const appState = {
        geom: null,
        tol: null,
        design: null,
        rating: null,
        efficiency: null,
        forces: null,
        warnings: [],
        blankOpts: {},
        projectName: '',
        spectrumBins: [
            { hours: 2000, n1: 1500, T1: 300 },
            { hours: 5000, n1: 1500, T1: 200 },
            { hours: 3000, n1: 1200, T1: 120 }
        ],
        graphics3DDirty: true,
        animRunning: false
    };

    /* =========================================================================
     * Dynamic Form Visibility & Presets
     * ========================================================================= */
    function syncMethodFields() {
        const method = parseInt($('calc-method').value, 10);
        const gearType = $('gear-type').value;
        const aEl = $('hypoid-a');
        if (method === 0) {
            root.Units.writeInputMetric(aEl, 0);
            aEl.disabled = true;
            if (gearType === 'hypoid') $('gear-type').value = 'spiral';
        } else {
            aEl.disabled = false;
            $('gear-type').value = 'hypoid';
        }

        // Method 2 uses dm2; Methods 0, 1, 3 use de2
        $('group-de2').classList.toggle('hidden', method === 2);
        $('group-dm2').classList.toggle('hidden', method !== 2);

        // Method 1 uses beta_m1; Methods 0, 2, 3 use beta_m2
        $('group-beta-m1').classList.toggle('hidden', method !== 1);
        $('group-beta-m2').classList.toggle('hidden', method === 1);

        // Method 2 & 3 are face hobbing
        if (method >= 2) $('cut-process').value = 'face_hobbing';

        const isStraightOrZerol = gearType === 'straight' || gearType === 'zerol';
        if (isStraightOrZerol && method === 0) {
            $('beta-m2').value = '0';
        }
        syncTaperFields();
    }

    function syncDataTypeFields(convertValues = false) {
        const dt = $('data-type').value;
        if (convertValues) {
            if (dt === 'I') {
                const c = root.ISO23509.convertTypeIItoI({
                    kd: numVal('kd', 2.0), kc: numVal('kc', 0.125),
                    cham: numVal('cham', 0.5), kt: numVal('kt', 0)
                });
                $('xhm1').value = c.xhm1.toFixed(5);
                $('khap').value = c.khap.toFixed(4);
                $('khfp').value = c.khfp.toFixed(4);
                $('xsmn').value = c.xsmn.toFixed(5);
            } else {
                const c = root.ISO23509.convertTypeItoII({
                    xhm1: numVal('xhm1', 0), khap: numVal('khap', 1.0),
                    khfp: numVal('khfp', 1.25), xsmn: numVal('xsmn', 0)
                });
                $('cham').value = c.cham.toFixed(5);
                $('kd').value = c.kd.toFixed(4);
                $('kc').value = c.kc.toFixed(4);
                $('kt').value = c.kt.toFixed(5);
            }
        }
        $('type-i-inputs').classList.toggle('hidden', dt !== 'I');
        $('type-ii-inputs').classList.toggle('hidden', dt !== 'II');
    }

    function syncTaperFields() {
        const isCustom = $('taper-type').value === 'custom';
        $('theta-a2').disabled = !isCustom;
        $('theta-f2').disabled = !isCustom;
    }

    function syncScuffingFields() {
        const isDip = $('scuff-lube-type') ? $('scuff-lube-type').value === 'dip' : true;
        if ($('scuff-ed')) $('scuff-ed').disabled = !isDip;
        const isDirect = $('scuff-fzg-test') ? $('scuff-fzg-test').value === 'direct' : false;
        if ($('group-scuff-fzg-stage')) $('group-scuff-fzg-stage').classList.toggle('hidden', isDirect);
        if ($('group-scuff-theta-direct')) $('group-scuff-theta-direct').classList.toggle('hidden', !isDirect);
    }

    function populateDropdowns() {
        // Cutter presets
        const cSel = $('cutter-preset');
        const addGroup = (label, items, proc) => {
            const og = document.createElement('optgroup');
            og.label = label;
            items.forEach(item => {
                const opt = document.createElement('option');
                opt.value = JSON.stringify({ rc0: item.rc0, z0: item.z0, proc });
                opt.textContent = item.label;
                og.appendChild(opt);
            });
            cSel.appendChild(og);
        };
        const CP = root.ISO23509.CUTTER_PRESETS;
        addGroup('Face Milling (Inch)', CP.faceMillingInch, 'face_milling');
        addGroup('Face Milling (Metric)', CP.faceMillingMetric, 'face_milling');
        addGroup('Face Hobbing (Two-Part)', CP.faceHobbingTwoPart, 'face_hobbing');
        addGroup('Face Hobbing (Two-Blade)', CP.faceHobbingTwoBlade, 'face_hobbing');
        addGroup('Face Hobbing (Three-Blade)', CP.faceHobbingThreeBlade, 'face_hobbing');

        // Materials
        const mats = Object.values(root.MaterialsDB.MATERIALS);
        ['mat1-id', 'mat2-id'].forEach(selId => {
            const sel = $(selId);
            sel.innerHTML = '';
            mats.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = m.name;
                sel.appendChild(opt);
            });
            sel.value = 'Eh';
        });
    }

    function applyPreset(presetKey) {
        const p = root.ISO23509.PRESETS[presetKey];
        if (!p) return;
        const U = root.Units;
        $('project-name').value = p.name;
        $('gear-type').value = p.gearType;
        $('calc-method').value = String(p.method);
        $('cut-process').value = p.process;
        $('pinion-hand').value = p.hand1;
        $('z1').value = p.z1;
        $('z2').value = p.z2;
        $('sigma').value = p.Sigma;
        U.writeInputMetric('hypoid-a', p.a);
        U.writeInputMetric('de2', p.de2);
        U.writeInputMetric('dm2', p.dm2 || p.de2 * 0.85);
        U.writeInputMetric('b2', p.b2);
        $('beta-m1').value = p.beta_m1;
        $('beta-m2').value = p.beta_m2;
        U.writeInputMetric('rc0', p.rc0);
        $('z0').value = p.z0;
        $('alpha-dD').value = p.alpha_dD;
        $('alpha-dC').value = p.alpha_dC;
        $('falim').value = String(p.falim);
        $('data-type').value = p.dataType;
        if (p.dataType === 'II') {
            $('cham').value = p.cham;
            $('kd').value = p.kd;
            $('kc').value = p.kc;
            $('kt').value = p.kt;
        } else {
            $('xhm1').value = p.xhm1;
            $('khap').value = p.khap;
            $('khfp').value = p.khfp;
            $('xsmn').value = p.xsmn;
        }
        $('taper-type').value = p.taperType;
        if (p.theta_a2 !== undefined) $('theta-a2').value = p.theta_a2;
        if (p.theta_f2 !== undefined) $('theta-f2').value = p.theta_f2;
        $('backlash-mode').value = p.backlashMode;
        U.writeInputMetric('backlash-val', p.backlashVal);
        $('rho-a01').value = '';
        delete $('rho-a01').dataset.metricVal;
        $('rho-a02').value = '';
        delete $('rho-a02').dataset.metricVal;
        for (const id of ['bore1', 'bore2', 'cb-dia-1', 'cb-dia-2', 'flange-thick-1', 'flange-thick-2', 'bcd-1', 'bcd-2', 'hole-dia-1', 'hole-dia-2']) {
            if ($(id)) { $(id).value = ''; delete $(id).dataset.metricVal; }
        }

        syncMethodFields();
        syncDataTypeFields(false);
        calculateAll();
    }

    /* =========================================================================
     * Load Spectrum Table Management
     * ========================================================================= */
    function renderSpectrumTable() {
        const tbody = $('spectrum-table').querySelector('tbody');
        const U = root.Units;
        tbody.innerHTML = '';
        appState.spectrumBins.forEach((b, idx) => {
            const tr = document.createElement('tr');
            const displayT = U.fromMetric(b.T1, 'torque');
            tr.innerHTML = `
                <td>${idx + 1}</td>
                <td class="num"><input type="number" class="spectrum-input" data-idx="${idx}" data-field="hours" value="${b.hours}" min="0" step="100"></td>
                <td class="num"><input type="number" class="spectrum-input" data-idx="${idx}" data-field="n1" value="${b.n1}" min="1" step="50"></td>
                <td class="num"><input type="number" class="spectrum-input" data-idx="${idx}" data-field="T1" value="${Number(displayT.toFixed(2))}" min="0" step="10"></td>
                <td class="num"><button type="button" class="action-btn small-btn spec-del-btn" data-idx="${idx}">✕</button></td>
            `;
            tbody.appendChild(tr);
        });

        tbody.querySelectorAll('.spectrum-input').forEach(inp => {
            inp.addEventListener('change', () => {
                const idx = parseInt(inp.dataset.idx, 10);
                const field = inp.dataset.field;
                const val = parseFloat(inp.value);
                if (!Number.isFinite(val)) return;
                appState.spectrumBins[idx][field] = field === 'T1' ? U.toMetric(val, 'torque') : val;
            });
        });
        tbody.querySelectorAll('.spec-del-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.idx, 10);
                appState.spectrumBins.splice(idx, 1);
                renderSpectrumTable();
            });
        });
    }

    /* =========================================================================
     * Master Calculation Pipeline
     * ========================================================================= */
    function calculateAll() {
        const U = root.Units;
        const method = parseInt($('calc-method').value, 10);
        const gearType = $('gear-type').value;
        const process = $('cut-process').value;
        const dataType = $('data-type').value;

        // 1. ISO 23509 Geometry
        const geom = root.ISO23509.calculateGeometry({
            method, gearType, process,
            Sigma: numVal('sigma', 90),
            a: method === 0 ? 0 : numVal('hypoid-a', 0),
            z1: numVal('z1', 14),
            z2: numVal('z2', 39),
            de2: numVal('de2', 176.893),
            dm2: numVal('dm2', 146.7),
            b2: numVal('b2', 25.4),
            beta_m1: numVal('beta-m1', 50),
            beta_m2: numVal('beta-m2', 35),
            rc0: numVal('rc0', 114.3),
            z0: numVal('z0', 0),
            hand1: $('pinion-hand').value,
            alpha_dD: numVal('alpha-dD', 20),
            alpha_dC: numVal('alpha-dC', 20),
            falim: parseInt($('falim').value, 10),
            dataType,
            xhm1: numVal('xhm1', 0),
            khap: numVal('khap', 1.0),
            khfp: numVal('khfp', 1.25),
            xsmn: numVal('xsmn', 0),
            cham: numVal('cham', 0.25),
            kd: numVal('kd', 2.0),
            kc: numVal('kc', 0.125),
            kt: numVal('kt', 0.09),
            taperType: $('taper-type').value,
            theta_a2: numVal('theta-a2', 0),
            theta_f2: numVal('theta-f2', 0),
            backlashMode: $('backlash-mode').value,
            backlashVal: numVal('backlash-val', 0.127),
            rho_a01: numVal('rho-a01', NaN),
            rho_a02: numVal('rho-a02', NaN)
        });

        // Update computed theta_a2/theta_f2 display when using preset taper
        if ($('taper-type').value !== 'custom') {
            $('theta-a2').value = geom.theta_a2.toFixed(4);
            $('theta-f2').value = geom.theta_f2.toFixed(4);
        }

        const cb1 = $('cb-enable-1') ? $('cb-enable-1').checked : false;
        const cb2 = $('cb-enable-2') ? $('cb-enable-2').checked : true;
        if ($('cb-dia-1')) $('cb-dia-1').disabled = !cb1;
        if ($('cb-dia-2')) $('cb-dia-2').disabled = !cb2;
        if ($('flange-thick-1')) $('flange-thick-1').disabled = !cb1;
        if ($('flange-thick-2')) $('flange-thick-2').disabled = !cb2;

        const defaultBore1 = Math.max(0, geom.dfi1 - (cb1 ? 8 : 4) * geom.mmn);
        const defaultBore2 = Math.max(0, geom.dfi2 - (cb2 ? 8 : 4) * geom.mmn);
        const bore1Val = numVal('bore1', defaultBore1);
        const bore2Val = numVal('bore2', defaultBore2);
        const backing1Val = numVal('backing1', 15);
        const backing2Val = numVal('backing2', 22);
        // Axial distance from back face to the parallel toe plane (zBack - zRootI) = max flange thickness
        const deg2rad = Math.PI / 180;
        const backingEff1 = Math.max(geom.he1, backing1Val);
        const backingEff2 = Math.max(geom.he2, backing2Val);
        const maxFlange1 = (geom.bi1 + geom.be1) * Math.cos(geom.delta1 * deg2rad) + (geom.hfe1 - geom.hfi1) * Math.sin(geom.delta1 * deg2rad) + backingEff1;
        const maxFlange2 = (geom.bi2 + geom.be2) * Math.cos(geom.delta2 * deg2rad) + (geom.hfe2 - geom.hfi2) * Math.sin(geom.delta2 * deg2rad) + backingEff2;
        if ($('flange-max-1')) $('flange-max-1').textContent = root.Units ? root.Units.format(maxFlange1, 'length', 2, true) : `${maxFlange1.toFixed(2)} mm`;
        if ($('flange-max-2')) $('flange-max-2').textContent = root.Units ? root.Units.format(maxFlange2, 'length', 2, true) : `${maxFlange2.toFixed(2)} mm`;
        // Default counterbore diameter leaves 1*mmn radial rim (2*mmn on diameter) below toe root
        const defaultCBDia1 = Math.max(bore1Val + 2, geom.dfi1 - 2 * geom.mmn);
        const defaultCBDia2 = Math.max(bore2Val + 2, geom.dfi2 - 2 * geom.mmn);
        const cbDia1Val = numVal('cb-dia-1', defaultCBDia1);
        const cbDia2Val = numVal('cb-dia-2', defaultCBDia2);
        const defaultFlange1 = Math.max(2, 0.6 * backing1Val);
        const defaultFlange2 = Math.max(2, 0.6 * backing2Val);
        const outerWeb1 = cb1 ? Math.min(geom.dfi1, cbDia1Val) : geom.dfi1;
        const outerWeb2 = cb2 ? Math.min(geom.dfi2, cbDia2Val) : geom.dfi2;
        const webWidth1 = Math.max(0, 0.5 * (outerWeb1 - bore1Val));
        const webWidth2 = Math.max(0, 0.5 * (outerWeb2 - bore2Val));
        const defaultBCD1 = bore1Val + webWidth1;
        const defaultBCD2 = bore2Val + webWidth2;
        const defaultHoleDia1 = webWidth1 > 2 ? Math.min(webWidth1 * 0.48, 2.2 * geom.mmn) : 0;
        const defaultHoleDia2 = webWidth2 > 2 ? Math.min(webWidth2 * 0.48, 2.2 * geom.mmn) : 0;

        if (root.Units) {
            $('bore1').placeholder = `Auto: ${root.Units.format(defaultBore1, 'length', undefined, false)}`;
            $('bore2').placeholder = `Auto: ${root.Units.format(defaultBore2, 'length', undefined, false)}`;
            if ($('cb-dia-1')) $('cb-dia-1').placeholder = `Auto: ${root.Units.format(defaultCBDia1, 'length', undefined, false)}`;
            if ($('cb-dia-2')) $('cb-dia-2').placeholder = `Auto: ${root.Units.format(defaultCBDia2, 'length', undefined, false)}`;
            if ($('flange-thick-1')) $('flange-thick-1').placeholder = `Auto: ${root.Units.format(defaultFlange1, 'length', undefined, false)}`;
            if ($('flange-thick-2')) $('flange-thick-2').placeholder = `Auto: ${root.Units.format(defaultFlange2, 'length', undefined, false)}`;
            if ($('bcd-1')) $('bcd-1').placeholder = `Auto: ${root.Units.format(defaultBCD1, 'length', undefined, false)}`;
            if ($('bcd-2')) $('bcd-2').placeholder = `Auto: ${root.Units.format(defaultBCD2, 'length', undefined, false)}`;
            if ($('hole-dia-1')) $('hole-dia-1').placeholder = `Auto: ${root.Units.format(defaultHoleDia1, 'length', undefined, false)}`;
            if ($('hole-dia-2')) $('hole-dia-2').placeholder = `Auto: ${root.Units.format(defaultHoleDia2, 'length', undefined, false)}`;
        }
        const blankOpts = {
            bore1: bore1Val,
            bore2: bore2Val,
            backing1: backing1Val,
            backing2: backing2Val,
            cb1,
            cbDia1: cbDia1Val,
            flangeThick1: numVal('flange-thick-1', defaultFlange1),
            numHoles1: Math.max(0, Math.round(numVal('num-holes-1', 0))),
            bcd1: numVal('bcd-1', defaultBCD1),
            holeDia1: numVal('hole-dia-1', defaultHoleDia1),
            cb2,
            cbDia2: cbDia2Val,
            flangeThick2: numVal('flange-thick-2', defaultFlange2),
            numHoles2: Math.max(0, Math.round(numVal('num-holes-2', 6))),
            bcd2: numVal('bcd-2', defaultBCD2),
            holeDia2: numVal('hole-dia-2', defaultHoleDia2)
        };

        // 2. ISO 17485 Tolerances
        const grade1 = parseInt($('iso-grade-1').value, 10);
        const grade2 = parseInt($('iso-grade-2').value, 10);
        const tol = root.ISO17485.calculatePairTolerances(geom, {
            grade1, grade2, application: $('iso17485-app').value
        });

        // 3. Materials & Operating Inputs
        const mat1 = root.MaterialsDB.getMaterialProps($('mat1-id').value, $('mat1-qual').value, numVal('mat1-hard', 700));
        const mat2 = root.MaterialsDB.getMaterialProps($('mat2-id').value, $('mat2-qual').value, numVal('mat2-hard', 700));
        const ZE = root.MaterialsDB.calcElasticityFactorZE(mat1, mat2);
        const n1 = numVal('pinion-rpm', 1500);
        const T1 = numVal('pinion-torque', 250);
        const lifeHours = numVal('life-hours', 10000);
        const NL1 = n1 * 60 * lifeHours;
        const NL2 = NL1 / geom.u;
        const KA = root.ISO10300_1.getApplicationFactorKA($('ka-driving').value, $('ka-driven').value, false, geom.u);
        const loadedFlank = $('loaded-flank').value;
        const mounting = $('mounting-type').value;
        const contactCheck = $('contact-check').value;
        const nu40 = numVal('oil-nu40', 150);
        const Rz = numVal('flank-rz', 3.2);
        const dipFactor = numVal('dip-factor', 0.25);
        const wheelNonGenerated = $('wheel-non-gen').value === 'true';

        // 4. ISO 10300-1/2/3 Rating (Both Method B1 and Method B2)
        const virtB1 = root.ISO10300_1.computeVirtualGearB1(geom, { flank: loadedFlank });
        const virtB2 = root.ISO10300_1.computeVirtualGearB2(geom, { rho_a01: geom.rho_a01, rho_a02: geom.rho_a02 });
        const ZLS = root.ISO10300_2.calcZLS(virtB1, 'industrial');
        const gen = root.ISO10300_1.calculateGeneralFactors(geom, virtB1, {
            n1, T1, KA, mounting, contactCheck,
            isoGrade1: grade1, isoGrade2: grade2,
            fpt1: tol.pinion.fptT, fpt2: tol.wheel.fptT,
            mat1, mat2, ZLS, YLS: ZLS * ZLS
        });
        const genB2 = root.ISO10300_1.calculateGeneralFactors(geom, virtB1, {
            n1, T1, KA, mounting, contactCheck,
            isoGrade1: grade1, isoGrade2: grade2,
            fpt1: tol.pinion.fptT, fpt2: tol.wheel.fptT,
            mat1, mat2, ZLS, YLS: ZLS * ZLS,
            eps_vgamma_override: virtB2.eps_vgamma,
            eps_valpha_override: virtB2.eps_valpha
        });
        const pitB1 = root.ISO10300_2.calculatePittingB1(geom, virtB1, gen, { mat1, mat2, ZE, NL1, NL2, nu40, Rz1: Rz, Rz2: Rz });
        const pitB2 = root.ISO10300_2.calculatePittingB2(geom, virtB2, genB2, { mat1, mat2, ZE, NL1, NL2, nu40, Rz1: Rz, Rz2: Rz, rhoRel: virtB1.rho_rel });
        const bndB1 = root.ISO10300_3.calculateBendingB1(geom, virtB1, gen, { mat1, mat2, NL1, NL2, Rz1: Rz * 1.5, Rz2: Rz * 1.5, ZLS, rho_a01: geom.rho_a01, rho_a02: geom.rho_a02, wheelNonGenerated });
        const bndB2 = root.ISO10300_3.calculateBendingB2(geom, virtB2, genB2, { mat1, mat2, NL1, NL2, Rz1: Rz * 1.5, Rz2: Rz * 1.5 });

        // ISO/TS 10300-20:2021 Scuffing (Flash Temperature Method)
        const scuffNu100Raw = $('scuff-nu100') && $('scuff-nu100').value !== '' ? parseFloat($('scuff-nu100').value) : NaN;
        const scuffEdRaw = $('scuff-ed') && $('scuff-ed').value !== '' ? numVal('scuff-ed', NaN) : NaN;
        if ($('scuff-ed') && root.Units) {
            $('scuff-ed').placeholder = `Auto: ${root.Units.format(0.2 * geom.de2, 'length', 1, false)}`;
        }
        const scuffing = root.ISO10300_20 ? root.ISO10300_20.calculateScuffing(geom, virtB1, gen, {
            mat1, mat2, ZE,
            nu40,
            nu100: Number.isFinite(scuffNu100Raw) ? scuffNu100Raw : null,
            rho15: numVal('scuff-rho15', 890),
            oilType: $('scuff-oil-type') ? $('scuff-oil-type').value : 'mineral',
            thetaOil: numVal('scuff-theta-oil', 90),
            lubricationType: $('scuff-lube-type') ? $('scuff-lube-type').value : 'dip',
            ed: Number.isFinite(scuffEdRaw) ? scuffEdRaw : null,
            Rz1: Rz, Rz2: Rz,
            surfaceFinish: $('scuff-surface-finish') ? $('scuff-surface-finish').value : 'ground',
            runIn: $('scuff-run-in') ? $('scuff-run-in').value === 'true' : true,
            crowning: $('scuff-crowning') ? $('scuff-crowning').value : 'industrial',
            isoGrade: Math.max(grade1, grade2),
            fzgTest: $('scuff-fzg-test') ? $('scuff-fzg-test').value : 'A/8,3/90',
            fzgLoadStage: parseInt($('scuff-fzg-stage') ? $('scuff-fzg-stage').value : '12', 10),
            thetaSDIN_override: numVal('scuff-theta-sdin', 458),
            structureId: $('scuff-structure') ? $('scuff-structure').value : 'case_avg',
            drivingGear: $('scuff-driving-gear') ? $('scuff-driving-gear').value : 'pinion'
        }) : null;

        // Optional Load Spectrum
        let spectrum = null;
        if ($('spectrum-enable').checked && appState.spectrumBins.length > 0) {
            spectrum = root.LoadSpectrum.evaluateLoadSpectrum(appState.spectrumBins, geom.u, mat1, mat2, bin => {
                const gBin = root.ISO10300_1.calculateGeneralFactors(geom, virtB1, {
                    n1: bin.n1, T1: bin.T1, KA, mounting, contactCheck,
                    isoGrade1: grade1, isoGrade2: grade2,
                    fpt1: tol.pinion.fptT, fpt2: tol.wheel.fptT,
                    mat1, mat2, ZLS, YLS: ZLS * ZLS
                });
                const pBin = root.ISO10300_2.calculatePittingB1(geom, virtB1, gBin, { mat1, mat2, ZE, NL1: 5e7, NL2: 5e7, nu40, Rz1: Rz, Rz2: Rz });
                const bBin = root.ISO10300_3.calculateBendingB1(geom, virtB1, gBin, { mat1, mat2, NL1: 3e6, NL2: 3e6, Rz1: Rz * 1.5, Rz2: Rz * 1.5, ZLS, rho_a01: geom.rho_a01, rho_a02: geom.rho_a02, wheelNonGenerated });
                return {
                    sigmaH: pBin.sigmaH,
                    sigmaHP1_end: pBin.sigmaHP1 / Math.max(1e-6, pBin.ZNT1),
                    sigmaHP2_end: pBin.sigmaHP2 / Math.max(1e-6, pBin.ZNT2),
                    sigmaF1: bBin.sigmaF1,
                    sigmaF2: bBin.sigmaF2,
                    sigmaFP1_end: bBin.sigmaFP1 / Math.max(1e-6, bBin.YNT1),
                    sigmaFP2_end: bBin.sigmaFP2 / Math.max(1e-6, bBin.YNT2)
                };
            });
        }

        const rating = {
            b1: { virtual: virtB1, general: gen, pitting: pitB1, bending: bndB1 },
            b2: { virtual: virtB2, general: gen, pitting: pitB2, bending: bndB2 },
            scuffing,
            spectrum
        };

        // 5. Forces (Annex D) & ISO/TR 22849 Design / Efficiency / Warnings
        const forces = root.ISO23509.calculateMeshForces(geom, { T1, loadedFlank });
        const design = {
            backlash: root.ISO22849.getSuggestedBacklash(geom.met2, Math.max(grade1, grade2), geom.alpha_n, geom.beta_e2),
            shimming: root.ISO22849.calculateAxialShimming(geom, numVal('shim-delta-j', 0.05)),
            blanks: root.ISO22849.getBlankAndMountingTolerances(geom, Math.max(grade1, grade2), blankOpts.bore1, blankOpts.bore2)
        };
        // Approximate operating viscosity at ~70 °C as ~0.35 * nu40
        const efficiency = root.ISO22849.calculateEfficiencyAndLubrication(geom, {
            n1, T1, nuOperating: Math.max(10, nu40 * 0.35), dipFactor
        });
        const warnings = root.ISO22849.evaluateDesignWarnings(geom, rating, tol);

        Object.assign(appState, {
            geom, tol, design, rating, efficiency, forces, warnings, blankOpts,
            projectName: $('project-name').value || 'Bevel Gear Design',
            graphics3DDirty: true
        });

        renderAllOutputs();
    }

    /* =========================================================================
     * Render UI Tables, KPIs, Charts & Canvases
     * ========================================================================= */
    function renderAllOutputs() {
        const U = root.Units;
        const { geom, tol, design, rating, efficiency, forces, warnings } = appState;
        if (!geom) return;

        const fL = v => U.format(v, 'length', undefined, true);
        const fA = v => U.formatAngle(v, 3);
        const fS = v => U.format(v, 'stress', undefined, true);
        const fF = v => U.format(v, 'force', undefined, true);
        const fT = v => U.format(v, 'torque', undefined, true);
        const fP = v => U.format(v, 'power', undefined, true);
        const fTol = v => v === null || v === undefined ? '—' : U.format(v, 'tolMicro', undefined, true);

        // Header pills
        const errCount = warnings.filter(w => w.severity === 'error').length;
        const warnCount = warnings.filter(w => w.severity === 'warn').length;
        const pill = $('header-warning-pill');
        pill.className = 'status-pill ' + (errCount > 0 ? 'error' : (warnCount > 0 ? 'warn' : 'ok'));
        pill.textContent = errCount > 0 ? `✕ ${errCount} Error(s), ${warnCount} Warning(s)` : (warnCount > 0 ? `⚠ ${warnCount} Design Warning(s)` : '✓ All Standard Checks Passed');
        $('header-summary-pill').textContent = `Method ${geom.inputs.method} • ${geom.inputs.gearType.toUpperCase()} • u = ${geom.u.toFixed(3)} • mmn = ${U.format(geom.mmn, 'pitch', undefined, true)}`;
        $('solver-status').textContent = geom.pitchCones.iterations > 0
            ? `Converged in ${geom.pitchCones.iterations} iter (res ${(Math.abs(geom.pitchCones.residual) * 100).toFixed(4)}%)`
            : 'Closed-form exact solution (Method 0)';

        // Tab 1 KPI strip & summary table
        $('basic-kpi-strip').innerHTML = `
            <div class="kpi-card"><span class="kpi-label">Gear Ratio u</span><span class="kpi-value">${geom.u.toFixed(4)}</span><span class="kpi-sub">z₁=${geom.inputs.z1} / z₂=${geom.inputs.z2}</span></div>
            <div class="kpi-card"><span class="kpi-label">Mean Normal Module</span><span class="kpi-value">${U.format(geom.mmn, 'pitch', undefined, true)}</span><span class="kpi-sub">Outer met2 = ${U.format(geom.met2, 'pitch', undefined, true)}</span></div>
            <div class="kpi-card"><span class="kpi-label">Pitch Angles δ₁ / δ₂</span><span class="kpi-value">${geom.delta1.toFixed(2)}° / ${geom.delta2.toFixed(2)}°</span><span class="kpi-sub">Σ = ${geom.inputs.Sigma.toFixed(1)}°</span></div>
            <div class="kpi-card"><span class="kpi-label">Mean Cone Dist Rm2</span><span class="kpi-value">${fL(geom.Rm2)}</span><span class="kpi-sub">Outer Re2 = ${fL(geom.Re2)}</span></div>
            <div class="kpi-card"><span class="kpi-label">Face Width Ratio</span><span class="kpi-value">${(geom.bOverRe * 100).toFixed(1)}%</span><span class="kpi-sub">b₂/Re₂ (rec ≤ 30%)</span></div>
        `;

        $('basic-summary-table').querySelector('tbody').innerHTML = [
            ['Pitch angle', 'δ', `${fA(geom.delta1)} (${U.formatDMS(geom.delta1)})`, `${fA(geom.delta2)} (${U.formatDMS(geom.delta2)})`],
            ['Mean spiral angle', 'βₘ', `${fA(geom.beta_m1)} (${geom.inputs.hand1})`, `${fA(geom.beta_m2)} (${geom.inputs.hand2})`],
            ['Mean cone distance', 'Rₘ', fL(geom.Rm1), fL(geom.Rm2)],
            ['Outer / Inner cone distance', 'Rₑ / Rᵢ', `${fL(geom.Re1)} / ${fL(geom.Ri1)}`, `${fL(geom.Re2)} / ${fL(geom.Ri2)}`],
            ['Mean pitch diameter', 'dₘ', fL(geom.dm1), fL(geom.dm2)],
            ['Outer pitch diameter', 'dₑ', fL(geom.de1), fL(geom.de2)],
            ['Face width', 'b', fL(geom.b1), fL(geom.b2)],
            ['Pitch apex beyond crossing pt', 't_z', fL(geom.tz1), fL(geom.tz2)]
        ].map(r => `<tr><td>${r[0]}</td><td class="sym">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td></tr>`).join('');

        // Tab 2 Undercut, Root Fillet & Clause 7 Table
        $('undercut-table').querySelector('tbody').innerHTML = geom.undercut.pinion.map((cp, i) => {
            const cw = geom.undercut.wheel[i];
            return `<tr>
                <td>${cp.label}</td>
                <td class="num">${cp.xhm_min_x1.toFixed(4)}</td>
                <td class="num ${cp.ok ? 'val-ok' : 'val-fail'}">${cp.ok ? 'OK' : 'UNDERCUT'}</td>
                <td class="num">${cw.xhm_max_x1.toFixed(4)}</td>
                <td class="num ${cw.ok ? 'val-ok' : 'val-fail'}">${cw.ok ? 'OK' : 'UNDERCUT'}</td>
            </tr>`;
        }).join('');

        if (geom.rootFillet) {
            const rfp = geom.rootFillet.pinion;
            const rfw = geom.rootFillet.wheel;
            const rfStatus = rf => {
                if (!rf.interferenceOk) return '<span class="val-fail">INTERFERENCE</span>';
                if (!rf.cutterLimitOk) return '<span class="val-fail">GOTHIC ARC</span>';
                if (!rf.clearanceOk) return '<span class="val-warn">CLEARANCE WARN</span>';
                return '<span class="val-ok">PASS</span>';
            };
            $('root-fillet-table').querySelector('tbody').innerHTML = [
                ['Slot bottom width (Toe / Mean / Heel)', 'Wᵢ / Wₘ / Wₑ', `${fL(rfp.slotToe)} / ${fL(rfp.slotMean)} / ${fL(rfp.slotHeel)}`, `${fL(rfw.slotToe)} / ${fL(rfw.slotMean)} / ${fL(rfw.slotHeel)}`],
                ['Narrowest slot & finishing blade point', 'WP (min loc)', `${fL(rfp.bladePointWP)} (${rfp.minSlotLocation}${rfp.isHourglass ? ', hourglass' : ''})`, `${fL(rfw.bladePointWP)} (${rfw.minSlotLocation}${rfw.isHourglass ? ', hourglass' : ''})`],
                ['Max radius — Cutter blades (fully rounded)', 'WROW_max', fL(rfp.maxRadiusCutter), fL(rfw.maxRadiusCutter)],
                ['Max radius — Tip-to-fillet interference', 'ρ_int,max', fL(rfp.maxRadiusInterference), fL(rfw.maxRadiusInterference)],
                ['Top-root clearance limit (min across face)', 'c_min ≥ ρₐ₀', fL(rfp.minClearance), fL(rfw.minClearance)],
                ['Recommended safe max blade edge radius', 'min(limits)', `<strong>${fL(rfp.maxRadiusRecommended)}</strong>`, `<strong>${fL(rfw.maxRadiusRecommended)}</strong>`],
                ['Active profile margin (r_SAP − r_Ff)', 'Δr_SAP', `<span class="${rfp.radialMargin >= 0 ? 'val-ok' : 'val-fail'}">${fL(rfp.radialMargin)}</span>`, `<span class="${rfw.radialMargin >= 0 ? 'val-ok' : 'val-fail'}">${fL(rfw.radialMargin)}</span>`],
                ['Effective blade edge radius & status', 'ρₐ₀', `${fL(rfp.rho_a0)} &nbsp; ${rfStatus(rfp)}`, `${fL(rfw.rho_a0)} &nbsp; ${rfStatus(rfw)}`]
            ].map(r => `<tr><td>${r[0]}</td><td class="sym">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td></tr>`).join('');
        }

        $('clause7-table').querySelector('tbody').innerHTML = [
            ['Limit pressure angle', 'α_lim', fA(geom.alpha_lim), '—'],
            ['Generated pressure angles (Drive / Coast)', 'αₙD / αₙC', `${fA(geom.alpha_nD)} / ${fA(geom.alpha_nC)}`, `${fA(geom.alpha_nD)} / ${fA(geom.alpha_nC)}`],
            ['Effective pressure angles (Drive / Coast)', 'αₑD / αₑC', `${fA(geom.alpha_eD)} / ${fA(geom.alpha_eC)}`, `${fA(geom.alpha_eD)} / ${fA(geom.alpha_eC)}`],
            ['Profile shift / Thickness mod. (Type I)', 'xₕₘ / xₛₘ', `${geom.xhm1.toFixed(4)} / ${geom.xsm1.toFixed(4)}`, `${geom.xhm2.toFixed(4)} / ${geom.xsm2.toFixed(4)}`],
            ['Mean addendum / dedendum / whole depth', 'hₐₘ / h𝒻ₘ / hₘ', `${fL(geom.ham1)} / ${fL(geom.hfm1)} / ${fL(geom.hm)}`, `${fL(geom.ham2)} / ${fL(geom.hfm2)} / ${fL(geom.hm)}`],
            ['Outer addendum / dedendum / whole depth', 'hₐₑ / h𝒻ₑ / hₑ', `${fL(geom.hae1)} / ${fL(geom.hfe1)} / ${fL(geom.he1)}`, `${fL(geom.hae2)} / ${fL(geom.hfe2)} / ${fL(geom.he2)}`],
            ['Inner addendum / dedendum / whole depth', 'hₐᵢ / h𝒻ᵢ / hᵢ', `${fL(geom.hai1)} / ${fL(geom.hfi1)} / ${fL(geom.hi1)}`, `${fL(geom.hai2)} / ${fL(geom.hfi2)} / ${fL(geom.hi2)}`],
            ['Addendum / Dedendum angles', 'θₐ / θ𝒻', `${fA(geom.theta_a1)} / ${fA(geom.theta_f1)}`, `${fA(geom.theta_a2)} / ${fA(geom.theta_f2)}`],
            ['Face angle / Root angle', 'δₐ / δ𝒻', `${fA(geom.delta_a1)} / ${fA(geom.delta_f1)}`, `${fA(geom.delta_a2)} / ${fA(geom.delta_f2)}`],
            ['Face / Root apex beyond crossing pt', 't_zF / t_zR', `${fL(geom.tzF1)} / ${fL(geom.tzR1)}`, `${fL(geom.tzF2)} / ${fL(geom.tzR2)}`],
            ['Outer / Inner spiral angle', 'βₑ / βᵢ', `${fA(geom.beta_e1)} / ${fA(geom.beta_i1)}`, `${fA(geom.beta_e2)} / ${fA(geom.beta_i2)}`],
            ['Mean normal / transverse tooth thickness', 'sₘₙ / sₘₜ', `${fL(geom.smn1)} / ${fL(geom.smt1)}`, `${fL(geom.smn2)} / ${fL(geom.smt2)}`],
            ['Chordal tooth thickness / addendum', 'sₘₙc / hₐₘc', `${fL(geom.smnc1)} / ${fL(geom.hamc1)}`, `${fL(geom.smnc2)} / ${fL(geom.hamc2)}`],
            ['Outer tip / root diameter', 'dₐₑ / d𝒻ₑ', `${fL(geom.dae1)} / ${fL(geom.dfe1)}`, `${fL(geom.dae2)} / ${fL(geom.dfe2)}`],
            ['Inner tip / root diameter', 'dₐᵢ / d𝒻ᵢ', `${fL(geom.dai1)} / ${fL(geom.dfi1)}`, `${fL(geom.dai2)} / ${fL(geom.dfi2)}`],
            ['Crown to crossing point (outer / inner)', 't_xo / t_xi', `${fL(geom.txo1)} / ${fL(geom.txi1)}`, `${fL(geom.txo2)} / ${fL(geom.txi2)}`],
            ['Backlash (outer normal / outer trans.)', 'jₑₙ / jₑₜ₂', fL(geom.jen), fL(geom.jet2)]
        ].map(r => `<tr><td>${r[0]}</td><td class="sym">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td></tr>`).join('');

        // Tab 3 ISO 17485 & ISO/TR 22849
        $('iso17485-table').querySelector('tbody').innerHTML = [
            ['Tolerance diameter', 'd_T', fL(tol.dT1), fL(tol.dT2)],
            ['Single pitch tolerance', 'f_ptT', fTol(tol.pinion.fptT), fTol(tol.wheel.fptT)],
            ['Total cumulative pitch tolerance', 'F_pT', fTol(tol.pinion.FpT), fTol(tol.wheel.FpT)],
            ['Runout tolerance (Grades 4–11)', 'F_rT', fTol(tol.pinion.FrT), fTol(tol.wheel.FrT)],
            ['Single-flank mesh tol. (min / max)', 'f_isT', `${fTol(tol.pinion.fisT_min)} / ${fTol(tol.pinion.fisT_max)}`, `${fTol(tol.wheel.fisT_min)} / ${fTol(tol.wheel.fisT_max)}`],
            ['Total single-flank composite tol.', 'F_isT', fTol(tol.pinion.FisT), fTol(tol.wheel.FisT)],
            ...(tol.pinion.isSmallModule ? [
                ['Small-mod. double-flank tooth-to-tooth', 'f_idT', fTol(tol.pinion.fidT), fTol(tol.wheel.fidT)],
                ['Small-mod. total double-flank', 'F_idT', fTol(tol.pinion.FidT), fTol(tol.wheel.FidT)]
            ] : []),
            ['Required basic checks', '—', tol.pinion.requiredChecks.join(', '), tol.wheel.requiredChecks.join(', ')]
        ].map(r => `<tr><td>${r[0]}</td><td class="sym">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td></tr>`).join('');

        $('iso22849-design-table').querySelector('tbody').innerHTML = [
            ['Suggested outer normal backlash (ISO/TR 22849:2011 Table 5)', `${fL(design.backlash.jenMin)} – ${fL(design.backlash.jenMax)}`],
            ['Suggested outer transverse backlash', `${fL(design.backlash.jetMin)} – ${fL(design.backlash.jetMax)}`],
            [`Pinion axial shim Δa₁ for Δj = ${fL(design.shimming.deltaJ)}`, `${fL(design.shimming.da1)} (Δj₁ = ${fL(design.shimming.dj1)})`],
            [`Wheel axial shim Δa₂ for Δj = ${fL(design.shimming.deltaJ)}`, `${fL(design.shimming.da2)} (Δj₂ = ${fL(design.shimming.dj2)})`],
            ['Backlash sensitivity per +0.1 mm pinion / wheel shim', `${fL(design.shimming.djPer01Pinion)} / ${fL(design.shimming.djPer01Wheel)}`],
            ['Face / Back angle distance tolerance (ISO/TR 22849:2011 Table 2)', `${design.blanks.faceAngleDistTol} mm / ${design.blanks.backAngleDistTol} mm`],
            ['Suggested bore tolerance (Pinion / Wheel, ISO/TR 22849:2011 Table 3)', `${design.blanks.boreTol1} / ${design.blanks.boreTol2} mm`],
            ['Axis intersection & offset tolerance (ISO/TR 22849:2011 Table 7)', `±${fL(design.blanks.axisPosTol)} (Shaft angle ${design.blanks.shaftAngleTol})`],
            ['Max sustained deflection (Sep. / Pinion / Wheel)', `${fL(design.blanks.maxAxisSeparation)} / ±${fL(design.blanks.maxPinionAxialDefl)} / ±${fL(design.blanks.maxWheelAxialDefl)}`],
            ['Recommended minimum tooth backing (Pinion / Wheel)', `${fL(design.blanks.minBacking1)} / ${fL(design.blanks.minBacking2)}${design.blanks.recommendBoltedRing ? ' (Bolted ring wheel rec.)' : ''}`]
        ].map(r => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td></tr>`).join('');

        $('design-warnings-list').innerHTML = warnings.map(w => `
            <div class="warning-item ${w.severity}">
                <span class="warning-tag">${w.code}</span>
                <span>${w.message}</span>
            </div>
        `).join('');

        // Tab 4 Rating & Efficiency
        const b1 = rating.b1, b2 = rating.b2, scuff = rating.scuffing;
        const sfMin = (geom.inputs.gearType === 'straight' || Math.abs(geom.beta_m2) <= 5) ? 1.5 : 1.3;
        const sfClass = (val, min) => val >= min ? 'val-ok' : (val >= min * 0.85 ? 'val-warn' : 'val-fail');
        const ssClass = val => val >= 1.5 ? 'val-ok' : (val >= 1.0 ? 'val-warn' : 'val-fail');
        const fTemp = v => U.format(v, 'temp', 1, true);
        const fDeltaT = k => U.isUS() ? `${(k * 1.8).toFixed(1)} °F` : `${k.toFixed(1)} K`;

        $('rating-kpi-strip').innerHTML = `
            <div class="kpi-card"><span class="kpi-label">Pitting SH (B1) Pinion / Wheel</span><span class="kpi-value ${sfClass(Math.min(b1.pitting.SH1, b1.pitting.SH2), 1.0)}">${b1.pitting.SH1.toFixed(2)} / ${b1.pitting.SH2.toFixed(2)}</span><span class="kpi-sub">B2: ${b2.pitting.SH1.toFixed(2)} / ${b2.pitting.SH2.toFixed(2)}</span></div>
            <div class="kpi-card"><span class="kpi-label">Bending SF (B1) Pinion / Wheel</span><span class="kpi-value ${sfClass(Math.min(b1.bending.SF1, b1.bending.SF2), sfMin)}">${b1.bending.SF1.toFixed(2)} / ${b1.bending.SF2.toFixed(2)}</span><span class="kpi-sub">B2: ${b2.bending.SF1.toFixed(2)} / ${b2.bending.SF2.toFixed(2)}</span></div>
            ${scuff ? `<div class="kpi-card"><span class="kpi-label">Scuffing S_S (ISO 10300-20)</span><span class="kpi-value ${ssClass(scuff.S_S)}">${scuff.S_S.toFixed(2)}</span><span class="kpi-sub">θ_C,max ${fTemp(scuff.theta_C_max)} / θ_S ${fTemp(scuff.theta_S_min)}</span></div>` : ''}
            <div class="kpi-card"><span class="kpi-label">Transmitted Power</span><span class="kpi-value">${fP(b1.general.P)}</span><span class="kpi-sub">v_et2 = ${U.format(b1.general.vet2, 'velocity', undefined, true)}</span></div>
            <div class="kpi-card"><span class="kpi-label">Mesh Efficiency η_ff</span><span class="kpi-value">${efficiency.eta_ff.toFixed(2)}%</span><span class="kpi-sub">Loss: ${fP(efficiency.P_loss_total)}</span></div>
        `;

        const viewMode = $('rating-view-mode').value;
        const ratingRows = [
            ['Virtual contact ratios (εvα / εvβ / εvγ)', `${b1.virtual.eps_valpha.toFixed(3)} / ${b1.virtual.eps_vbeta.toFixed(3)} / ${b1.virtual.eps_vgamma.toFixed(3)}`, `${b2.virtual.eps_valpha.toFixed(3)} / ${b2.virtual.eps_vbeta.toFixed(3)} / ${b2.virtual.eps_vgamma.toFixed(3)}`],
            ['General factors (KA / Kv / KHβ / KFβ)', `${b1.general.KA.toFixed(2)} / ${b1.general.Kv.toFixed(3)} / ${b1.general.KHbeta.toFixed(3)} / ${b1.general.KFbeta.toFixed(3)}`, `${b2.general.KA.toFixed(2)} / ${b2.general.Kv.toFixed(3)} / ${b2.general.KHbeta.toFixed(3)} / ${b2.general.KFbeta.toFixed(3)}`],
            ['Transverse factors (KHα / KFα)', `${b1.general.KHalpha.toFixed(3)} / ${b1.general.KFalpha.toFixed(3)}`, `N/A (pitting) / ${b2.general.KFalpha.toFixed(3)}`],
            ['Pitting geometry / load factors', `ZM-B=${b1.pitting.ZMB.toFixed(3)}, ZLS=${b1.pitting.ZLS.toFixed(3)}, ZHyp=${b1.pitting.ZHyp.toFixed(3)}`, `ZI=${b2.pitting.ZI.toFixed(4)}, ZFW=${b2.pitting.ZFW.toFixed(3)}, ZA=${b2.pitting.ZA.toFixed(3)}`],
            ['Lubricant & life factors (ZL·Zv·ZR / ZNT1,2)', `${(b1.pitting.ZL * b1.pitting.Zv * b1.pitting.ZR).toFixed(3)} / ${b1.pitting.ZNT1.toFixed(3)}, ${b1.pitting.ZNT2.toFixed(3)}`, `${(b2.pitting.ZL * b2.pitting.Zv * b2.pitting.ZR).toFixed(3)} / ${b2.pitting.ZNT1.toFixed(3)}, ${b2.pitting.ZNT2.toFixed(3)}`],
            ['Contact stress σH0 / σH', `${fS(b1.pitting.sigmaH0)} / ${fS(b1.pitting.sigmaH)}`, `${fS(b2.pitting.sigmaH0)} / ${fS(b2.pitting.sigmaH)}`],
            ['Permissible contact stress σHP (Pinion / Wheel)', `${fS(b1.pitting.sigmaHP1)} / ${fS(b1.pitting.sigmaHP2)}`, `${fS(b2.pitting.sigmaHP1)} / ${fS(b2.pitting.sigmaHP2)}`],
            ['Pitting Safety Factor SH (Pinion / Wheel)', `<span class="${sfClass(Math.min(b1.pitting.SH1, b1.pitting.SH2), 1.0)}">${b1.pitting.SH1.toFixed(2)} / ${b1.pitting.SH2.toFixed(2)}</span>`, `<span class="${sfClass(Math.min(b2.pitting.SH1, b2.pitting.SH2), 1.0)}">${b2.pitting.SH1.toFixed(2)} / ${b2.pitting.SH2.toFixed(2)}</span>`],
            ['Bending form / geometry factors', `YFa=${b1.bending.YFa1.toFixed(2)}/${b1.bending.YFa2.toFixed(2)}, YSa=${b1.bending.YSa1.toFixed(2)}/${b1.bending.YSa2.toFixed(2)}`, `YJ=${b2.bending.YJ1.toFixed(3)}/${b2.bending.YJ2.toFixed(3)}, Yf=${b2.bending.Yf1.toFixed(2)}/${b2.bending.Yf2.toFixed(2)}`],
            ['Root bending stress σF (Pinion / Wheel)', `${fS(b1.bending.sigmaF1)} / ${fS(b1.bending.sigmaF2)}`, `${fS(b2.bending.sigmaF1)} / ${fS(b2.bending.sigmaF2)}`],
            ['Permissible root stress σFP (Pinion / Wheel)', `${fS(b1.bending.sigmaFP1)} / ${fS(b1.bending.sigmaFP2)}`, `${fS(b2.bending.sigmaFP1)} / ${fS(b2.bending.sigmaFP2)}`],
            ['Bending Safety Factor SF (Pinion / Wheel)', `<span class="${sfClass(Math.min(b1.bending.SF1, b1.bending.SF2), sfMin)}">${b1.bending.SF1.toFixed(2)} / ${b1.bending.SF2.toFixed(2)}</span>`, `<span class="${sfClass(Math.min(b2.bending.SF1, b2.bending.SF2), sfMin)}">${b2.bending.SF1.toFixed(2)} / ${b2.bending.SF2.toFixed(2)}</span>`]
        ];

        const rTable = $('rating-comparison-table');
        rTable.querySelector('th.col-b1').classList.toggle('hidden', viewMode === 'B2');
        rTable.querySelector('th.col-b2').classList.toggle('hidden', viewMode === 'B1');
        rTable.querySelector('tbody').innerHTML = ratingRows.map(r => `
            <tr>
                <td>${r[0]}</td>
                <td class="num col-b1 ${viewMode === 'B2' ? 'hidden' : ''}">${r[1]}</td>
                <td class="num col-b2 ${viewMode === 'B1' ? 'hidden' : ''}">${r[2]}</td>
            </tr>
        `).join('');

        // Spectrum Results
        const specBox = $('spectrum-results-box');
        if (rating.spectrum) {
            const sp = rating.spectrum;
            specBox.innerHTML = `<table class="data-table">
                <thead><tr><th>Variable-Load Mode (${sp.binCount} bins, ${sp.totalHours.toFixed(1)} h)</th><th class="num">Pinion (U / S / Life)</th><th class="num">Wheel (U / S / Life)</th></tr></thead>
                <tbody>
                    <tr><td>Pitting (SH)</td><td class="num">${sp.pitting1.U.toExponential(2)} / <strong>${sp.pitting1.S.toFixed(2)}</strong> / ${Number.isFinite(sp.pitting1.lifeHours) ? sp.pitting1.lifeHours.toFixed(0) + ' h' : '∞'}</td><td class="num">${sp.pitting2.U.toExponential(2)} / <strong>${sp.pitting2.S.toFixed(2)}</strong> / ${Number.isFinite(sp.pitting2.lifeHours) ? sp.pitting2.lifeHours.toFixed(0) + ' h' : '∞'}</td></tr>
                    <tr><td>Bending (SF)</td><td class="num">${sp.bending1.U.toExponential(2)} / <strong>${sp.bending1.S.toFixed(2)}</strong> / ${Number.isFinite(sp.bending1.lifeHours) ? sp.bending1.lifeHours.toFixed(0) + ' h' : '∞'}</td><td class="num">${sp.bending2.U.toExponential(2)} / <strong>${sp.bending2.S.toFixed(2)}</strong> / ${Number.isFinite(sp.bending2.lifeHours) ? sp.bending2.lifeHours.toFixed(0) + ' h' : '∞'}</td></tr>
                </tbody>
            </table>`;
        } else {
            specBox.innerHTML = '';
        }

        // Scuffing Results Table, SVG Profile & Local 11-Point Breakdown
        if (scuff && $('scuffing-summary-table')) {
            $('scuffing-summary-table').querySelector('tbody').innerHTML = [
                ['Minimum Scuffing Safety Factor', 'S_S,min', `<strong class="${ssClass(scuff.S_S)}">${scuff.S_S.toFixed(2)}</strong> (at Y=${scuff.S_S_Y_idx})`],
                ['Oil / Bulk Temperature', 'θ_Oil / θ_M', `${fTemp(scuff.theta_Oil)} / ${fTemp(scuff.theta_M)}`],
                ['Max Flash Temperature Rise', 'θ_fl,max', fDeltaT(scuff.theta_fl_max)],
                ['Max Contact Temperature', 'θ_C,max', `<strong>${fTemp(scuff.theta_C_max)}</strong> (at Y=${scuff.theta_C_max_Y_idx})`],
                ['Scuffing Test Limit Temp', 'θ_S,DIN', `${fTemp(scuff.theta_SDIN)} (${scuff.fzgTest})`],
                ['Temperature Factor / Permissible Temp', 'X_T / θ_SC', `${scuff.X_T.toFixed(3)} / ${fTemp(scuff.theta_SC)}`],
                ['Meshing Power Loss / Mean Friction', 'P_VZP / μ_m', `${fP(scuff.P_VZP)} / ${scuff.mu_m.toFixed(4)}`],
                ['Oil Dynamic Viscosity at θ_M', 'η_M', `${scuff.eta_M_mPas.toFixed(2)} mPa·s (ν_M = ${scuff.nu_M.toFixed(1)} cSt)`],
                ['Lubrication / Tip Relief / Texture', 'X_S / X_CA / C_RS', `${scuff.X_S.toFixed(3)} / ${scuff.X_CA.toFixed(3)} / ${scuff.C_RS.toFixed(3)}`],
                ['Lubricant / Structure / Run-in / Drive', 'X_L / X_W / X_E / X_Q', `${scuff.X_L.toFixed(2)} / ${scuff.X_W.toFixed(2)} / ${scuff.X_E.toFixed(2)} / ${scuff.X_Q.toFixed(3)}`]
            ].map(r => `<tr><td>${r[0]}</td><td class="sym">${r[1]}</td><td class="num">${r[2]}</td></tr>`).join('');

            if ($('scuffing-chart-wrap')) {
                $('scuffing-chart-wrap').innerHTML = root.Graphics2D.buildScuffingProfileSVG(scuff, false);
            }

            if ($('scuffing-points-table')) {
                $('scuffing-points-table').querySelector('tbody').innerHTML = scuff.points.map(p => {
                    const isCrit = p.Y === scuff.S_S_Y_idx;
                    const rowStyle = isCrit ? ' style="font-weight:600;"' : '';
                    return `<tr${rowStyle}>
                        <td>${p.Y}${isCrit ? ' ★' : ''}</td>
                        <td class="num">${U.format(p.gY, 'length', 2, false)}</td>
                        <td class="num">${U.format(p.sigma_H_mod_Y, 'stress', 0, false)}</td>
                        <td class="num">${U.format(p.v_S_vert_Y, 'velocity', 2, false)}</td>
                        <td class="num">${U.format(p.v_g_Y, 'velocity', 2, false)}</td>
                        <td class="num">${p.lambda_z_Y.toFixed(3)}</td>
                        <td class="num">${p.mu_Y.toFixed(4)}</td>
                        <td class="num">${fDeltaT(p.theta_fl_Y)}</td>
                        <td class="num">${fTemp(p.theta_C_Y)}</td>
                        <td class="num">${p.t_C_Y.toFixed(1)}</td>
                        <td class="num">${fTemp(p.theta_S_Y)}</td>
                        <td class="num ${ssClass(p.S_S_Y)}">${p.S_S_Y.toFixed(2)}</td>
                    </tr>`;
                }).join('');
            }
        }

        // Forces & Efficiency Tables
        $('forces-table').querySelector('tbody').innerHTML = [
            ['Torque T', fT(forces.T1), fT(forces.T2)],
            ['Tangential force Fₘₜ', fF(forces.Fmt1), fF(forces.Fmt2)],
            ['Axial thrust Fₐₓ (+ away from apex)', fF(forces.Fax1), fF(forces.Fax2)],
            ['Radial force F_rad (+ separating)', fF(forces.Frad1), fF(forces.Frad2)],
            ['Resultant force F_res', fF(forces.Fres1), fF(forces.Fres2)]
        ].map(r => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td><td class="num">${r[2]}</td></tr>`).join('');

        $('efficiency-table').querySelector('tbody').innerHTML = [
            ['Total mesh efficiency η_ff', `<strong>${efficiency.eta_ff.toFixed(2)} %</strong>`],
            ['Profile / Lengthwise / Churning η', `${efficiency.eta_ffp.toFixed(2)}% / ${efficiency.eta_ffl.toFixed(2)}% / ${efficiency.eta_ffc.toFixed(2)}%`],
            ['Power loss (Profile / Hypoid / Churning)', `${fP(efficiency.P_loss_profile)} / ${fP(efficiency.P_loss_lengthwise)} / ${fP(efficiency.P_loss_churn)}`],
            ['Mean friction coefficient μₘ', efficiency.mu_m.toFixed(4)],
            ['Recommended oil viscosity ν_K (40 °C)', `${efficiency.nuK40.toFixed(1)} cSt`],
            ['Minimum oil flow / Jets', `${U.format(efficiency.minOilFlowLpm, 'flow', undefined, true)} (≥ ${efficiency.minJets} jet)`],
            ['Lubrication method (ISO/TR 22849:2011 Table 8)', `${efficiency.lubeMethod} — ${efficiency.jetLocation}`]
        ].map(r => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td></tr>`).join('');

        // Tab 5 Manufacturing Summary & SVG Chart
        $('mfg-summary-table').querySelector('tbody').innerHTML = [
            ['Teeth / Hand of spiral', 'z / Hand', `${geom.inputs.z1} / ${geom.inputs.hand1}`, `${geom.inputs.z2} / ${geom.inputs.hand2}`],
            ['Pitch / Face / Root angles', 'δ / δₐ / δ𝒻', `${fA(geom.delta1)} / ${fA(geom.delta_a1)} / ${fA(geom.delta_f1)}`, `${fA(geom.delta2)} / ${fA(geom.delta_a2)} / ${fA(geom.delta_f2)}`],
            ['Outer tip diameter', 'dₐₑ', fL(geom.dae1), fL(geom.dae2)],
            ['Outer crown to crossing point', 't_xo', fL(geom.txo1), fL(geom.txo2)],
            ['Inner crown to crossing point', 't_xi', fL(geom.txi1), fL(geom.txi2)],
            ['Face width', 'b', fL(geom.b1), fL(geom.b2)],
            ['Mean chordal tooth thickness (caliper)', 'sₘₙc', fL(geom.smnc1), fL(geom.smnc2)],
            ['Mean chordal addendum (caliper)', 'hₐₘc', fL(geom.hamc1), fL(geom.hamc2)],
            ['Cutter radius / Blade groups', 'r꜀₀ / z₀', `${fL(geom.inputs.rc0)} / ${geom.inputs.z0}`, `${fL(geom.inputs.rc0)} / ${geom.inputs.z0}`],
            ['ISO 17485 Grade / fptT / FpT / FrT', 'G / µm', `G${tol.pinion.grade}: ${fTol(tol.pinion.fptT)} / ${fTol(tol.pinion.FpT)} / ${fTol(tol.pinion.FrT)}`, `G${tol.wheel.grade}: ${fTol(tol.wheel.fptT)} / ${fTol(tol.wheel.FpT)} / ${fTol(tol.wheel.FrT)}`]
        ].map(r => `<tr><td>${r[0]}</td><td class="sym">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td></tr>`).join('');

        $('mfg-tol-svg-wrap').innerHTML = root.Graphics2D.buildToleranceChartSVG(tol, geom, false);

        // Tab 6 2D Graphics + Popouts + Lazy 3D
        redraw2DViews();
        root.PopoutManager.notifyAll();
        if ($('tab-graphics').classList.contains('active')) {
            rebuild3DViews();
        }
    }

    function redraw2DViews() {
        const { geom, rating, blankOpts } = appState;
        if (!geom) return;
        root.Graphics2D.renderAxialSection($('canvas-axial'), geom, { blankOpts });
        if (rating && rating.b1) {
            root.Graphics2D.renderVirtualToothMesh($('canvas-virtual-mesh'), geom, rating.b1.virtual);
            root.Graphics2D.renderZoneOfAction($('canvas-zone'), geom, rating.b1.virtual);
        }
    }

    function rebuild3DViews() {
        if (!appState.geom || !appState.graphics3DDirty) return;
        appState.graphics3DDirty = false;
        root.Graphics3D.renderSingleGear('viewport-3d-pinion', appState.geom, true, appState.blankOpts);
        root.Graphics3D.renderSingleGear('viewport-3d-wheel', appState.geom, false, appState.blankOpts);
        root.Graphics3D.renderAssembly('viewport-3d-assembly', appState.geom, appState.blankOpts);
        root.Graphics3D.resizeAll();
    }

    /* =========================================================================
     * Event Wiring & Initialization
     * ========================================================================= */
    function init() {
        populateDropdowns();
        root.Units.syncUnitTags();

        // Tab switching
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.tab-content').forEach(s => s.classList.remove('active'));
                btn.classList.add('active');
                const target = $(btn.dataset.tab);
                if (target) target.classList.add('active');
                if (btn.dataset.tab === 'tab-graphics') {
                    setTimeout(() => {
                        redraw2DViews();
                        rebuild3DViews();
                        root.Graphics3D.resizeAll();
                    }, 30);
                }
            });
        });

        // Header warning pill jumps to Tab 3
        $('header-warning-pill').addEventListener('click', () => {
            document.querySelector('.tab-btn[data-tab="tab-tolerances"]').click();
        });

        // Unit toggle buttons
        document.querySelectorAll('.unit-toggle-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                root.Units.setSystem(btn.dataset.unit);
                renderSpectrumTable();
                renderAllOutputs();
            });
        });

        // Presets
        // Standard Preset dropdown
        $('preset-select').addEventListener('change', e => {
            if (!e.target.value) return;
            applyPreset(e.target.value);
        });

        // Method / GearType / DataType / Taper listeners
        $('calc-method').addEventListener('change', syncMethodFields);
        $('gear-type').addEventListener('change', syncMethodFields);
        $('data-type').addEventListener('change', () => syncDataTypeFields(true));
        $('taper-type').addEventListener('change', syncTaperFields);
        $('rating-view-mode').addEventListener('change', renderAllOutputs);
        if ($('scuff-lube-type')) $('scuff-lube-type').addEventListener('change', syncScuffingFields);
        if ($('scuff-fzg-test')) $('scuff-fzg-test').addEventListener('change', syncScuffingFields);

        // Annex E cutter preset
        $('cutter-preset').addEventListener('change', e => {
            if (!e.target.value) return;
            const c = JSON.parse(e.target.value);
            root.Units.writeInputMetric('rc0', c.rc0);
            $('z0').value = c.z0;
            $('cut-process').value = c.proc;
        });

        // ISO 23509:2016 Annex B preliminary sizing modal
        const psModal = $('prelim-sizing-modal');
        const syncPsHypoidRow = () => {
            $('ps-hypoid-row').classList.toggle('hidden', $('ps-gear-type').value !== 'hypoid');
        };
        const openPsModal = () => {
            $('ps-gear-type').value = $('gear-type').value;
            const curMethod = parseInt($('calc-method').value, 10);
            $('ps-method').value = curMethod >= 1 ? String(curMethod) : '1';
            $('ps-hypoid-a').value = '';
            root.Units.writeInputMetric('ps-torque', numVal('pinion-torque', 250));
            syncPsHypoidRow();
            psModal.hidden = false;
        };
        const closePsModal = () => { psModal.hidden = true; };

        $('ps-gear-type').addEventListener('change', syncPsHypoidRow);
        $('open-prelim-sizing-btn').addEventListener('click', openPsModal);
        $('ps-close-btn').addEventListener('click', closePsModal);
        $('ps-cancel-btn').addEventListener('click', closePsModal);
        psModal.addEventListener('click', e => { if (e.target === psModal) closePsModal(); });

        // About modal
        const aboutModal = $('about-modal');
        const openAboutModal = () => { aboutModal.hidden = false; };
        const closeAboutModal = () => { aboutModal.hidden = true; };
        $('open-about-btn').addEventListener('click', openAboutModal);
        $('about-close-btn').addEventListener('click', closeAboutModal);
        $('about-ok-btn').addEventListener('click', closeAboutModal);
        aboutModal.addEventListener('click', e => { if (e.target === aboutModal) closeAboutModal(); });

        document.addEventListener('keydown', e => {
            if (e.key === 'Escape') {
                if (!psModal.hidden) closePsModal();
                if (!aboutModal.hidden) closeAboutModal();
            }
        });

        $('prelim-sizing-form').addEventListener('submit', e => {
            e.preventDefault();
            const gType = $('ps-gear-type').value;
            const torque = numVal('ps-torque', 250);
            const psMethod = gType === 'hypoid' ? parseInt($('ps-method').value, 10) : 0;
            const psA = gType === 'hypoid' ? numVal('ps-hypoid-a', 0) : 0;
            const fullFilletRoot = $('ps-full-fillet') ? $('ps-full-fillet').checked : false;
            const est = root.ISO23509.preliminarySizing({
                T1: torque,
                n1: numVal('pinion-rpm', 1500),
                u: numVal('ps-ratio', 3.0),
                gearType: gType,
                materialClass: $('ps-mat').value,
                method: psMethod,
                a: psA,
                lifeHours: numVal('life-hours', 10000),
                fullFilletRoot
            });
            $('calc-method').value = String(est.method);
            $('gear-type').value = gType;
            $('cut-process').value = est.process;
            $('sigma').value = '90';
            root.Units.writeInputMetric('hypoid-a', est.a);
            $('z1').value = est.z1;
            $('z2').value = est.z2;
            root.Units.writeInputMetric('de2', est.de2);
            root.Units.writeInputMetric('dm2', est.dm2);
            root.Units.writeInputMetric('b2', est.b2);
            $('beta-m1').value = est.beta_m1;
            $('beta-m2').value = est.beta_m2;
            root.Units.writeInputMetric('rc0', est.rc0);
            $('z0').value = est.z0;
            $('taper-type').value = est.taperType;
            $('data-type').value = 'I';
            $('alpha-dD').value = est.alpha_d ?? 20;
            $('alpha-dC').value = est.alpha_d ?? 20;
            $('xhm1').value = est.xhm1;
            $('khap').value = '1.0';
            $('khfp').value = est.khfp ?? 1.25;
            $('xsmn').value = '0.03';
            $('backlash-mode').value = 'jen';
            root.Units.writeInputMetric('backlash-val', est.jen || 0.12);
            if (est.rho_a01) root.Units.writeInputMetric('rho-a01', est.rho_a01);
            if (est.rho_a02) root.Units.writeInputMetric('rho-a02', est.rho_a02);
            if (est.matId && root.MaterialsDB && root.MaterialsDB.MATERIALS[est.matId]) {
                const m = root.MaterialsDB.MATERIALS[est.matId];
                $('mat1-id').value = est.matId;
                $('mat2-id').value = est.matId;
                $('mat1-hard').value = m.defaultHardness;
                $('mat2-hard').value = m.defaultHardness;
                $('mat1-hard-unit').textContent = m.hardnessUnit;
                $('mat2-hard-unit').textContent = m.hardnessUnit;
            }
            root.Units.writeInputMetric('pinion-torque', torque);
            // Scale blank backing & ISO 17485 accuracy grade to the newly sized pair
            const mEtNew = est.de2 / Math.max(1, est.z2);
            root.Units.writeInputMetric('backing1', Math.round(Math.min(12, Math.max(7, 2.1 * mEtNew))));
            root.Units.writeInputMetric('backing2', Math.round(Math.max(14, Math.min(26, 3.4 * mEtNew))));
            const dm1New = est.dm2 / Math.max(0.1, est.z2 / Math.max(1, est.z1));
            const vtNew = (Math.PI * dm1New * Math.abs(numVal('pinion-rpm', 1500))) / 60000;
            const isoGradeNew = vtNew > 15 ? '5' : vtNew >= 5 ? '6' : '7';
            if ($('iso-grade-1')) $('iso-grade-1').value = isoGradeNew;
            if ($('iso-grade-2')) $('iso-grade-2').value = isoGradeNew;
            // Clear blank overrides so defaults auto-scale to the newly sized gear pair
            ['bore1', 'bore2', 'cb-dia-1', 'cb-dia-2', 'flange-thick-1', 'flange-thick-2', 'bcd-1', 'bcd-2', 'hole-dia-1', 'hole-dia-2'].forEach(id => {
                if ($(id)) $(id).value = '';
            });
            syncMethodFields();
            syncDataTypeFields(false);
            const sfSummary = (est.minSH && est.minSF) ? ` • SH=${est.minSH.toFixed(2)}, SF=${est.minSF.toFixed(2)}` : '';
            $('ps-output').textContent = `Applied (Method ${est.method}, ${est.iterations} iter): de2 = ${root.Units.format(est.de2, 'length', 1, true)}, b2 = ${root.Units.format(est.b2, 'length', 1, true)}, z1/z2 = ${est.z1}/${est.z2}, rc0 = ${root.Units.format(est.rc0, 'length', 1, true)}${sfSummary}.`;
            calculateAll();
            closePsModal();
        });

        // Annex C default proportions
        $('apply-annex-c-btn').addEventListener('click', () => {
            if (!appState.geom) calculateAll();
            const g = appState.geom;
            const def = root.ISO23509.getDefaultProportionsAnnexC({
                gearType: g.inputs.gearType, z1: g.inputs.z1, z2: g.inputs.z2,
                delta1: g.delta1, delta2: g.delta2, zeta_m: g.zeta_m
            });
            $('cham').value = def.cham.toFixed(5);
            $('kd').value = def.kd.toFixed(4);
            $('kc').value = def.kc.toFixed(4);
            $('kt').value = def.kt.toFixed(5);
            $('xhm1').value = def.xhm1.toFixed(5);
            $('khap').value = def.khap.toFixed(4);
            $('khfp').value = def.khfp.toFixed(4);
            $('xsmn').value = def.xsmn.toFixed(5);
            calculateAll();
        });

        // Apply safe max cutter blade edge radius (95% of min(WROW_max, rho_int_max, c_min))
        $('apply-rec-fillet-btn').addEventListener('click', () => {
            if (!appState.geom || !appState.geom.rootFillet) calculateAll();
            const rfp = appState.geom.rootFillet.pinion;
            const rfw = appState.geom.rootFillet.wheel;
            const safe1 = Math.max(0.05, Number((rfp.maxRadiusRecommended * 0.95).toFixed(3)));
            const safe2 = Math.max(0.05, Number((rfw.maxRadiusRecommended * 0.95).toFixed(3)));
            root.Units.writeInputMetric('rho-a01', safe1);
            root.Units.writeInputMetric('rho-a02', safe2);
            calculateAll();
        });

        // Apply suggested backlash
        $('apply-rec-backlash-btn').addEventListener('click', () => {
            if (!appState.design) return;
            const mid = 0.5 * (appState.design.backlash.jenMin + appState.design.backlash.jenMax);
            $('backlash-mode').value = 'jen';
            root.Units.writeInputMetric('backlash-val', mid);
            calculateAll();
        });

        // Material default hardness update
        [['mat1-id', 'mat1-hard', 'mat1-hard-unit'], ['mat2-id', 'mat2-hard', 'mat2-hard-unit']].forEach(([selId, hId, uId]) => {
            $(selId).addEventListener('change', () => {
                const m = root.MaterialsDB.MATERIALS[$(selId).value];
                if (m) {
                    $(hId).value = m.defaultHardness;
                    $(uId).textContent = m.hardnessUnit;
                }
            });
        });

        // Load spectrum buttons
        renderSpectrumTable();
        $('spectrum-add-btn').addEventListener('click', () => {
            appState.spectrumBins.push({ hours: 1000, n1: 1500, T1: 150 });
            renderSpectrumTable();
        });
        $('spectrum-import-btn').addEventListener('click', () => $('spectrum-file-input').click());
        $('spectrum-file-input').addEventListener('change', e => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = ev => {
                const bins = root.LoadSpectrum.parseDatSpectrum(ev.target.result);
                if (bins.length > 0) {
                    appState.spectrumBins = bins;
                    $('spectrum-enable').checked = true;
                    renderSpectrumTable();
                    calculateAll();
                }
            };
            reader.readAsText(file);
            e.target.value = '';
        });
        $('spectrum-export-btn').addEventListener('click', () => {
            const txt = root.LoadSpectrum.serializeDatSpectrum(appState.spectrumBins);
            const blob = new Blob([txt], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = 'bevel_load_spectrum.dat';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        });

        // Top actions: Calculate All, Export JSON, Import JSON/CSV, Report
        $('calc-all-btn').addEventListener('click', calculateAll);
        $('export-csv-btn').addEventListener('click', () => {
            const safeName = ($('project-name').value || 'bevel_gear').replace(/[^a-z0-9_-]+/gi, '_');
            root.ImportExport.exportProjectJSON(`${safeName}.json`);
        });
        $('report-btn').addEventListener('click', () => root.ReportGenerator.generateReport(appState));

        const dz = $('csv-drop-zone');
        const fi = $('csv-file-input');
        const handleProjectFile = file => {
            if (!file) return;
            const r = new FileReader();
            r.onload = ev => {
                root.ImportExport.importProjectText(ev.target.result, file.name);
                syncMethodFields();
                syncDataTypeFields(false);
                syncScuffingFields();
                renderSpectrumTable();
                calculateAll();
            };
            r.readAsText(file);
        };
        dz.addEventListener('click', () => fi.click());
        fi.addEventListener('change', e => { handleProjectFile(e.target.files[0]); e.target.value = ''; });
        dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('dragover'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
        dz.addEventListener('drop', e => {
            e.preventDefault(); dz.classList.remove('dragover');
            if (e.dataTransfer.files[0]) handleProjectFile(e.dataTransfer.files[0]);
        });

        // 2D Pan/Zoom, Box Zoom, Double-Click Reset, Exports & Popouts
        const bind2DViewControls = (canvasId, boxBtnId) => {
            const canvas = $(canvasId);
            const boxBtn = $(boxBtnId);
            const syncBtns = (st) => {
                if (boxBtn) boxBtn.classList.toggle('active-mode', Boolean(st.boxZoomMode));
            };
            root.Graphics2D.attachPanZoom(canvas, redraw2DViews, syncBtns);
            if (boxBtn) boxBtn.addEventListener('click', () => {
                root.Graphics2D.toggleBoxZoom(canvasId, canvas);
            });
        };
        bind2DViewControls('canvas-axial', 'box-zoom-axial');
        bind2DViewControls('canvas-virtual-mesh', 'box-zoom-mesh');
        bind2DViewControls('canvas-zone', 'box-zoom-zone');

        root.PopoutManager.registerRenderer('axial', '2D Axial Cross-Section', off => {
            root.Graphics2D.renderAxialSection(off, appState.geom, { ignoreViewState: true, blankOpts: appState.blankOpts });
        });
        root.PopoutManager.registerRenderer('mesh', '2D Virtual Cylindrical Tooth Mesh', off => {
            if (appState.rating && appState.rating.b1) {
                root.Graphics2D.renderVirtualToothMesh(off, appState.geom, appState.rating.b1.virtual, { ignoreViewState: true });
            }
        });
        root.PopoutManager.registerRenderer('zone', '2D Plane of Action & Contact Zone', off => {
            if (appState.rating && appState.rating.b1) {
                root.Graphics2D.renderZoneOfAction(off, appState.geom, appState.rating.b1.virtual, { ignoreViewState: true });
            }
        });

        $('dxf-axial-btn').addEventListener('click', () => root.Graphics2D.exportAxialDXF(appState.geom, appState.blankOpts));
        $('dxf-mesh-btn').addEventListener('click', () => appState.rating && root.Graphics2D.exportVirtualMeshDXF(appState.geom, appState.rating.b1.virtual));
        $('png-axial-btn').addEventListener('click', () => root.Graphics2D.exportCanvasPNG($('canvas-axial'), 'bevel_axial_section.png'));
        $('png-mesh-btn').addEventListener('click', () => root.Graphics2D.exportCanvasPNG($('canvas-virtual-mesh'), 'bevel_virtual_mesh.png'));
        $('png-zone-btn').addEventListener('click', () => root.Graphics2D.exportCanvasPNG($('canvas-zone'), 'bevel_zone_of_action.png'));
        $('popout-axial-btn').addEventListener('click', () => root.PopoutManager.openPopout('axial'));
        $('popout-mesh-btn').addEventListener('click', () => root.PopoutManager.openPopout('mesh'));
        $('popout-zone-btn').addEventListener('click', () => root.PopoutManager.openPopout('zone'));
        $('export-tol-png-btn').addEventListener('click', () => {
            const svg = $('mfg-tol-svg-wrap').innerHTML;
            if (svg) root.Graphics2D.exportSVGAsPNG(svg, 'iso17485_tolerances.png');
        });

        // 3D STL & STEP Export + Assembly Controls (roll slider, hold CCW/CW, speed, play/pause)
        const safeProjSlug = () => ($('project-name').value || 'bevel_gear').replace(/[^a-z0-9_-]+/gi, '_');
        $('stl-pinion-btn').addEventListener('click', () => root.Graphics3D.exportViewerSTL('viewport-3d-pinion', `${safeProjSlug()}_pinion.stl`));
        $('stl-wheel-btn').addEventListener('click', () => root.Graphics3D.exportViewerSTL('viewport-3d-wheel', `${safeProjSlug()}_wheel.stl`));
        $('stl-assembly-btn').addEventListener('click', () => root.Graphics3D.exportViewerSTL('viewport-3d-assembly', `${safeProjSlug()}_assembly.stl`));
        $('step-pinion-btn').addEventListener('click', () => root.BevelStepExport.exportSingleGearSTEP(appState.geom, true, appState.blankOpts, `${safeProjSlug()}_pinion.step`));
        $('step-wheel-btn').addEventListener('click', () => root.BevelStepExport.exportSingleGearSTEP(appState.geom, false, appState.blankOpts, `${safeProjSlug()}_wheel.step`));
        $('step-assembly-btn').addEventListener('click', () => {
            const phase = parseFloat($('roll-slider-assembly-3d')?.value || '0') || 0;
            root.BevelStepExport.exportAssemblySTEP(appState.geom, appState.blankOpts, phase, `${safeProjSlug()}_assembly.step`);
        });

        const setAnimState = (running) => {
            appState.animRunning = Boolean(running);
            root.Graphics3D.setAnimationRunning(appState.animRunning);
            $('toggle-anim-btn').textContent = appState.animRunning ? 'Pause' : 'Play';
        };
        $('toggle-anim-btn').addEventListener('click', () => setAnimState(!appState.animRunning));

        $('roll-slider-assembly-3d').addEventListener('input', e => {
            if (appState.animRunning) setAnimState(false);
            root.Graphics3D.setAssemblyPhase('viewport-3d-assembly', parseFloat(e.target.value));
        });
        $('rotate-speed-assembly-3d').addEventListener('input', e => {
            root.Graphics3D.setAssemblySpeed('viewport-3d-assembly', parseFloat(e.target.value));
        });
        const bindHoldRotate = (btnId, dir) => {
            const btn = $(btnId);
            if (!btn) return;
            const start = () => {
                if (appState.animRunning) setAnimState(false);
                root.Graphics3D.setAssemblySpeed('viewport-3d-assembly', parseFloat($('rotate-speed-assembly-3d').value));
                root.Graphics3D.setAssemblyRotateDir('viewport-3d-assembly', dir);
            };
            const stop = () => root.Graphics3D.setAssemblyRotateDir('viewport-3d-assembly', 0);
            btn.addEventListener('mousedown', start);
            btn.addEventListener('touchstart', start, { passive: true });
            window.addEventListener('mouseup', stop);
            btn.addEventListener('mouseleave', stop);
            btn.addEventListener('touchend', stop);
        };
        bindHoldRotate('rotate-ccw-assembly-3d', -1);
        bindHoldRotate('rotate-cw-assembly-3d', +1);

        window.addEventListener('resize', () => root.Graphics3D.resizeAll());

        // Expose bridge for import-export & debugging
        root.BevelApp = {
            getState: () => appState,
            calculateAll,
            applyPreset,
            getSpectrumBins: () => appState.spectrumBins,
            setSpectrumBins: bins => { appState.spectrumBins = bins; renderSpectrumTable(); }
        };

        // Initial run with ISO F.2 Spiral Bevel preset
        syncMethodFields();
        syncDataTypeFields(false);
        syncScuffingFields();
        calculateAll();
    }

    document.addEventListener('DOMContentLoaded', init);
})(typeof window !== 'undefined' ? window : globalThis);
