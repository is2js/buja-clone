import {loadBuildingUses} from './building-uses.js';
import {loadRecommendedBuildings} from './recommended-buildings.js';

// Both address lists and both map renderers use the same ranked ledger records.
export async function loadSurveyBuildings(site,radius) {
  const [data,assessment]=await Promise.all([
    loadBuildingUses(site,radius),
    loadRecommendedBuildings(site.id,radius).catch(()=>null),
  ]);
  const byId=new Map(data.items.map(row=>[row.id,row]));
  const ranked=[];
  for(const result of assessment?.items || []) {
    const row=byId.get(result.id);
    if(row?.status!=='first')continue;
    const ledger=result.ledgerDetails;
    const retailLabel=ledger?.wing?.includes('상가')?ledger.wing:ledger?.otherUse==='상가'?'상가':'';
    ranked.push({...row,recommendation:result,retailLabel});
    byId.delete(result.id);
  }
  return {...data,assessment,ranked,items:[...ranked,...byId.values()]};
}
