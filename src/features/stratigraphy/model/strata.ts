import type {
  AgeBasis, BandColor, CoreRecord, Eruption, GapReason, GrainScale,
  MissingInterval, ScourMark, TephraBand,
} from '../../../shared/document';
import { distance, type Point } from '../../../shared/geometry';

export const COLOR_LABEL: Record<BandColor, string> = {
  'ink-black': '墨黑', charcoal: '炭灰', umber: '赭褐', 'gray-ash': '浅灰',
};
export const GRAIN_LABEL: Record<GrainScale, string> = {
  clay: '黏土级', silt: '粉砂级', sand: '砂级', gravel: '砾级',
};
export const GRAIN_ORDER: GrainScale[] = ['clay', 'silt', 'sand', 'gravel'];
export const AGE_BASIS_LABEL: Record<AgeBasis, string> = {
  radiocarbon: '放射性碳', stratigraphic: '层位推算', inferred: '间接推断',
};
export const GAP_LABEL: Record<GapReason, string> = {
  washout: '冲刷缺层', 'no-recovery': '取芯漏失', 'below-core': '芯底未达',
};

// —— 地下真值：五次真实喷发。E1/E3/E5 颜色与粒度彼此相似，只能靠年代区分 ——
type EruptionTruth = Eruption & { reach: number; origin: Point };
const ERUPTIONS: EruptionTruth[] = [
  { id: 'E1', label: 'E1 北沟黑层', age: 2.4, uncertainty: 0.25, color: 'ink-black', grain: 'silt', reach: 470, origin: { x: 700, y: 229 } },
  { id: 'E2', label: 'E2 赭色夹层', age: 5.1, uncertainty: 0.4, color: 'umber', grain: 'sand', reach: 400, origin: { x: 700, y: 229 } },
  { id: 'E3', label: 'E3 北沟黑层', age: 8.7, uncertainty: 0.55, color: 'ink-black', grain: 'silt', reach: 560, origin: { x: 700, y: 229 } },
  { id: 'E4', label: 'E4 浅灰火山灰', age: 12.3, uncertainty: 0.7, color: 'gray-ash', grain: 'gravel', reach: 640, origin: { x: 621, y: 406 } },
  { id: 'E5', label: 'E5 古黑层', age: 16.2, uncertainty: 0.9, color: 'charcoal', grain: 'clay', reach: 700, origin: { x: 621, y: 406 } },
];
export const ERUPTION_CATALOG: Eruption[] = ERUPTIONS.map(({ id, label, age, uncertainty, color, grain }) => ({ id, label, age, uncertainty, color, grain }));

