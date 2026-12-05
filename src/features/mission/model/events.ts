import type { Dive, Event } from '../../../shared/document';
import { DOCK } from '../../../shared/geometry';

export function event(dive:Dive,type:Event['type'],text:string):Dive {
  return { ...dive, events:[{time:dive.time,type,text,position:dive.vehicle.position},...dive.events] };
}
export function initialDive():Dive {
  return event({
    vehicle:{position:DOCK,charge:100,hull:100,heading:-.16,speed:0},
    time:0,readings:[],samples:[],events:[],trail:[DOCK],route:null,outcome:'active',
    cores:[],interpretations:[],
  },'dive','潜航器在母船锚点待命');
}
export function downloadDive(dive:Dive) {
  const blob=new Blob([JSON.stringify(dive,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download='tide-mark-mission.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function downloadStratigraphyArchive(dive:Dive) {
  const archive={
    exportedAt:new Date().toISOString(),
    cores:dive.cores.map(core=>({
      id:core.id, station:core.station, position:core.position, time:dive.time, short:core.short,
      rawDepth:{
        recoveredLength:core.recoveredLength,
        bands:core.bands.map(b=>({ id:b.id, top:b.top, bottom:b.bottom, color:b.color, grain:b.grain, reworked:b.reworked })),
        scour:core.scour, missing:core.missing,
      },
      inferredAge:{
        surfaceAge:core.surfaceAge, compaction:core.compaction, sedRate:core.sedRate,
        bands:core.bands.map(b=>({ id:b.id, ageIntervalKa:[b.inferred.ageTop,b.inferred.ageBottom] })),
      },
    })),
    interpretations:dive.interpretations,
  };
  const blob=new Blob([JSON.stringify(archive,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download='tephra-correlation-archive.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
