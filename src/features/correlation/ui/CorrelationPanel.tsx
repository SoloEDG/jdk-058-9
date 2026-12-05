import { Archive, GitCompareArrows, Sparkles, TriangleAlert, CheckCircle2, HelpCircle } from 'lucide-react';
import type { Assignment, Dive, Interpretation } from '../../../shared/document';
import { location } from '../../../shared/format';
import { COLOR_LABEL, ERUPTION_CATALOG, GRAIN_LABEL } from '../../stratigraphy/model/strata';

const STATUS_META = {
  consistent: { label: '可按同一喷发解释', cls: 'ok', icon: CheckCircle2 },
  tentative: { label: '证据不足 · 暂定', cls: 'warn', icon: HelpCircle },
  conflict: { label: '仍分叉 · 存在冲突', cls: 'bad', icon: TriangleAlert },
} as const;

const REASON_OPTIONS: { value: NonNullable<Assignment['missingReason']>; label: string }[] = [
  { value: 'scour', label: '冲刷吞蚀' },
  { value: 'gap', label: '取芯漏失' },
  { value: 'unrecovered', label: '芯底未达' },
  { value: 'absent', label: '灰云未抵达' },
];

export function CorrelationPanel({ dive, proposals, align, setAssignment, archive }: {
  dive: Dive;
  proposals: () => void;
  align: () => void;
  setAssignment: (interpId: string, coreId: string, bandId: string | null, reason: Assignment['missingReason']) => void;
  archive: () => void;
}) {
  const { cores, interpretations } = dive;
  const counts = interpretations.reduce((acc, i) => { acc[i.status]++; return acc; }, { consistent: 0, tentative: 0, conflict: 0 } as Record<Interpretation['status'], number>);
  return <section className="panel correlation">
    <header className="panel-head">
      <div><GitCompareArrows size={17} /><h2>夹层对比工坊</h2></div>
      <button className="icon" title="归档原始深度与推断年代" aria-label="归档对比档案" onClick={archive}><Archive size={16} /></button>
    </header>
    <div className="panel-body">
      <div className="corr-actions">
        <button className="action" disabled={cores.length < 2} onClick={proposals}><Sparkles size={15} /> 生成候选解释</button>
        <button className="action ghost" disabled={cores.length < 2} onClick={align}><GitCompareArrows size={15} /> 简单色峰对齐</button>
      </div>
      {cores.length < 2
        ? <p className="core-empty">至少需要两根对比芯。注意：一根芯里几条相似黑带可能来自不同喷发，两地还会出现不同缺层，简单对齐颜色峰容易得到互相冲突的时间顺序。</p>
        : <p className="corr-summary" role="status">
            <span className="tag ok">同源 {counts.consistent}</span>
            <span className="tag warn">暂定 {counts.tentative}</span>
            <span className="tag bad">分叉 {counts.conflict}</span>
            <small>每条解释列出在各对比芯中不能安放的层段</small>
          </p>}
      <div className="interp-list">
        {interpretations.map(interp => {
          const eruption = ERUPTION_CATALOG.find(e => e.id === interp.eruptionId)!;
          const meta = STATUS_META[interp.status];
          const Icon = meta.icon;
          return <article key={interp.id} className={`interp-card ${meta.cls}`}>
            <div className="interp-head">
              <div><strong>{eruption.label}</strong>
                <small>{eruption.age} ± {eruption.uncertainty} ka · {COLOR_LABEL[eruption.color]} · {GRAIN_LABEL[eruption.grain]}</small></div>
              <span className={`status-pill ${meta.cls}`}><Icon size={13} /> {meta.label}</span>
            </div>
            <div className="assign-grid">
              {cores.map(core => {
                const a = interp.assignments.find(x => x.coreId === core.id);
                return <label key={core.id} className="assign-row">
                  <span title={location(core.position.x, core.position.y)}>{core.station}{core.short ? '·短' : ''}</span>
                  <select value={a?.bandId ? `band:${a.bandId}` : `miss:${a?.missingReason ?? 'absent'}`}
                    onChange={ev => {
                      const [kind, value] = ev.target.value.split(':');
                      setAssignment(interp.id, core.id, kind === 'band' ? value : null,
                        kind === 'band' ? null : value as Assignment['missingReason']);
                    }}>
                    <optgroup label="观测夹层">
                      {core.bands.length === 0 && <option value="miss:absent">（无可见黑带）</option>}
                      {core.bands.map(b => <option key={b.id} value={`band:${b.id}`}>
                        {b.id} · {b.top}–{b.bottom} cm · {COLOR_LABEL[b.color]}{b.reworked ? ' · 再搬运' : ''}
                      </option>)}
                    </optgroup>
                    <optgroup label="缺失解释">
                      {REASON_OPTIONS.map(r => <option key={r.value} value={`miss:${r.value}`}>缺层 · {r.label}</option>)}
                    </optgroup>
                  </select>
                </label>;
              })}
            </div>
            {interp.issues.length > 0 && <ul className="issue-list">
              {interp.issues.map((issue, i) => <li key={i} className={`issue ${issue.kind}`}><TriangleAlert size={12} /> {issue.text}</li>)}
            </ul>}
            {interp.unplaced.length > 0 && <div className="unplaced">
              <strong>不能安放的层段</strong>
              {interp.unplaced.map((u, i) => {
                const core = cores.find(c => c.id === u.coreId);
                return <small key={i}>{core?.station} · {u.label}（{u.depth}）未纳入任何喷发解释</small>;
              })}
            </div>}
            {interp.revision.length > 0 && <div className="revision">
              <strong>补采修订留痕</strong>
              {interp.revision.map((r, i) => <small key={i} className={`rev ${r.decision}`}>
                {r.decision === 'retained' ? '保留' : r.decision === 'extended' ? '扩展' : '排除'} · {r.reason}
              </small>)}
            </div>}
          </article>;
        })}
      </div>
    </div>
  </section>;
}
