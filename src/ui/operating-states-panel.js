/**
 * operating-states-panel.js — Save, delete, and switch gearbox clutch / load-path operating states.
 * Placed in the right sidebar between the Project Overview / Inspector and Load Spectrum panels.
 */

import { nextId, getClutchActiveElementId } from '../model/schema.js';

export function renderOperatingStatesPanel(containerEl, store, { onNotify } = {}) {
  if (!containerEl) return;
  const project = store.project;
  const states = Array.isArray(project.operatingStates) ? project.operatingStates : [];
  const clutches = (project.elements || []).filter((e) => e.type === 'coupling' && e.couplingType === 'clutch');
  const activeId = project.activeOperatingStateId || '';

  const countBadge = document.getElementById('op-states-count');
  if (countBadge) {
    countBadge.textContent = `${clutches.length} clutch${clutches.length === 1 ? '' : 'es'}`;
  }

  const activeState = states.find((s) => s.id === activeId) || null;

  containerEl.innerHTML = `
    <div class="op-states-row">
      <select id="sel-op-state" class="op-states-select" title="Select saved clutch operating state">
        <option value="" ${!activeState ? 'selected' : ''}>— ${states.length === 0 ? 'No Saved States' : 'Custom / Modified'} —</option>
        ${states.map((st) => `<option value="${st.id}" ${st.id === activeId ? 'selected' : ''}>${st.name}</option>`).join('')}
      </select>
      <button id="btn-del-op-state" type="button" class="btn btn-xs btn-danger" ${!activeState ? 'disabled' : ''} title="Delete selected operating state">Delete</button>
    </div>
    <div class="op-states-row">
      <input id="inp-op-state-name" type="text" class="op-states-input" placeholder="State name (e.g. 1st Gear, PTO)" value="" />
      <button id="btn-save-op-state" type="button" class="btn btn-xs btn-primary" title="Save current clutch states">Save State</button>
    </div>
  `;

  const sel = containerEl.querySelector('#sel-op-state');
  const btnDel = containerEl.querySelector('#btn-del-op-state');
  const inpName = containerEl.querySelector('#inp-op-state-name');
  const btnSave = containerEl.querySelector('#btn-save-op-state');

  sel?.addEventListener('change', () => {
    const id = sel.value;
    if (!id) {
      store.commit((proj) => { proj.activeOperatingStateId = null; });
      return;
    }
    const targetState = (store.project.operatingStates || []).find((s) => s.id === id);
    if (!targetState) return;
    store.commit((proj) => {
      const savedMap = targetState.clutchStates || {};
      for (const el of proj.elements || []) {
        if (el.type !== 'coupling' || el.couplingType !== 'clutch') continue;
        if (Object.prototype.hasOwnProperty.call(savedMap, el.id)) {
          el.clutchState = savedMap[el.id];
          el.engagedGearId = getClutchActiveElementId(el);
        }
      }
      proj.activeOperatingStateId = targetState.id;
    });
    if (onNotify) onNotify(`Switched to operating state "${targetState.name}".`);
  });

  const handleSave = () => {
    const rawName = (inpName?.value || '').trim();
    const curStates = store.project.operatingStates || [];
    const name = rawName || `State ${curStates.length + 1}`;
    let savedMsg = '';
    store.commit((proj) => {
      if (!Array.isArray(proj.operatingStates)) proj.operatingStates = [];
      const clutchStates = {};
      for (const el of proj.elements || []) {
        if (el.type !== 'coupling' || el.couplingType !== 'clutch') continue;
        clutchStates[el.id] = el.clutchState || (el.engagedGearId ? 'element1' : 'neutral');
      }
      const existing = proj.operatingStates.find((s) => s.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        existing.clutchStates = clutchStates;
        proj.activeOperatingStateId = existing.id;
        savedMsg = `Updated operating state "${existing.name}".`;
      } else {
        const newSt = { id: nextId('state'), name, clutchStates };
        proj.operatingStates.push(newSt);
        proj.activeOperatingStateId = newSt.id;
        savedMsg = `Saved operating state "${name}".`;
      }
    });
    if (onNotify && savedMsg) onNotify(savedMsg);
  };

  btnSave?.addEventListener('click', handleSave);
  inpName?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSave();
    }
  });

  btnDel?.addEventListener('click', () => {
    const id = store.project.activeOperatingStateId;
    if (!id) return;
    const st = (store.project.operatingStates || []).find((s) => s.id === id);
    store.commit((proj) => {
      proj.operatingStates = (proj.operatingStates || []).filter((s) => s.id !== id);
      proj.activeOperatingStateId = null;
    });
    if (onNotify && st) onNotify(`Deleted operating state "${st.name}".`);
  });
}
