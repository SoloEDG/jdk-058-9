import type {
  Assignment, CoreRecord, Eruption, Interpretation, PlacementIssue,
  TephraBand, UnplacedSegment,
} from '../../../shared/document';
import { GRAIN_ORDER } from '../../stratigraphy/model/strata';

export const CATALOG_AGES: Record<string, number> = { E1: 2.4, E2: 5.1, E3: 8.7, E4: 12.3, E5: 16.2 };

export function bandOf(core: CoreRecord, bandId: string | null | undefined): TephraBand | undefined {
  return core.bands.find(b => b.id === bandId);
}

function signatureFit(band: TephraBand, eruption: Eruption) {
  const colorOk = band.color === eruption.color;
  const grainOk = Math.abs(GRAIN_ORDER.indexOf(band.grain) - GRAIN_ORDER.indexOf(eruption.grain)) <= 1;
  return { colorOk, grainOk };
}

function ageOverlaps(band: TephraBand, eruption: Eruption) {
  return band.inferred.ageTop <= eruption.age + eruption.uncertainty &&
    band.inferred.ageBottom >= eruption.age - eruption.uncertainty;
}

function findBand(core: CoreRecord, assignments: Assignment[]): TephraBand | undefined {
  const a = assignments.find(x => x.coreId === core.id);
  return bandOf(core, a?.bandId);
}

// 一次检验：对某喷发解释逐芯核对，输出状态、冲突与无法安放的层段
export function evaluate(
  eruption: Eruption,
  cores: CoreRecord[],
  assignments: Assignment[],
  others: Interpretation[],
): Pick<Interpretation, 'status' | 'issues' | 'unplaced'> {
  const issues: PlacementIssue[] = [];
  const unplaced: UnplacedSegment[] = [];
  let support = 0, weak = 0;

  for (const core of cores) {
    const a = assignments.find(x => x.coreId === core.id);
    if (!a) continue;
    const band = bandOf(core, a.bandId);

    if (band) {
      support++;
      const { colorOk, grainOk } = signatureFit(band, eruption);
      if (!colorOk) {
        weak++;
        issues.push({ coreId: core.id, kind: 'signature', text: `${core.station}：色号与 ${eruption.id} 真值不符（${band.color} ≠ ${eruption.color}）` });
      }
      if (!grainOk) {
        weak++;
        issues.push({ coreId: core.id, kind: 'signature', text: `${core.station}：粒度跨越两个粒级以上，不支持同源` });
      }
      if (!ageOverlaps(band, eruption)) {
        issues.push({ coreId: core.id, kind: 'age',
          text: `${core.station}：年代区间 ${band.inferred.ageTop}–${band.inferred.ageBottom} ka 与 ${eruption.id}（${eruption.age} ± ${eruption.uncertainty} ka）不相交` });
      }
      if (band.reworked) {
        weak++;
        issues.push({ coreId: core.id, kind: 'window', text: `${core.station}：该带紧贴冲刷断面且具再搬运构造，可能不是原位层` });
      }
    } else if (a.missingReason) {
      const reasonText: Record<NonNullable<Assignment['missingReason']>, string> = {
        scour: '冲刷断面吞蚀', gap: '取芯漏失', unrecovered: '芯底未达', absent: '灰云未抵达（缺层）',
      };
      weak++;
      issues.push({ coreId: core.id, kind: 'absence', text: `${core.station}：${eruption.id} 标记为缺失 —— ${reasonText[a.missingReason]}` });
    }
  }

  // 跨芯顺序一致性：同一芯内两喷发的安放深浅顺序必须与年代顺序一致
  for (const other of others) {
    const otherAge = CATALOG_AGES[other.eruptionId] ?? 0;
    for (const core of cores) {
      const b1 = findBand(core, assignments);
      const b2 = findBand(core, other.assignments);
      if (!b1 || !b2 || b1.id === b2.id) continue;
      const shallowerFirst = b1.top < b2.top;          // 浅者应年代更轻
      const ageYounger = eruption.age < otherAge;
      if (shallowerFirst !== ageYounger) {
        issues.push({ coreId: core.id, kind: 'order', text: `${core.station}：${eruption.id} 与 ${other.eruptionId} 深浅顺序与年代顺序冲突` });
      }
    }
  }

  // 未被任何解释安放的观测带（在全部解释的并集中核对）
  const usedBandIds = new Set<string>();
  for (const interp of others) for (const x of interp.assignments) if (x.bandId) usedBandIds.add(x.bandId);
  for (const x of assignments) if (x.bandId) usedBandIds.add(x.bandId);
  for (const core of cores) for (const band of core.bands) {
    if (!usedBandIds.has(band.id)) unplaced.push({ coreId: core.id, label: band.id, depth: `${band.top}–${band.bottom} cm` });
  }

  const hasHard = issues.some(i => i.kind === 'age' || i.kind === 'order' || i.kind === 'signature');
  const status: Interpretation['status'] = hasHard ? 'conflict' : support >= 2 && weak === 0 ? 'consistent' : 'tentative';
  return { status, issues, unplaced };
}

export const interpretationId = (eruptionId: string) => `H-${eruptionId}`;

