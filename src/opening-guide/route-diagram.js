// Diagram coordinates, not geographic coordinates. Lines and buttons share these anchors.
const positions = {
  gwanggyo:[85,31], 'gwanggyo-jungang':[260,31], sanghyeon:[438,31], seongbok:[612,31], 'suji-gu-office':[795,31],
  dongcheon:[525,137], migeum:[388,137], jeongja:[236,137], pangyo:[85,137],
  cheonggyesan:[96,310], 'yangjae-forest':[257,310], yangjae:[416,310], gangnam:[545,310],
  sinnonhyeon:[684,310], nonhyeon:[815,310], sinsa:[937,310],
  jukjeon:[923,192], ori:[776,192], sunae:[349,224], seohyeon:[509,224], imae:[635,224],
  seongnam:[298,269], daejang:[762,89],
};

// Bends are schematic. The short offset between Migeum and Jeongja keeps both tracks visible.
export const routes = [
  {id:'shin', label:'신분당선', via:['gwanggyo','gwanggyo-jungang','sanghyeon','seongbok','suji-gu-office',
    [888,31],[944,78],[944,97],[900,137],'dongcheon','migeum','jeongja','pangyo',
    [38,177],[38,261],'cheonggyesan','yangjae-forest','yangjae','gangnam','sinnonhyeon','nonhyeon','sinsa']},
  {id:'suin', label:'수인분당선', via:['jukjeon','ori',[500,192],[444,144],[405,144],'migeum',[378,144],
    [246,144],'jeongja',[207,158],[207,183],[253,224],'sunae','seohyeon','imae']},
  {id:'gyeonggang', label:'경강선', via:['pangyo',[113,160],[113,222],[173,269],'seongnam',[569,269],'imae']},
].map(route=>({...route, points:route.via.map(point=>(typeof point==='string'?positions[point]:point).join(',')).join(' ')}));

export function diagramStops(sites) {
  const byId=new Map(sites.map(site=>[site.id,site]));
  return Object.entries(positions).map(([id,[x,y]])=>{
    const site=byId.get(id);
    const rail=routes.filter(route=>route.via.includes(id)).map(route=>route.id);
    const bus=site.anchorType==='bus';
    const kind=bus?'bus':rail[0];
    return {id, name:site.name, label:site.name.replace(/역$/,''),
      service:bus?'버스 생활권':site.lines.join(' · '),
      kind, bus, gtx:site.lines.includes('GTX-A'),
      transfer:rail.length>1 ? rail[1] : null,
      above:['dongcheon','migeum','jeongja','pangyo','sunae','seohyeon','imae','seongnam','yangjae-forest'].includes(id),
      style:{left:(x/10)+'%',top:(y/340*100)+'%'}};
  });
}
