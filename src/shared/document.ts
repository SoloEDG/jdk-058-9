import type { Point } from './geometry';

export type Vehicle = {
  position: Point; charge: number; hull: number; heading: number; speed: number;
};
export type Water = { temperature: number; chemical: number; turbidity: number; wear: number; flow: Point };
export type Channel = 'thermal' | 'chemical';
export type Reading = { position: Point; temperature: number; chemical: number; time: number; channel: Channel; range: number };
export type Sample = { position: Point; temperature: number; chemical: number; time: number; id: number; verdict: string };
export type Route = { points: Point[]; estimate: number; hasEvidence: boolean };
export type Event = { time: number; type: 'dive' | 'scan' | 'sample' | 'route' | 'dock' | 'lost' | 'core'; text: string; position: Point };

// —— 海底沉积芯与火山灰夹层对比 ——
export type GrainScale = 'clay' | 'silt' | 'sand' | 'gravel';
export type BandColor = 'ink-black' | 'charcoal' | 'umber' | 'gray-ash';
export type AgeBasis = 'radiocarbon' | 'stratigraphic' | 'inferred';
export type GapReason = 'washout' | 'no-recovery' | 'below-core';

export type TephraBand = {
  id: string;
  top: number; // 原始实测深度 cm（芯顶为 0，压密后坐标）
  bottom: number;
  color: BandColor;
  grain: GrainScale;
  reworked: boolean; // 再搬运黑带（邻近冲刷断面，可能不是原位喷发）
  inferred: { ageTop: number; ageBottom: number }; // 推断年代区间 ka BP
};

export type ScourMark = { depth: number; removed: number; note: string };
export type MissingInterval = { top: number; bottom: number; reason: GapReason; note: string };

export type CoreRecord = {
  id: string;
  station: string;
  position: Point;
  time: number;
  short: boolean;
  recoveredLength: number; // 取得长度 cm
  compaction: number; // 平均压密率 0–1
  sedRate: number; // 去压密沉积速率 cm/ka
  surfaceAge: { value: number; uncertainty: number; basis: AgeBasis };
  scour: ScourMark[];
  missing: MissingInterval[]; // 冲刷缺层、取芯漏失、芯底以下未取得
  bands: TephraBand[];
};

export type Eruption = {
  id: string;
  label: string;
  age: number; // ka BP
  uncertainty: number;
  color: BandColor;
  grain: GrainScale;
};

export type Assignment = {
  coreId: string;
  bandId: string | null;
  missingReason: 'scour' | 'gap' | 'unrecovered' | 'absent' | null;
};

export type PlacementIssue = {
  coreId: string;
  kind: 'age' | 'signature' | 'order' | 'absence' | 'window';
  text: string;
};

export type UnplacedSegment = { coreId: string; label: string; depth: string };

export type RevisionNote = {
  shortCoreId: string;
  decision: 'retained' | 'extended' | 'excluded';
  reason: string;
};

export type Interpretation = {
  id: string;
  eruptionId: string;
  assignments: Assignment[];
  status: 'consistent' | 'tentative' | 'conflict';
  issues: PlacementIssue[];
  unplaced: UnplacedSegment[];
  revision: RevisionNote[];
};

export type Dive = {
  vehicle: Vehicle; time: number; readings: Reading[]; samples: Sample[];
  events: Event[]; trail: Point[]; route: Route | null; outcome: 'active' | 'returned' | 'lost';
  cores: CoreRecord[]; interpretations: Interpretation[];
};
