/**
 * symbols-iso3952.js — Standardized ISO 3952-1 & ISO 3952-2 SVG Kinematic Symbols.
 *
 * All symbols are drawn in local coordinates centered at (0, 0) assuming a horizontal shaft
 * running along the X-axis. For vertical shafts, the caller rotates the group by +90 deg.
 */

import { getPitchDiameter } from '../model/schema.js';

const STROKE_MAIN = '#1b1f26';
const STROKE_MUTED = '#4b5563';
const FILL_GEAR = 'rgba(226, 230, 235, 0.92)';
const FILL_BEARING = 'rgba(237, 240, 243, 0.95)';
const ACCENT = '#ff800d';

/**
 * Render an ISO 3952-2 Cylindrical Gear symbol (§5.2.1a, §5.2.2a, §5.2.3a) at true 1:1 mm scale
 * with an axial face-width bounding box.
 */
export function renderCylindricalGearSVG(el, shaftOD = 40, selected = false) {
  const stroke = selected ? ACCENT : STROKE_MAIN;
  const d = Math.max(12, getPitchDiameter(el));
  const r = d / 2;
  const fw = Math.max(4, Number(el.faceWidth) || 36);
  const hw = fw / 2;
  const cap = Math.min(8, Math.max(4, fw * 0.2));

  // Internal Ring Gear (ISO 3952-2 §5.2.3a: inward-facing C-brackets at ±rOuter with inward T-caps)
  if (el.gearRole === 'ring' || el.gearRole === 'internal') {
    const rOuter = r;
    const leg = Math.min(14, rOuter * 0.25);
    return `
      <g class="iso-symbol iso-ring-gear">
        <rect x="${-hw}" y="${-rOuter}" width="${fw}" height="${2 * rOuter}" fill="none" stroke="#64748b" stroke-width="0.9" stroke-dasharray="3,2"/>
        <!-- Top internal ring rim -->
        <path d="M ${-hw} ${-rOuter} L ${hw} ${-rOuter} M ${-hw} ${-rOuter} L ${-hw} ${-rOuter + leg} M ${hw} ${-rOuter} L ${hw} ${-rOuter + leg}"
              fill="none" stroke="${stroke}" stroke-width="2.4"/>
        <line x1="${-hw - 4}" y1="${-rOuter + leg}" x2="${-hw + 4}" y2="${-rOuter + leg}" stroke="${stroke}" stroke-width="2"/>
        <line x1="${hw - 4}" y1="${-rOuter + leg}" x2="${hw + 4}" y2="${-rOuter + leg}" stroke="${stroke}" stroke-width="2"/>
        <path d="M ${-hw - 6} ${-rOuter - 5} L ${hw + 6} ${-rOuter - 5}" stroke="${stroke}" stroke-width="1.4" stroke-dasharray="3,2"/>
        <!-- Bottom internal ring rim -->
        <path d="M ${-hw} ${rOuter} L ${hw} ${rOuter} M ${-hw} ${rOuter} L ${-hw} ${rOuter - leg} M ${hw} ${rOuter} L ${hw} ${rOuter - leg}"
              fill="none" stroke="${stroke}" stroke-width="2.4"/>
        <line x1="${-hw - 4}" y1="${rOuter - leg}" x2="${-hw + 4}" y2="${rOuter - leg}" stroke="${stroke}" stroke-width="2"/>
        <line x1="${hw - 4}" y1="${rOuter - leg}" x2="${hw + 4}" y2="${rOuter - leg}" stroke="${stroke}" stroke-width="2"/>
        <path d="M ${-hw - 6} ${rOuter + 5} L ${hw + 6} ${rOuter + 5}" stroke="${stroke}" stroke-width="1.4" stroke-dasharray="3,2"/>
      </g>
    `;
  }

  // Tooth-type strokes (ISO 3952-2 §5.2.2a)
  let toothMarks = '';
  const markY = -r * 0.55;
  if (el.toothType === 'helical') {
    const dir = el.hand === 'LH' ? -1 : 1;
    toothMarks = `
      <line x1="${-4}" y1="${markY - 4 * dir}" x2="${4}" y2="${markY + 4 * dir}" stroke="${stroke}" stroke-width="1.2"/>
      <line x1="${-4}" y1="${markY + 2 - 4 * dir}" x2="${4}" y2="${markY + 2 + 4 * dir}" stroke="${stroke}" stroke-width="1.2"/>
      <line x1="${-4}" y1="${markY - 2 - 4 * dir}" x2="${4}" y2="${markY - 2 + 4 * dir}" stroke="${stroke}" stroke-width="1.2"/>
    `;
  } else if (el.toothType === 'double_helical') {
    toothMarks = `
      <polyline points="-4,${markY - 3} 0,${markY + 1} 4,${markY - 3}" fill="none" stroke="${stroke}" stroke-width="1.2"/>
      <polyline points="-4,${markY + 2} 0,${markY + 6} 4,${markY + 2}" fill="none" stroke="${stroke}" stroke-width="1.2"/>
    `;
  } else {
    // Straight spur
    toothMarks = `
      <line x1="-4" y1="${markY - 2}" x2="4" y2="${markY - 2}" stroke="${stroke}" stroke-width="1.2"/>
      <line x1="-4" y1="${markY + 2}" x2="4" y2="${markY + 2}" stroke="${stroke}" stroke-width="1.2"/>
    `;
  }

  const hubR = Math.max(8, Math.min(r * 0.4, (Number(shaftOD) || 40) / 2));

  return `
    <g class="iso-symbol iso-cyl-gear">
      <!-- True 1:1 axial face-width bounding box -->
      <rect x="${-hw}" y="${-r - 2}" width="${fw}" height="${2 * r + 4}" rx="1.5"
            fill="rgba(148,163,184,0.08)" stroke="#64748b" stroke-width="1" stroke-dasharray="3,2"/>
      <!-- Gear rim body at true face width & pitch diameter -->
      <rect x="${-hw}" y="${-r}" width="${fw}" height="${2 * r}" rx="1"
            fill="${FILL_GEAR}" stroke="${stroke}" stroke-width="1.8"/>
      <!-- ISO 3952-2 §5.2.1a T-caps at pitch extremes -->
      <line x1="${-hw - cap}" y1="${-r}" x2="${hw + cap}" y2="${-r}" stroke="${stroke}" stroke-width="2.2"/>
      <line x1="${-hw - cap}" y1="${r}" x2="${hw + cap}" y2="${r}" stroke="${stroke}" stroke-width="2.2"/>
      <!-- Central pitch bar -->
      <line x1="0" y1="${-r}" x2="0" y2="${r}" stroke="${stroke}" stroke-width="1.2" stroke-dasharray="4,2"/>
      <!-- Shaft fixation X (ISO 3952-2) -->
      <line x1="${-4}" y1="${-hubR * 0.45}" x2="${4}" y2="${hubR * 0.45}" stroke="${stroke}" stroke-width="1.5"/>
      <line x1="${-4}" y1="${hubR * 0.45}" x2="${4}" y2="${-hubR * 0.45}" stroke="${stroke}" stroke-width="1.5"/>
      ${toothMarks}
    </g>
  `;
}

