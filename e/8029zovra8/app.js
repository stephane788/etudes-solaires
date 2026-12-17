// Maquette 3D – étude solaire, implantation des panneaux.
// Repère local de la maison : x = u le long de la façade (vers la droite vue de la rue), z = v vers la rue, y = hauteur (m, niveau trottoir = 0).
// Emprises, hauteurs, pentes et cheminées mesurées sur le LiDAR SPW 2021-2022 ; façade d'après la photo Street View.
{
const $ = id => document.getElementById(id);
const S = {heat: false, spin: false};
// Base prudente : PVGIS 2011-2020 heure par heure, bridage IQ8MC (~320 W AC) inclus, donne 10 200-10 400 kWh/an ;
// on retient ~9 400 (sous l'année la plus faible, 2013 ≈ 9 500).
const KWH = 954, KWP = 0.5;
const ROT = 22 * Math.PI / 180;               // façade orientée 158° (SSE) : rotation du repère maison vers le repère monde
const ORIGIN = new THREE.Vector3(-8.40, 0, 2.25); // origine du repère maison dans le repère monde (est, haut, -nord)
const GARDEN = 0.8;                             // jardins arrière ~0,8 m au-dessus du trottoir

let ENV, D, scene, cam, ren, ctl, sun, world, panelsG, ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), dirty = true;
const draw = () => dirty = true;

