import { useCallback, useEffect, useState } from 'react';
import { distance, DOCK, type Point } from '../shared/geometry';
import type { Assignment, Channel, Dive } from '../shared/document';
import { downloadStratigraphyArchive, event, initialDive, planRoute } from '../features/mission';
import { maneuver } from '../features/pilot';
import { bottleCount, collect } from '../features/samples';
import { newReading, scanCost } from '../features/sensors';
import { blocked } from '../features/terrain';
import { drillCore, ERUPTION_CATALOG } from '../features/stratigraphy';
import { buildProposals, naiveAlignment, reevaluateAll, reviseForShortCore } from '../features/correlation';

function advance(dive:Dive,destination:Point,throttle:number, holdCourse=false) {
  const result=maneuver(dive.vehicle,destination,dive.time,throttle,holdCourse);
  if (result.vehicle===dive.vehicle) return dive;
  const position=result.vehicle.position;
  const next={ ...dive, vehicle:result.vehicle, time:result.time, trail:[...dive.trail,position] };
  if (!next.vehicle.charge || !next.vehicle.hull) return event({...next,outcome:'lost'},'lost','潜航任务中止');
  if (distance(position,DOCK)<24 && dive.trail.some(p=>distance(p,DOCK)>55)) {
    return event({...next,outcome:'returned',route:null},'dock',`已返回母船 · 带回 ${next.samples.length} 瓶`);
  }
  if (result.collision) return event(next,'dive','航道受阻 · 艇体受损');
  return next;
}

export function useDive() {
  const [dive,setDive]=useState(initialDive);
  const [throttle,setThrottle]=useState(3);
  const [channel,setChannel]=useState<Channel>('thermal');
  const [course,setCourse]=useState<Point[]>([]);
  const [selectedCoreId,setSelectedCoreId]=useState<string|null>(null);
  const active=dive.outcome==='active';

  useEffect(()=>{
    const destination=course[0];
    if(!active||!destination) return;
    const timer=setTimeout(()=>{
      const next=advance(dive,destination,throttle,true);
      setDive(next);
      if(next.events[0]!==dive.events[0] || next===dive) setCourse([]);
      else if(distance(next.vehicle.position,destination)<1.01) setCourse(course.slice(1));
    },145);
    return ()=>clearTimeout(timer);
  },[active,course,dive,throttle]);

  const move=useCallback((p:Point)=>{
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active') return d;
      const current=d.vehicle.position;
      return advance(d,{x:current.x+p.x*100,y:current.y+p.y*100},throttle);
    });
  },[throttle]);

  function navigate(p:Point) {
    if(active&&!blocked(p)) setCourse([p]);
  }
  function scan() {
    setCourse([]);
    setDive(d=>{
      const cost=scanCost(channel);
      if(d.outcome!=='active'||d.vehicle.charge<=cost) return d;
      const reading=newReading(d.vehicle.position,d.time,channel);
      return event({...d,readings:[...d.readings,reading],vehicle:{...d.vehicle,charge:d.vehicle.charge-cost}},'scan',
        `${channel==='thermal'?'温度':'化学'}扫描 · ${reading.temperature.toFixed(1)} °C / ${reading.chemical.toFixed(2)} a.u.`);
    });
  }
  function sample() {
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active'||d.samples.length>=bottleCount||d.vehicle.charge<=2) return d;
      const bottle=collect(d);
      return event({...d,route:null,samples:[...d.samples,bottle],vehicle:{...d.vehicle,charge:d.vehicle.charge-2}},'sample',`S0${bottle.id} 封存 · ${bottle.verdict}`);
    });
  }
  function route() {
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active') return d;
      const route=planRoute(d.vehicle.position,d.samples,throttle);
      return event({...d,route},'route',route?(route.hasEvidence?'重绘返航线路 · 已纳入样本':'描绘初步返航线路'):'此处暂未找到连通路线');
    });
  }
  function follow() {
    if(active&&dive.route&&distance(dive.vehicle.position,DOCK)>24) {
      const current=planRoute(dive.vehicle.position,dive.samples,throttle);
      if(current) setCourse(current.points.slice(1));
    }
  }
  function drill(short:boolean) {
    setCourse([]);
    setDive(d=>{
      const cost=short?3:4;
      if(d.outcome!=='active'||d.vehicle.charge<=cost) return d;
      const core=drillCore(d.vehicle.position,d.time,d.cores.length+1,short);
      let cores=[...d.cores,core];
      let interpretations=d.interpretations;
      if(short&&interpretations.length) {
        // 补采短芯：已有解释按真实新增信息保留 / 扩展 / 排除
        interpretations=reviseForShortCore(interpretations,core,cores,ERUPTION_CATALOG);
        interpretations=reevaluateAll(interpretations,cores,ERUPTION_CATALOG);
      } else if(interpretations.length) {
        interpretations=reevaluateAll(interpretations,cores,ERUPTION_CATALOG);
      }
      const next={...d,cores,interpretations,vehicle:{...d.vehicle,charge:d.vehicle.charge-cost}};
      return event(next,'core',`${core.station} ${short?'补采短芯':'钻取沉积芯'} · ${core.recoveredLength} cm · 识别 ${core.bands.length} 条暗色夹层${core.scour.length?` · ${core.scour.length} 处冲刷断面`:''}`);
    });
    setSelectedCoreId(null);
  }
  function proposals() {
    setCourse([]);
    setDive(d=>{
      if(d.cores.length<2) return d;
      const built=buildProposals(d.cores,ERUPTION_CATALOG);
      const interpretations=reevaluateAll(built,d.cores,ERUPTION_CATALOG);
      return event({...d,interpretations},'core',`生成 ${interpretations.length} 条喷发候选解释 · ${interpretations.filter(i=>i.status==='consistent').length} 条可按同一喷发解释`);
    });
  }
  function align() {
    setCourse([]);
    setDive(d=>{
      if(d.cores.length<2) return d;
      const built=naiveAlignment(d.cores,ERUPTION_CATALOG);
      const interpretations=reevaluateAll(built,d.cores,ERUPTION_CATALOG);
      const conflicts=interpretations.filter(i=>i.status==='conflict').length;
      return event({...d,interpretations},'core',`按颜色峰简单对齐黑带 · ${conflicts} 条解释出现年代/顺序冲突，说明色峰不能一一对应`);
    });
  }
  function setAssignment(interpId:string,coreId:string,bandId:string|null,reason:Assignment['missingReason']) {
    setDive(d=>{
      if(!d.interpretations.some(i=>i.id===interpId)) return d;
      const adjusted=d.interpretations.map(interp=>interp.id!==interpId?interp:{
        ...interp,
        assignments:interp.assignments.some(a=>a.coreId===coreId)
          ?interp.assignments.map(a=>a.coreId===coreId?{coreId,bandId,missingReason:reason}:a)
          :[...interp.assignments,{coreId,bandId,missingReason:reason}],
      });
      const interpretations=reevaluateAll(adjusted,d.cores,ERUPTION_CATALOG);
      return event({...d,interpretations},'core',`调整 ${interpId} 在 ${coreId} 的安放假设并重新检验`);
    });
  }
  function archive() {
    downloadStratigraphyArchive(dive);
  }
  function reset() {
    setCourse([]); setChannel('thermal'); setSelectedCoreId(null); setDive(initialDive());
  }
  return {dive,throttle,setThrottle,channel,setChannel,navigate,move,scan,sample,route,follow,reset,
    following:course.length>0,stop:()=>setCourse([]),
    drill,proposals,align,setAssignment,archive,selectedCoreId,selectCore:setSelectedCoreId};
}