/**
 * Render an ISO 3952-2 Bevel Gear symbol (§5.2.1b & §5.2.2b) at true 1:1 mm scale
 * with an axial face-width bounding box.
 */
export function renderBevelGearSVG(el, _shaftOD = 40, selected = false, bevelGeom = null) {
  const stroke = selected ? ACCENT : STROKE_MAIN;
  const d = Math.max(16, getPitchDiameter(el));
  const rOuter = bevelGeom ? bevelGeom.rOuter : d / 2;
  const rInner = bevelGeom ? bevelGeom.rInner : rOuter * 0.56;
  const dir = el.coneSide < 0 ? -1 : 1;
  const w = bevelGeom ? bevelGeom.axialLength : Math.max(6, Number(el.faceWidth) || 35);
  const backing = Math.max(0, Number(bevelGeom?.backing) || 0);
  const hw = w / 2;
  const xHeel = -dir * hw;
  const xFront = dir * hw;
  const xBack = xHeel - dir * backing;
  const boxMinX = Math.min(xBack, xFront);
  const boxW = Math.abs(xFront - xBack);
  const backRectX = Math.min(xBack, xHeel);
  const m = Math.max(0.5, Number(el.module) || 3);
  const cosD = Math.max(0.15, Math.cos(bevelGeom?.pitchConeAngleRad ?? (Math.PI / 4)));
  const rHeelRoot = Math.max(4, rOuter - m * 1.15 * cosD);

  const pts = `${xHeel},${-rOuter} ${xFront},${-rInner} ${xFront},${rInner} ${xHeel},${rOuter}`;

  // Spiral / straight tooth mark
  const markX = 0;
  const markY = -rOuter * 0.45;
  const toothMark = el.toothType === 'spiral'
    ? `<path d="M ${markX - 4} ${markY + 4} Q ${markX} ${markY - 2} ${markX + 4} ${markY - 4}" fill="none" stroke="${stroke}" stroke-width="1.3"/>
       <path d="M ${markX - 4} ${markY + 8} Q ${markX} ${markY + 2} ${markX + 4} ${markY}" fill="none" stroke="${stroke}" stroke-width="1.3"/>`
    : `<line x1="${markX - 4}" y1="${markY}" x2="${markX + 4}" y2="${markY}" stroke="${stroke}" stroke-width="1.3"/>
       <line x1="${markX - 4}" y1="${markY + 4}" x2="${markX + 4}" y2="${markY + 4}" stroke="${stroke}" stroke-width="1.3"/>`;

  return `
    <g class="iso-symbol iso-bevel-gear">
      <!-- True 1:1 axial envelope from backing plane to toe plane -->
      <rect x="${boxMinX}" y="${-rOuter - 2}" width="${boxW}" height="${2 * rOuter + 4}" rx="1.5"
            fill="rgba(148,163,184,0.08)" stroke="#64748b" stroke-width="1" stroke-dasharray="3,2"/>
      ${backing > 0.5 ? `
        <!-- Bevel backing hub extending behind heel to backing plane -->
        <rect x="${backRectX}" y="${-rHeelRoot}" width="${backing}" height="${2 * rHeelRoot}"
              fill="rgba(203, 213, 225, 0.85)" stroke="${stroke}" stroke-width="1.5"/>
      ` : ''}
      <polygon points="${pts}" fill="${FILL_GEAR}" stroke="${stroke}" stroke-width="2"/>
      <!-- Shaft fixation X -->
      <line x1="-4" y1="-4" x2="4" y2="4" stroke="${stroke}" stroke-width="1.5"/>
      <line x1="-4" y1="4" x2="4" y2="-4" stroke="${stroke}" stroke-width="1.5"/>
      ${toothMark}
    </g>
  `;
}

