/**
 * canvas2d.js — Interactive SVG 2D Gearbox Sketcher (ISO 3952-1 / ISO 3952-2).
 *
 * Features:
 *  - Reliable Drag-and-Drop AND Click-to-Place mode from palette onto any shaft
 *  - Dedicated top-level Labels layer so labels are NEVER covered by elements
 *  - Every shaft & element label is independently draggable (with leader line) & resizable
 *  - Axial dragging of elements along shafts & repositioning of shafts
 *  - Pan & zoom (wheel zoom at cursor, background drag to pan, Fit-to-View)
 */

import {
  getShaftTotalLength,
  getShaftAngle2D,
  getShaftDiameterAt,
  getPitchDiameter,
  getClutchActiveElementId,
  formatQty
} from '../model/schema.js';
import {
  renderCylindricalGearSVG,
  renderBevelGearSVG,
  renderBearingSVG,
  renderBoundarySVG,
  renderCouplingPart2SVG
} from './symbols-iso3952.js';
import { findNearestShaftDrop, getElementWorldPos, snapGrid } from './snapping.js';
import { getBevelGearGeometry, getElement2DBox, enforcePlanetaryCoaxialAlignment } from './layout.js';
import { renderFEAOverlaySVG } from './overlays.js';

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export class GearboxSketcher2D {
  constructor(svgEl, wrapperEl, store, callbacks = {}) {
    this.svg = svgEl;
    this.wrapper = wrapperEl;
    this.store = store;
    this.callbacks = callbacks; // { onDropElement, onOpenDetailed, onPlaceModeChange }

    this.viewBox = { x: -40, y: -30, w: 720, h: 620 };
    this.showGrid = true;
    this.showKinematicsOverlay = true;
    this.diagramOverlay = 'none';
    this.globalLabelScale = 1.0;
    this.placeModeType = null;
    this.placeStructure = null; // { kind: 'shaft' | 'bevel_shaft' | 'planetary' | 'group', label, parsedGroup? }

    this._panState = null;
    this._dragState = null;
    this._dropPreview = null;
    this._structurePreview = null;
    this._hoverPick = null;
    this._pickMenuEl = null;
    this._lastClick = null;

    this._createPickMenu();
    this._bindEvents();
    this.render();
  }

  _createPickMenu() {
    const menu = document.createElement('div');
    menu.className = 'sketcher-pick-menu hidden';
    menu.addEventListener('pointerdown', (e) => e.stopPropagation());
    menu.addEventListener('contextmenu', (e) => e.preventDefault());
    this.wrapper.appendChild(menu);
    this._pickMenuEl = menu;
  }

  closePickMenu() {
    if (this._pickMenuEl) this._pickMenuEl.classList.add('hidden');
    if (this._hoverPick) {
      this._hoverPick = null;
      this._updateDropPreviewOverlay();
    }
  }

  isPickMenuOpen() {
    return Boolean(this._pickMenuEl && !this._pickMenuEl.classList.contains('hidden'));
  }

  /**
   * Return all selectable components (elements, shafts, meshes, planetary stages, groups)
   * under or near world point (wx, wy), sorted from smallest/most-specific (buried bearings/gears)
   * to broadest (shafts, meshes, stages, groups).
   */
  getItemsAtWorldPoint(wx, wy, pad = 14) {
    const proj = this.store.project;
    const shaftsById = new Map((proj.shafts || []).map((s) => [s.id, s]));
    const elementsById = new Map((proj.elements || []).map((e) => [e.id, e]));
    const legendByKey = new Map((this.lastLegendEntries || []).map((it) => [`${it.kind}:${it.id}`, it]));

    const distToSeg = (px, py, x1, y1, x2, y2) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-9) return Math.hypot(px - x1, py - y1);
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };

    const hits = [];

    // 1. Elements (including internal ring gears)
    for (const el of proj.elements || []) {
      const shaft = shaftsById.get(el.shaftId);
      if (!shaft) continue;
      let box = getElement2DBox(el, shaftsById, proj);
      if (!box) {
        // Internal ring gear fallback box
        const pos = getElementWorldPos(el, shaftsById);
        const r = Math.max(12, getPitchDiameter(el) / 2);
        const hw = Math.max(6, (Number(el.faceWidth) || 36) / 2);
        const rad = (getShaftAngle2D(shaft) * Math.PI) / 180;
        const wxHalf = hw * Math.abs(Math.cos(rad)) + r * Math.abs(Math.sin(rad));
        const wyHalf = hw * Math.abs(Math.sin(rad)) + r * Math.abs(Math.cos(rad));
        box = { x1: pos.x - wxHalf, x2: pos.x + wxHalf, y1: pos.y - wyHalf, y2: pos.y + wyHalf, cx: pos.x, cy: pos.y };
      }
      if (wx >= box.x1 - pad && wx <= box.x2 + pad && wy >= box.y1 - pad && wy <= box.y2 + pad) {
        const area = Math.max(1, (box.x2 - box.x1) * (box.y2 - box.y1));
        const dist = Math.hypot(wx - box.cx, wy - box.cy);
        const leg = legendByKey.get(`element:${el.id}`);
        hits.push({
          kind: 'element',
          id: el.id,
          code: leg?.code || 'E',
          badgeCls: leg?.badgeCls || '',
          name: el.name,
          meta: leg?.meta || `z=${el.z} mm`,
          tier: 1,
          sortKey: area + dist * 20
        });
      }
    }

    // 2. Shafts
    for (const s of proj.shafts || []) {
      const len = getShaftTotalLength(s);
      const rad = (getShaftAngle2D(s) * Math.PI) / 180;
      const ex = s.x + len * Math.cos(rad);
      const ey = s.y + len * Math.sin(rad);
      const maxR = Math.max(14, ...((s.segments || []).map((seg) => (Number(seg.od) || 40) / 2)));
      const d = distToSeg(wx, wy, s.x, s.y, ex, ey);
      if (d <= maxR + pad) {
        const leg = legendByKey.get(`shaft:${s.id}`);
        hits.push({
          kind: 'shaft',
          id: s.id,
          code: leg?.code || 'S',
          badgeCls: 'b-shaft',
          name: s.name,
          meta: leg?.meta || `L=${len} mm`,
          tier: 2,
          sortKey: d
        });
      }
    }

    // 3. Meshes
    for (const m of proj.meshes || []) {
      const g1 = elementsById.get(m.gear1Id);
      const g2 = elementsById.get(m.gear2Id);
      if (!g1 || !g2) continue;
      const p1 = getElementWorldPos(g1, shaftsById);
      const p2 = getElementWorldPos(g2, shaftsById);
      const d = distToSeg(wx, wy, p1.x, p1.y, p2.x, p2.y);
      if (d <= 18 + pad) {
        const leg = legendByKey.get(`mesh:${m.id}`);
        hits.push({
          kind: 'mesh',
          id: m.id,
          code: leg?.code || 'M',
          badgeCls: 'b-mesh',
          name: m.name,
          meta: leg?.meta || m.meshType,
          tier: 3,
          sortKey: d
        });
      }
    }

    // 4. Planetary stages
    for (const st of proj.planetaryStages || []) {
      const pinShaft = shaftsById.get(st.planetPinShaftId);
      const carShaft = shaftsById.get(st.carrierShaftId);
      const sunEl = elementsById.get(st.sunElementId);
      const planEl = elementsById.get(st.planetElementId);
      const ringEl = elementsById.get(st.ringElementId);
      let dMin = Infinity;
      if (pinShaft && carShaft) {
        const pinEndX = pinShaft.x + getShaftTotalLength(pinShaft);
        dMin = Math.min(
          dMin,
          distToSeg(wx, wy, pinEndX, pinShaft.y, carShaft.x + 12, pinShaft.y),
          distToSeg(wx, wy, carShaft.x + 12, pinShaft.y, carShaft.x + 12, carShaft.y)
        );
      }
      for (const el of [sunEl, planEl, ringEl]) {
        if (!el) continue;
        const p = getElementWorldPos(el, shaftsById);
        dMin = Math.min(dMin, Math.hypot(wx - p.x, wy - p.y));
      }
      if (dMin <= 45 + pad) {
        const leg = legendByKey.get(`planetary:${st.id}`);
        hits.push({
          kind: 'planetary',
          id: st.id,
          code: leg?.code || 'P',
          badgeCls: 'b-plan',
          name: st.name,
          meta: leg?.meta || `×${st.numPlanets}`,
          tier: 3,
          sortKey: dMin + 10
        });
      }
    }

    // 5. Groups
    for (const grp of proj.groups || []) {
      const gShafts = (grp.shaftIds || []).map((sid) => shaftsById.get(sid)).filter(Boolean);
      if (gShafts.length === 0) continue;
      let gx1 = Infinity, gy1 = Infinity, gx2 = -Infinity, gy2 = -Infinity;
      for (const s of gShafts) {
        const len = getShaftTotalLength(s);
        const rad = (getShaftAngle2D(s) * Math.PI) / 180;
        const ex = s.x + len * Math.cos(rad);
        const ey = s.y + len * Math.sin(rad);
        gx1 = Math.min(gx1, s.x - 42, ex - 42);
        gx2 = Math.max(gx2, s.x + 42, ex + 42);
        gy1 = Math.min(gy1, s.y - 48, ey - 48);
        gy2 = Math.max(gy2, s.y + 48, ey + 48);
      }
      if (wx >= gx1 && wx <= gx2 && wy >= gy1 && wy <= gy2) {
        hits.push({
          kind: 'group',
          id: grp.id,
          code: 'GRP',
          badgeCls: 'b-shaft',
          name: grp.name,
          meta: grp.locked ? 'Locked Group' : 'Group',
          tier: 4,
          sortKey: 0
        });
      }
    }

    hits.sort((a, b) => (a.tier - b.tier) || (a.sortKey - b.sortKey));
    return hits;
  }

  _openPickMenu(clientX, clientY) {
    if (!this._pickMenuEl) return;
    const w = this.screenToWorld(clientX, clientY);
    const items = this.getItemsAtWorldPoint(w.x, w.y, 14);
    if (items.length === 0) {
      this.closePickMenu();
      return;
    }

    this._pickMenuEl.innerHTML = `
      <div class="pick-menu-head">
        <span>Select at Cursor</span>
        <span>${items.length}</span>
      </div>
      <div class="pick-menu-list">
        ${items.map((it) => {
          const isSel = this.store.isSelected(it.kind, it.id);
          return `
            <div class="pick-menu-row ${isSel ? 'is-selected' : ''}" data-pick-kind="${it.kind}" data-pick-id="${it.id}">
              <span class="legend-bubble ${it.badgeCls}">${escapeXml(it.code)}</span>
              <div style="min-width:0;flex:1;">
                <div class="legend-desc">${escapeXml(it.name)}</div>
                <div class="legend-meta">${escapeXml(it.meta)}</div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    this._pickMenuEl.classList.remove('hidden');

    // Position menu inside wrapper, clamped to viewport edges
    const wRect = this.wrapper.getBoundingClientRect();
    let left = clientX - wRect.left + 6;
    let top = clientY - wRect.top + 6;
    const mW = this._pickMenuEl.offsetWidth || 240;
    const mH = this._pickMenuEl.offsetHeight || 180;
    if (left + mW > wRect.width - 8) left = Math.max(8, wRect.width - mW - 8);
    if (top + mH > wRect.height - 8) top = Math.max(8, wRect.height - mH - 8);
    this._pickMenuEl.style.left = `${Math.round(left)}px`;
    this._pickMenuEl.style.top = `${Math.round(top)}px`;

    this._pickMenuEl.querySelectorAll('.pick-menu-row').forEach((row) => {
      const selObj = { kind: row.dataset.pickKind, id: row.dataset.pickId };
      row.addEventListener('mouseenter', () => {
        this._hoverPick = selObj;
        this._updateDropPreviewOverlay();
      });
      row.addEventListener('mouseleave', () => {
        if (this._hoverPick?.kind === selObj.kind && this._hoverPick?.id === selObj.id) {
          this._hoverPick = null;
          this._updateDropPreviewOverlay();
        }
      });
      row.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (ev.ctrlKey || ev.metaKey) {
          this.store.toggleSelection(selObj);
          row.classList.toggle('is-selected', this.store.isSelected(selObj.kind, selObj.id));
        } else {
          this.store.setSelection(selObj);
          this.closePickMenu();
        }
      });
      row.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        this.closePickMenu();
        if (this.callbacks.onOpenDetailed) {
          const proj = this.store.project;
          const item = selObj.kind === 'shaft' ? proj.shafts.find((s) => s.id === selObj.id)
            : selObj.kind === 'mesh' ? proj.meshes.find((m) => m.id === selObj.id)
            : selObj.kind === 'planetary' ? proj.planetaryStages.find((p) => p.id === selObj.id)
            : proj.elements.find((e) => e.id === selObj.id);
          if (item) this._openDetailedOrMeshPicker(selObj.kind, item, ev.clientX, ev.clientY);
        }
      });
    });
  }

  _openDetailedOrMeshPicker(kind, item, clientX, clientY) {
    if (!this.callbacks.onOpenDetailed || !item) return;
    if (kind === 'element' && (item.type === 'cylindrical_gear' || item.type === 'bevel_gear')) {
      const proj = this.store.project;
      const gearMeshes = (proj.meshes || []).filter((m) => m.gear1Id === item.id || m.gear2Id === item.id);
      if (gearMeshes.length > 1) {
        this._openMeshPickerMenu(item, gearMeshes, clientX, clientY);
        return;
      }
    }
    this.callbacks.onOpenDetailed({ kind, item });
  }

  _openMeshPickerMenu(gear, gearMeshes, clientX, clientY) {
    if (!this._pickMenuEl) return;
    const proj = this.store.project;
    const elementsById = new Map((proj.elements || []).map((e) => [e.id, e]));
    const meshCodeById = new Map((proj.meshes || []).map((m, idx) => [m.id, `M${idx + 1}`]));

    const rowsHtml = gearMeshes.map((m) => {
      const code = meshCodeById.get(m.id) || 'M';
      const partnerId = m.gear1Id === gear.id ? m.gear2Id : m.gear1Id;
      const partner = elementsById.get(partnerId);
      const pairStr = partner ? `${gear.teeth}T / ${partner.teeth}T` : '';
      const label = partner ? `${m.name} (${partner.name})` : m.name;
      return `
        <button type="button" class="pick-menu-row" data-mesh-pick-id="${m.id}">
          <span class="pick-menu-code">${code}</span>
          <span class="pick-menu-main">
            <span class="pick-menu-name">${label}</span>
            <span class="pick-menu-sub">${pairStr ? `${pairStr} · ` : ''}Open Calculator ↗</span>
          </span>
        </button>
      `;
    }).join('');

    this._pickMenuEl.innerHTML = `
      <div class="pick-menu-head">
        <span>Open Mesh for ${gear.name}</span>
        <span>${gearMeshes.length}</span>
      </div>
      <div class="pick-menu-list">${rowsHtml}</div>
    `;
    this._pickMenuEl.classList.remove('hidden');

    const wRect = this.wrapper.getBoundingClientRect();
    let left = clientX - wRect.left + 6;
    let top = clientY - wRect.top + 6;
    const mW = this._pickMenuEl.offsetWidth || 260;
    const mH = this._pickMenuEl.offsetHeight || 120;
    if (left + mW > wRect.width - 8) left = Math.max(8, wRect.width - mW - 8);
    if (top + mH > wRect.height - 8) top = Math.max(8, wRect.height - mH - 8);
    this._pickMenuEl.style.left = `${Math.round(left)}px`;
    this._pickMenuEl.style.top = `${Math.round(top)}px`;

    this._pickMenuEl.querySelectorAll('[data-mesh-pick-id]').forEach((row) => {
      const mId = row.dataset.meshPickId;
      const selObj = { kind: 'mesh', id: mId };
      row.addEventListener('mouseenter', () => {
        this._hoverPick = selObj;
        this._updateDropPreviewOverlay();
      });
      row.addEventListener('mouseleave', () => {
        if (this._hoverPick?.kind === 'mesh' && this._hoverPick?.id === mId) {
          this._hoverPick = null;
          this._updateDropPreviewOverlay();
        }
      });
      row.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.closePickMenu();
        const mesh = (this.store.project.meshes || []).find((x) => x.id === mId);
        if (mesh && this.callbacks.onOpenDetailed) {
          this.callbacks.onOpenDetailed({ kind: 'mesh', item: mesh });
        }
      });
    });
  }

  _renderHoverPickOverlay() {
    if (!this._hoverPick) return '';
    const { kind, id } = this._hoverPick;
    const proj = this.store.project;
    const shaftsById = new Map((proj.shafts || []).map((s) => [s.id, s]));
    const elementsById = new Map((proj.elements || []).map((e) => [e.id, e]));

    if (kind === 'element') {
      const el = elementsById.get(id);
      if (!el) return '';
      const shaft = shaftsById.get(el.shaftId);
      if (!shaft) return '';
      let box = getElement2DBox(el, shaftsById, proj);
      if (!box) {
        const pos = getElementWorldPos(el, shaftsById);
        const r = Math.max(12, getPitchDiameter(el) / 2);
        const hw = Math.max(6, (Number(el.faceWidth) || 36) / 2);
        box = { x1: pos.x - hw, x2: pos.x + hw, y1: pos.y - r, y2: pos.y + r };
      }
      const pad = 6;
      return `<rect x="${box.x1 - pad}" y="${box.y1 - pad}" width="${(box.x2 - box.x1) + pad * 2}" height="${(box.y2 - box.y1) + pad * 2}" rx="6"
        fill="rgba(255,128,13,0.16)" stroke="#ff800d" stroke-width="2.4" stroke-dasharray="6,3" pointer-events="none"/>`;
    }

    if (kind === 'shaft') {
      const s = shaftsById.get(id);
      if (!s) return '';
      const len = getShaftTotalLength(s);
      const rot = getShaftAngle2D(s);
      const maxR = Math.max(16, ...((s.segments || []).map((seg) => (Number(seg.od) || 40) / 2)));
      return `<g transform="translate(${s.x}, ${s.y}) rotate(${rot})" pointer-events="none">
        <rect x="-6" y="${-maxR - 6}" width="${len + 12}" height="${(maxR + 6) * 2}" rx="6"
              fill="rgba(255,128,13,0.12)" stroke="#ff800d" stroke-width="2.2" stroke-dasharray="7,4"/>
      </g>`;
    }

    if (kind === 'mesh') {
      const m = (proj.meshes || []).find((x) => x.id === id);
      const g1 = m ? elementsById.get(m.gear1Id) : null;
      const g2 = m ? elementsById.get(m.gear2Id) : null;
      if (!g1 || !g2) return '';
      const p1 = getElementWorldPos(g1, shaftsById);
      const p2 = getElementWorldPos(g2, shaftsById);
      return `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"
        stroke="#ff800d" stroke-width="3.2" stroke-dasharray="7,4" pointer-events="none"/>`;
    }

    if (kind === 'planetary') {
      const st = (proj.planetaryStages || []).find((x) => x.id === id);
      if (!st) return '';
      const pinShaft = shaftsById.get(st.planetPinShaftId);
      const carShaft = shaftsById.get(st.carrierShaftId);
      if (!pinShaft || !carShaft) return '';
      const pinEndX = pinShaft.x + getShaftTotalLength(pinShaft);
      return `<path d="M ${pinEndX} ${pinShaft.y} L ${carShaft.x + 12} ${pinShaft.y} L ${carShaft.x + 12} ${carShaft.y}"
        fill="none" stroke="#ff800d" stroke-width="4" stroke-linejoin="round" pointer-events="none"/>`;
    }

    return '';
  }

  setPlaceMode(paletteType) {
    this.placeModeType = this.placeModeType === paletteType ? null : paletteType;
    if (this.placeModeType) {
      this.placeStructure = null;
      this._structurePreview = null;
      if (this.callbacks.onPlaceStructureChange) this.callbacks.onPlaceStructureChange(null);
    }
    this.wrapper.classList.toggle('is-placing', Boolean(this.placeModeType || this.placeStructure));
    if (!this.placeModeType) {
      this._dropPreview = null;
      this._updateDropPreviewOverlay();
    }
    if (this.callbacks.onPlaceModeChange) {
      this.callbacks.onPlaceModeChange(this.placeModeType);
    }
  }

  setPlaceStructure(spec) {
    const sameKind = spec && this.placeStructure && spec.kind === this.placeStructure.kind && spec.kind !== 'group';
    this.placeStructure = sameKind ? null : (spec || null);
    if (this.placeStructure) {
      this.placeModeType = null;
      this._dropPreview = null;
      if (this.callbacks.onPlaceModeChange) this.callbacks.onPlaceModeChange(null);
    } else {
      this._structurePreview = null;
    }
    this.wrapper.classList.toggle('is-placing', Boolean(this.placeModeType || this.placeStructure));
    this._updateDropPreviewOverlay();
    if (this.callbacks.onPlaceStructureChange) {
      this.callbacks.onPlaceStructureChange(this.placeStructure);
    }
  }

  setGlobalLabelScale(scale) {
    this.globalLabelScale = Math.max(0.65, Math.min(2.0, Number(scale) || 1.0));
    this.render();
  }

  screenToWorld(clientX, clientY) {
    const rect = this.svg.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(1, rect.width);
    const ny = (clientY - rect.top) / Math.max(1, rect.height);
    return {
      x: this.viewBox.x + nx * this.viewBox.w,
      y: this.viewBox.y + ny * this.viewBox.h
    };
  }

  fitToView() {
    const { shafts } = this.store.project;
    if (!shafts.length) {
      this.viewBox = { x: -40, y: -30, w: 720, h: 620 };
      this.render();
      return;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of shafts) {
      const len = getShaftTotalLength(s);
      const maxHalf = Math.max(115, ...((s.segments || []).map((seg) => (Number(seg.od) || 40) / 2 + 45)));
      if (s.orientation === 'vertical') {
        minX = Math.min(minX, s.x - maxHalf);
        maxX = Math.max(maxX, s.x + maxHalf);
        minY = Math.min(minY, s.y - 65);
        maxY = Math.max(maxY, s.y + len + 80);
      } else {
        minX = Math.min(minX, s.x - 85);
        maxX = Math.max(maxX, s.x + len + 95);
        minY = Math.min(minY, s.y - maxHalf);
        maxY = Math.max(maxY, s.y + maxHalf);
      }
    }

    const padX = 50;
    const padY = 45;
    const bw = Math.max(360, maxX - minX + padX * 2);
    const bh = Math.max(280, maxY - minY + padY * 2);

    const rect = this.svg.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1.45;
    let vw = bw;
    let vh = bh;
    if (vw / vh < aspect) {
      vw = vh * aspect;
    } else {
      vh = vw / aspect;
    }

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    this.viewBox = { x: cx - vw / 2, y: cy - vh / 2, w: vw, h: vh };
    this.render();
  }

  zoomBy(factor, clientX = null, clientY = null) {
    const pivot = clientX !== null
      ? this.screenToWorld(clientX, clientY)
      : { x: this.viewBox.x + this.viewBox.w / 2, y: this.viewBox.y + this.viewBox.h / 2 };

    const newW = Math.max(180, Math.min(2800, this.viewBox.w * factor));
    const newH = Math.max(140, Math.min(2200, this.viewBox.h * factor));
    const ratioW = newW / this.viewBox.w;
    const ratioH = newH / this.viewBox.h;

    this.viewBox.x = pivot.x - (pivot.x - this.viewBox.x) * ratioW;
    this.viewBox.y = pivot.y - (pivot.y - this.viewBox.y) * ratioH;
    this.viewBox.w = newW;
    this.viewBox.h = newH;
    this.render();
  }

  /**
   * Update ONLY the drop-preview overlay group without replacing svg.innerHTML,
   * so HTML5 dragover/drop never breaks or fires spurious dragleave events!
   */
  _updateDropPreviewOverlay() {
    const layer = this.svg.querySelector('#gbx-drop-layer');
    if (!layer) return;

    if (this._marquee) {
      const m = this._marquee;
      const x = Math.min(m.startWorld.x, m.curWorld.x);
      const y = Math.min(m.startWorld.y, m.curWorld.y);
      const w = Math.abs(m.curWorld.x - m.startWorld.x);
      const h = Math.abs(m.curWorld.y - m.startWorld.y);
      layer.innerHTML = `
        <rect x="${x}" y="${y}" width="${w}" height="${h}"
              fill="rgba(255,128,13,0.14)" stroke="#ff800d" stroke-width="1.8"
              stroke-dasharray="5,3" pointer-events="none"/>
      `;
      return;
    }

    if (this._structurePreview && this.placeStructure) {
      const sp = this._structurePreview;
      const spec = this.placeStructure;
      let ghost = '';
      if (spec.kind === 'shaft') {
        ghost = `
          <rect x="${sp.x - 130}" y="${sp.y - 22}" width="260" height="44" rx="2"
                fill="rgba(255,128,13,0.12)" stroke="#ff800d" stroke-width="1.8" stroke-dasharray="5,3"/>
          <line x1="${sp.x - 144}" y1="${sp.y}" x2="${sp.x + 144}" y2="${sp.y}" stroke="#ff800d" stroke-width="1.2" stroke-dasharray="8,3,2,3"/>
        `;
      } else if (spec.kind === 'planetary') {
        // Sun (left), Carrier (right), Ring (concentric), Planet pin (above)
        const sx = sp.x - 190;
        const sy = sp.y;
        ghost = `
          <rect x="${sx - 12}" y="${sy - 155}" width="405" height="310" rx="8"
                fill="rgba(255,128,13,0.08)" stroke="#ff800d" stroke-width="1.6" stroke-dasharray="6,3"/>
          <rect x="${sx}" y="${sy - 20}" width="180" height="40" fill="rgba(255,128,13,0.16)" stroke="#ff800d" stroke-width="1.5"/>
          <rect x="${sx + 200}" y="${sy - 22}" width="180" height="44" fill="rgba(255,128,13,0.16)" stroke="#ff800d" stroke-width="1.5"/>
          <rect x="${sx + 105}" y="${sy - 108}" width="95" height="32" fill="rgba(255,128,13,0.16)" stroke="#ff800d" stroke-width="1.5"/>
          <rect x="${sx + 128}" y="${sy - 146}" width="44" height="292" fill="none" stroke="#ff800d" stroke-width="1.5" stroke-dasharray="4,3"/>
        `;
      } else if (spec.kind === 'group' && spec.parsedGroup) {
        const gShafts = spec.parsedGroup.shafts || [];
        let gx1 = 0, gy1 = 0, gx2 = 220, gy2 = 80;
        if (gShafts.length > 0) {
          gx1 = Infinity; gy1 = Infinity; gx2 = -Infinity; gy2 = -Infinity;
          for (const s of gShafts) {
            const len = getShaftTotalLength(s);
            const rad = (getShaftAngle2D(s) * Math.PI) / 180;
            const ex = (Number(s.x) || 0) + len * Math.cos(rad);
            const ey = (Number(s.y) || 0) + len * Math.sin(rad);
            gx1 = Math.min(gx1, (Number(s.x) || 0) - 30, ex - 30);
            gx2 = Math.max(gx2, (Number(s.x) || 0) + 30, ex + 30);
            gy1 = Math.min(gy1, (Number(s.y) || 0) - 36, ey - 36);
            gy2 = Math.max(gy2, (Number(s.y) || 0) + 36, ey + 36);
          }
        }
        const cx = (gx1 + gx2) / 2;
        const cy = (gy1 + gy2) / 2;
        const ox = sp.x - cx;
        const oy = sp.y - cy;
        const shaftGhosts = gShafts.map((s) => {
          const len = getShaftTotalLength(s);
          const rot = getShaftAngle2D(s);
          return `<g transform="translate(${(Number(s.x) || 0) + ox}, ${(Number(s.y) || 0) + oy}) rotate(${rot})">
            <rect x="0" y="-16" width="${len}" height="32" fill="rgba(255,128,13,0.16)" stroke="#ff800d" stroke-width="1.4"/>
          </g>`;
        }).join('');
        ghost = `
          <rect x="${gx1 + ox}" y="${gy1 + oy}" width="${Math.max(40, gx2 - gx1)}" height="${Math.max(40, gy2 - gy1)}" rx="8"
                fill="rgba(255,128,13,0.08)" stroke="#ff800d" stroke-width="1.8" stroke-dasharray="6,3"/>
          ${shaftGhosts}
        `;
      }

      const tagText = `Place ${spec.label || spec.kind} @ (${Math.round(sp.x)}, ${Math.round(sp.y)})`;
      const tagW = Math.max(130, tagText.length * 5.8 + 16);
      layer.innerHTML = `
        <g pointer-events="none">
          ${ghost}
          <circle cx="${sp.x}" cy="${sp.y}" r="4.5" fill="#ff800d"/>
          <rect x="${sp.x + 12}" y="${sp.y - 26}" width="${tagW}" height="20" rx="3" fill="#1b1f26" opacity="0.92"/>
          <text x="${sp.x + 12 + tagW / 2}" y="${sp.y - 13}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#ff800d">
            ${escapeXml(tagText)}
          </text>
        </g>
      `;
      return;
    }

    if (this._hoverPick) {
      layer.innerHTML = this._renderHoverPickOverlay();
      return;
    }

    if (!this._dropPreview) {
      layer.innerHTML = '';
      return;
    }
    const p = this._dropPreview;
    layer.innerHTML = `
      <g pointer-events="none">
        <circle cx="${p.x}" cy="${p.y}" r="15"
                fill="rgba(255,128,13,0.22)" stroke="#ff800d" stroke-width="2.2" stroke-dasharray="4,2"/>
        <line x1="${p.x - 20}" y1="${p.y}" x2="${p.x + 20}" y2="${p.y}" stroke="#ff800d" stroke-width="1.6"/>
        <line x1="${p.x}" y1="${p.y - 20}" x2="${p.x}" y2="${p.y + 20}" stroke="#ff800d" stroke-width="1.6"/>
        <rect x="${p.x + 14}" y="${p.y - 24}" width="118" height="20" rx="3" fill="#1b1f26" opacity="0.92"/>
        <text x="${p.x + 73}" y="${p.y - 11}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#ff800d">
          Place @ z=${p.z} mm
        </text>
      </g>
    `;
  }

  _bindEvents() {
    // Right-click: CAD "Select at Cursor" popup for buried / overlapping components
    this.svg.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.placeModeType || this.placeStructure) {
        this.setPlaceMode(null);
        this.setPlaceStructure(null);
        return;
      }
      this._openPickMenu(e.clientX, e.clientY);
    });

    // Wheel zoom
    this.svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.closePickMenu();
      const factor = e.deltaY > 0 ? 1.12 : 0.89;
      this.zoomBy(factor, e.clientX, e.clientY);
    }, { passive: false });

    // Pointer down: place mode, double-click detection (immune to SVG re-renders!), drag label/element/shaft, or pan
    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 2) this.closePickMenu();
      // Click-to-Place Structure mode (shaft, bevel shaft, planetary stage, or group)
      if (this.placeStructure && e.button === 0) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        const px = snapGrid(w.x, 5);
        const py = snapGrid(w.y, 5);
        if (this.callbacks.onPlaceStructure) {
          this.callbacks.onPlaceStructure(this.placeStructure, px, py);
          if (!e.shiftKey) this.setPlaceStructure(null);
        }
        return;
      }

      // Click-to-Place Element mode
      if (this.placeModeType && e.button === 0) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        const hit = findNearestShaftDrop(this.store.project.shafts, w.x, w.y, 90);
        if (hit && this.callbacks.onDropElement) {
          this.callbacks.onDropElement(this.placeModeType, hit.shaft.id, hit.z, hit);
          if (!e.shiftKey) this.setPlaceMode(null);
        }
        return;
      }

      if (e.button === 1 || (e.button === 0 && e.altKey)) {
        this._panState = { startX: e.clientX, startY: e.clientY, origVB: { ...this.viewBox } };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }

      if (e.button !== 0) return;

      // Shift + Drag anywhere starts a Marquee Selection Box
      if (e.shiftKey) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this._marquee = { startWorld: w, curWorld: w, additive: Boolean(e.ctrlKey || e.metaKey) };
        this._updateDropPreviewOverlay();
        this.svg.setPointerCapture(e.pointerId);
        return;
      }

      const isCtrl = Boolean(e.ctrlKey || e.metaKey);

      // Identify semantic target before any re-render occurs
      const labelNode = e.target.closest('[data-label-kind]');
      const elNode = !labelNode ? e.target.closest('[data-element-id]') : null;
      const meshNode = !labelNode && !elNode ? e.target.closest('[data-mesh-id]') : null;
      const planNode = !labelNode && !elNode && !meshNode ? e.target.closest('[data-planetary-id]') : null;
      const shaftNode = !labelNode && !elNode && !meshNode && !planNode ? e.target.closest('[data-shaft-id]') : null;
      const groupNode = !labelNode && !elNode && !meshNode && !planNode && !shaftNode ? e.target.closest('[data-group-id]') : null;

      let hitKind = 'bg';
      let hitId = '';
      if (labelNode) { hitKind = labelNode.dataset.labelKind; hitId = labelNode.dataset.labelId; }
      else if (elNode) { hitKind = 'element'; hitId = elNode.dataset.elementId; }
      else if (meshNode) { hitKind = 'mesh'; hitId = meshNode.dataset.meshId; }
      else if (planNode) { hitKind = 'planetary'; hitId = planNode.dataset.planetaryId; }
      else if (shaftNode) { hitKind = 'shaft'; hitId = shaftNode.dataset.shaftId; }
      else if (groupNode) { hitKind = 'group'; hitId = groupNode.dataset.groupId; }

      // If clicked item belongs to a locked Group (and not currently in Edit Mode), intercept at the Group level!
      const ownerGroup = hitKind !== 'bg' ? this.store.getGroupFor(hitKind, hitId) : null;
      const isEditingThisGroup = Boolean(ownerGroup && this.store.editingGroupId === ownerGroup.id);
      if (ownerGroup && ownerGroup.locked && !isEditingThisGroup) {
        const grpHitKey = `group:${ownerGroup.id}`;
        const now = performance.now();
        const isGrpDblClick = this._lastClick
          && this._lastClick.hitKey === grpHitKey
          && (now - this._lastClick.time) < 380
          && Math.hypot(e.clientX - this._lastClick.x, e.clientY - this._lastClick.y) < 10;
        if (isGrpDblClick) {
          this._lastClick = null;
          this.store.setEditingGroup(ownerGroup.id);
          return;
        }
        this._lastClick = { time: now, x: e.clientX, y: e.clientY, hitKey: grpHitKey };
        this.store.setSelection({ kind: 'group', id: ownerGroup.id });
        const grpShafts = (ownerGroup.shaftIds || []).map((sid) => {
          const s = this.store.project.shafts.find((x) => x.id === sid);
          return s ? { id: s.id, origX: s.x, origY: s.y } : null;
        }).filter(Boolean);
        this._dragState = {
          kind: 'locked_group',
          groupId: ownerGroup.id,
          hitKind: 'group',
          id: ownerGroup.id,
          startWorld: this.screenToWorld(e.clientX, e.clientY),
          ctrlMode: isCtrl,
          duplicated: false,
          items: { shafts: grpShafts, elements: [] },
          moved: false
        };
        this.svg.setPointerCapture(e.pointerId);
        return;
      }

      // Clicking directly on the group frame header while editing selects the group itself
      if (hitKind === 'group' && ownerGroup) {
        this.store.setSelection({ kind: 'group', id: ownerGroup.id });
        return;
      }

      const hitKey = `${hitKind}:${hitId}`;
      const now = performance.now();
      const isDblClick = this._lastClick
        && this._lastClick.hitKey === hitKey
        && (now - this._lastClick.time) < 380
        && Math.hypot(e.clientX - this._lastClick.x, e.clientY - this._lastClick.y) < 10;

      if (isDblClick) {
        this._lastClick = null;
        if (hitKind === 'bg') {
          this.fitToView();
          return;
        }
        if (this.callbacks.onOpenDetailed) {
          const proj = this.store.project;
          const item = hitKind === 'shaft' ? proj.shafts.find((s) => s.id === hitId)
            : hitKind === 'mesh' ? proj.meshes.find((m) => m.id === hitId)
            : hitKind === 'planetary' ? proj.planetaryStages.find((p) => p.id === hitId)
            : proj.elements.find((x) => x.id === hitId);
          if (item) this._openDetailedOrMeshPicker(hitKind, item, e.clientX, e.clientY);
        }
        return;
      }

      this._lastClick = { time: now, x: e.clientX, y: e.clientY, hitKey };

      // 1. Draggable Label (highest priority on top layer: shaft, element, mesh, or planetary!)
      if (labelNode) {
        const kind = labelNode.dataset.labelKind;
        const id = labelNode.dataset.labelId;
        this.store.setSelection({ kind, id });
        let item = null;
        if (kind === 'shaft') item = this.store.project.shafts.find((s) => s.id === id);
        else if (kind === 'element') item = this.store.project.elements.find((x) => x.id === id);
        else if (kind === 'mesh') item = this.store.project.meshes.find((m) => m.id === id);
        else if (kind === 'planetary') item = this.store.project.planetaryStages.find((p) => p.id === id);

        if (item) {
          const origOff = item.labelOffset || { dx: 0, dy: 0 };
          this._dragState = {
            kind: 'label',
            targetKind: kind,
            id,
            startWorld: this.screenToWorld(e.clientX, e.clientY),
            origDx: origOff.dx || 0,
            origDy: origOff.dy || 0,
            moved: false
          };
          this.svg.setPointerCapture(e.pointerId);
        }
        return;
      }

      // 2. Element
      if (elNode) {
        const id = elNode.dataset.elementId;
        const el = this.store.project.elements.find((x) => x.id === id);
        if (el) {
          if (!isCtrl && !this.store.isSelected('element', id)) {
            this.store.setSelection({ kind: 'element', id });
          }
          const sel = this.store.multiSelection;
          const isGroupDrag = !isCtrl && sel.length > 1 && this.store.isSelected('element', id);
          this._dragState = {
            kind: isGroupDrag ? 'group' : 'element',
            hitKind: 'element',
            id,
            shaftId: el.shaftId,
            startWorld: this.screenToWorld(e.clientX, e.clientY),
            origZ: el.z,
            ctrlMode: isCtrl,
            duplicated: false,
            items: isGroupDrag ? this._snapshotSelectedItems() : null,
            moved: false
          };
          this.svg.setPointerCapture(e.pointerId);
        }
        return;
      }

      // 3. Mesh badge
      if (meshNode) {
        const selObj = { kind: 'mesh', id: meshNode.dataset.meshId };
        if (isCtrl) this.store.toggleSelection(selObj);
        else this.store.setSelection(selObj);
        return;
      }

      // 4. Planetary badge
      if (planNode) {
        const selObj = { kind: 'planetary', id: planNode.dataset.planetaryId };
        if (isCtrl) this.store.toggleSelection(selObj);
        else this.store.setSelection(selObj);
        return;
      }

      // 5. Shaft
      if (shaftNode) {
        const id = shaftNode.dataset.shaftId;
        const shaft = this.store.project.shafts.find((s) => s.id === id);
        if (shaft) {
          if (!isCtrl && !this.store.isSelected('shaft', id)) {
            this.store.setSelection({ kind: 'shaft', id });
          }
          const sel = this.store.multiSelection;
          const isGroupDrag = !isCtrl && sel.length > 1 && this.store.isSelected('shaft', id);
          this._dragState = {
            kind: isGroupDrag ? 'group' : 'shaft',
            hitKind: 'shaft',
            id,
            startWorld: this.screenToWorld(e.clientX, e.clientY),
            origX: shaft.x,
            origY: shaft.y,
            ctrlMode: isCtrl,
            duplicated: false,
            items: isGroupDrag ? this._snapshotSelectedItems() : null,
            moved: false
          };
          this.svg.setPointerCapture(e.pointerId);
        }
        return;
      }

      // 6. Background click -> deselect & pan
      if (!isCtrl) this.store.setSelection(null);
      this._panState = { startX: e.clientX, startY: e.clientY, origVB: { ...this.viewBox } };
      this.svg.setPointerCapture(e.pointerId);
    });

    this.svg.addEventListener('pointermove', (e) => {
      if (this._marquee) {
        this._marquee.curWorld = this.screenToWorld(e.clientX, e.clientY);
        this._updateDropPreviewOverlay();
        return;
      }

      // Live ghost preview when in Click-to-Place Structure mode
      if (this.placeStructure) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this._structurePreview = { x: snapGrid(w.x, 5), y: snapGrid(w.y, 5) };
        this._updateDropPreviewOverlay();
        return;
      }

      // Live snap preview when in Click-to-Place mode
      if (this.placeModeType) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        const hit = findNearestShaftDrop(this.store.project.shafts, w.x, w.y, 90);
        this._dropPreview = hit ? {
          shaftId: hit.shaft.id,
          z: hit.z,
          x: hit.shaft.orientation === 'vertical' ? hit.shaft.x : hit.shaft.x + hit.z,
          y: hit.shaft.orientation === 'vertical' ? hit.shaft.y + hit.z : hit.shaft.y
        } : null;
        this._updateDropPreviewOverlay();
        return;
      }

      if (this._panState) {
        const rect = this.svg.getBoundingClientRect();
        const dx = ((e.clientX - this._panState.startX) / Math.max(1, rect.width)) * this._panState.origVB.w;
        const dy = ((e.clientY - this._panState.startY) / Math.max(1, rect.height)) * this._panState.origVB.h;
        this.viewBox.x = this._panState.origVB.x - dx;
        this.viewBox.y = this._panState.origVB.y - dy;
        this.render();
        return;
      }

      if (this._dragState) {
        const cur = this.screenToWorld(e.clientX, e.clientY);
        const dx = cur.x - this._dragState.startWorld.x;
        const dy = cur.y - this._dragState.startWorld.y;
        const dist = Math.hypot(dx, dy);
        const thresh = this._dragState.ctrlMode ? 5.0 : 2.5;
        if (dist > thresh) this._dragState.moved = true;
        if (!this._dragState.moved) return;

        // Ctrl + Drag: clone selected items ONCE when drag threshold is exceeded, then drag the clones!
        if (this._dragState.ctrlMode && !this._dragState.duplicated) {
          if (this._dragState.kind === 'locked_group') {
            const newGrp = this.store.duplicateGroup(this._dragState.groupId, { dx: 0, dy: 0, recordHistory: false });
            this._dragState.duplicated = true;
            if (newGrp) {
              this._dragState.groupId = newGrp.id;
              this._dragState.items = {
                shafts: (newGrp.shaftIds || []).map((sid) => {
                  const s = this.store.project.shafts.find((x) => x.id === sid);
                  return s ? { id: s.id, origX: s.x, origY: s.y } : null;
                }).filter(Boolean),
                elements: []
              };
            }
          } else {
            if (!this.store.isSelected(this._dragState.hitKind, this._dragState.id)) {
              this.store.setSelection({ kind: this._dragState.hitKind, id: this._dragState.id });
            }
            this.store.duplicateSelection({ dx: 0, dy: 0, recordHistory: false });
            this._dragState.duplicated = true;
            this._dragState.kind = 'group';
            this._dragState.items = this._snapshotSelectedItems();
          }
        }

        if (this._dragState.kind === 'label') {
          const newDx = Math.round(this._dragState.origDx + dx);
          const newDy = Math.round(this._dragState.origDy + dy);
          this.store.commit((proj) => {
            let target = null;
            if (this._dragState.targetKind === 'shaft') target = proj.shafts.find((s) => s.id === this._dragState.id);
            else if (this._dragState.targetKind === 'element') target = proj.elements.find((x) => x.id === this._dragState.id);
            else if (this._dragState.targetKind === 'mesh') target = proj.meshes.find((m) => m.id === this._dragState.id);
            else if (this._dragState.targetKind === 'planetary') target = proj.planetaryStages.find((p) => p.id === this._dragState.id);
            if (target) target.labelOffset = { dx: newDx, dy: newDy };
          }, { recordHistory: false, skipAutoAlign: true });
        } else if ((this._dragState.kind === 'group' || this._dragState.kind === 'locked_group') && this._dragState.items) {
          const snapDx = snapGrid(dx, 5);
          const snapDy = snapGrid(dy, 5);
          const items = this._dragState.items;
          const hasShafts = items.shafts.length > 0;
          this.store.commit((proj) => {
            for (const sRef of items.shafts) {
              const s = proj.shafts.find((x) => x.id === sRef.id);
              if (s) {
                s.x = sRef.origX + snapDx;
                s.y = sRef.origY + snapDy;
              }
            }
            if (hasShafts) {
              enforcePlanetaryCoaxialAlignment(proj, items.shafts.map((s) => s.id));
            }
            for (const eRef of items.elements) {
              const target = proj.elements.find((x) => x.id === eRef.id);
              if (!target) continue;
              // If dragging only standalone element(s) onto another shaft, allow snapping across shafts!
              if (!hasShafts && items.elements.length === 1) {
                const hit = findNearestShaftDrop(proj.shafts, cur.x, cur.y, 70);
                if (hit) {
                  target.shaftId = hit.shaft.id;
                  target.z = hit.z;
                  continue;
                }
              }
              const shaft = proj.shafts.find((s) => s.id === target.shaftId);
              if (!shaft) continue;
              const totalLen = getShaftTotalLength(shaft);
              const rad = (getShaftAngle2D(shaft) * Math.PI) / 180;
              const delta = dx * Math.cos(rad) + dy * Math.sin(rad);
              const allowOffShaft = (target.type === 'power_input' || target.type === 'power_output') && target.hubConnection === 'free';
              const minZ = allowOffShaft ? -160 : 8;
              const maxZ = allowOffShaft ? totalLen + 160 : totalLen - 8;
              target.z = Math.max(minZ, Math.min(maxZ, snapGrid(eRef.origZ + delta, 5)));
            }
          }, { recordHistory: false, skipAutoAlign: true, manualShaftMove: hasShafts });
        } else if (this._dragState.kind === 'element') {
          const shaft = this.store.project.shafts.find((s) => s.id === this._dragState.shaftId);
          if (!shaft) return;
          const totalLen = getShaftTotalLength(shaft);
          const rad = (getShaftAngle2D(shaft) * Math.PI) / 180;
          const delta = dx * Math.cos(rad) + dy * Math.sin(rad);
          const curEl = this.store.project.elements.find((x) => x.id === this._dragState.id);
          const allowOffShaft = curEl && (curEl.type === 'power_input' || curEl.type === 'power_output') && curEl.hubConnection === 'free';
          const minZ = allowOffShaft ? -160 : 8;
          const maxZ = allowOffShaft ? totalLen + 160 : totalLen - 8;
          const newZ = Math.max(minZ, Math.min(maxZ, snapGrid(this._dragState.origZ + delta, 5)));
          this.store.commit((proj) => {
            const target = proj.elements.find((x) => x.id === this._dragState.id);
            if (target) target.z = newZ;
          }, { recordHistory: false });
        } else if (this._dragState.kind === 'shaft') {
          const nx = snapGrid(this._dragState.origX + dx, 5);
          const ny = snapGrid(this._dragState.origY + dy, 5);
          this.store.commit((proj) => {
            const target = proj.shafts.find((s) => s.id === this._dragState.id);
            if (target) {
              target.x = nx;
              target.y = ny;
              enforcePlanetaryCoaxialAlignment(proj, [target.id]);
            }
          }, { recordHistory: false, skipAutoAlign: true, manualShaftMove: true });
        }
      }
    });

    const endDrag = () => {
      if (this._marquee) {
        const m = this._marquee;
        this._marquee = null;
        this._updateDropPreviewOverlay();
        this._applyMarqueeSelection(m);
        return;
      }

      if (this._dragState) {
        if (this._dragState.ctrlMode && !this._dragState.moved) {
          // Ctrl + Click without drag -> toggle item in multiSelection
          this.store.toggleSelection({ kind: this._dragState.hitKind, id: this._dragState.id });
        } else if (this._dragState.moved) {
          this.store.commit(() => {}, { recordHistory: true, skipAutoAlign: true });
        }
      }
      this._panState = null;
      this._dragState = null;
    };
    this.svg.addEventListener('pointerup', endDrag);
    this.svg.addEventListener('pointercancel', endDrag);

    // HTML5 Drag-and-Drop bound to the outer wrapper (never destroyed during dragover!)
    this.wrapper.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      const w = this.screenToWorld(e.clientX, e.clientY);
      const hit = findNearestShaftDrop(this.store.project.shafts, w.x, w.y, 90);
      this._dropPreview = hit ? {
        shaftId: hit.shaft.id,
        z: hit.z,
        x: hit.shaft.orientation === 'vertical' ? hit.shaft.x : hit.shaft.x + hit.z,
        y: hit.shaft.orientation === 'vertical' ? hit.shaft.y + hit.z : hit.shaft.y
      } : null;
      this._updateDropPreviewOverlay();
    });

    this.wrapper.addEventListener('dragleave', (e) => {
      if (!this.wrapper.contains(e.relatedTarget)) {
        this._dropPreview = null;
        this._updateDropPreviewOverlay();
      }
    });

    this.wrapper.addEventListener('drop', (e) => {
      e.preventDefault();
      const paletteType = e.dataTransfer.getData('text/gbx-palette-type')
        || e.dataTransfer.getData('text/plain')
        || window.__gbxDraggingPaletteType;
      const w = this.screenToWorld(e.clientX, e.clientY);
      const hit = findNearestShaftDrop(this.store.project.shafts, w.x, w.y, 90);
      this._dropPreview = null;
      this._updateDropPreviewOverlay();

      if (paletteType && hit && this.callbacks.onDropElement) {
        this.callbacks.onDropElement(paletteType, hit.shaft.id, hit.z, hit);
      }
    });
  }

  _buildElementLabelInfo(el, pos, shaft) {
    const isVert = shaft.orientation === 'vertical';
    let text = el.name;
    let defaultDx = 0;
    let defaultDy = 0;

    if (el.type === 'cylindrical_gear') {
      const r = Math.max(24, Math.min(130, getPitchDiameter(el) * 0.45));
      if (el.gearRole === 'ring' || el.gearRole === 'internal') {
        text = `Zr=${el.teeth}`;
        defaultDy = -(r * 0.45 + 16);
      } else {
        text = `${el.name} (z=${el.teeth})`;
        defaultDy = r + 16;
      }
    } else if (el.type === 'bevel_gear') {
      const r = Math.max(24, Math.min(82, getPitchDiameter(el) * 0.34));
      text = `${el.name} (z=${el.teeth})`;
      if (isVert) {
        defaultDx = r + 42;
        defaultDy = 4;
      } else {
        defaultDy = r + 16;
      }
    } else if (el.type === 'bearing') {
      text = el.name;
      if (isVert) {
        defaultDx = -58;
        defaultDy = 3;
      } else {
        defaultDy = -36;
      }
    } else if (el.type === 'power_input') {
      const unitSys = this.store.project.meta?.unitSystem || 'metric';
      const inRes = (this.store.kinematics.inputs || []).find((i) => i.elementId === el.id);
      const dispPower = inRes ? inRes.powerKW : el.powerKW;
      const dispRPM = inRes ? Math.round(inRes.speedRPM) : el.speedRPM;
      text = `${formatQty(dispPower, 'power', unitSys)} · ${dispRPM} rpm`;
      defaultDx = isVert ? 64 : -18;
      defaultDy = isVert ? -4 : -26;
    } else if (el.type === 'power_output') {
      const unitSys = this.store.project.meta?.unitSystem || 'metric';
      const pct = Number.isFinite(Number(el.powerSplitPct)) ? Number(el.powerSplitPct) : Math.round((Number(el.loadShare) || 1) * 100);
      const outRes = (this.store.kinematics.outputs || []).find((o) => o.elementId === el.id);
      text = outRes ? `${el.name} (${pct}% · ${formatQty(outRes.powerKW, 'power', unitSys)})` : `${el.name} (${pct}%)`;
      defaultDx = 24;
      defaultDy = 24;
    } else if (el.type === 'ground_mount') {
      text = el.name;
      defaultDy = -30;
    } else if (el.type === 'coupling') {
      text = el.name;
      defaultDy = 26;
    }

    const off = el.labelOffset || { dx: 0, dy: 0 };
    const lx = pos.x + defaultDx + (off.dx || 0);
    const ly = pos.y + defaultDy + (off.dy || 0);
    const movedDist = Math.hypot(off.dx || 0, off.dy || 0);
    return { text, lx, ly, anchorX: pos.x, anchorY: pos.y, movedDist };
  }

  _snapshotSelectedItems() {
    const proj = this.store.project;
    const shafts = [];
    const elements = [];
    const selShaftIds = new Set();
    for (const s of this.store.multiSelection) {
      if (s.kind === 'shaft') {
        const obj = proj.shafts.find((x) => x.id === s.id);
        if (obj) {
          shafts.push({ id: obj.id, origX: obj.x, origY: obj.y });
          selShaftIds.add(obj.id);
        }
      }
    }
    for (const s of this.store.multiSelection) {
      if (s.kind === 'element') {
        const obj = proj.elements.find((x) => x.id === s.id);
        if (obj && !selShaftIds.has(obj.shaftId)) {
          elements.push({ id: obj.id, origZ: obj.z, shaftId: obj.shaftId });
        }
      }
    }
    return { shafts, elements };
  }

  _applyMarqueeSelection(m) {
    const xMin = Math.min(m.startWorld.x, m.curWorld.x);
    const xMax = Math.max(m.startWorld.x, m.curWorld.x);
    const yMin = Math.min(m.startWorld.y, m.curWorld.y);
    const yMax = Math.max(m.startWorld.y, m.curWorld.y);
    if (xMax - xMin < 4 && yMax - yMin < 4) return;

    const proj = this.store.project;
    const shaftsById = new Map(proj.shafts.map((s) => [s.id, s]));
    const picked = m.additive ? [...this.store.multiSelection] : [];

    for (const s of proj.shafts) {
      const len = getShaftTotalLength(s);
      const sx1 = s.orientation === 'vertical' ? s.x - 16 : s.x;
      const sx2 = s.orientation === 'vertical' ? s.x + 16 : s.x + len;
      const sy1 = s.orientation === 'vertical' ? s.y : s.y - 16;
      const sy2 = s.orientation === 'vertical' ? s.y + len : s.y + 16;
      if (sx2 >= xMin && sx1 <= xMax && sy2 >= yMin && sy1 <= yMax) {
        picked.push({ kind: 'shaft', id: s.id });
      }
    }

    for (const el of proj.elements) {
      const s = shaftsById.get(el.shaftId);
      if (!s) continue;
      const ex = s.orientation === 'vertical' ? s.x : s.x + (Number(el.z) || 0);
      const ey = s.orientation === 'vertical' ? s.y + (Number(el.z) || 0) : s.y;
      if (ex >= xMin && ex <= xMax && ey >= yMin && ey <= yMax) {
        picked.push({ kind: 'element', id: el.id });
      }
    }

    this.store.setMultiSelection(picked);
  }

  render() {
    const { project, selection, kinematics } = this.store;
    const unitSys = project.meta?.unitSystem || 'metric';
    const shaftsById = new Map(project.shafts.map((s) => [s.id, s]));
    const elementsById = new Map(project.elements.map((e) => [e.id, e]));

    this.svg.setAttribute('viewBox', `${this.viewBox.x} ${this.viewBox.y} ${this.viewBox.w} ${this.viewBox.h}`);

    const gridDefs = `
      <defs>
        <pattern id="gbx-grid-sm" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(27,31,38,0.07)" stroke-width="0.6"/>
        </pattern>
        <pattern id="gbx-grid-lg" width="100" height="100" patternUnits="userSpaceOnUse">
          <rect width="100" height="100" fill="url(#gbx-grid-sm)"/>
          <path d="M 100 0 L 0 0 0 100" fill="none" stroke="rgba(27,31,38,0.14)" stroke-width="1"/>
        </pattern>
      </defs>
    `;

    const gridBg = this.showGrid
      ? `<rect x="${this.viewBox.x - 1000}" y="${this.viewBox.y - 1000}" width="${this.viewBox.w + 2000}" height="${this.viewBox.h + 2000}" fill="url(#gbx-grid-lg)"/>`
      : '';

    // 1. Planetary carrier connector arms & Sun↔Planet / Planet↔Ring mesh lines (badge rendered in top labels layer!)
    const highlightedMemberElIds = new Set();
    const planetarySVG = (project.planetaryStages || []).map((stage) => {
      const sunEl = elementsById.get(stage.sunElementId);
      const planetEl = elementsById.get(stage.planetElementId);
      const ringEl = elementsById.get(stage.ringElementId);
      const pinShaft = shaftsById.get(stage.planetPinShaftId);
      const carrierShaft = shaftsById.get(stage.carrierShaftId);
      if (!pinShaft || !carrierShaft) return '';

      const isSel = this.store.isSelected('planetary', stage.id);
      if (isSel) {
        if (stage.sunElementId) highlightedMemberElIds.add(stage.sunElementId);
        if (stage.planetElementId) highlightedMemberElIds.add(stage.planetElementId);
        if (stage.ringElementId) highlightedMemberElIds.add(stage.ringElementId);
      }

      const stroke = isSel ? '#ff800d' : '#334155';
      const meshStroke = isSel ? '#ff800d' : 'rgba(255,128,13,0.45)';
      const meshWidth = isSel ? 2.2 : 1.3;
      const meshDash = isSel ? '7,4' : '3,3';

      const pinLen = getShaftTotalLength(pinShaft);
      const carLen = getShaftTotalLength(carrierShaft);
      const pinMidX = pinShaft.x + pinLen / 2;
      const carMidX = carrierShaft.x + carLen / 2;
      const carrierOnLeft = carMidX < pinMidX;
      const pinArmX = carrierOnLeft ? pinShaft.x : (pinShaft.x + pinLen);
      const carArmX = carrierOnLeft ? (carrierShaft.x + carLen - 12) : (carrierShaft.x + 12);
      const pinY = pinShaft.y;
      const carY = carrierShaft.y;

      const pSun = sunEl ? getElementWorldPos(sunEl, shaftsById) : null;
      const pPlan = planetEl ? getElementWorldPos(planetEl, shaftsById) : null;
      const pRing = ringEl ? getElementWorldPos(ringEl, shaftsById) : null;

      const sunPlanetLine = pSun
        ? `<line x1="${pSun.x}" y1="${pSun.y}" x2="${pPlan ? pPlan.x : pSun.x}" y2="${pPlan ? pPlan.y : pinY}" stroke="${meshStroke}" stroke-width="${meshWidth}" stroke-dasharray="${meshDash}"/>`
        : '';
      let planetRingLine = '';
      if (pPlan && pRing && ringEl) {
        const rRing = Math.max(12, getPitchDiameter(ringEl) / 2);
        const sideDir = pPlan.y <= pRing.y ? -1 : 1;
        const ringToothY = pRing.y + sideDir * rRing;
        planetRingLine = `<line x1="${pPlan.x}" y1="${pPlan.y}" x2="${pRing.x}" y2="${ringToothY}" stroke="${meshStroke}" stroke-width="${meshWidth}" stroke-dasharray="${meshDash}"/>`;
      }

      return `
        <g class="planetary-link" data-planetary-id="${stage.id}" style="cursor:pointer;">
          <path d="M ${pinArmX} ${pinY} L ${carArmX} ${pinY} L ${carArmX} ${carY}"
                fill="none" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>
          <circle cx="${pinArmX}" cy="${pinY}" r="3.5" fill="${stroke}"/>
          <circle cx="${carArmX}" cy="${carY}" r="4" fill="${stroke}"/>
          ${sunPlanetLine}
          ${planetRingLine}
        </g>
      `;
    }).join('');

    // 2. Fixed-axis & bevel mesh connection lines (geometry only; ratio/force badge rendered in top labels layer!)
    const meshesSVG = (project.meshes || []).map((mesh) => {
      const g1 = elementsById.get(mesh.gear1Id);
      const g2 = elementsById.get(mesh.gear2Id);
      if (!g1 || !g2) return '';
      const p1 = getElementWorldPos(g1, shaftsById);
      const p2 = getElementWorldPos(g2, shaftsById);
      const isSel = this.store.isSelected('mesh', mesh.id);
      if (isSel) {
        highlightedMemberElIds.add(mesh.gear1Id);
        highlightedMemberElIds.add(mesh.gear2Id);
      }
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;

      return `
        <g class="mesh-link" data-mesh-id="${mesh.id}" style="cursor:pointer;">
          <line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"
                stroke="${isSel ? '#ff800d' : 'rgba(179,77,0,0.55)'}" stroke-width="${isSel ? 2.5 : 1.6}" stroke-dasharray="4,3"/>
          <circle cx="${mx}" cy="${my}" r="4.5" fill="${isSel ? '#ff800d' : '#b34d00'}"/>
        </g>
      `;
    }).join('');

    // 2b. Coupling & Clutch dashed link lines (coaxial shaft-to-shaft OR clutch -> engaged gear)
    const couplingLinkMidById = new Map();
    const couplingLinksSVG = (project.elements || []).map((el) => {
      if (el.type !== 'coupling') return '';
      const p1 = getElementWorldPos(el, shaftsById);
      let p2 = null;

      if (el.couplingType === 'clutch') {
        const activeId = getClutchActiveElementId(el);
        const gTarget = activeId ? elementsById.get(activeId) : null;
        if (gTarget) p2 = getElementWorldPos(gTarget, shaftsById);
      } else if (el.couplingType !== 'clutch' && el.linkedShaftId) {
        const sTarget = shaftsById.get(el.linkedShaftId);
        if (sTarget) {
          const len2 = getShaftTotalLength(sTarget);
          const rad2 = (getShaftAngle2D(sTarget) * Math.PI) / 180;
          const startPt = { x: sTarget.x, y: sTarget.y };
          const endPt = { x: sTarget.x + len2 * Math.cos(rad2), y: sTarget.y + len2 * Math.sin(rad2) };
          const dStart = Math.hypot(startPt.x - p1.x, startPt.y - p1.y);
          const dEnd = Math.hypot(endPt.x - p1.x, endPt.y - p1.y);
          p2 = dStart <= dEnd ? startPt : endPt;
        }
      }
      if (!p2) return '';

      const isSel = this.store.isSelected('element', el.id);
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      couplingLinkMidById.set(el.id, { x: midX, y: midY });
      const stroke = isSel ? '#ff800d' : 'rgba(179,77,0,0.65)';

      return `
        <g class="coupling-link" data-element-id="${el.id}" style="cursor:pointer;">
          <line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"
                stroke="${stroke}" stroke-width="${isSel ? 2.5 : 1.7}" stroke-dasharray="4,3"/>
          <circle cx="${midX}" cy="${midY}" r="4.2" fill="${isSel ? '#ff800d' : '#b34d00'}"/>
        </g>
      `;
    }).join('');

    // 3. Stepped / hollow shafts (geometry only; sorted by 2D drawOrder; labels rendered in top layer!)
    const orderedShafts = (project.shafts || [])
      .map((s, idx) => ({ s, idx, order: Number(s.drawOrder) || 0 }))
      .sort((a, b) => a.order - b.order || a.idx - b.idx)
      .map((o) => o.s);
    const shaftsSVG = orderedShafts.map((shaft) => {
      const isSel = this.store.isSelected('shaft', shaft.id);
      const totalLen = getShaftTotalLength(shaft);
      const stroke = isSel ? '#ff800d' : '#1b1f26';

      let acc = 0;
      const segRects = (shaft.segments || []).map((seg) => {
        const len = Number(seg.length) || 50;
        const rVis = Math.max(3, (Number(seg.od) || 40) / 2);
        const rBore = Math.max(0, Math.min(rVis - 1, (Number(seg.idBore) || 0) / 2));
        const x0 = acc;
        acc += len;
        if (rBore > 1) {
          // Hollow shaft / outer ring hub drum: draw top & bottom walls only so the bore stays transparent
          // and any concentric inner shafts/gears remain visible and directly clickable.
          const wall = rVis - rBore;
          const fill = isSel ? '#fff3e6' : '#f1f5f9';
          const sw = isSel ? 2.2 : 1.5;
          return `
            <rect x="${x0}" y="${-rVis}" width="${len}" height="${wall}"
                  fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>
            <rect x="${x0}" y="${rBore}" width="${len}" height="${wall}"
                  fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>
            <line x1="${x0}" y1="${-rBore}" x2="${x0 + len}" y2="${-rBore}" stroke="#64748b" stroke-width="0.9" stroke-dasharray="3,2"/>
            <line x1="${x0}" y1="${rBore}" x2="${x0 + len}" y2="${rBore}" stroke="#64748b" stroke-width="0.9" stroke-dasharray="3,2"/>
          `;
        }
        return `
          <rect x="${x0}" y="${-rVis}" width="${len}" height="${rVis * 2}"
                fill="${isSel ? '#fff3e6' : '#f1f5f9'}" stroke="${stroke}" stroke-width="${isSel ? 2.2 : 1.5}"/>
        `;
      }).join('');

      const rot = getShaftAngle2D(shaft);
      return `
        <g class="shaft-group" data-shaft-id="${shaft.id}" style="cursor:grab;">
          <g transform="translate(${shaft.x}, ${shaft.y}) rotate(${rot})">
            ${segRects}
            <line x1="-14" y1="0" x2="${totalLen + 14}" y2="0"
                  stroke="#64748b" stroke-width="1" stroke-dasharray="10,3,2,3" pointer-events="none"/>
          </g>
        </g>
      `;
    }).join('');

    // 4. Mounted elements (ISO 3952 symbols only; sorted by 2D drawOrder; labels rendered in top layer!)
    const couplingPart2List = [];
    const orderedElements = (project.elements || [])
      .map((e, idx) => ({ e, idx, order: Number(e.drawOrder) || 0 }))
      .sort((a, b) => a.order - b.order || a.idx - b.idx)
      .map((o) => o.e);
    const elementsSVG = orderedElements.map((el) => {
      const shaft = shaftsById.get(el.shaftId);
      if (!shaft) return '';
      const pos = getElementWorldPos(el, shaftsById);
      const od = getShaftDiameterAt(shaft, el.z);
      const isSel = this.store.isSelected('element', el.id);
      const isMemberHighlighted = !isSel && highlightedMemberElIds.has(el.id);

      let memberHalo = '';
      if (isMemberHighlighted && (el.type === 'cylindrical_gear' || el.type === 'bevel_gear')) {
        const bg = el.type === 'bevel_gear' ? getBevelGearGeometry(el, project) : null;
        const rHalo = bg ? bg.rOuter : Math.max(12, getPitchDiameter(el)) / 2;
        const fwHalo = bg ? bg.axialLength : Math.max(8, Number(el.faceWidth) || 36);
        const backingHalo = bg ? Math.max(0, Number(bg.backing) || 0) : 0;
        const dirHalo = el.coneSide < 0 ? -1 : 1;
        const minXHalo = bg ? Math.min(-dirHalo * (fwHalo / 2 + backingHalo), dirHalo * (fwHalo / 2)) : -fwHalo / 2;
        const totWHalo = fwHalo + backingHalo;
        const pad = 5;
        memberHalo = `<rect x="${minXHalo - pad}" y="${-rHalo - pad}" width="${totWHalo + pad * 2}" height="${2 * rHalo + pad * 2}" rx="6"
          fill="rgba(255,128,13,0.10)" stroke="#ff800d" stroke-width="2" stroke-dasharray="7,4" pointer-events="none"/>`;
      }

      let inner = '';
      if (el.type === 'cylindrical_gear') inner = memberHalo + renderCylindricalGearSVG(el, od, isSel);
      else if (el.type === 'bevel_gear') inner = memberHalo + renderBevelGearSVG(el, od, isSel, getBevelGearGeometry(el, project));
      else if (el.type === 'bearing') inner = renderBearingSVG(el, od, isSel);
      else if (el.type === 'coupling') {
        const linkedShaft = el.couplingType !== 'clutch' && el.linkedShaftId ? shaftsById.get(el.linkedShaftId) : null;
        // Split Part 2 onto the mating shaft end only when linking across two different shafts.
        // For same-shaft couplings / clutches, Part 1 and Part 2 render touching each other inside the coupling.
        const splitPart2 = Boolean(linkedShaft && linkedShaft.id !== el.shaftId);

        // Determine clutch visual shift direction inside its bounding box:
        //  neutral -> 0 (midplane); element1 -> toward element 1; element2 -> toward element 2
        let clutchShiftDir = 0;
        if (el.couplingType === 'clutch') {
          const state = el.clutchState || (el.engagedGearId ? 'element1' : 'neutral');
          if (state === 'element1') {
            const t1 = elementsById.get(el.engagedElement1Id || el.engagedGearId);
            clutchShiftDir = t1 ? (Number(t1.z) >= Number(el.z) ? 1 : -1) : -1;
          } else if (state === 'element2') {
            const t2 = elementsById.get(el.engagedElement2Id);
            clutchShiftDir = t2 ? (Number(t2.z) >= Number(el.z) ? 1 : -1) : 1;
          }
        }

        inner = renderBoundarySVG(el, isSel, { splitPart2, clutchShiftDir, shaftOD: od });

        if (splitPart2 && linkedShaft) {
          const len2 = getShaftTotalLength(linkedShaft);
          const ang2 = getShaftAngle2D(linkedShaft);
          const rad2 = (ang2 * Math.PI) / 180;
          const startPt = { x: linkedShaft.x, y: linkedShaft.y };
          const endPt = { x: linkedShaft.x + len2 * Math.cos(rad2), y: linkedShaft.y + len2 * Math.sin(rad2) };
          const atStart = Math.hypot(startPt.x - pos.x, startPt.y - pos.y) <= Math.hypot(endPt.x - pos.x, endPt.y - pos.y);
          const overallW = Math.max(8, Math.min(300, Number(el.width) || 40));
          const eng2 = Math.min(overallW, Math.max(2, Number(el.engagedWidth2) || Number(el.engagedWidth1) || overallW * 0.45));
          const z2 = atStart ? eng2 / 2 : len2 - eng2 / 2;
          const p2Pos = {
            x: linkedShaft.x + z2 * Math.cos(rad2),
            y: linkedShaft.y + z2 * Math.sin(rad2),
            angleDeg: ang2
          };
          const od2 = getShaftDiameterAt(linkedShaft, z2);
          const halfH2 = Math.max(14, od2 / 2 + 4);
          couplingPart2List.push(`
            <g class="element-group coupling-part2 ${isSel ? 'is-selected' : ''}" data-element-id="${el.id}"
               transform="translate(${p2Pos.x}, ${p2Pos.y}) rotate(${p2Pos.angleDeg})" style="cursor:pointer;">
              ${renderCouplingPart2SVG(el, isSel, { halfH: halfH2 })}
            </g>
          `);
        }
      } else {
        inner = renderBoundarySVG(el, isSel);
      }

      return `
        <g class="element-group ${isSel ? 'is-selected' : ''}" data-element-id="${el.id}"
           transform="translate(${pos.x}, ${pos.y}) rotate(${pos.angleDeg})" style="cursor:move;">
          ${inner}
        </g>
      `;
    }).join('') + couplingPart2List.join('');

    // 5. TOP-LAYER NUMBERED CALLOUT BUBBLES (CAD-style, draggable, resizable, never covered!)
    const legendEntries = [];

    const shaftLabelsSVG = this.showKinematicsOverlay ? (project.shafts || []).map((shaft, idx) => {
      const code = `S${idx + 1}`;
      const isSel = this.store.isSelected('shaft', shaft.id);
      const sr = kinematics.shaftsById.get(shaft.id);
      const meta = sr?.solved
        ? `${formatQty(sr.speedRPM, 'speed', unitSys)} · ${formatQty(sr.torqueNm, 'torque', unitSys)}`
        : 'Disconnected';
      legendEntries.push({ code, kind: 'shaft', id: shaft.id, badgeCls: 'b-shaft', name: shaft.name, meta });

      const off = shaft.labelOffset || { dx: 0, dy: 0 };
      const scale = (Number(shaft.labelScale) || 1.0) * this.globalLabelScale;
      const rBub = 10.5 * scale;
      const fontSize = 8.8 * scale;
      const baseX = shaft.orientation === 'vertical' ? shaft.x + 22 : shaft.x - 16;
      const baseY = shaft.orientation === 'vertical' ? shaft.y - 16 : shaft.y - 26;
      const lx = baseX + (off.dx || 0);
      const ly = baseY + (off.dy || 0);

      return `
        <g class="draggable-label ${isSel ? 'is-selected' : ''}" data-label-kind="shaft" data-label-id="${shaft.id}" style="cursor:grab;">
          <line x1="${shaft.x}" y1="${shaft.y}" x2="${lx}" y2="${ly}" stroke="rgba(51,65,85,0.45)" stroke-width="0.9" stroke-dasharray="2,2"/>
          <rect x="${lx - rBub * 1.15}" y="${ly - rBub * 0.85}" width="${rBub * 2.3}" height="${rBub * 1.7}" rx="${rBub * 0.85}"
                fill="${isSel ? '#ff800d' : '#e2e8f0'}" stroke="${isSel ? '#141517' : '#334155'}" stroke-width="${isSel ? 1.6 : 1.2}"/>
          <text x="${lx}" y="${ly + fontSize * 0.34}" text-anchor="middle" font-size="${fontSize}" font-weight="800"
                font-family="var(--mono-font)" fill="${isSel ? '#141517' : '#1b1f26'}">${code}</text>
        </g>
      `;
    }).join('') : '';

    const typeCounts = { B: 0, G: 0, C: 0, I: 0, O: 0, F: 0 };
    const elementPrefix = (el) => {
      if (el.type === 'bearing') return 'B';
      if (el.type === 'cylindrical_gear' || el.type === 'bevel_gear') return 'G';
      if (el.type === 'coupling') return 'C';
      if (el.type === 'power_input') return 'I';
      if (el.type === 'power_output') return 'O';
      return 'F'; // ground_mount / fixed
    };

    const elementLabelsSVG = this.showKinematicsOverlay ? (project.elements || []).map((el) => {
      const shaft = shaftsById.get(el.shaftId);
      if (!shaft) return '';
      const pfx = elementPrefix(el);
      typeCounts[pfx] = (typeCounts[pfx] || 0) + 1;
      const code = `${pfx}${typeCounts[pfx]}`;
      const pos = getElementWorldPos(el, shaftsById);
      const isSel = this.store.isSelected('element', el.id);
      const info = this._buildElementLabelInfo(el, pos, shaft);

      const isCoupling = el.type === 'coupling';
      const badgeCls = el.type === 'power_input' ? 'b-input'
        : el.type === 'power_output' ? 'b-output'
        : isCoupling ? 'b-mesh' : '';
      const fill = isSel ? '#ff800d'
        : el.type === 'power_input' ? '#fff7ed'
        : el.type === 'power_output' ? '#f0fdf4'
        : isCoupling ? '#ffedd5' : '#ffffff';
      const stroke = isSel ? '#141517'
        : el.type === 'power_input' ? '#c2410c'
        : el.type === 'power_output' ? '#15803d'
        : isCoupling ? '#b34d00' : '#334155';
      const textFill = isSel ? '#141517'
        : el.type === 'power_input' ? '#c2410c'
        : el.type === 'power_output' ? '#15803d'
        : isCoupling ? '#9a3412' : '#1b1f26';

      const linkMid = isCoupling ? couplingLinkMidById.get(el.id) : null;
      if (linkMid) {
        const off = el.labelOffset || { dx: 0, dy: 0 };
        info.anchorX = linkMid.x;
        info.anchorY = linkMid.y;
        info.lx = linkMid.x + (off.dx || 0);
        info.ly = linkMid.y - 22 + (off.dy || 0);
      }

      legendEntries.push({ code, kind: 'element', id: el.id, badgeCls, name: el.name, meta: info.text !== el.name ? info.text : `z=${el.z} mm` });

      const scale = (Number(el.labelScale) || 1.0) * this.globalLabelScale;
      const rBub = 10 * scale;
      const fontSize = 8.4 * scale;

      return `
        <g class="draggable-label ${isSel ? 'is-selected' : ''}" data-label-kind="element" data-label-id="${el.id}" style="cursor:grab;">
          <line x1="${info.anchorX}" y1="${info.anchorY}" x2="${info.lx}" y2="${info.ly}" stroke="${isCoupling ? 'rgba(179,77,0,0.5)' : 'rgba(75,85,99,0.45)'}" stroke-width="0.9" stroke-dasharray="2,2"/>
          <rect x="${info.lx - rBub * 1.15}" y="${info.ly - rBub * 0.85}" width="${rBub * 2.3}" height="${rBub * 1.7}" rx="${rBub * 0.85}"
                fill="${fill}" stroke="${stroke}" stroke-width="${isSel ? 1.6 : 1.2}"/>
          <text x="${info.lx}" y="${info.ly + fontSize * 0.34}" text-anchor="middle" font-size="${fontSize}" font-weight="800"
                font-family="var(--mono-font)" fill="${textFill}">${code}</text>
        </g>
      `;
    }).join('') : '';

    // 5c. Draggable & resizable Planetary Stage callout bubbles (P1, P2...)
    const planetaryLabelsSVG = this.showKinematicsOverlay ? (project.planetaryStages || []).map((stage, idx) => {
      const pinShaft = shaftsById.get(stage.planetPinShaftId);
      if (!pinShaft) return '';
      const code = `P${idx + 1}`;
      const isSel = this.store.isSelected('planetary', stage.id);
      const pr = kinematics.planetary.find((p) => p.stageId === stage.id);
      const meta = pr ? `×${stage.numPlanets} · i=${pr.ratio.toFixed(2)} · ${formatQty(pr.Ft, 'forceShort', unitSys)}` : `×${stage.numPlanets}`;
      legendEntries.push({ code, kind: 'planetary', id: stage.id, badgeCls: 'b-plan', name: stage.name, meta });

      const pinLen = getShaftTotalLength(pinShaft);
      const anchorX = pinShaft.x + pinLen / 2;
      const anchorY = pinShaft.y;
      const off = stage.labelOffset || { dx: 0, dy: 0 };
      const scale = (Number(stage.labelScale) || 1.0) * this.globalLabelScale;
      const rBub = 11 * scale;
      const fontSize = 9 * scale;
      const lx = anchorX + 64 + (off.dx || 0);
      const ly = anchorY - 40 + (off.dy || 0);

      return `
        <g class="draggable-label ${isSel ? 'is-selected' : ''}" data-label-kind="planetary" data-label-id="${stage.id}" style="cursor:grab;">
          <line x1="${anchorX}" y1="${anchorY}" x2="${lx}" y2="${ly}" stroke="rgba(179,77,0,0.5)" stroke-width="1" stroke-dasharray="2,2"/>
          <rect x="${lx - rBub * 1.15}" y="${ly - rBub * 0.85}" width="${rBub * 2.3}" height="${rBub * 1.7}" rx="${rBub * 0.85}"
                fill="#ff800d" stroke="#141517" stroke-width="${isSel ? 1.8 : 1.2}"/>
          <text x="${lx}" y="${ly + fontSize * 0.34}" text-anchor="middle" font-size="${fontSize}" font-weight="800"
                font-family="var(--mono-font)" fill="#141517">${code}</text>
        </g>
      `;
    }).join('') : '';

    // 5d. Draggable & resizable Mesh callout bubbles (M1, M2...)
    const meshLabelsSVG = this.showKinematicsOverlay ? (project.meshes || []).map((mesh, idx) => {
      const g1 = elementsById.get(mesh.gear1Id);
      const g2 = elementsById.get(mesh.gear2Id);
      const mr = kinematics.meshes.find((m) => m.meshId === mesh.id);
      if (!g1 || !g2) return '';
      const code = `M${idx + 1}`;
      const isSel = this.store.isSelected('mesh', mesh.id);
      const meta = mr ? `i=${mr.ratio.toFixed(2)} · ${formatQty(mr.Ft, 'forceShort', unitSys)}` : mesh.meshType;
      legendEntries.push({ code, kind: 'mesh', id: mesh.id, badgeCls: 'b-mesh', name: mesh.name, meta });

      const p1 = getElementWorldPos(g1, shaftsById);
      const p2 = getElementWorldPos(g2, shaftsById);
      const anchorX = (p1.x + p2.x) / 2;
      const anchorY = (p1.y + p2.y) / 2;
      const off = mesh.labelOffset || { dx: 0, dy: 0 };
      const scale = (Number(mesh.labelScale) || 1.0) * this.globalLabelScale;
      const rBub = 10.5 * scale;
      const fontSize = 8.8 * scale;
      const lx = anchorX + 34 + (off.dx || 0);
      const ly = anchorY + (off.dy || 0);

      return `
        <g class="draggable-label ${isSel ? 'is-selected' : ''}" data-label-kind="mesh" data-label-id="${mesh.id}" style="cursor:grab;">
          <line x1="${anchorX}" y1="${anchorY}" x2="${lx}" y2="${ly}" stroke="rgba(179,77,0,0.5)" stroke-width="0.9" stroke-dasharray="2,2"/>
          <rect x="${lx - rBub * 1.15}" y="${ly - rBub * 0.85}" width="${rBub * 2.3}" height="${rBub * 1.7}" rx="${rBub * 0.85}"
                fill="${isSel ? '#ff800d' : '#ffedd5'}" stroke="${isSel ? '#141517' : '#b34d00'}" stroke-width="${isSel ? 1.6 : 1.2}"/>
          <text x="${lx}" y="${ly + fontSize * 0.34}" text-anchor="middle" font-size="${fontSize}" font-weight="800"
                font-family="var(--mono-font)" fill="${isSel ? '#141517' : '#9a3412'}">${code}</text>
        </g>
      `;
    }).join('') : '';

    this.lastLegendEntries = legendEntries;
    if (this.callbacks.onLegendUpdate) {
      this.callbacks.onLegendUpdate(legendEntries);
    }

    const feaOverlaySVG = renderFEAOverlaySVG(project, this.store.fea, this.diagramOverlay);

    // Sub-Assembly Group bounding frames (Locked vs In-Place Editing + Modified flag)
    const groupsSVG = (project.groups || []).map((grp) => {
      const gShafts = (grp.shaftIds || []).map((sid) => shaftsById.get(sid)).filter(Boolean);
      if (gShafts.length === 0) return '';
      let gx1 = Infinity, gy1 = Infinity, gx2 = -Infinity, gy2 = -Infinity;
      for (const s of gShafts) {
        const len = getShaftTotalLength(s);
        const rad = (getShaftAngle2D(s) * Math.PI) / 180;
        const ex = s.x + len * Math.cos(rad);
        const ey = s.y + len * Math.sin(rad);
        gx1 = Math.min(gx1, s.x - 42, ex - 42);
        gx2 = Math.max(gx2, s.x + 42, ex + 42);
        gy1 = Math.min(gy1, s.y - 48, ey - 48);
        gy2 = Math.max(gy2, s.y + 48, ey + 48);
      }
      const isSel = this.store.isSelected('group', grp.id);
      const isEditing = this.store.editingGroupId === grp.id;
      const gw = Math.max(40, gx2 - gx1);
      const gh = Math.max(40, gy2 - gy1);
      const icon = isEditing ? '🔓' : '🔒';
      const modTag = grp.modified ? ' · Modified' : '';
      const editTag = isEditing ? ' (Editing)' : '';
      const labelTxt = `${icon} ${grp.name}${editTag}${modTag}`;
      const tagW = Math.max(84, labelTxt.length * 6.0 + 18);
      const frameStroke = isEditing ? '#d97706' : (isSel ? '#ff800d' : '#475569');
      const frameFill = isEditing ? 'rgba(245,158,11,0.06)' : (isSel ? 'rgba(255,128,13,0.10)' : 'rgba(51,65,85,0.06)');
      const tagFill = isEditing ? '#d97706' : (isSel ? '#ff800d' : '#334155');
      return `
        <g class="gbx-group-frame ${isSel ? 'is-selected' : ''} ${isEditing ? 'is-editing' : ''}" data-group-id="${grp.id}" style="cursor:${isEditing ? 'default' : 'grab'};">
          <rect x="${gx1}" y="${gy1}" width="${gw}" height="${gh}" rx="8"
                fill="${frameFill}" stroke="${frameStroke}" stroke-width="${(isSel || isEditing) ? 2.2 : 1.5}" stroke-dasharray="${isEditing ? '4,3' : '7,4'}"
                style="pointer-events:${isEditing ? 'none' : 'all'};"/>
          <rect x="${gx1}" y="${gy1 - 18}" width="${tagW}" height="18" rx="4"
                fill="${tagFill}" stroke="${(isSel || isEditing) ? '#141517' : '#1e293b'}" stroke-width="1" style="cursor:pointer;"/>
          <text x="${gx1 + 7}" y="${gy1 - 6}" font-size="9.5" font-weight="700"
                fill="${(isSel || isEditing) ? '#141517' : '#f8fafc'}" style="pointer-events:none;">${labelTxt}</text>
        </g>
      `;
    }).join('');

    this.svg.innerHTML = `
      ${gridDefs}
      ${gridBg}
      ${groupsSVG}
      ${planetarySVG}
      ${meshesSVG}
      ${couplingLinksSVG}
      ${shaftsSVG}
      ${elementsSVG}
      ${feaOverlaySVG}
      <g id="gbx-labels-layer">${shaftLabelsSVG}${elementLabelsSVG}${meshLabelsSVG}${planetaryLabelsSVG}</g>
      <g id="gbx-drop-layer"></g>
    `;
    this._updateDropPreviewOverlay();
  }
}