// ---------- textures procédurales ----------
const TX = {};
function canvasTex(w, h, paint, rep = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ren.capabilities.getMaxAnisotropy(); t.repeat.set(...rep); return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
function shade(hex, k) { const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return '#' + c.getHexString(); }
function makeTextures() {
  const slate = (base, moss = 0) => canvasTex(512, 512, (x, w, h) => {   // 1 m × 1 m
    x.fillStyle = base; x.fillRect(0, 0, w, h);
    const rows = 4, rh = h / rows, cols = 5, cw = w / cols;
    for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
      const X = c * cw + (r % 2) * cw / 2, Y = r * rh;
      x.fillStyle = shade(base, rnd(-0.04, 0.04)); x.fillRect(X + 2, Y + 2, cw - 4, rh - 3);
      const g = x.createLinearGradient(0, Y, 0, Y + rh); g.addColorStop(0, 'rgba(255,255,255,0.05)'); g.addColorStop(0.85, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.4)');
      x.fillStyle = g; x.fillRect(X + 2, Y + 2, cw - 4, rh - 3);
    }
    x.fillStyle = 'rgba(0,0,0,0.5)'; for (let r = 0; r <= rows; r++) x.fillRect(0, r * rh - 2, w, 3);
    for (let i = 0; i < moss; i++) { x.fillStyle = `rgba(${rnd(90, 120)},${rnd(100, 125)},${rnd(60, 80)},${rnd(0.1, 0.3)})`; x.beginPath(); x.arc(rnd(0, w), rnd(0, h), rnd(3, 14), 0, 7); x.fill(); }
  });
  TX.slateDark = slate('#303338'); TX.slate = slate('#5b5e64', 60); TX.slate2 = slate('#5f5c58', 30);
  const brick = (base, joint) => canvasTex(512, 512, (x, w, h) => {      // 1 m × 1 m, briques 21 × 6,5 cm
    x.fillStyle = joint; x.fillRect(0, 0, w, h);
    const rows = 15, rh = h / rows, bw = w / 4.6;
    for (let r = 0; r < rows; r++) for (let c = -1; c < 6; c++) { x.fillStyle = shade(base, rnd(-0.08, 0.05)); x.fillRect(c * bw + (r % 2) * bw / 2 + 2, r * rh + 2, bw - 4, rh - 4); }
  });
  TX.brick = brick('#9b4430', '#c9bba6'); TX.brick2 = brick('#8a4a35', '#bdb09c'); TX.brickNew = brick('#a8503a', '#d2c8b8');
  TX.whiteBrick = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#d9d7d0'; x.fillRect(0, 0, w, h); const rows = 15, rh = h / rows, bw = w / 4.6;
    for (let r = 0; r < rows; r++) for (let c = -1; c < 6; c++) { x.fillStyle = shade('#efede7', rnd(-0.03, 0.01)); x.fillRect(c * bw + (r % 2) * bw / 2 + 2, r * rh + 2, bw - 4, rh - 4); } });
  TX.render = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#d8cbb0'; x.fillRect(0, 0, w, h); for (let i = 0; i < 1500; i++) { x.fillStyle = `rgba(0,0,0,${rnd(0, 0.05)})`; x.fillRect(rnd(0, w), rnd(0, h), 2, 2); } });
  TX.stone = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#a9aaa6'; x.fillRect(0, 0, w, h); for (let i = 0; i < 3000; i++) { x.fillStyle = `rgba(${rnd(0, 1) > .5 ? '255,255,255' : '0,0,0'},${rnd(0, 0.07)})`; x.fillRect(rnd(0, w), rnd(0, h), 2, 2); } });
  const garage = (base, line) => canvasTex(512, 512, (x, w, h) => { x.fillStyle = base; x.fillRect(0, 0, w, h); x.fillStyle = line; for (let i = 1; i < 5; i++) x.fillRect(0, i * h / 5 - 3, w, 6); for (let i = 1; i < 30; i++) x.fillRect(0, i * h / 30, w, 1); });
  TX.garageWhite = garage('#f1f1ee', 'rgba(0,0,0,0.12)'); TX.garageNavy = garage('#2e3f5c', 'rgba(0,0,0,0.25)');
  TX.shutter = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#eeeeea'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(0,0,0,0.13)'; for (let i = 0; i < 40; i++) x.fillRect(0, i * h / 40, w, 2); });
  TX.door = canvasTex(256, 512, (x, w, h) => { x.fillStyle = '#3a4048'; x.fillRect(0, 0, w, h); x.fillStyle = '#9fb3c4';
    [[0.55, 0.18], [0.35, 0.36], [0.55, 0.54], [0.35, 0.72]].forEach(([a, b]) => x.fillRect(a * w - 30, b * h, 60, 60)); x.fillStyle = '#c9ccd0'; x.fillRect(w * 0.12, h * 0.48, 10, 60); });
  TX.grass = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#4f7a30'; x.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { x.fillStyle = shade('#4f7a30', rnd(-0.08, 0.08)); x.fillRect(rnd(0, w), rnd(0, h), 2, rnd(2, 6)); } });
  TX.pave = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#76726b'; x.fillRect(0, 0, w, h); const n = 3; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { x.fillStyle = shade('#8e8981', rnd(-0.03, 0.03)); x.fillRect(c * w / n + 3, r * h / n + 3, w / n - 6, h / n - 6); } for (let i = 0; i < 4000; i++) { x.fillStyle = `rgba(0,0,0,${rnd(0, 0.06)})`; x.fillRect(rnd(0, w), rnd(0, h), 2, 2); } });
  TX.asphalt = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#55575b'; x.fillRect(0, 0, w, h); for (let i = 0; i < 20000; i++) { x.fillStyle = `rgba(${rnd(0, 1) > .5 ? '255,255,255' : '0,0,0'},${rnd(0, 0.08)})`; x.fillRect(rnd(0, w), rnd(0, h), 2, 2); } });
  TX.field = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#6f7446'; x.fillRect(0, 0, w, h); for (let i = 0; i < 32; i++) { x.fillStyle = shade('#6f7446', rnd(-0.05, 0.02)); x.fillRect(0, i * 16, w, 9); } });
  TX.cells = canvasTex(620, 1072, (x, w, h) => {   // KODAK 500 W Full Black, 1 961 × 1 134 mm
    x.fillStyle = '#0a0d14'; x.fillRect(0, 0, w, h);
    const cols = 6, rows = 18, m = 10, cw = (w - 2 * m) / cols, ch = (h - 2 * m - 8) / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const X = m + c * cw, Y = m + r * ch + (r >= rows / 2 ? 8 : 0);
      const g = x.createLinearGradient(X, Y, X + cw, Y + ch); g.addColorStop(0, '#141a29'); g.addColorStop(1, '#0d111c');
      x.fillStyle = g; x.fillRect(X + 1.5, Y + 1.5, cw - 3, ch - 3);
      x.fillStyle = 'rgba(120,130,150,0.10)'; for (let b = 1; b <= 9; b++) x.fillRect(X + b * cw / 10, Y + 2, 1, ch - 4);
    }
    x.strokeStyle = '#1b1f27'; x.lineWidth = 10; x.strokeRect(5, 5, w - 10, h - 10);
  });
}
const MAT = {};
function mat(key) {
  if (MAT[key]) return MAT[key];
  const std = o => new THREE.MeshStandardMaterial(Object.assign({roughness: 0.9, metalness: 0}, o));
  const m = {
    slate: () => std({map: TX.slate, roughness: 0.75}), slate2: () => std({map: TX.slate2, roughness: 0.75}), slateDark: () => std({map: TX.slateDark, roughness: 0.65}),
    brick: () => std({map: TX.brick}), brick2: () => std({map: TX.brick2}), brickNew: () => std({map: TX.brickNew}), whiteBrick: () => std({map: TX.whiteBrick}),
    render: () => std({map: TX.render}), stone: () => std({map: TX.stone, roughness: 0.85}),
    grass: () => std({map: TX.grass}), pave: () => std({map: TX.pave}), asphalt: () => std({map: TX.asphalt, roughness: 0.95}), field: () => std({map: TX.field}),
    fascia: () => std({color: 0x2f3237, roughness: 0.55}), zinc: () => std({color: 0x7d838b, roughness: 0.35, metalness: 0.6}),
    white: () => std({color: 0xf2f2ef, roughness: 0.5}), dark: () => std({color: 0x2d3035, roughness: 0.45}),
    glass: () => new THREE.MeshPhysicalMaterial({envMap: ENV, color: 0x1f2a36, roughness: 0.04, metalness: 0.1, envMapIntensity: 1.3, clearcoat: 1}),
    garageWhite: () => std({map: TX.garageWhite, roughness: 0.4}), garageNavy: () => std({map: TX.garageNavy, roughness: 0.4}), shutter: () => std({map: TX.shutter, roughness: 0.5}),
    door: () => std({map: TX.door, roughness: 0.45}), line: () => std({color: 0xf2f2ee, roughness: 0.6}), curb: () => std({color: 0xb5b0a6}),
    hedge: () => std({color: 0x3a6328, roughness: 1, flatShading: true}), leaf: () => std({color: 0x3f6c26, roughness: 1, flatShading: true}), leaf2: () => std({color: 0x2f5a1e, roughness: 1, flatShading: true}), trunk: () => std({color: 0x5a4636}),
    pframe: () => std({color: 0x15171b, roughness: 0.35, metalness: 0.7}), rail: () => std({color: 0x9aa0a8, roughness: 0.4, metalness: 0.7}),
    panel: () => new THREE.MeshPhysicalMaterial({envMap: ENV, map: TX.cells, roughness: 0.18, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.7})
  }[key]();
  return MAT[key] = m;
}
const M = m => typeof m === 'string' ? mat(m) : m;
const add = (geo, m, parent = world, cast = true) => { const o = new THREE.Mesh(geo, Array.isArray(m) ? m.map(M) : M(m)); o.castShadow = cast; o.receiveShadow = true; parent.add(o); return o; };