/**
 * Render an ISO 3952-1 Rolling Bearing symbol at true 1:1 mm scale (bore, OD, width).
 */
export function renderBearingSVG(el, shaftOD = 40, selected = false) {
  const stroke = selected ? ACCENT : STROKE_MAIN;
  const rShaft = Math.max(4, (Number(el.bore) || Number(shaftOD) || 40) / 2);
  const rOuter = Math.max(rShaft + 6, (Number(el.od) || (rShaft * 2 + 30)) / 2);
  const h = rOuter - rShaft; // true radial section height (D - d) / 2
  const w = Math.max(4, Number(el.width) || 24);
  const hw = w / 2;
  const yTop = -rOuter;
  const yBot = rShaft;

  const isAngular = el.bearingType === 'angular_contact' || el.bearingType === 'tapered_roller';
  const isSpherical = el.bearingType === 'spherical_roller';
  const isFloating = el.arrangement === 'floating';
  const dir = el.contactDir < 0 ? -1 : 1;

  const innerSymbolTop = isAngular
    ? `<line x1="${-hw * dir}" y1="${yTop + h}" x2="${hw * dir}" y2="${yTop}" stroke="${stroke}" stroke-width="1.7"/>`
    : isSpherical
      ? `<path d="M ${-hw + 2} ${yTop + 2} Q 0 ${yTop + h} ${hw - 2} ${yTop + 2}" fill="none" stroke="${stroke}" stroke-width="1.5"/>`
      : `<line x1="${-hw}" y1="${yTop}" x2="${hw}" y2="${yTop + h}" stroke="${stroke}" stroke-width="1.3"/>
         <line x1="${-hw}" y1="${yTop + h}" x2="${hw}" y2="${yTop}" stroke="${stroke}" stroke-width="1.3"/>`;

  const innerSymbolBot = isAngular
    ? `<line x1="${-hw * dir}" y1="${yBot}" x2="${hw * dir}" y2="${yBot + h}" stroke="${stroke}" stroke-width="1.7"/>`
    : isSpherical
      ? `<path d="M ${-hw + 2} ${yBot + h - 2} Q 0 ${yBot} ${hw - 2} ${yBot + h - 2}" fill="none" stroke="${stroke}" stroke-width="1.5"/>`
      : `<line x1="${-hw}" y1="${yBot}" x2="${hw}" y2="${yBot + h}" stroke="${stroke}" stroke-width="1.3"/>
         <line x1="${-hw}" y1="${yBot + h}" x2="${hw}" y2="${yBot}" stroke="${stroke}" stroke-width="1.3"/>`;

  // Housing ground hatch on whichever race mates to Housing (outer by default; inner for spindle-mounted hubs)
  const outType = el.outerRaceType || (el.mountedGearId ? 'gear' : 'housing');
  const inType = el.innerRaceType || 'shaft';
  const outerGrounded = outType === 'housing';
  const innerGrounded = inType === 'housing';

  const makeGroundLine = (y, hatchDir) => (
    isFloating
      ? `<line x1="${-hw - 2}" y1="${y + hatchDir * 2}" x2="${hw + 2}" y2="${y + hatchDir * 2}" stroke="${STROKE_MUTED}" stroke-width="1.1" stroke-dasharray="2,2"/>`
      : `<line x1="${-hw - 4}" y1="${y}" x2="${hw + 4}" y2="${y}" stroke="${stroke}" stroke-width="1.6"/>
         <line x1="${-hw - 2}" y1="${y}" x2="${-hw - 5}" y2="${y + hatchDir * 4}" stroke="${stroke}" stroke-width="1.1"/>
         <line x1="0" y1="${y}" x2="-3" y2="${y + hatchDir * 4}" stroke="${stroke}" stroke-width="1.1"/>
         <line x1="${hw + 2}" y1="${y}" x2="${hw - 1}" y2="${y + hatchDir * 4}" stroke="${stroke}" stroke-width="1.1"/>`
  );

  const outerHatchTop = outerGrounded ? makeGroundLine(yTop - 3, -1) : '';
  const outerHatchBot = outerGrounded ? makeGroundLine(yBot + h + 3, 1) : '';
  const innerHatchTop = innerGrounded ? makeGroundLine(yTop + h + 3, 1) : '';
  const innerHatchBot = innerGrounded ? makeGroundLine(yBot - 3, -1) : '';

  return `
    <g class="iso-symbol iso-bearing">
      <rect x="${-hw}" y="${yTop}" width="${w}" height="${h}" fill="${FILL_BEARING}" stroke="${stroke}" stroke-width="1.6"/>
      ${innerSymbolTop}
      <rect x="${-hw}" y="${yBot}" width="${w}" height="${h}" fill="${FILL_BEARING}" stroke="${stroke}" stroke-width="1.6"/>
      ${innerSymbolBot}
      ${outerHatchTop}
      ${outerHatchBot}
      ${innerHatchTop}
      ${innerHatchBot}
    </g>
  `;
}