// 自动生成候选解释：用年代区间相交 + 色号粒度兼容来安放
export function buildProposals(cores: CoreRecord[], catalog: Eruption[]): Interpretation[] {
  return catalog.map(eruption => {
    const assignments: Assignment[] = cores.map(core => {
      const candidate = core.bands
        .filter(b => signatureFit(b, eruption).colorOk && ageOverlaps(b, eruption))
        .sort((a, b) => a.top - b.top)[0];
      if (candidate) return { coreId: core.id, bandId: candidate.id, missingReason: null };
      const scourHit = core.missing.some(m => m.reason === 'washout');
      const gapHit = core.missing.some(m => m.reason === 'no-recovery');
      const below = core.missing.some(m => m.reason === 'below-core');
      return { coreId: core.id, bandId: null,
        missingReason: scourHit ? 'scour' : gapHit ? 'gap' : below ? 'unrecovered' : 'absent' };
    });
    return { id: interpretationId(eruption.id), eruptionId: eruption.id, assignments, status: 'tentative' as const, issues: [], unplaced: [], revision: [] };
  });
}

// 朴素色峰对齐：按深度顺序把各芯黑带一一配对 —— 刻意保留其冲突结论
export function naiveAlignment(cores: CoreRecord[], catalog: Eruption[]): Interpretation[] {
  const dark = catalog.filter(e => e.color === 'ink-black' || e.color === 'charcoal');
  return dark.map((eruption, index) => {
    const assignments: Assignment[] = cores.map(core => {
      const darkBands = core.bands.filter(b => b.color === 'ink-black' || b.color === 'charcoal').sort((a, b) => a.top - b.top);
      const band = darkBands[index];
      if (band) return { coreId: core.id, bandId: band.id, missingReason: null };
      return { coreId: core.id, bandId: null, missingReason: core.missing.some(m => m.reason === 'washout') ? 'scour' : 'absent' };
    });
    return { id: interpretationId(eruption.id), eruptionId: eruption.id, assignments, status: 'tentative' as const, issues: [], unplaced: [], revision: [] };
  });
}

// 补采短芯后按真实新增信息修订每条已有解释（保留 / 扩展 / 排除都留痕）
export function reviseForShortCore(
  existing: Interpretation[],
  shortCore: CoreRecord,
  cores: CoreRecord[],
  catalog: Eruption[],
): Interpretation[] {
  return existing.map(interp => {
    const eruption = catalog.find(e => e.id === interp.eruptionId);
    if (!eruption || interp.assignments.some(a => a.coreId === shortCore.id)) return interp;

    const fit = shortCore.bands
      .map(band => ({ band, fit: signatureFit(band, eruption) }))
      .filter(x => x.fit.colorOk && x.fit.grainOk && ageOverlaps(x.band, eruption))
      .sort((a, b) => a.band.top - b.band.top)[0];

    const note: Interpretation['revision'][number] = { shortCoreId: shortCore.id, decision: 'retained', reason: '' };
    let assignment: Assignment;

    if (fit) {
      assignment = { coreId: shortCore.id, bandId: fit.band.id, missingReason: null };
      const claimed = existing.some(other => other.eruptionId !== interp.eruptionId &&
        other.assignments.some(a => a.bandId === fit.band.id));
      note.decision = claimed ? 'retained' : 'extended';
      note.reason = claimed
        ? `新芯 ${fit.band.id} 已被另一解释占用，原解释维持不扩展`
        : `新芯 ${fit.band.id} 色号、粒度与年代区间均支持 ${eruption.id}，解释扩展至该芯`;
    } else {
      const inScour = shortCore.missing.some(m => m.reason === 'washout');
      const inGap = shortCore.missing.some(m => m.reason === 'no-recovery');
      const below = shortCore.missing.some(m => m.reason === 'below-core');
      assignment = { coreId: shortCore.id, bandId: null,
        missingReason: inScour ? 'scour' : inGap ? 'gap' : below ? 'unrecovered' : 'absent' };
      if (inScour || inGap || below) {
        note.decision = 'retained';
        note.reason = `新芯无可见层位，但存在${inScour ? '冲刷断面' : inGap ? '取芯漏失' : '芯底未取得'}，证据不足以排除，解释保留`;
      } else {
        note.decision = 'excluded';
        note.reason = `新芯完整覆盖应有深度且无冲刷/漏失，仍找不到与 ${eruption.id} 相容的夹层，解释在该芯被排除`;
      }
    }

    const assignments = [...interp.assignments, assignment];
    const rechecked = evaluate(eruption, cores, assignments, existing.filter(i => i !== interp));
    return { ...interp, assignments, revision: [...interp.revision, note], ...rechecked };
  });
}

// 手工调整安放后，或芯集变化后，对全部解释重新检验
export function reevaluateAll(interpretations: Interpretation[], cores: CoreRecord[], catalog: Eruption[]): Interpretation[] {
  return interpretations.map(interp => {
    const eruption = catalog.find(e => e.id === interp.eruptionId);
    if (!eruption) return interp;
    const visible = interp.assignments.filter(a => cores.some(c => c.id === a.coreId));
    return { ...interp, assignments: visible, ...evaluate(eruption, cores, visible, interpretations.filter(i => i !== interp)) };
  });
}