// ---------- primitives ----------
function slab(c, thick, topMat, sideMat, parent) { // 4 coins supérieurs [u,y,v], dessus texturé en mètres
  const V = c.map(p => new THREE.Vector3(...p));
  const n = V[1].clone().sub(V[0]).cross(V[3].clone().sub(V[0])).normalize(); if (n.y < 0) n.negate();
  const B = V.map(p => p.clone().addScaledVector(n, -thick));
  const L1 = V[0].distanceTo(V[1]), L2 = V[0].distanceTo(V[3]);
  const pos = [], uv = [], idx = [], g = new THREE.BufferGeometry();
  const quad = (a, b, cc, d, uvs) => { const k = pos.length / 3; [a, b, cc, d].forEach(p => pos.push(p.x, p.y, p.z)); uv.push(...uvs); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  quad(V[0], V[1], V[2], V[3], [0, 0, L1, 0, L1, L2, 0, L2]);
  quad(B[3], B[2], B[1], B[0], [0, 0, 1, 0, 1, 1, 0, 1]);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(V[j], V[i], B[i], B[j], [0, 0, 1, 0, 1, 1, 0, 1]); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.addGroup(0, 6, 0); g.addGroup(6, idx.length - 6, 1); g.computeVertexNormals();
  return add(g, [topMat, sideMat], parent);
}
function box(u0, u1, y0, y1, v0, v1, m, metres = true) {
  const g = new THREE.BoxGeometry(Math.abs(u1 - u0), Math.abs(y1 - y0), Math.abs(v1 - v0));
  if (metres) { const uvs = g.attributes.uv, p = g.attributes.position, nn = g.attributes.normal;
    for (let i = 0; i < uvs.count; i++) { const ax = Math.abs(nn.getX(i)) > 0.5 ? ['Z', 'Y'] : Math.abs(nn.getY(i)) > 0.5 ? ['X', 'Z'] : ['X', 'Y']; uvs.setXY(i, p['get' + ax[0]](i) + 50, p['get' + ax[1]](i) + 50); } }
  const o = add(g, m); o.position.set((u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2); return o;
}
const face = (u0, u1, y0, y1, v, s, m, d = 0.03) => box(u0, u1, y0, y1, v, v + s * d, m, false);

function windowAt(u0, u1, y0, y1, v, s, o = {}) {
  const fr = o.frame || 'white', fw = 0.07;
  face(u0, u1, y0, y1, v, s, fr, 0.06);
  face(u0 + fw, u1 - fw, y0 + fw, y1 - fw, v + s * 0.01, s, 'glass', 0.06);
  if (u1 - u0 > 1.0) face((u0 + u1) / 2 - 0.03, (u0 + u1) / 2 + 0.03, y0, y1, v + s * 0.02, s, fr, 0.06);
  if (o.shutter) face(u0 + 0.02, u1 - 0.02, y0 + (y1 - y0) * (1 - o.shutter), y1 - 0.02, v + s * 0.03, s, 'shutter', 0.06);
  box(u0 - 0.08, u1 + 0.08, y0 - 0.1, y0, v, v + s * 0.13, o.sill || 'white');
  if (o.lintel) {
    box(u0 - 0.18, u1 + 0.18, y1, y1 + 0.22, v, v + s * 0.05, 'stone');
    box((u0 + u1) / 2 - 0.12, (u0 + u1) / 2 + 0.12, y1, y1 + 0.3, v, v + s * 0.08, 'stone');
    box(u0 - 0.18, u0, y1 - 0.25, y1, v, v + s * 0.05, 'stone'); box(u1, u1 + 0.18, y1 - 0.25, y1, v, v + s * 0.05, 'stone');
  }
}
function gable(h) {
  const ov = h.ov ?? 0.25, W = h.u1 - h.u0;
  const shp = new THREE.Shape([[-h.vb, -0.3], [-h.vf, -0.3], [-h.vf, h.eF], [-h.rv, h.rh], [-h.vb, h.eB]].map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(shp, {depth: W, bevelEnabled: false}); g.rotateY(Math.PI / 2); g.translate(h.u0, 0, 0);
  const p = g.attributes.position, uv = g.attributes.uv, nn = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, Math.abs(nn.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i), p.getY(i));
  add(g, h.wall);
  const sF = (h.rh - h.eF) / (h.vf - h.rv), sB = (h.rh - h.eB) / (h.rv - h.vb), th = 0.12, lift = 0.05;
  const yF = v => h.rh - sF * (v - h.rv), yB = v => h.rh - sB * (h.rv - v);
  slab([[h.u0, yF(h.vf + ov) + lift, h.vf + ov], [h.u1, yF(h.vf + ov) + lift, h.vf + ov], [h.u1, h.rh + lift, h.rv], [h.u0, h.rh + lift, h.rv]], th, h.roof, 'fascia');
  slab([[h.u1, yB(h.vb - ov) + lift, h.vb - ov], [h.u0, yB(h.vb - ov) + lift, h.vb - ov], [h.u0, h.rh + lift, h.rv], [h.u1, h.rh + lift, h.rv]], th, h.roof, 'fascia');
  const rc = add(new THREE.CylinderGeometry(0.1, 0.1, W, 12, 1, false, 0, Math.PI), 'fascia'); rc.rotation.z = Math.PI / 2; rc.position.set((h.u0 + h.u1) / 2, h.rh + lift, h.rv);
  for (const [v, y, s] of [[h.vf + ov + 0.06, yF(h.vf + ov) - 0.05, 1], [h.vb - ov - 0.06, yB(h.vb - ov) - 0.05, -1]]) {
    if (h.boxGutter && s === 1) { box(h.u0, h.u1, y - 0.3, y + 0.12, h.vf, v + 0.05, 'fascia'); continue; }
    const gt = add(new THREE.CylinderGeometry(0.075, 0.075, W - 0.02, 14, 1, true, 0, Math.PI), 'zinc'); gt.rotation.z = Math.PI / 2; gt.rotation.x = Math.PI; gt.position.set((h.u0 + h.u1) / 2, y, v);
    const ds = add(new THREE.CylinderGeometry(0.045, 0.045, y, 10), 'zinc'); ds.position.set(h.u1 - 0.2, y / 2, v - s * 0.02);
  }
}
function chimney(u, v, top, roofY) {
  box(u - 0.3, u + 0.3, roofY - 0.4, top, v - 0.3, v + 0.3, 'brick');
  box(u - 0.36, u + 0.36, top, top + 0.1, v - 0.36, v + 0.36, 'stone');
  box(u - 0.12, u + 0.12, top + 0.1, top + 0.35, v - 0.12, v + 0.12, 'fascia');
}
function tree(u, v, H, r) {
  const t = add(new THREE.CylinderGeometry(0.22, 0.35, H * 0.45, 10), 'trunk'); t.position.set(u, GARDEN + H * 0.22, v);
  [[0, 0.62, 0, 1], [0.5, 0.75, 0.3, 0.8], [-0.5, 0.72, -0.2, 0.85], [0.1, 0.9, -0.4, 0.7], [-0.2, 0.55, 0.5, 0.75]].forEach(([dx, dy, dz, k], i) => {
    const s = add(new THREE.IcosahedronGeometry(r * k, 1), i % 2 ? 'leaf2' : 'leaf'); s.position.set(u + dx * r, GARDEN + H * dy, v + dz * r); });
}
function plane(u0, u1, v0, v1, y, m, rep) {
  const g = new THREE.PlaneGeometry(u1 - u0, v1 - v0); g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (u1 - u0) / rep, uv.getY(i) * (v1 - v0) / rep);
  const o = add(g, m, world, false); o.position.set((u0 + u1) / 2, y, (v0 + v1) / 2); return o;
}
function label(t, p, col, big = false, onTop = big) {
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 1024; c.height = 256;
  x.font = `700 ${big ? 120 : 96}px "Red Hat Display",system-ui,sans-serif`; const w = Math.min(1000, x.measureText(t).width + 90);
  x.fillStyle = 'rgba(255,255,255,0.94)'; x.beginPath(); x.roundRect((1024 - w) / 2, 40, w, 176, 40); x.fill();
  x.fillStyle = col; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 512, 132);
  const tx = new THREE.CanvasTexture(c); tx.encoding = THREE.sRGBEncoding; tx.anisotropy = 8;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: tx, depthTest: !onTop})); s.scale.set(big ? 5 : 4, big ? 1.25 : 1, 1); s.position.copy(p); s.renderOrder = 9; world.add(s); return s;
}