/**
 * Render Power Input / Power Output / Ground Mount / Coupling ISO 3952-1 symbols.
 */
export function renderBoundarySVG(el, selected = false, options = {}) {
  const stroke = selected ? ACCENT : STROKE_MAIN;

  if (el.type === 'power_input') {
    const isVar = el.controlMode === 'speed_variator' || el.controlMode === 'power_assist';
    const driveColor = selected ? ACCENT : (isVar ? '#4f46e5' : '#c2410c');
    const fillBg = isVar ? '#eef2ff' : '#fff7ed';
    const textCol = isVar ? '#4338ca' : '#c2410c';
    const pulleyOrSprocket = renderDriveWheelSVG(el, driveColor);
    return `
      <g class="iso-symbol iso-power-in">
        ${pulleyOrSprocket}
        <circle cx="-18" cy="0" r="12" fill="${fillBg}" stroke="${driveColor}" stroke-width="2"/>
        <text x="-18" y="3.5" text-anchor="middle" font-size="${isVar ? '8.5' : '10.5'}" font-weight="700" fill="${textCol}">${isVar ? 'MG' : 'M'}</text>
        ${isVar
          ? `<path d="M -5 0 L 9 0 M -1 -3.5 L -5 0 L -1 3.5 M 5 -3.5 L 9 0 L 5 3.5" fill="none" stroke="${textCol}" stroke-width="1.8"/>`
          : `<path d="M -5 0 L 8 0 M 3 -4 L 8 0 L 3 4" fill="none" stroke="#c2410c" stroke-width="2"/>`}
      </g>
    `;
  }

  if (el.type === 'power_output') {
    const driveColor = selected ? ACCENT : '#15803d';
    const pulleyOrSprocket = renderDriveWheelSVG(el, driveColor);
    return `
      <g class="iso-symbol iso-power-out">
        ${pulleyOrSprocket}
        <path d="M -10 0 L 10 0 M 5 -5 L 11 0 L 5 5" fill="none" stroke="${driveColor}" stroke-width="2.2"/>
        <rect x="12" y="-10" width="20" height="20" rx="2" fill="#f0fdf4" stroke="${driveColor}" stroke-width="1.8"/>
        <text x="22" y="4" text-anchor="middle" font-size="8.5" font-weight="700" fill="#15803d">OUT</text>
      </g>
    `;
  }

  if (el.type === 'ground_mount') {
    return `
      <g class="iso-symbol iso-ground">
        <line x1="0" y1="0" x2="0" y2="-16" stroke="${stroke}" stroke-width="2"/>
        <line x1="-12" y1="-16" x2="12" y2="-16" stroke="${stroke}" stroke-width="2.2"/>
        <line x1="-10" y1="-16" x2="-14" y2="-22" stroke="${stroke}" stroke-width="1.3"/>
        <line x1="-3" y1="-16" x2="-7" y2="-22" stroke="${stroke}" stroke-width="1.3"/>
        <line x1="4" y1="-16" x2="0" y2="-22" stroke="${stroke}" stroke-width="1.3"/>
        <line x1="11" y1="-16" x2="7" y2="-22" stroke="${stroke}" stroke-width="1.3"/>
      </g>
    `;
  }

  // Coupling / Clutch (ISO 3952-3 §8)
  // - Total visual width = overall width + axialTravel (Required Axial Space)
  // - Cross-shaft linked coupling (splitPart2: true): Part 1 on this shaft, Part 2 on the linked shaft
  // - Same-shaft coupling / clutch (splitPart2: false): Part 1 & Part 2 touch edge-to-edge inside the sleeve
  const overallW = Math.max(8, Math.min(300, Number(el.width) || 40));
  const travel = Math.max(0, Math.min(200, Number(el.axialTravel) || 0));
  const totalW = overallW + travel;
  const eng1 = Math.min(overallW, Math.max(2, Number(el.engagedWidth1) || overallW * 0.45));
  const halfH = Math.max(14, (Number(options.shaftOD) || 40) / 2 + 5);
  const innerH = Math.max(8, halfH - 3);
  const labelY = -(halfH + 2.5);

  if (options.splitPart2) {
    const sleeveW = Math.max(8, eng1 + 2);
    const hw1 = sleeveW / 2;
    const hwTrav = (sleeveW + travel) / 2;
    return `
      <g class="iso-symbol iso-coupling iso-coupling-part1">
        ${travel > 0 ? `<rect x="${-hwTrav}" y="${-(halfH + 1.5)}" width="${sleeveW + travel}" height="${(halfH + 1.5) * 2}" rx="2" fill="rgba(255,128,13,0.06)" stroke="#64748b" stroke-width="1" stroke-dasharray="3,2"/>` : ''}
        <rect x="${-hw1}" y="${-halfH}" width="${sleeveW}" height="${halfH * 2}" rx="2" fill="rgba(226,232,240,0.65)" stroke="${stroke}" stroke-width="1.8"/>
        <rect x="${-eng1 / 2}" y="${-innerH}" width="${eng1}" height="${innerH * 2}" fill="rgba(2,132,199,0.28)" stroke="#0369a1" stroke-width="1.1"/>
        <text x="0" y="${labelY}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#0369a1">1</text>
        <line x1="${-hw1}" y1="${-(halfH + 1)}" x2="${-hw1}" y2="${halfH + 1}" stroke="${stroke}" stroke-width="2.2"/>
        <line x1="${hw1}" y1="${-(halfH + 1)}" x2="${hw1}" y2="${halfH + 1}" stroke="${stroke}" stroke-width="2.2"/>
      </g>
    `;
  }

  const hwTotal = totalW / 2;
  const hwBody = overallW / 2;
  const showPart2 = Boolean(
    el.hasSecondInterface
    || (el.couplingType === 'clutch' && (el.engagedElement1Id || el.engagedElement2Id || el.engagedGearId))
  );
  const showPart3 = Boolean(el.hasThirdInterface);
  const eng2 = showPart2
    ? Math.min(overallW, Math.max(2, Number(el.engagedWidth2) || Number(el.engagedWidth1) || overallW * 0.45))
    : 0;
  const eng3 = showPart3
    ? Math.min(overallW, Math.max(2, Number(el.engagedWidth3) || eng2 || eng1))
    : 0;

  // Same-shaft: engaged bands touch each other edge-to-edge.
  // When all 3 interfaces are enabled: [2 (Element 1) | 1 (Shaft) | 3 (Element 2)]
  let bandsSVG = '';
  if (showPart3) {
    const totalEng = eng2 + eng1 + eng3;
    const x2 = -totalEng / 2;
    const x1 = x2 + eng2;
    const x3 = x1 + eng1;
    bandsSVG = `
      <rect x="${x2}" y="${-innerH}" width="${eng2}" height="${innerH * 2}" fill="rgba(255,128,13,0.30)" stroke="#b34d00" stroke-width="1.1"/>
      <text x="${x2 + eng2 / 2}" y="${labelY}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#b34d00">2</text>
      <rect x="${x1}" y="${-innerH}" width="${eng1}" height="${innerH * 2}" fill="rgba(2,132,199,0.28)" stroke="#0369a1" stroke-width="1.1"/>
      <text x="${x1 + eng1 / 2}" y="${labelY}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#0369a1">1</text>
      <rect x="${x3}" y="${-innerH}" width="${eng3}" height="${innerH * 2}" fill="rgba(16,185,129,0.30)" stroke="#047857" stroke-width="1.1"/>
      <text x="${x3 + eng3 / 2}" y="${labelY}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#047857">3</text>
    `;
  } else {
    const totalEng = eng1 + eng2;
    const band1X = showPart2 ? -totalEng / 2 : -eng1 / 2;
    const band2X = band1X + eng1;
    bandsSVG = `
      <rect x="${band1X}" y="${-innerH}" width="${eng1}" height="${innerH * 2}" fill="rgba(2,132,199,0.28)" stroke="#0369a1" stroke-width="1.1"/>
      <text x="${band1X + eng1 / 2}" y="${labelY}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#0369a1">1</text>
      ${showPart2 ? `
        <rect x="${band2X}" y="${-innerH}" width="${eng2}" height="${innerH * 2}" fill="rgba(255,128,13,0.30)" stroke="#b34d00" stroke-width="1.1"/>
        <text x="${band2X + eng2 / 2}" y="${labelY}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#b34d00">2</text>
      ` : ''}
    `;
  }

  // Axial shift of sliding clutch sleeve inside its bounding box (neutral = 0, element1/element2 = ±travel/2)
  const shiftDir = Number(options.clutchShiftDir) || 0;
  const shiftX = shiftDir * (travel / 2);

  return `
    <g class="iso-symbol iso-coupling">
      ${travel > 0 ? `
        <!-- Total required axial space bounding box (overall width + axial travel) -->
        <rect x="${-hwTotal}" y="${-(halfH + 1.5)}" width="${totalW}" height="${(halfH + 1.5) * 2}" rx="2" fill="rgba(255,128,13,0.06)" stroke="#64748b" stroke-width="1.1" stroke-dasharray="3,2"/>
        <line x1="${-hwTotal}" y1="${-(halfH + 2.5)}" x2="${-hwTotal}" y2="${halfH + 2.5}" stroke="#64748b" stroke-width="1.4"/>
        <line x1="${hwTotal}" y1="${-(halfH + 2.5)}" x2="${hwTotal}" y2="${halfH + 2.5}" stroke="#64748b" stroke-width="1.4"/>
      ` : ''}
      <!-- Sliding coupling / clutch body -->
      <g transform="translate(${shiftX}, 0)">
        <rect x="${-hwBody}" y="${-halfH}" width="${overallW}" height="${halfH * 2}" rx="2" fill="rgba(226,232,240,0.65)" stroke="${stroke}" stroke-width="1.8"/>
        ${bandsSVG}
        <!-- End flange lines -->
        <line x1="${-hwBody}" y1="${-(halfH + 1)}" x2="${-hwBody}" y2="${halfH + 1}" stroke="${stroke}" stroke-width="2.2"/>
        <line x1="${hwBody}" y1="${-(halfH + 1)}" x2="${hwBody}" y2="${halfH + 1}" stroke="${stroke}" stroke-width="2.2"/>
      </g>
    </g>
  `;
}

