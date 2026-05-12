'use strict';
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

// ISO 3166-1 numeric codes matching the world-atlas dataset
const COUNTRY_ISO = {
  'Thailand': 764, 'Japan': 392, 'Italy': 380, 'Australia': 36,
  'USA': 840, 'France': 250, 'United Kingdom': 826, 'India': 356,
  'Vietnam': 704, 'South Korea': 410, 'Brazil': 76, 'Chile': 152,
  'Norway': 578, 'Egypt': 818, 'Saudi Arabia': 682, 'China': 156,
  'Germany': 276, 'Mexico': 484, 'Argentina': 32, 'New Zealand': 554,
  'South Africa': 710,
};

let worldData = null;

// Extract the largest polygon ring for a country from loaded TopoJSON
function getCountryRing(name) {
  const targetId = COUNTRY_ISO[name];
  const features = topojson.feature(worldData, worldData.objects.countries).features;
  const feat = features.find(f => +f.id === targetId);
  if (!feat) return null;
  const geom = feat.geometry;
  let rings;
  if (geom.type === 'Polygon') {
    rings = [geom.coordinates[0]];
  } else {
    rings = geom.coordinates.map(p => p[0]);
  }
  // Pick largest ring (main landmass for multi-island countries)
  return rings.reduce((best, r) => r.length > best.length ? r : best, rings[0]);
}

// Convert lon/lat pairs to canvas-space coords with Mercator aspect correction
function geoToPoly(pts, refLon, refLat) {
  const k = 20;
  const cosRef = Math.cos(refLat * Math.PI / 180);
  return pts.map(([lon, lat]) => [
    (lon - refLon) * cosRef * k,
    -(lat - refLat) * k
  ]);
}

function trueCentroid(pts) {
  let cx = 0, cy = 0, a = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  a /= 2;
  return [cx / (6 * a), cy / (6 * a)];
}

// ── Canvas setup ──────────────────────────────────────────────────────────────
const SIZE = Math.min(window.innerWidth * 0.92, window.innerHeight - 140, 580);
canvas.width = SIZE;
canvas.height = SIZE;
const CX = SIZE / 2, CY = SIZE / 2;

let POLY = [], SP = [];

function initCountry(name) {
  const pts = getCountryRing(name);
  if (!pts || pts.length < 3) return;

  const lons = pts.map(p => p[0]);
  const lats = pts.map(p => p[1]);
  const refLon = (Math.min(...lons) + Math.max(...lons)) / 2;
  const refLat = (Math.min(...lats) + Math.max(...lats)) / 2;

  const raw = geoToPoly(pts, refLon, refLat);
  const [cx, cy] = trueCentroid(raw);
  POLY = raw.map(([x, y]) => [x - cx, y - cy]);

  let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
  for (const [x, y] of POLY) {
    bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x);
    by0 = Math.min(by0, y); by1 = Math.max(by1, y);
  }
  const S = Math.min(SIZE * 0.76 / (bx1 - bx0), SIZE * 0.76 / (by1 - by0));
  SP = POLY.map(([x, y]) => [x * S, y * S]);

  containerAngle = 0; targetAngle = 0;
  waterTilt = 0; waterTiltVel = 0; zoom = 1.0;
  waterFraction = 0.5;
  if (rotSlider)   { rotSlider.value = 0;  rotVal.textContent = '0°'; }
  if (levelSlider) { levelSlider.value = 50; levelVal.textContent = '50%'; }
  document.querySelector('h1').textContent = name + ' Water Container';
  document.title = name + ' Water Container';
}

// ── State ─────────────────────────────────────────────────────────────────────
let containerAngle = 0;
let targetAngle    = 0;
let waterFraction  = 0.50;
let waterTilt      = 0;
let waterTiltVel   = 0;
let lastAngle      = 0;
let wavePhase      = 0;
let zoom           = 1.0;

// ── Controls ──────────────────────────────────────────────────────────────────
const levelSlider   = document.getElementById('levelSlider');
const levelVal      = document.getElementById('levelVal');
const rotSlider     = document.getElementById('rotSlider');
const rotVal        = document.getElementById('rotVal');
const countrySelect = document.getElementById('countrySelect');