// ---------- la rue ----------
function buildBlock() {
  plane(-90, 90, -60, -4.4, GARDEN, 'grass', 2);
  plane(-90, 90, -4.4, 12, 0, 'pave', 0.6);
  plane(-90, 90, 12, 19.5, 0.01, 'asphalt', 4);
  plane(-90, 90, 19.5, 21, 0.02, 'grass', 2);
  plane(-90, 90, 21, 100, 0, 'field', 6);
  box(-90, 90, 0, 0.14, 11.85, 12.05, 'curb'); box(-90, 90, 0, 0.14, 19.45, 19.6, 'curb');
  for (let u = -88; u < 90; u += 6) box(u, u + 3, 0.02, 0.03, 15.65, 15.8, 'line');
  box(-90, 90, 0.02, 0.03, 12.35, 12.45, 'line'); box(-90, 90, 0.02, 0.03, 19.05, 19.15, 'line');
  box(-90, 90, 0, GARDEN, -4.5, -4.4, 'curb');
  for (const u of [-13, -9.8, 4.4, 12.4, 19]) box(u - 0.3, u + 0.3, GARDEN, GARDEN + 1.5, -26, -7.3, 'hedge');
  box(-90, 90, GARDEN, GARDEN + 1.6, -26.6, -26, 'hedge');

  // ===== maison du client (mesures LiDAR) =====
  const H = {u0: -6.35, u1: 4.4, vb: -4.2, vf: 5.25, eF: 6.64, eB: 6.87, rv: 0.49, rh: 10.0, wall: 'brick', roof: 'slateDark', ov: 0.3, boxGutter: true};
  gable(H); const vf = H.vf, s = 1;
  box(H.u0, H.u1, 0, 0.55, vf, vf + 0.05, 'stone');
  box(H.u0, H.u1, 5.55, 5.68, vf, vf + 0.06, 'stone');
  for (let u = H.u0 + 0.1; u < H.u1 - 0.1; u += 0.32) box(u, u + 0.16, 5.72, 5.98, vf, vf + 0.07, 'white');
  box(H.u0, H.u1, 6.0, 6.12, vf, vf + 0.09, 'stone');
  face(-5.6, -2.95, 0.15, 2.35, vf, s, 'garageWhite', 0.04);
  box(-5.75, -2.8, 2.35, 2.55, vf, vf + 0.06, 'white');
  face(-2.05, -1.0, 0.65, 2.85, vf, s, 'door', 0.04);
  box(-2.2, -0.85, 2.85, 3.1, vf, vf + 0.06, 'stone');
  [[0, 0.22], [0.22, 0.44], [0.44, 0.66]].forEach(([y0, y1], i) => box(-2.35, -0.7, y0, y1, vf, vf + 1.0 - i * 0.3, 'stone'));
  windowAt(0.13, 1.43, 1.05, 2.65, vf, s, {frame: 'dark', shutter: 0.85, lintel: true, sill: 'stone'});
  windowAt(2.45, 3.35, 1.05, 2.65, vf, s, {frame: 'dark', shutter: 0.85, lintel: true, sill: 'stone'});
  [[-4.8, -3.85], [-1.95, -1.05], [0.2, 1.4], [2.5, 3.35]].forEach(([a, b]) => windowAt(a, b, 3.75, 5.2, vf, s, {frame: 'dark', lintel: true, sill: 'white'}));
  box(-1, 4.2, 0, 4.25, -7.1, -4.2, 'brick'); box(-1.1, 4.3, 4.25, 4.4, -7.2, -4.2, 'fascia');
  windowAt(0.5, 2.6, GARDEN + 0.9, GARDEN + 2.6, -7.1, -1, {frame: 'dark'});
  [[-5, -4], [-2.5, -1.5]].forEach(([a, b]) => windowAt(a, b, GARDEN + 1.0, GARDEN + 2.4, H.vb, -1, {frame: 'dark'}));
  [[-4.8, -3.85], [-1.95, -1.05], [0.6, 1.5], [2.5, 3.35]].forEach(([a, b]) => windowAt(a, b, 4.2, 5.5, H.vb, -1, {frame: 'dark'}));
  chimney(-2.75, 0.6, 10.55, 10.0); chimney(3.9, 0.3, 10.35, 10.0);

  // ===== annexe garage à gauche (appentis) =====
  { const u0 = -9.8, u1 = -6.35, hi = 5.2, lo = 3.3, v0 = -3.5, v1 = 5.15;
    const shp = new THREE.Shape([[u0, 0], [u1, 0], [u1, hi], [u0, lo]].map(p => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(shp, {depth: v1 - v0, bevelEnabled: false}); g.translate(0, 0, v0);
    const p = g.attributes.position, uv = g.attributes.uv, nn = g.attributes.normal;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, Math.abs(nn.getZ(i)) > 0.5 ? p.getX(i) : p.getZ(i), p.getY(i));
    add(g, 'brick');
    slab([[u0 - 0.25, lo - 0.1, v1 + 0.25], [u1, hi + 0.05, v1 + 0.25], [u1, hi + 0.05, v0 - 0.2], [u0 - 0.25, lo - 0.1, v0 - 0.2]], 0.1, 'slate', 'fascia');
    face(-9.45, -6.7, 0.05, 2.55, v1, 1, 'garageWhite', 0.04); box(-9.6, -6.55, 2.55, 2.75, v1, v1 + 0.06, 'white');
    box(-13, -9.8, 0, 0.9, 4.9, 5.15, 'brick2');
  }
  // ===== voisin droit : bâtiment bas blanc =====
  gable({u0: 4.4, u1: 12.4, vb: -4.4, vf: 5.0, eF: 3.75, eB: 3.6, rv: 0.5, rh: 5.8, wall: 'whiteBrick', roof: 'slate'});
  box(4.4, 12.4, 0, 0.7, 5.0, 5.08, 'stone');
  windowAt(5.0, 6.6, 0.9, 2.3, 5.0, 1, {frame: 'white', shutter: 0.9});
  face(7.3, 9.9, 0.05, 2.35, 5.0, 1, 'garageNavy', 0.04);
  windowAt(10.4, 11.9, 0.9, 2.3, 5.0, 1, {frame: 'white', shutter: 0.9});
  // ===== maisons à droite =====
  gable({u0: 12.4, u1: 19, vb: -4.4, vf: 5.6, eF: 4.9, eB: 4.4, rv: 0.6, rh: 8.25, wall: 'brick2', roof: 'slate2'});
  face(13.0, 15.4, 0.05, 2.35, 5.6, 1, 'garageNavy', 0.04);
  windowAt(16.0, 17.4, 0.9, 2.3, 5.6, 1, {frame: 'white'}); windowAt(13.4, 14.6, 3.3, 4.4, 5.6, 1, {frame: 'white'}); windowAt(16.2, 17.4, 3.3, 4.4, 5.6, 1, {frame: 'white'});
  gable({u0: 19, u1: 29, vb: -4.5, vf: 6.2, eF: 5.6, eB: 4.8, rv: 1.0, rh: 9.2, wall: 'render', roof: 'slateDark'});
  [20.5, 23.5, 26.5].forEach(u => { windowAt(u - 0.6, u + 0.6, 0.9, 2.3, 6.2, 1); windowAt(u - 0.6, u + 0.6, 3.7, 5.0, 6.2, 1); });
  // ===== maison récente à gauche (en retrait) =====
  gable({u0: -24, u1: -14, vb: -7.5, vf: 1.5, eF: 5.0, eB: 5.0, rv: -3, rh: 8.0, wall: 'brickNew', roof: 'slateDark'});
  [-22.5, -19.5, -16.5].forEach(u => { windowAt(u - 0.6, u + 0.6, 0.9, 2.3, 1.5, 1, {frame: 'dark'}); windowAt(u - 0.55, u + 0.55, 3.4, 4.5, 1.5, 1, {frame: 'dark'}); });
  tree(15.4, -11.2, 13.5, 3.6); tree(-17, -14, 10, 3.2); tree(-21, -9, 8, 2.5); tree(6, -18, 8, 2.6);
  label('N° 219', new THREE.Vector3(-1, 12.3, 0.5), '#e0115f', true);
  label('Route de la Hesbaye', new THREE.Vector3(-14, 0.9, 15.8), '#0b1f4b');
}

// ---------- scène ----------
function build() {
  const st = $('stage');
  ren = new THREE.WebGLRenderer({antialias: true});
  ren.setPixelRatio(Math.min(devicePixelRatio, 2));
  ren.outputEncoding = THREE.sRGBEncoding; ren.toneMapping = THREE.ACESFilmicToneMapping; ren.toneMappingExposure = 0.9;
  ren.shadowMap.enabled = true; ren.shadowMap.type = THREE.PCFSoftShadowMap;
  st.prepend(ren.domElement);
  scene = new THREE.Scene();
  const sky = document.createElement('canvas'); sky.width = 4; sky.height = 256; const sx = sky.getContext('2d'), sg = sx.createLinearGradient(0, 0, 0, 256);
  sg.addColorStop(0, '#4f86cf'); sg.addColorStop(0.6, '#9fc0e6'); sg.addColorStop(1, '#e3ecf5'); sx.fillStyle = sg; sx.fillRect(0, 0, 4, 256);
  scene.background = new THREE.CanvasTexture(sky); scene.background.encoding = THREE.sRGBEncoding;
  scene.fog = new THREE.Fog(0xdde8f2, 80, 180);
  ENV = new THREE.PMREMGenerator(ren).fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  cam = new THREE.PerspectiveCamera(36, 1, 0.1, 500);
  ctl = new THREE.OrbitControls(cam, ren.domElement); ctl.enableDamping = true; ctl.maxPolarAngle = 1.5; ctl.minDistance = 4; ctl.maxDistance = 90;
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x5a4a38, 0.75));
  sun = new THREE.DirectionalLight(0xfff1d8, 2.2); sun.castShadow = true;
  const big = Math.min(innerWidth, innerHeight) > 500; sun.shadow.mapSize.set(big ? 4096 : 2048, big ? 4096 : 2048);
  Object.assign(sun.shadow.camera, {left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 170}); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3; sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, sun.target);
  world = new THREE.Group(); world.rotation.y = ROT; world.position.copy(ORIGIN); scene.add(world); world.updateMatrixWorld();
  makeTextures(); buildBlock();
  const cp = new THREE.Shape([new THREE.Vector2(0, 1.6), new THREE.Vector2(0.6, -0.8), new THREE.Vector2(0, -0.3), new THREE.Vector2(-0.6, -0.8)]);
  const cg = new THREE.ShapeGeometry(cp); cg.rotateX(-Math.PI / 2);
  const cmp = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({color: 0xe0115f})); const cpos = world.localToWorld(new THREE.Vector3(-20, 0.05, 10)); cmp.position.copy(cpos); scene.add(cmp);
  const nl = label('N', new THREE.Vector3(), '#e0115f', false, false); world.remove(nl); scene.add(nl); nl.scale.set(1.6, 0.4, 1); nl.position.copy(cpos).add(new THREE.Vector3(0, 0.6, -2.4));
  panelsG = new THREE.Group(); world.add(panelsG);
  new ResizeObserver(size).observe(st); size();
  ren.domElement.addEventListener('pointermove', hover); ren.domElement.addEventListener('pointerleave', () => $('tip').style.display = 'none');
  ctl.addEventListener('change', draw);
  view('rue'); loop();
}