/**
 * Render the mated half (Part 2 / Interface 2) of a linked coupling or clutch
 * directly on the target coaxial shaft end or engaged gear hub.
 */
export function renderCouplingPart2SVG(el, selected = false, options = {}) {
  const stroke = selected ? ACCENT : STROKE_MAIN;
  const overallW = Math.max(8, Math.min(90, Number(el.width) || 40));
  const eng2 = Math.min(overallW, Math.max(2, Number(el.engagedWidth2) || Number(el.engagedWidth1) || overallW * 0.45));
  const sleeveW = Math.max(8, eng2 + 2);
  const hw2 = sleeveW / 2;
  const halfH = Math.max(10, Number(options.halfH) || 14);
  const innerH = Math.max(6, halfH - 3);

  return `
    <g class="iso-symbol iso-coupling iso-coupling-part2">
      <rect x="${-hw2}" y="${-halfH}" width="${sleeveW}" height="${halfH * 2}" rx="2" fill="rgba(226,232,240,0.65)" stroke="${stroke}" stroke-width="1.8"/>
      <rect x="${-eng2 / 2}" y="${-innerH}" width="${eng2}" height="${innerH * 2}" fill="rgba(255,128,13,0.30)" stroke="#b34d00" stroke-width="1.1"/>
      <text x="0" y="${-halfH - 1.5}" text-anchor="middle" font-size="7" font-weight="700" fill="#b34d00">2</text>
      <line x1="${-hw2}" y1="${-halfH - 1}" x2="${-hw2}" y2="${halfH + 1}" stroke="${stroke}" stroke-width="2.2"/>
      <line x1="${hw2}" y1="${-halfH - 1}" x2="${hw2}" y2="${halfH + 1}" stroke="${stroke}" stroke-width="2.2"/>
    </g>
  `;
}