levelSlider.addEventListener('input', () => {
  waterFraction = levelSlider.value / 100;
  levelVal.textContent = levelSlider.value + '%';
});
rotSlider.addEventListener('input', () => {
  const deg = parseInt(rotSlider.value);
  rotVal.textContent = deg + '°';
  targetAngle = deg * Math.PI / 180;
});
document.getElementById('resetBtn').addEventListener('click', () => {
  targetAngle = 0; containerAngle = 0;
  waterTilt = 0; waterTiltVel = 0; zoom = 1.0;
  waterFraction = 0.5;
  rotSlider.value = 0; rotVal.textContent = '0°';
  levelSlider.value = 50; levelVal.textContent = '50%';
});
countrySelect.addEventListener('change', () => initCountry(countrySelect.value));

// mouse drag → rotate
let dragging = false, dragStartX = 0, dragStartAngle = 0;
canvas.addEventListener('mousedown', e => {
  dragging = true; dragStartX = e.clientX; dragStartAngle = targetAngle;
});
window.addEventListener('mousemove', e => {
  if (!dragging) return;
  targetAngle = dragStartAngle + (e.clientX - dragStartX) * 0.01;
  const deg = Math.round(targetAngle * 180 / Math.PI);
  rotSlider.value = Math.max(-180, Math.min(180, deg));
  rotVal.textContent = rotSlider.value + '°';
});
window.addEventListener('mouseup', () => { dragging = false; });

// touch drag
let tStartX = 0, tStartAngle = 0;
canvas.addEventListener('touchstart', e => {
  tStartX = e.touches[0].clientX; tStartAngle = targetAngle; e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  targetAngle = tStartAngle + (e.touches[0].clientX - tStartX) * 0.012;
  const deg = Math.max(-180, Math.min(180, Math.round(targetAngle * 180 / Math.PI)));
  rotSlider.value = deg; rotVal.textContent = deg + '°';
  e.preventDefault();
}, { passive: false });

// scroll → zoom
canvas.addEventListener('wheel', e => {
  zoom = Math.max(0.35, Math.min(2.8, zoom * (e.deltaY > 0 ? 0.94 : 1.06)));
  e.preventDefault();
}, { passive: false });

// ── Geometry ──────────────────────────────────────────────────────────────────
function rotatePt(x, y, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

// Sutherland-Hodgman clip: keep y ≤ h (upper/north half-plane)
function clipBelow(poly, h) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const aIn = a[1] <= h, bIn = b[1] <= h;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (h - a[1]) / (b[1] - a[1]);
      out.push([a[0] + t * (b[0] - a[0]), h]);
    }
  }
  return out;
}

