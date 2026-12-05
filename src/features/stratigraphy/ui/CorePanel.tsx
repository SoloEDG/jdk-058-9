import { Layers, Hammer } from 'lucide-react';
import type { CoreRecord, Dive } from '../../../shared/document';
import { location } from '../../../shared/format';
import { AGE_BASIS_LABEL, COLOR_LABEL, GAP_LABEL, GRAIN_LABEL } from '../model/strata';

const BAND_COLOR: Record<string, string> = {
  'ink-black': '#23272e',
  charcoal: '#565c66',
  umber: '#9a6536',
  'gray-ash': '#c3ccd0',
};
const COLUMN_H = 230;

export function CorePanel({ dive, drill, selectedId, onSelect }: {
  dive: Dive;
  drill: (short: boolean) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return <section className="panel cores">
    <header className="panel-head">
      <div><Layers size={17} /><h2>沉积芯采集</h2></div>
      <span className="instrument">{dive.cores.length} 根 · 追踪同一喷发夹层</span>
    </header>
    <div className="panel-body">
      <div className="core-actions">
        <button className="action" disabled={dive.outcome !== 'active' || dive.vehicle.charge <= 4} onClick={() => drill(false)}>
          <Hammer size={15} /> 钻取沉积芯 <span>−4% 电量</span>
        </button>
        <button className="action" disabled={dive.outcome !== 'active' || dive.vehicle.charge <= 3 || dive.cores.length === 0} onClick={() => drill(true)}>
          <Hammer size={15} /> 补采短芯 <span>−3%</span>
        </button>
      </div>
      {dive.cores.length === 0
        ? <p className="core-empty">在海图上选定站位后钻取沉积芯。每根芯记录色号、粒度、表面可信年代、压密率、冲刷断面与未取得长度；再到对比工坊检验哪些夹层可按同一喷发解释。</p>
        : <div className="core-list">{dive.cores.map(core => <CoreCard key={core.id} core={core} selected={core.id === selectedId} onSelect={onSelect} />)}</div>}
    </div>
  </section>;
}

function CoreCard({ core, selected, onSelect }: { core: CoreRecord; selected: boolean; onSelect: (id: string) => void }) {
  const scale = COLUMN_H / core.recoveredLength;
  return <article className={`core-card ${selected ? 'selected' : ''}`} onClick={() => onSelect(core.id)}>
    <div className="core-meta">
      <div className="core-title"><strong>{core.station}</strong>{core.short && <em className="short-badge">补采短芯</em>}</div>
      <small>{location(core.position.x, core.position.y)}</small>
      <small>表面 {core.surfaceAge.value} ka ±{core.surfaceAge.uncertainty} · {AGE_BASIS_LABEL[core.surfaceAge.basis]}</small>
      <small>回收 {core.recoveredLength} cm · 压密 {Math.round(core.compaction * 100)}% · {core.sedRate} cm/ka</small>
    </div>
    <div className="core-column-wrap">
      <div className="core-column" style={{ height: COLUMN_H }}>
        {core.bands.map(band => <div key={band.id} className="tephra-band"
          style={{ top: band.top * scale, height: Math.max(4, (band.bottom - band.top) * scale), background: BAND_COLOR[band.color] }}
          title={`${band.id} · ${COLOR_LABEL[band.color]} · ${GRAIN_LABEL[band.grain]} · ${band.inferred.ageTop}–${band.inferred.ageBottom} ka`} />)}
        {core.missing.filter(m => m.reason === 'no-recovery').map((m, i) => <div key={`g${i}`} className="gap-band"
          style={{ top: m.top * scale, height: Math.max(5, (m.bottom - m.top) * scale) }} title={m.note} />)}
        {core.scour.map((s, i) => <div key={`s${i}`} className="scour-line" style={{ top: s.depth * scale }} title={s.note} />)}
        <div className="core-base" style={{ top: COLUMN_H - 1 }} />
      </div>
      <div className="core-annotations">
        {core.bands.map(band => <div key={band.id} className="band-note" style={{ top: band.top * scale }}>
          <span className="dot" style={{ background: BAND_COLOR[band.color] }} />
          <strong>{band.id}</strong>
          <small>{COLOR_LABEL[band.color]} · {GRAIN_LABEL[band.grain]}{band.reworked && ' · 再搬运'}</small>
          <small className="age">{band.inferred.ageTop}–{band.inferred.ageBottom} ka</small>
        </div>)}
        {core.scour.map((s, i) => <div key={`sn${i}`} className="scour-note" style={{ top: s.depth * scale }}>
          <small>冲刷 {s.depth} cm · 缺 {s.removed} cm</small>
        </div>)}
        {core.missing.filter(m => m.reason !== 'washout').map((m, i) => <div key={`m${i}`} className="gap-note" style={{ top: Math.min(COLUMN_H - 14, m.top * scale) }}>
          <small>{GAP_LABEL[m.reason]} · {m.reason === 'below-core' ? `${core.recoveredLength} cm 以下` : `${m.top}–${m.bottom} cm`}</small>
        </div>)}
      </div>
    </div>
  </article>;
}