// ---------- panneaux ----------
function heatCol(r) { const t = Math.max(0, Math.min(1, (r - 0.6) / 0.38)), a = new THREE.Color('#e0115f'), b = new THREE.Color('#f4a340'), c = new THREE.Color('#2f6fe0'); return t < 0.5 ? a.lerp(b, t * 2) : b.lerp(c, (t - 0.5) * 2); }
const list = () => D.layouts.A;
function render3() {
  panelsG.clear();
  const cf = D.house.cf, roofY = (u, v) => cf[0] + cf[1] * v, lift = 0.05 + 0.12 + 0.1;
  list().forEach(p => {
    const c = p.uv.map(([u, v]) => [u, roofY(u, v) + lift, v]);
    const L1 = Math.hypot(c[1][0] - c[0][0], c[1][2] - c[0][2]), L2 = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1], c[3][2] - c[0][2]);
    const portrait = L2 > L1;
    const o = slab(c, 0.035, S.heat ? new THREE.MeshStandardMaterial({color: heatCol(p.rel), roughness: 0.5}) : 'panel', 'pframe', panelsG); o.userData = p;
    const uv = o.geometry.attributes.uv, q = portrait ? [0, 0, 1, 0, 1, 1, 0, 1] : [1, 0, 1, 1, 0, 1, 0, 0];
    for (let i = 0; i < 4; i++) uv.setXY(i, q[i * 2], q[i * 2 + 1]); uv.needsUpdate = true;
  });
  // rails de fixation : un par rangée, sous les panneaux
  const rowsV = [...new Set(list().map(p => p.uv[0][1].toFixed(2)))];
  rowsV.forEach(vs => {
    const row = list().filter(p => p.uv[0][1].toFixed(2) === vs);
    const uMin = Math.min(...row.map(p => p.uv[0][0])) - 0.05, uMax = Math.max(...row.map(p => p.uv[1][0])) + 0.05;
    for (const t of [0.22, 0.78]) {
      const v = row[0].uv[0][1] + (row[0].uv[3][1] - row[0].uv[0][1]) * t, y = roofY(0, v) + lift - 0.075;
      const r = add(new THREE.BoxGeometry(uMax - uMin, 0.05, 0.04), 'rail', panelsG); r.position.set((uMin + uMax) / 2, y, v);
    }
  });
  $('legend').style.display = S.heat ? 'block' : 'none';
  draw();
}