// Binary-search for the world-Y where frac of the polygon area is below it
function findWaterY(rotPoly, frac) {
  const total = polyArea(rotPoly);
  const target = (1 - frac) * total;
  let lo = Infinity, hi = -Infinity;
  for (const [, y] of rotPoly) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
  if (frac <= 0) return hi + 1;
  if (frac >= 1) return lo - 1;
  for (let i = 0; i < 64; i++) {
    const mid = (lo + hi) / 2;
    const clipped = clipBelow(rotPoly, mid);
    const a = clipped.length ? polyArea(clipped) : 0;
    if (a < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ── Draw ──────────────────────────────────────────────────────────────────────
function tracePoly(pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

// ── Render loop ───────────────────────────────────────────────────────────────
let lastTS = 0;
function frame(ts) {
  const dt = Math.min((ts - lastTS) / 1000, 0.05);
  lastTS = ts;

  ctx.clearRect(0, 0, SIZE, SIZE);

  containerAngle += (targetAngle - containerAngle) * 0.12;

  const dA = containerAngle - lastAngle;
  lastAngle = containerAngle;
  waterTiltVel += -dA * 18;
  waterTiltVel += -waterTilt * 4.0;
  waterTiltVel *= 0.91;
  waterTilt += waterTiltVel * dt;
  waterTilt = Math.max(-0.55, Math.min(0.55, waterTilt));

  wavePhase += 0.045;

  const rotPoly = SP.map(([x, y]) => rotatePt(x, y, containerAngle));
  const waterY  = findWaterY(rotPoly, waterFraction);

  let polyBottom = -Infinity;
  for (const [, y] of rotPoly) polyBottom = Math.max(polyBottom, y);

  ctx.save();
  ctx.translate(CX, CY);
  ctx.scale(zoom, zoom);

  // Container background
  ctx.save();
  ctx.rotate(containerAngle);
  tracePoly(SP);
  ctx.fillStyle = 'rgba(8,12,28,0.82)';
  ctx.fill();
  ctx.restore();

  // Water fill clipped to container shape, drawn in world (horizontal) space
  ctx.save();
  ctx.rotate(containerAngle);
  tracePoly(SP);
  ctx.clip();
  ctx.rotate(-containerAngle);

  const hw = SIZE * 1.5;
  const steps = 140;
  const dx = (2 * hw) / steps;

  ctx.beginPath();
  ctx.moveTo(-hw, waterY);
  for (let i = 0; i <= steps; i++) {
    const x = -hw + dx * i;
    const tilt = x * Math.tan(waterTilt);
    const wave = Math.sin(x * 0.038 + wavePhase) * 3.2
               + Math.sin(x * 0.020 - wavePhase * 0.65) * 2.0
               + Math.sin(x * 0.012 + wavePhase * 0.3) * 1.2;
    ctx.lineTo(x, waterY + tilt + wave);
  }
  ctx.lineTo(hw, hw * 3);
  ctx.lineTo(-hw, hw * 3);
  ctx.closePath();

  const gradTop = waterY - 30;
  const gradBot = Math.max(polyBottom, waterY + 60);
  const grd = ctx.createLinearGradient(0, gradTop, 0, gradBot);
  grd.addColorStop(0.00, 'rgba(140,228,255,0.92)');
  grd.addColorStop(0.08, 'rgba(55,170,240,0.93)');
  grd.addColorStop(0.35, 'rgba(22,105,210,0.94)');
  grd.addColorStop(1.00, 'rgba(18,68,175,0.95)');
  ctx.fillStyle = grd;
  ctx.fill();

  // Surface highlight
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const x = -hw + dx * i;
    const tilt = x * Math.tan(waterTilt);
    const wave = Math.sin(x * 0.038 + wavePhase) * 3.2
               + Math.sin(x * 0.020 - wavePhase * 0.65) * 2.0
               + Math.sin(x * 0.012 + wavePhase * 0.3) * 1.2;
    const y = waterY + tilt + wave;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(200,242,255,0.60)';
  ctx.lineWidth = 1.8 / zoom;
  ctx.stroke();

  // Subsurface shimmer bands
  for (let band = 0; band < 3; band++) {
    const offset = band * 28 + 18;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const x = -hw + dx * i;
      const tilt = x * Math.tan(waterTilt);
      const wave = Math.sin(x * 0.028 + wavePhase * 0.8 + band) * 2
                 + Math.sin(x * 0.015 - wavePhase * 0.5 + band) * 1.5;
      const y = waterY + tilt + wave + offset;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(160,220,255,${0.10 - band * 0.025})`;
    ctx.lineWidth = 1.2 / zoom;
    ctx.stroke();
  }

  ctx.restore(); // remove clip

  // Container outline with glow
  ctx.save();
  ctx.rotate(containerAngle);
  ctx.shadowColor = 'rgba(80,180,255,0.55)';
  ctx.shadowBlur = 18;
  tracePoly(SP);
  ctx.strokeStyle = 'rgba(140,210,255,0.85)';
  ctx.lineWidth = 2.0 / zoom;
  ctx.stroke();
  ctx.shadowBlur = 0;
  tracePoly(SP);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 5.0 / zoom;
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // main transform

  // HUD
  ctx.save();
  ctx.fillStyle = 'rgba(160,225,255,0.65)';
  ctx.font = '12px Arial';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(waterFraction * 100)}% filled`, SIZE - 10, SIZE - 10);
  ctx.fillText(`${Math.round(containerAngle * 180 / Math.PI)}°`, SIZE - 10, SIZE - 26);
  ctx.restore();

  requestAnimationFrame(frame);
}

// ── Startup ───────────────────────────────────────────────────────────────────
async function main() {
  ctx.fillStyle = 'rgba(140,200,255,0.5)';
  ctx.font = `${Math.round(SIZE * 0.038)}px Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Loading map data…', SIZE / 2, SIZE / 2);

  try {
    const res = await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json');
    worldData = await res.json();
  } catch (e) {
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'rgba(255,120,120,0.9)';
    ctx.fillText('Failed to load map data', SIZE / 2, SIZE / 2);
    return;
  }

  initCountry('Thailand');
  requestAnimationFrame(frame);
}
main();