/**
 * ISO 3952-2 Pulley (grooved sheave + belt strands) or Chain Sprocket (toothed rim + chain strands).
 */
function renderDriveWheelSVG(el, stroke) {
  if (!el.driveType || el.driveType === 'direct') return '';
  const r = Math.max(12, (Number(el.pitchDiameter) || 160) / 2);
  const hw = Math.max(3, (Number(el.width) || 20) / 2);

  if (el.driveType === 'belt_pulley') {
    return `
      <g class="iso-pulley">
        <rect x="${-hw}" y="${-r}" width="${hw * 2}" height="${r * 2}" rx="2" fill="${FILL_GEAR}" stroke="${stroke}" stroke-width="1.8"/>
        <!-- Pulley groove V-notches -->
        <polyline points="${-hw},${-r} 0,${-r + 6} ${hw},${-r}" fill="none" stroke="${stroke}" stroke-width="1.6"/>
        <polyline points="${-hw},${r} 0,${r - 6} ${hw},${r}" fill="none" stroke="${stroke}" stroke-width="1.6"/>
        <!-- Twin belt strand lines -->
        <line x1="0" y1="${r}" x2="0" y2="${r + 22}" stroke="${stroke}" stroke-width="1.8"/>
        <line x1="${-hw + 2}" y1="${r + 2}" x2="${-hw + 2}" y2="${r + 20}" stroke="${stroke}" stroke-width="1.2" stroke-dasharray="4,2"/>
      </g>
    `;
  }

  // Chain sprocket
  return `
    <g class="iso-sprocket">
      <rect x="${-hw}" y="${-r}" width="${hw * 2}" height="${r * 2}" fill="${FILL_GEAR}" stroke="${stroke}" stroke-width="1.8"/>
      <line x1="${-hw - 5}" y1="${-r}" x2="${hw + 5}" y2="${-r}" stroke="${stroke}" stroke-width="2.2"/>
      <line x1="${-hw - 5}" y1="${r}" x2="${hw + 5}" y2="${r}" stroke="${stroke}" stroke-width="2.2"/>
      <!-- Dashed chain strand lines -->
      <line x1="0" y1="${r}" x2="0" y2="${r + 24}" stroke="${stroke}" stroke-width="2.2" stroke-dasharray="3,2"/>
    </g>
  `;
}

