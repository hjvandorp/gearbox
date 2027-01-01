/**
 * palette.js — Left-hand Drag-and-Drop ISO 3952 Element Palette.
 */

import { getPaletteIconSVG } from './symbols-iso3952.js';

export const PALETTE_ITEMS = [
  { type: 'bearing', label: 'Radial Bearing', sub: 'ISO 3952-1 (Ball / CRB)' },
  { type: 'tapered_bearing', label: 'Tapered / Angular Brg', sub: 'ISO 3952-1 (Axial thrust)' },
  { type: 'cylindrical_gear', label: 'Cylindrical Gear', sub: 'ISO 3952-2 §5.2.1a' },
  { type: 'bevel_gear', label: 'Bevel Gear', sub: 'ISO 3952-2 §5.2.1b' },
  { type: 'power_input', label: 'Motor Input', sub: 'Power & RPM source' },
  { type: 'power_output', label: 'Load Output', sub: 'Driven boundary' },
  { type: 'ground_mount', label: 'Housing Ground', sub: 'Fixed reaction' },
  { type: 'coupling', label: 'Coupling / Clutch', sub: 'ISO 3952-3 §8' }
];

export function renderPalette(containerEl, { onSelectPlaceMode } = {}) {
  containerEl.innerHTML = PALETTE_ITEMS.map((item) => `
    <div class="palette-item" draggable="true" data-palette-type="${item.type}" title="Drag onto a shaft, or click to enter Click-to-Place mode">
      <div class="palette-icon">${getPaletteIconSVG(item.type)}</div>
      <div>
        <div class="palette-item-label">${item.label}</div>
        <div class="palette-item-sub">${item.sub}</div>
      </div>
    </div>
  `).join('');

  containerEl.querySelectorAll('.palette-item').forEach((node) => {
    node.addEventListener('dragstart', (e) => {
      const type = node.dataset.paletteType;
      e.dataTransfer.setData('text/gbx-palette-type', type);
      e.dataTransfer.setData('text/plain', type);
      e.dataTransfer.effectAllowed = 'copy';
      window.__gbxDraggingPaletteType = type;
    });

    node.addEventListener('dragend', () => {
      window.__gbxDraggingPaletteType = null;
    });

    node.addEventListener('click', () => {
      if (onSelectPlaceMode) onSelectPlaceMode(node.dataset.paletteType);
    });
  });
}

export function setActivePaletteItem(containerEl, activeType) {
  containerEl.querySelectorAll('.palette-item').forEach((node) => {
    node.classList.toggle('is-placing', Boolean(activeType && node.dataset.paletteType === activeType));
  });
}