// ---------- soleil ----------
function sunPos(doy, hUTC, lat = 50.6172, lon = 4.926) {
  const g = 2 * Math.PI / 365 * (doy - 1 + (hUTC - 12) / 24), R = Math.PI / 180;
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const ha = ((hUTC * 60 + eq + 4 * lon) / 4 - 180) * R, la = lat * R;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(dec) * Math.cos(la)) + Math.PI;
  return {el, az};
}
function setSun() {
  if (!sun) return;
  const doy = +$('day').value, h = +$('hour').value, off = (doy > 88 && doy < 300) ? 2 : 1;
  const {el, az} = sunPos(doy, h - off), up = el > 0.01;
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
  $('hlab').textContent = `${hh}:${String(mm).padStart(2, '0')}` + (up ? ` · soleil à ${Math.round(el * 180 / Math.PI)}°` : ' · nuit');
  const tgt = world.localToWorld(new THREE.Vector3(-1, 4, 0)), d = 90;
  sun.target.position.copy(tgt);
  sun.position.copy(tgt).add(new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.max(Math.sin(el), 0.03), -Math.cos(az) * Math.cos(el)).multiplyScalar(d));
  sun.intensity = up ? 2.3 * Math.min(1, Math.sin(el) * 2.5 + 0.15) : 0;
  sun.color.setHSL(0.09, 0.9, up ? 0.62 + 0.3 * Math.min(1, Math.sin(el) * 2) : 0.5);
  ren.toneMappingExposure = up ? 0.9 : 0.4;
  draw();
}