/**
 * Miniature ISO 3952 SVG icons for the left-hand drag-and-drop palette.
 */
export function getPaletteIconSVG(type) {
  switch (type) {
    case 'bearing':
      return `<svg viewBox="-16 -16 32 32" width="24" height="24">
        <line x1="-14" y1="0" x2="14" y2="0" stroke="#4b5563" stroke-width="1.4"/>
        <rect x="-7" y="-12" width="14" height="8" fill="#edf0f3" stroke="#1b1f26" stroke-width="1.5"/>
        <line x1="-7" y1="-12" x2="7" y2="-4" stroke="#1b1f26" stroke-width="1.1"/>
        <line x1="-7" y1="-4" x2="7" y2="-12" stroke="#1b1f26" stroke-width="1.1"/>
        <rect x="-7" y="4" width="14" height="8" fill="#edf0f3" stroke="#1b1f26" stroke-width="1.5"/>
        <line x1="-7" y1="4" x2="7" y2="12" stroke="#1b1f26" stroke-width="1.1"/>
        <line x1="-7" y1="12" x2="7" y2="4" stroke="#1b1f26" stroke-width="1.1"/>
      </svg>`;
    case 'tapered_bearing':
      return `<svg viewBox="-16 -16 32 32" width="24" height="24">
        <line x1="-14" y1="0" x2="14" y2="0" stroke="#4b5563" stroke-width="1.4"/>
        <rect x="-7" y="-12" width="14" height="8" fill="#edf0f3" stroke="#1b1f26" stroke-width="1.5"/>
        <line x1="-6" y1="-4" x2="6" y2="-12" stroke="#ff800d" stroke-width="1.8"/>
        <rect x="-7" y="4" width="14" height="8" fill="#edf0f3" stroke="#1b1f26" stroke-width="1.5"/>
        <line x1="-6" y1="4" x2="6" y2="12" stroke="#ff800d" stroke-width="1.8"/>
      </svg>`;
    case 'cylindrical_gear':
      return `<svg viewBox="-16 -18 32 36" width="24" height="24">
        <rect x="-5" y="-13" width="10" height="26" fill="#e2e6eb" stroke="#1b1f26" stroke-width="1.6"/>
        <line x1="-10" y1="-13" x2="10" y2="-13" stroke="#1b1f26" stroke-width="2"/>
        <line x1="-10" y1="13" x2="10" y2="13" stroke="#1b1f26" stroke-width="2"/>
        <line x1="-3" y1="-8" x2="3" y2="-4" stroke="#1b1f26" stroke-width="1.2"/>
        <line x1="-3" y1="-4" x2="3" y2="0" stroke="#1b1f26" stroke-width="1.2"/>
      </svg>`;
    case 'bevel_gear':
      return `<svg viewBox="-16 -16 32 32" width="24" height="24">
        <polygon points="-8,-13 8,-7 8,7 -8,13" fill="#e2e6eb" stroke="#1b1f26" stroke-width="1.6"/>
        <line x1="-12" y1="-14" x2="-4" y2="-11" stroke="#1b1f26" stroke-width="2"/>
        <line x1="-12" y1="14" x2="-4" y2="11" stroke="#1b1f26" stroke-width="2"/>
      </svg>`;
    case 'power_input':
      return `<svg viewBox="-16 -16 32 32" width="24" height="24">
        <circle cx="-3" cy="0" r="10" fill="#fff7ed" stroke="#c2410c" stroke-width="1.8"/>
        <text x="-3" y="4" text-anchor="middle" font-size="10" font-weight="700" fill="#c2410c">M</text>
        <path d="M 8 0 L 14 0 M 11 -3 L 14 0 L 11 3" fill="none" stroke="#c2410c" stroke-width="1.8"/>
      </svg>`;
    case 'power_output':
      return `<svg viewBox="-16 -16 32 32" width="24" height="24">
        <path d="M -12 0 L 4 0 M 0 -4 L 5 0 L 0 4" fill="none" stroke="#15803d" stroke-width="2"/>
        <rect x="6" y="-8" width="9" height="16" rx="1" fill="#f0fdf4" stroke="#15803d" stroke-width="1.6"/>
      </svg>`;
    case 'ground_mount':
      return `<svg viewBox="-16 -16 32 32" width="24" height="24">
        <line x1="0" y1="10" x2="0" y2="-4" stroke="#1b1f26" stroke-width="2"/>
        <line x1="-11" y1="-4" x2="11" y2="-4" stroke="#1b1f26" stroke-width="2"/>
        <line x1="-9" y1="-4" x2="-12" y2="-10" stroke="#1b1f26" stroke-width="1.3"/>
        <line x1="-2" y1="-4" x2="-5" y2="-10" stroke="#1b1f26" stroke-width="1.3"/>
        <line x1="5" y1="-4" x2="2" y2="-10" stroke="#1b1f26" stroke-width="1.3"/>
        <line x1="11" y1="-4" x2="8" y2="-10" stroke="#1b1f26" stroke-width="1.3"/>
      </svg>`;
    case 'coupling':
      return `<svg viewBox="-16 -16 32 32" width="24" height="24">
        <line x1="-13" y1="0" x2="-4" y2="0" stroke="#1b1f26" stroke-width="1.6"/>
        <line x1="4" y1="0" x2="13" y2="0" stroke="#1b1f26" stroke-width="1.6"/>
        <line x1="-4" y1="-10" x2="-4" y2="10" stroke="#1b1f26" stroke-width="2.2"/>
        <line x1="4" y1="-10" x2="4" y2="10" stroke="#1b1f26" stroke-width="2.2"/>
      </svg>`;
    default:
      return `<svg viewBox="-16 -16 32 32" width="24" height="24"><circle cx="0" cy="0" r="8" fill="#e2e6eb" stroke="#1b1f26" stroke-width="1.6"/></svg>`;
  }
}
