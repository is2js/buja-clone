import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const map=JSON.parse(await readFile(new URL('../public/data/clinic-metro.json',import.meta.url)));
const station=(name,line)=>map.stations.find(s=>s.name===name && s.lines.some(l=>l.id===line));
function connected(line,from,to) {
  const a=station(from,line)?.coordinate, b=station(to,line)?.coordinate;
  if (!a || !b) return false;
  return map.segments.filter(s=>s.lineId===line).some(segment=>segment.coordinates.slice(1).some((p,i)=>{
    const q=segment.coordinates[i];
    return (String(a)===String(q) && String(b)===String(p)) || (String(a)===String(p) && String(b)===String(q));
  }));
}

test('Bundang services keep their own routes and actual transfer stations',()=>{
  for(const name of ['미금','정자']) {
    assert.deepEqual(station(name,'suin-bundang').lines.map(l=>l.id).sort(),['shinbundang','suin-bundang']);
  }
  assert.ok(connected('suin-bundang','미금','오리'));
  assert.ok(connected('suin-bundang','정자','수내'));
  assert.ok(connected('shinbundang','미금','동천'));
  assert.ok(connected('shinbundang','정자','판교'));
  assert.ok(connected('gyeonggang','판교','성남'));
  assert.ok(connected('gyeonggang','성남','이매'));
  assert.ok(!connected('gyeonggang','판교','이매'));
});

test('branches and shared tracks are drawn without skipping their junctions',()=>{
  const cases=[
    ['seoul-1','금천구청','광명','독산'],['seoul-1','병점','서동탄','세마'],
    ['seoul-2','신도림','도림천','까치산'],['seoul-5','강동','둔촌동','하남검단산'],
    ['seoul-6','응암','새절','구산'],['seoul-4','금정','산본','범계'],
    ['seoul-8','구리','장자호수공원','동구릉'],['seoul-8','남위례','산성','복정'],
    ['suin-bundang','한대앞','중앙','사리'],['suin-bundang','오이도','달월','정왕'],
  ];
  for (const [line,junction,branch,other] of cases) {
    assert.ok(connected(line,junction,branch),[line,junction,branch].join(' '));
    assert.ok(!connected(line,other,branch),[line,other,branch].join(' '));
  }
  assert.ok(connected('seoul-2','충정로','시청'));
  assert.ok(connected('seoul-6','구산','응암'));
});

test('all segment coordinates resolve to a station on that line, and distant namesakes do not merge',()=>{
  const ids=new Set(map.stations.map(s=>s.id));
  assert.equal(ids.size,map.stations.length);
  assert.ok(map.schematic && map.stations.length>600);
  const index=new Set();
  for (const s of map.stations) {
    assert.match(s.id,/^s-[\da-f]+$/);
    for (const l of s.lines) {
      assert.match(l.color,/^#[\da-f]{6}$/i);
      assert.ok(!l.name.includes('GTX'));
      index.add(l.id+'|'+s.coordinate);
    }
  }
  for (const segment of map.segments) {
    assert.ok(segment.coordinates.length>=2);
    assert.ok(segment.coordinates.every(p=>index.has(segment.lineId+'|'+p)));
  }
  assert.notEqual(station('신촌','seoul-2').id,station('신촌','gyeongui-jungang').id);
  assert.notEqual(station('양평','seoul-5').id,station('양평','gyeongui-jungang').id);
  assert.deepEqual(station('양원','gyeongui-jungang').coordinate,[127.107906,37.606596]);
  assert.equal(station('이촌','seoul-4').id,station('이촌','gyeongui-jungang').id);
});
