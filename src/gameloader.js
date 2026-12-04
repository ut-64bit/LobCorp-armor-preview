/* LobCorp 防具プレビュー: ゲームの resources.assets から必要な素材を読み出す。
 * 配布物にはゲームの素材を含めず、利用者自身のゲームファイルから毎回（初回のみ）取り出す。
 *
 * BC7 / DXT5 の展開処理は texture2ddecoder (MIT License, Copyright (c) 2020 K0lb3) の
 * bcn.cpp（bimg 由来、BSD 2-Clause, Copyright 2011-2019 Branimir Karadzic）を JavaScript に移植したもの。
 */
(function (root) {
"use strict";

/* 読み出す対象（Lobotomy Corporation Steam版 resources.assets の PathID） */
const IDS = {
  skeleton: 5757,          // TextAsset: 職員の Spine 骨格
  portrait: 34364,         // GameObject: WorkerPortrait
  armorTexture: 1521,      // Texture2D: 素体防具
  armorSprites: [10700, 13485, 13772, 14048, 14309, 14557, 14796, 15022, 15244, 15450, 15648, 15837, 16022, 16196],
  basic: { eye: 12940, eyebrow: 11666, mouth: 12543, eyeclose: 10425, hairfront: 12899, hairback: 13323, portrait_Head: 10663, portrait_Symbol: 11282 },
};
const KEEP_ANIMS = ["Standing_1", "Standing_2", "Standing_3", "Standing_4", "Walk_Default_01", "Walk_Default_02", "Walk_Default_03", "Walk_Default_04"];

const CLS = { GameObject: 1, Texture2D: 28, TextAsset: 49, Sprite: 213, RectTransform: 224 };

class LoadError extends Error {}

/* ---------- バイト列の読み取り ---------- */
class Cur {
  constructor(u8, base = 0) { this.u = u8; this.v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.p = 0; this.base = base; }
  u8() { return this.u[this.p++]; }
  bool() { return this.u[this.p++] !== 0; }
  i16() { const x = this.v.getInt16(this.p, true); this.p += 2; return x; }
  u16() { const x = this.v.getUint16(this.p, true); this.p += 2; return x; }
  i32() { const x = this.v.getInt32(this.p, true); this.p += 4; return x; }
  u32() { const x = this.v.getUint32(this.p, true); this.p += 4; return x; }
  f32() { const x = this.v.getFloat32(this.p, true); this.p += 4; return x; }
  i64() { const x = this.v.getBigInt64(this.p, true); this.p += 8; return Number(x); }
  skip(n) { this.p += n; }
  align() { const a = (this.base + this.p) & 3; if (a) this.p += 4 - a; }
  bytes(n) { const b = this.u.subarray(this.p, this.p + n); this.p += n; return b; }
  cstr() { let e = this.p; while (this.u[e] !== 0) e++; const s = new TextDecoder().decode(this.u.subarray(this.p, e)); this.p = e + 1; return s; }
  str() { const n = this.i32(); const s = new TextDecoder().decode(this.bytes(n)); this.align(); return s; }
  pptr() { return { file: this.i32(), id: this.i64() }; }
}

/* ---------- SerializedFile (format 17 / Unity 2017.4) ---------- */
async function openAssets(read, fileSize) {
  if (fileSize < 64) throw new LoadError("ファイルが小さすぎます。resources.assets を選んでください。");
  const h = new DataView((await read(0, 20)).buffer);
  const metaSize = h.getUint32(0), version = h.getUint32(8), dataOffset = h.getUint32(12), bigEndian = h.getUint8(16);
  if (version !== 17 || bigEndian !== 0 || metaSize <= 0 || metaSize > fileSize) throw new LoadError("resources.assets ではないか、対応していない形式のファイルです。");
  const c = new Cur(await read(20, metaSize), 20);
  const unityVersion = c.cstr();
  c.i32(); // platform
  if (c.bool()) throw new LoadError("対応していない形式のファイルです（TypeTree あり）。");
  const types = [];
  for (let n = c.i32(), i = 0; i < n; i++) {
    const classID = c.i32(); c.u8(); c.i16();
    if (classID === 114) c.skip(16);
    c.skip(16);
    types.push(classID);
  }
  const objects = new Map();
  for (let n = c.i32(), i = 0; i < n; i++) {
    c.align();
    const id = c.i64(), start = c.u32(), size = c.u32(), t = c.i32();
    objects.set(id, { off: dataOffset + start, size, cls: types[t] });
  }
  async function get(id, cls) {
    const o = objects.get(id);
    if (!o || o.cls !== cls) throw new LoadError("このゲームのバージョンには対応していません（必要なデータが見つかりません）。");
    return new Cur(await read(o.off, o.size));
  }
  return { unityVersion, objects, get };
}

/* ---------- 各オブジェクト ---------- */
async function readTextAsset(A, id) {
  const c = await A.get(id, CLS.TextAsset);
  const name = c.str(); const n = c.i32();
  return { name, text: new TextDecoder().decode(c.bytes(n)) };
}

async function readTexture(A, id) {
  const c = await A.get(id, CLS.Texture2D);
  const name = c.str(); c.i32(); c.bool(); c.align();
  const w = c.i32(), h = c.i32(); c.i32(); const fmt = c.i32(); c.i32();
  c.bool(); c.align(); c.i32(); c.i32(); c.skip(24); c.i32(); c.i32();
  const len = c.i32();
  if (len <= 0) throw new LoadError("このゲームのバージョンには対応していません（画像データが別ファイルにあります）。");
  const data = c.bytes(len);
  return { name, w, h, rgba: decodeTexture(data, w, h, fmt) };
}

async function readSprite(A, id) {
  const c = await A.get(id, CLS.Sprite);
  const name = c.str();
  const rect = [c.f32(), c.f32(), c.f32(), c.f32()];
  c.skip(8 + 16);
  const ppu = c.f32();
  const pivot = [c.f32(), c.f32()];
  c.u32(); c.bool(); c.align();
  c.skip(24);
  for (let n = c.i32(), i = 0; i < n; i++) c.str();
  c.pptr(); c.align();
  const tex = c.pptr();
  return { name, rect, ppu, pivot, tex };
}

async function readGameObject(A, id) {
  const c = await A.get(id, CLS.GameObject);
  const comps = []; for (let n = c.i32(), i = 0; i < n; i++) comps.push(c.pptr());
  c.u32(); const name = c.str(); c.u16(); const active = c.bool();
  return { name, active, comps };
}

async function readRectTransform(A, id) {
  const c = await A.get(id, CLS.RectTransform);
  const go = c.pptr();
  const q = [c.f32(), c.f32(), c.f32(), c.f32()];
  c.skip(12);
  const scale = [c.f32(), c.f32(), c.f32()];
  const children = []; for (let n = c.i32(), i = 0; i < n; i++) children.push(c.pptr());
  c.pptr(); c.skip(16);
  const pos = [c.f32(), c.f32()], size = [c.f32(), c.f32()];
  return { go, q, scale, children, pos, size };
}

/* ---------- テクスチャ展開 ---------- */
function decodeTexture(src, w, h, fmt) {
  const out = new Uint8ClampedArray(w * h * 4);
  if (fmt === 4) out.set(src.subarray(0, w * h * 4));                         // RGBA32
  else if (fmt === 5) { for (let i = 0; i < w * h; i++) { out[i*4] = src[i*4+1]; out[i*4+1] = src[i*4+2]; out[i*4+2] = src[i*4+3]; out[i*4+3] = src[i*4]; } } // ARGB32
  else if (fmt === 25 || fmt === 12 || fmt === 10) {
    const blk = new Uint8Array(64); let p = 0;
    const bx = (w + 3) >> 2, by = (h + 3) >> 2, step = fmt === 10 ? 8 : 16;
    for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++, p += step) {
      if (fmt === 25) bc7Block(src, p, blk); else if (fmt === 12) { bc1Block(src, p + 8, blk); bc3Alpha(src, p, blk); } else bc1Block(src, p, blk);
      for (let j = 0; j < 4; j++) { const yy = y * 4 + j; if (yy >= h) break;
        for (let i = 0; i < 4; i++) { const xx = x * 4 + i; if (xx >= w) break;
          out.set(blk.subarray((j * 4 + i) * 4, (j * 4 + i) * 4 + 4), (yy * w + xx) * 4); } }
    }
  } else throw new LoadError("対応していない画像形式です（" + fmt + "）。");
  // Unity は下の行から並ぶので上下を反転
  const row = w * 4, tmp = new Uint8ClampedArray(row);
  for (let y = 0; y < (h >> 1); y++) { const a = y * row, b = (h - 1 - y) * row; tmp.set(out.subarray(a, a + row)); out.copyWithin(a, b, b + row); out.set(tmp, b); }
  return out;
}

function bc1Block(s, p, o) {
  const q0 = s[p] | s[p+1] << 8, q1 = s[p+2] | s[p+3] << 8;
  const c = (q) => { const r = q >> 11 & 31, g = q >> 5 & 63, b = q & 31; return [r << 3 | r >> 2, g << 2 | g >> 4, b << 3 | b >> 2]; };
  const a = c(q0), b = c(q1), C = [a, b];
  if (q0 > q1) { C[2] = [0,1,2].map(i => ((a[i] * 2 + b[i]) / 3) | 0); C[3] = [0,1,2].map(i => ((a[i] + b[i] * 2) / 3) | 0); }
  else { C[2] = [0,1,2].map(i => ((a[i] + b[i]) / 2) | 0); C[3] = [0, 0, 0]; }
  let d = (s[p+4] | s[p+5] << 8 | s[p+6] << 16 | s[p+7] << 24) >>> 0;
  for (let i = 0; i < 16; i++, d >>>= 2) { const k = C[d & 3]; o[i*4] = k[0]; o[i*4+1] = k[1]; o[i*4+2] = k[2]; o[i*4+3] = 255; }
}
function bc3Alpha(s, p, o) {
  const a = [s[p], s[p+1]];
  if (a[0] > a[1]) for (let i = 1; i < 7; i++) a[i+1] = ((a[0] * (7 - i) + a[1] * i) / 7) | 0;
  else { for (let i = 1; i < 5; i++) a[i+1] = ((a[0] * (5 - i) + a[1] * i) / 5) | 0; a[6] = 0; a[7] = 255; }
  let lo = (s[p+2] | s[p+3] << 8 | s[p+4] << 16) >>> 0, hi = (s[p+5] | s[p+6] << 8 | s[p+7] << 16) >>> 0;
  for (let i = 0; i < 8; i++, lo >>>= 3) o[i*4+3] = a[lo & 7];
  for (let i = 8; i < 16; i++, hi >>>= 3) o[i*4+3] = a[hi & 7];
}

const P2 = [0xcccc,0x8888,0xeeee,0xecc8,0xc880,0xfeec,0xfec8,0xec80,0xc800,0xffec,0xfe80,0xe800,0xffe8,0xff00,0xfff0,0xf000,0xf710,0x008e,0x7100,0x08ce,0x008c,0x7310,0x3100,0x8cce,0x088c,0x3110,0x6666,0x366c,0x17e8,0x0ff0,0x718e,0x399c,0xaaaa,0xf0f0,0x5a5a,0x33cc,0x3c3c,0x55aa,0x9696,0xa55a,0x73ce,0x13c8,0x324c,0x3bdc,0x6996,0xc33c,0x9966,0x0660,0x0272,0x04e4,0x4e40,0x2720,0xc936,0x936c,0x39c6,0x639c,0x9336,0x9cc6,0x817e,0xe718,0xccf0,0x0fcc,0x7744,0xee22];
const A2 = [15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,15,2,8,2,2,8,8,15,2,8,2,2,8,8,2,2,15,15,6,8,2,8,15,15,2,8,2,2,2,15,15,6,6,2,6,8,15,15,2,2,15,15,15,15,15,2,2,15];
const P3 = [0xaa685050,0x6a5a5040,0x5a5a4200,0x5450a0a8,0xa5a50000,0xa0a05050,0x5555a0a0,0x5a5a5050,0xaa550000,0xaa555500,0xaaaa5500,0x90909090,0x94949494,0xa4a4a4a4,0xa9a59450,0x2a0a4250,0xa5945040,0x0a425054,0xa5a5a500,0x55a0a0a0,0xa8a85454,0x6a6a4040,0xa4a45000,0x1a1a0500,0x0050a4a4,0xaaa59090,0x14696914,0x69691400,0xa08585a0,0xaa821414,0x50a4a450,0x6a5a0200,0xa9a58000,0x5090a0a8,0xa8a09050,0x24242424,0x00aa5500,0x24924924,0x24499224,0x50a50a50,0x500aa550,0xaaaa4444,0x66660000,0xa5a0a5a0,0x50a050a0,0x69286928,0x44aaaa44,0x66666600,0xaa444444,0x54a854a8,0x95809580,0x96969600,0xa85454a8,0x80959580,0xaa141414,0x96960000,0xaaaa1414,0xa05050a0,0xa0a5a5a0,0x96000000,0x40804080,0xa9a8a9a8,0xaaaaaa44,0x2a4a5254];
const A3 = [
  [3,3,15,15,8,3,15,15,8,8,6,6,6,5,3,3,3,3,8,15,3,3,6,10,5,8,8,6,8,5,15,15,8,15,3,5,6,10,8,15,15,3,15,5,15,15,15,15,3,15,5,5,5,8,5,10,5,10,8,13,15,12,3,3],
  [15,8,8,3,15,15,3,8,15,15,15,15,15,15,15,8,15,8,15,3,15,8,15,8,3,15,6,10,15,15,10,8,15,3,15,10,10,8,9,10,6,15,8,15,3,6,6,8,15,3,15,15,15,15,15,15,15,15,15,15,3,15,15,8]];
const FACT = [[0,21,43,64],[0,9,18,27,37,46,55,64],[0,4,9,13,17,21,26,30,34,38,43,47,51,55,60,64]];
// numSubsets, partitionBits, rotationBits, indexSelBits, colorBits, alphaBits, endpointPBits, sharedPBits, indexBits0, indexBits1
const MODES = [[3,4,0,0,4,0,1,0,3,0],[2,6,0,0,6,0,0,1,3,0],[3,6,0,0,5,0,0,0,2,0],[2,6,0,0,7,0,1,0,2,0],[1,0,2,1,5,6,0,0,2,3],[1,0,2,0,7,8,0,0,2,2],[1,0,0,0,7,7,1,0,4,0],[2,6,0,0,5,5,1,0,2,0]];

function bc7Block(s, p, o) {
  let bitPos = 0;
  const bitAt = (pos, n) => { let v = 0; for (let i = 0; i < n; i++) { const b = pos + i; v |= ((s[p + (b >> 3)] >> (b & 7)) & 1) << i; } return v; };
  const read = (n) => { const v = bitAt(bitPos, n); bitPos += n; return v; };
  let mode = 0; while (mode < 8 && read(1) === 0) mode++;
  if (mode === 8) { o.fill(0); return; }
  const [ns, pb, rb, isb, cb, ab, epb, spb, ib0, ib1] = MODES[mode];
  const mpb = epb || spb;
  const part = read(pb), rot = read(rb), sel = read(isb);
  const R = [], G = [], B = [], A = [];
  for (const E of [R, G, B]) for (let i = 0; i < ns * 2; i++) E[i] = (read(cb) << mpb) & 255;
  if (ab) for (let i = 0; i < ns * 2; i++) A[i] = (read(ab) << mpb) & 255; else for (let i = 0; i < 6; i++) A[i] = 255;
  if (mpb) for (let i = 0; i < ns; i++) {
    const pa = read(mpb), pbv = spb === 0 ? read(mpb) : pa;
    for (const E of [R, G, B, A]) { E[i*2] |= pa; E[i*2+1] |= pbv; }
  }
  const exp = (v, bits) => { v = (v << (8 - bits)) & 255; return (v | (v >> bits)) & 255; };
  for (const E of [R, G, B]) for (let i = 0; i < ns * 2; i++) E[i] = exp(E[i], cb + mpb);
  if (ab) for (let i = 0; i < ns * 2; i++) A[i] = exp(A[i], ab + mpb);
  const has1 = ib1 !== 0;
  const F = [FACT[ib0 - 2], has1 ? FACT[ib1 - 2] : FACT[ib0 - 2]];
  const off = [bitPos, bitPos + ns * (16 * ib0 - 1)];
  for (let idx = 0; idx < 16; idx++) {
    let sub = 0, anc = 0;
    if (ns === 2) { sub = (P2[part] >> idx) & 1; anc = sub ? A2[part] : 0; }
    else if (ns === 3) { sub = (P3[part] >>> (2 * idx)) & 3; anc = sub ? A3[sub - 1][part] : 0; }
    const a = idx === anc ? 1 : 0;
    const n0 = ib0 - a, n1 = has1 ? ib1 - a : 0;
    const i0 = bitAt(off[0], n0); const i1 = has1 ? bitAt(off[1], n1) : i0;
    off[0] += n0; off[1] += n1;
    const I = [i0, i1];
    const fc = F[sel][I[sel]], fa = F[sel ? 0 : 1][I[sel ? 0 : 1]];
    const k = sub * 2;
    let r = (R[k] * (64 - fc) + R[k+1] * fc + 32) >> 6;
    let g = (G[k] * (64 - fc) + G[k+1] * fc + 32) >> 6;
    let b = (B[k] * (64 - fc) + B[k+1] * fc + 32) >> 6;
    let al = (A[k] * (64 - fa) + A[k+1] * fa + 32) >> 6;
    if (rot === 1) [al, r] = [r, al]; else if (rot === 2) [al, g] = [g, al]; else if (rot === 3) [al, b] = [b, al];
    o[idx*4] = r; o[idx*4+1] = g; o[idx*4+2] = b; o[idx*4+3] = al;
  }
}

/* ---------- 切り出し ---------- */
function cropTopLeft(tex, rect) {
  const [rx, ry, rw, rh] = rect.map(Math.round);
  const x0 = rx, y0 = tex.h - (ry + rh);
  const out = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y++) out.set(tex.rgba.subarray(((y0 + y) * tex.w + x0) * 4, ((y0 + y) * tex.w + x0 + rw) * 4), y * rw * 4);
  return { w: rw, h: rh, rgba: out };
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/* ---------- 本体 ---------- */
async function extract(read, fileSize, onProgress = () => {}) {
  onProgress("ファイルを調べています…");
  const A = await openAssets(read, fileSize);

  onProgress("骨格を読んでいます…");
  const ta = await readTextAsset(A, IDS.skeleton);
  let d; try { d = JSON.parse(ta.text); } catch (e) { throw new LoadError("このゲームのバージョンには対応していません（骨格データが読めません）。"); }
  if (!d.bones || !d.skins || !d.animations) throw new LoadError("このゲームのバージョンには対応していません（骨格データが違います）。");
  const sk = { bones: d.bones, slots: d.slots, ik: d.ik, animations: {} };
  for (const k of KEEP_ANIMS) { if (!d.animations[k]) throw new LoadError("このゲームのバージョンには対応していません（アニメーション " + k + " がありません）。"); sk.animations[k] = d.animations[k]; }
  const skin = {};
  for (const [slot, atts] of Object.entries(d.skins.default)) {
    if (slot === "R Weapon" || slot === "L Weapon") continue;
    skin[slot] = {};
    for (const [an, a0] of Object.entries(atts)) {
      const a = Object.assign({}, a0);
      if (a.type === "mesh") for (const k of ["edges", "hull", "width", "height"]) delete a[k];
      skin[slot][an] = a;
    }
  }
  sk.skin = skin;
  for (const b of sk.bones) delete b.color;

  onProgress("職員ウィンドウの配置を読んでいます…");
  async function portraitNode(goId) {
    const go = await readGameObject(A, goId);
    let rt = null;
    for (const c of go.comps) { const o = A.objects.get(c.id); if (c.file === 0 && o && o.cls === CLS.RectTransform) { rt = await readRectTransform(A, c.id); break; } }
    if (!rt) throw new LoadError("このゲームのバージョンには対応していません（職員ウィンドウの配置が読めません）。");
    const [x, y, z, w] = rt.q;
    const rz = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * 180 / Math.PI;
    const kids = [];
    for (const ch of rt.children) { const crt = await readRectTransform(A, ch.id); kids.push(await portraitNode(crt.go.id)); }
    return { n: go.name, act: go.active, p: rt.pos.map(r3), s: rt.size.map(r3), r: r3(rz), k: rt.scale.slice(0, 2).map(r3), c: kids };
  }
  const portrait = await portraitNode(IDS.portrait);
  if (portrait.n !== "WorkerPortrait") throw new LoadError("このゲームのバージョンには対応していません（職員ウィンドウが違います）。");

  onProgress("画像を読んでいます…");
  const armorTex = await readTexture(A, IDS.armorTexture);
  const armorSprites = [];
  for (const id of IDS.armorSprites) {
    const s = await readSprite(A, id);
    if (s.tex.id !== IDS.armorTexture) throw new LoadError("このゲームのバージョンには対応していません（防具の切り出し範囲が違います）。");
    armorSprites.push({ name: s.name, rect: s.rect, pivot: s.pivot, ppu: s.ppu });
  }
  armorSprites.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const basic = {}, images = { armor0: { w: armorTex.w, h: armorTex.h, rgba: armorTex.rgba } };
  const texCache = new Map();
  for (const [key, id] of Object.entries(IDS.basic)) {
    const s = await readSprite(A, id);
    if (s.tex.file !== 0) throw new LoadError("このゲームのバージョンには対応していません（" + key + "）。");
    if (!texCache.has(s.tex.id)) texCache.set(s.tex.id, await readTexture(A, s.tex.id));
    images[key] = cropTopLeft(texCache.get(s.tex.id), s.rect);
    basic[key] = { rect: s.rect, ppu: s.ppu };
  }
  return { skeleton: sk, portrait, armorSprites, basic, images };
}

/* ブラウザ用: File から読み出し、画像を data URL にして返す */
async function extractFromFile(file, onProgress) {
  const read = async (off, len) => new Uint8Array(await file.slice(off, off + len).arrayBuffer());
  const raw = await extract(read, file.size, onProgress);
  const images = {};
  for (const [k, im] of Object.entries(raw.images)) {
    const c = document.createElement("canvas"); c.width = im.w; c.height = im.h;
    c.getContext("2d").putImageData(new ImageData(im.rgba, im.w, im.h), 0, 0);
    images[k] = c.toDataURL("image/png");
  }
  return { skeleton: raw.skeleton, portrait: raw.portrait, armorSprites: raw.armorSprites, basic: raw.basic, images };
}

root.LCLoader = { extract, extractFromFile, LoadError };
})(typeof window !== "undefined" ? window : globalThis);
