import {compareLedger} from './finance.js';

// A clinic in overlapping catchments belongs to its nearest study anchor in this table.
export function nearestAnchor(clinic, allowed) {
  return clinic.anchors.reduce((closest, item) => (!allowed || allowed.has(item.id)) && (!closest || item.meters < closest.meters) ? item : closest, null);
}

export function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
  if (!sorted.length) return null;
  const i = Math.floor(sorted.length/2);
  return sorted.length % 2 ? sorted[i] : (sorted[i-1]+sorted[i])/2;
}

const observations = [
  {label:'기준점 직선거리', unit:'m', read:(c,anchor)=>anchor?.meters ?? nearestAnchor(c)?.meters},
  {label:'아파트 세대 · 500m', unit:'세대', read:c=>c.housing.households},
  {label:'다른 한의원 · 500m', unit:'곳', read:c=>c.competition.korean},
  {label:'등록 업소 · 250m', unit:'곳', read:c=>c.shops.total},
];

export function compareAnchors(clinics, anchors) {
  const groups = new Map(anchors.map(a=>[a.id,[]]));
  for (const clinic of clinics) {
    const nearest = nearestAnchor(clinic,groups);
    if (nearest && nearest.meters<=1000) groups.get(nearest.id).push({clinic,nearest});
  }
  return anchors.map(anchor=>{
    const members=groups.get(anchor.id);
    return {name:anchor.name,count:members.length,metrics:observations.map(({read,unit,label})=>{
      const known=members.map(({clinic,nearest})=>read(clinic,nearest)).filter(Number.isFinite);
      return {label,unit,value:median(known),known:known.length};
    })};
  });
}

export function monthlyGroups(clinics, records) {
  const grouped = new Map();
  for (const clinic of clinics) {
    const entry=records?.[clinic.id];
    if (entry?.basis!=='records') continue;
    const result=compareLedger(entry);
    if (!result.valid) continue;
    const month=entry.salesMonth;
    if (!grouped.has(month)) grouped.set(month,[]);
    grouped.get(month).push({clinic,sales:Number(entry.salesManwon),rentShare:result.rentShare});
  }
  return grouped;
}

export function compareMonthlyGroup(rows) {
  const cut=median(rows.map(r=>r.sales));
  const higher=rows.filter(r=>r.sales>cut), others=rows.filter(r=>r.sales<=cut);
  // Avoid a single clinic masquerading as a group or forcing tied sales across a cut.
  if (higher.length<2 || others.length<2) return null;
  const attributes=[
    {label:'총매출',unit:'만원',read:r=>r.sales},
    {label:'월세 / 총매출',unit:'%',read:r=>r.rentShare},
    ...observations.map(o=>({...o,read:r=>o.read(r.clinic)})),
  ];
  return {cut,higher:higher.length,others:others.length,metrics:attributes.map(({label,unit,read})=>{
    const high=higher.map(read).filter(Number.isFinite), rest=others.map(read).filter(Number.isFinite);
    return {label,unit,higher:high.length>=2?median(high):null,others:rest.length>=2?median(rest):null,highN:high.length,otherN:rest.length};
  })};
}
