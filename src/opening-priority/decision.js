import {assessCandidate} from './model.js';

// Hold every other observation fixed. Compare equivalent rent per 100 m² on the second floor.
export function quoteScenario(site, raw, profile, origin, official) {
  if (raw == null || String(raw).trim()==='' || !Number.isFinite(Number(raw)) || Number(raw)<=0) return null;
  const evaluated=assessCandidate({...site,rent:{...site.rent,monthlyManwon:Number(raw)}},profile,origin);
  if (!evaluated.complete) return null;
  const others=official.filter(c=>c.complete && c.id!==site.id);
  return {score:evaluated.score,rank:1+others.filter(c=>c.score>evaluated.score).length,total:others.length+1};
}

export function comparableRent(site, targetScore, profile, origin) {
  if (!Number.isFinite(targetScore) || site.parts.some(p=>p.id!=='rent' && p.points===null)) return null;
  const scoreAt=rent=>assessCandidate({...site,rent:{...site.rent,monthlyManwon:rent}},profile,origin).score;
  if (scoreAt(100)<targetScore || scoreAt(300)>=targetScore) return null;
  let low=100, high=300;
  while(high-low>1) {
    const middle=Math.floor((high+low)/2);
    if(scoreAt(middle)>=targetScore)low=middle;else high=middle;
  }
  return low;
}