// ---------- vues ----------
const VIEWS = {rue: [[1, 5.5, 27], [-1, 4.6, 0]], jardin: [[-12, 16, -24], [-1, 5, -1]], toit: [[2, 15, 13], [-1, 7.6, 2.5]], dessus: [[-1, 36, 1.2], [-1, 0, 1]]};
function view(k) {
  const [p, t] = VIEWS[k];
  cam.position.copy(world.localToWorld(new THREE.Vector3(...p))); ctl.target.copy(world.localToWorld(new THREE.Vector3(...t)));
  cam.lookAt(ctl.target); ctl.update();
  document.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === k)); draw();
}
function size() { const st = $('stage'), w = st.clientWidth, h = st.clientHeight; ren.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < 600 ? 52 : 36; cam.updateProjectionMatrix(); draw(); }
function loop() {
  requestAnimationFrame(loop);
  if (S.spin) { const t = ctl.target, o = cam.position.clone().sub(t); o.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.003); cam.position.copy(t.clone().add(o)); dirty = true; }
  if (ctl.update()) dirty = true;
  if (dirty) { ren.render(scene, cam); dirty = false; }
}
function hover(e) {
  const r = ren.domElement.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse, cam); const hit = ray.intersectObjects(panelsG.children.filter(o => o.userData.side))[0], tip = $('tip');
  if (!hit) { tip.style.display = 'none'; return; }
  const p = hit.object.userData;
  tip.textContent = `Panneau KODAK 500 W · ${Math.round(p.rel * 100)} % · ≈ ${Math.round(p.rel * KWH * KWP)} kWh/an`;
  tip.style.display = 'block'; tip.style.left = Math.min(e.clientX - r.left + 12, r.width - 260) + 'px'; tip.style.top = (e.clientY - r.top + 12) + 'px';
}