// —— 确定性随机数（同一站位重复取芯得到可复现结果） ——
function hashAt(p: Point, salt: string) {
  let h = 2166136261;
  const chars = `${salt}:${p.x.toFixed(1)}:${p.y.toFixed(1)}`;
  for (let i = 0; i < chars.length; i++) { h ^= chars.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type AgeModel = {
  surfaceAge: number; sedRate: number; compaction: number;
  scours: { depth: number; removed: number }[];
};

// 深度→年代：冲刷窗在年代轴上是一段空洞，窗后层位的年代必须跳回
export function ageAtDepth(d: number, m: AgeModel): number {
  let compact = 0, preComp = 0;
  for (const s of m.scours) {
    if (d <= s.depth) break;
    preComp += (s.depth - compact) / (1 - m.compaction);
    compact = s.depth;
    if (d <= s.depth) return m.surfaceAge + preComp / m.sedRate; // 冲刷面本身：窗下界年龄
    preComp += s.removed;
  }
  preComp += (d - compact) / (1 - m.compaction);
  return m.surfaceAge + preComp / m.sedRate;
}

// 年代→深度：被冲走窗口内的年代没有对应层位，返回冲刷面深度（由 ageInScour 另行判定缺失）
export function depthAtAge(age: number, m: AgeModel): number {
  let preConsumed = 0, compact = 0;
  for (const s of m.scours) {
    const preWinStart = preConsumed + (s.depth - compact) / (1 - m.compaction);
    const preWinEnd = preWinStart + s.removed;
    const pre = (age - m.surfaceAge) * m.sedRate;
    if (pre <= preWinStart) return compact + (pre - preConsumed) * (1 - m.compaction);
    if (pre <= preWinEnd) return s.depth; // 落在被冲走窗口
    preConsumed = preWinEnd;
    compact = s.depth;
  }
  return compact + ((age - m.surfaceAge) * m.sedRate - preConsumed) * (1 - m.compaction);
}

export function ageInScour(age: number, m: AgeModel): boolean {
  let preConsumed = 0, compact = 0;
  for (const s of m.scours) {
    const preWinStart = preConsumed + (s.depth - compact) / (1 - m.compaction);
    const preWinEnd = preWinStart + s.removed;
    const pre = (age - m.surfaceAge) * m.sedRate;
    if (pre <= preWinStart) return false;
    if (pre <= preWinEnd) return true;
    preConsumed = preWinEnd;
    compact = s.depth;
  }
  return false;
}

// 站位地质参数只由坐标决定，重复取芯共享同一套冲刷与沉积史
function siteGeology(p: Point) {
  const rnd = mulberry32(hashAt(p, 'geology'));
  const sedRate = 18 + rnd() * 10;           // cm/ka（去压密）
  const compaction = 0.18 + rnd() * 0.14;   // 18–32%
  const roll = rnd();
  const scourCount = roll < 0.45 ? 0 : roll < 0.85 ? 1 : 2; // 部分站位完全没有冲刷
  const scours: { depth: number; removed: number }[] = [];
  for (let i = 0; i < scourCount; i++) {
    const depth = 70 + rnd() * 260;
    const removed = 0.8 + rnd() * 1.9;      // ka 的沉积被冲走
    if (!scours.some(s => Math.abs(s.depth - depth) < 55)) scours.push({ depth, removed });
  }
  scours.sort((a, b) => a.depth - b.depth);
  return { sedRate, compaction, scours };
}

export function drillCore(position: Point, time: number, sequence: number, short: boolean): CoreRecord {
  const id = `C${String(sequence).padStart(2, '0')}`;
  const geo = mulberry32(hashAt(position, `noise:${sequence}`));
  const { sedRate, compaction, scours } = siteGeology(position);
  const basisRoll = geo();
  const basis: AgeBasis = basisRoll < 0.55 ? 'radiocarbon' : basisRoll < 0.85 ? 'stratigraphic' : 'inferred';
  const surfaceAge = 0.25 + geo() * 1.1;
  const uncertainty = basis === 'radiocarbon' ? 0.08 + geo() * 0.1 : basis === 'stratigraphic' ? 0.2 + geo() * 0.25 : 0.4 + geo() * 0.35;

  const recoveredLength = short ? Math.round(150 + geo() * 60) : Math.round(380 + geo() * 90);
  const model: AgeModel = { surfaceAge, sedRate, compaction, scours };

  // 期望出现的夹层（落在取芯深度内、且灰云能抵达该站位）
  const expected = ERUPTIONS.filter(e => {
    const d = depthAtAge(e.age, model);
    return d > 4 && d < recoveredLength && distance(position, e.origin) <= e.reach && !ageInScour(e.age, model);
  });

  const scourMarks: ScourMark[] = scours
    .filter(s => s.depth < recoveredLength + 1)
    .map(s => ({ depth: Math.round(s.depth), removed: Math.round(s.removed * sedRate), note: `底质突变 · 推断冲走约 ${(s.removed).toFixed(1)} ka` }));

  const missing: MissingInterval[] = scourMarks.map(s => ({
    top: s.depth, bottom: s.depth, reason: 'washout' as GapReason,
    note: `冲刷断面 · 缺 ${s.removed} cm 等时沉积`,
  }));

  // 被冲刷断面吞蚀的等时层
  const washedOut = ERUPTIONS.filter(e => ageInScour(e.age, model) && distance(position, e.origin) <= e.reach);
  for (const e of washedOut) {
    const s = scours[0];
    if (s) missing.push({ top: Math.round(s.depth), bottom: Math.round(s.depth), reason: 'washout', note: `${e.id} 等时层（${e.age} ka）推断被冲刷断面吞蚀` });
  }

  // 未取得的长度：取芯漏失（管内零回收段）+ 芯底以下
  const gapCount = short ? 1 + Math.floor(geo() * 2) : Math.floor(geo() * 2);
  for (let i = 0; i < gapCount; i++) {
    const top = 30 + geo() * (recoveredLength - 70);
    const len = 8 + geo() * 22;
    if (!missing.some(m => m.reason === 'no-recovery' && Math.abs(m.top - top) < 45)) {
      missing.push({ top: Math.round(top), bottom: Math.round(Math.min(recoveredLength, top + len)), reason: 'no-recovery', note: '管内零回收 · 层序未知' });
    }
  }

  // 芯底以下未取得段：列出本应可见但深度超标的夹层年代
  const below = ERUPTIONS.filter(e => {
    const d = depthAtAge(e.age, model);
    return d >= recoveredLength && distance(position, e.origin) <= e.reach;
  });
  if (below.length) {
    missing.push({
      top: recoveredLength, bottom: recoveredLength, reason: 'below-core',
      note: `芯底以下未取得 · 可能含 ${below.map(e => e.id).join('、')} 等时层`,
    });
  }

  const bands: TephraBand[] = [];
  for (const e of expected) {
    const center = depthAtAge(e.age, model);
    // 冲刷后剩余进尺不足：该年代本应落在更深处，本芯实际无法容纳
    if (center >= recoveredLength) {
      missing.push({ top: recoveredLength, bottom: recoveredLength, reason: 'below-core', note: `${e.id} 等时层位于冲刷面之下，剩余进尺未达` });
      continue;
    }
    const thickness = (1.4 + geo() * 2.6) * (1 - compaction);
    const top = Math.max(1, center - thickness / 2);
    const bottom = center + thickness / 2;
    // 若夹层与取芯漏失段重叠，则该带实际未回收
    if (missing.some(m => m.reason === 'no-recovery' && bottom > m.top && top < m.bottom)) {
      missing.push({ top: Math.round(top), bottom: Math.round(bottom), reason: 'no-recovery', note: `${e.id} 候选层位落入零回收段` });
      continue;
    }
    // 紧贴冲刷断面的黑带有概率是再搬运碎屑，而非原位喷发
    const nearScour = scourMarks.some(s => Math.abs(s.depth - center) < 16);
    const reworked = nearScour && geo() < 0.5;
    // 观测色号与粒度有测量偏差，但真值类别稳定
    const color = e.color;
    const grain = e.grain;
    const ageTop = ageAtDepth(bottom, model);
    const ageBottom = ageAtDepth(top, model);
    bands.push({
      id: `${id}-L${bands.length + 1}`,
      top: Math.round(top * 10) / 10, bottom: Math.round(bottom * 10) / 10,
      color, grain, reworked,
      inferred: { ageTop: Math.round(ageTop * 100) / 100, ageBottom: Math.round(ageBottom * 100) / 100 },
    });
  }
  bands.sort((a, b) => a.top - b.top).forEach((b, i) => { b.id = `${id}-L${i + 1}`; });
  missing.sort((a, b) => a.top - b.top);

  return {
    id, station: `ST-${String(sequence).padStart(2, '0')}`, position, time, short,
    recoveredLength, compaction: Math.round(compaction * 100) / 100, sedRate: Math.round(sedRate * 10) / 10,
    surfaceAge: { value: Math.round(surfaceAge * 100) / 100, uncertainty: Math.round(uncertainty * 100) / 100, basis },
    scour: scourMarks, missing, bands,
  };
}