// ---------- chiffres ----------
function stats() {
  const L = list(), tot = L.reduce((s, p) => s + p.rel * KWH * KWP, 0), H = D.house, fr = n => String(n).replace('.', ',');
  const avg = L.reduce((s, p) => s + p.rel, 0) / L.length, mn = Math.min(...L.map(p => p.rel)), mx = Math.max(...L.map(p => p.rel));
  const fig = (v, t, c = '') => `<div class="fig ${c}"><b>${v}</b><span>${t}</span></div>`;
  $('figs').innerHTML = fig(L.length, `panneaux · ${fr((L.length * KWP).toFixed(1))} kWc`, 'hot') + fig('5 × 4', 'en paysage, versant avant') +
    fig('158°', 'orientation sud-sud-est') + fig('≈ ' + (Math.round(tot / 100) * 100).toLocaleString('fr-BE') + ' kWh', 'production estimée par an') + fig(Math.round(avg * 100) + ' %', 'du rendement d\'un panneau idéal');
  $('bars').innerHTML = `<div><span>Versant avant</span><s style="width:${avg * 100}%"></s><span>${Math.round(avg * 100)} %</span></div>` +
    `<div><span>Écart</span><span>${Math.round(mn * 100)} à ${Math.round(mx * 100)} %</span><span></span></div>`;
  const rows = [['Largeur du toit', fr(H.W.toFixed(1)) + ' m'], ['Rampant avant (égout → faîtage)', fr(H.SF.toFixed(1)) + ' m'], ['Pente avant / arrière', fr(H.pitchF) + '° / ' + fr(H.pitchB) + '°'],
    ['Orientation du versant avant', '158° (SSE)'], ['Hauteur faîtage / égout avant', '≈ 9,8 m / 6,6 m'], ['Cheminées', '2, sur le faîtage'],
    ['Champ de panneaux', '9,8 × 4,5 m'], ['Dégagement sous les cheminées', '≈ 0,4 m']];
  $('meas').innerHTML = rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('');
}

// ---------- interactions ----------
document.querySelectorAll('#views button').forEach(b => b.onclick = () => view(b.dataset.v));
$('heat').onclick = e => { S.heat = !S.heat; e.currentTarget.setAttribute('aria-pressed', S.heat); render3(); };
$('spin').onclick = e => { S.spin = !S.spin; e.currentTarget.setAttribute('aria-pressed', S.spin); };
$('hour').oninput = setSun; $('day').onchange = setSun;
const hot = window.claude?.hot;
hot?.snapshot(() => ({heat: S.heat, day: $('day').value, hour: $('hour').value}));
async function start(d) {
  if (d?.day) { $('day').value = d.day; $('hour').value = d.hour; S.heat = !!d.heat; $('heat').setAttribute('aria-pressed', S.heat); }
  try {
    D = await fetch('data.json').then(r => r.json());
    if (document.fonts) await document.fonts.ready;
    build(); $('load').remove(); render3(); stats(); setSun();
  } catch (e) { $('load').textContent = 'La maquette 3D n\'a pas pu se charger.'; console.error(e); }
}
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
}
