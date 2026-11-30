"""Audit the deployed snapshot and region counts independently of the build's counters."""
from collections import Counter, defaultdict
from pathlib import Path
import json, math

CORE=Path(__file__).resolve().parents[1]/'public'/'data'/'clinic'/'core'


def check():
    def load(name):
        path=(CORE/name).resolve()
        if not path.is_relative_to(CORE) or not path.is_file(): raise ValueError(name)
        return json.loads(path.read_text(encoding='utf8'))
    index=load('index.json')
    regions=load(index['regionsFile'])
    assert index['version']==1 and len(regions)>950
    assert all(source['publicAllowed'] and source['license'] and source['asOf'] for source in index['sources'].values())
    counts=defaultdict(Counter)
    missing=Counter()
    seen=set()
    def validate(row):
        assert row['id'] not in seen and row['name'] and row['typeLabel']
        assert row['kind'] in {'koreanClinic','clinic','koreanHospital','hospital','pharmacy'}
        assert row['typeLabel'] not in {'치과의원','치과병원'}
        if row['kind']=='hospital':
            assert row['typeLabel'] in {'병원','요양병원','정신병원','종합병원','상급종합','상급종합병원'}
        assert len(set(row['departments']))==len(row['departments'])
        seen.add(row['id'])
        for prefix,column in [('legal:','legalCode'),('dong:','adminCode')]:
            if row[column]:
                key=prefix+row[column]
                assert key in regions
                counts[key][row['kind']]+=1
                if row['coordinate'] is None: missing[key]+=1
    def coordinate_in_tile(point,bounds):
        w,s,e,n=bounds
        x,y=point
        assert math.isfinite(x) and math.isfinite(y)
        assert w<=x<e and s<=y<n, (point,bounds)
    for shard in index['shards']:
        rows=load(shard['file'])
        assert len(rows)==shard['count']
        for row in rows:
            coordinate_in_tile(row['coordinate'],shard['bounds'])
            validate(row)
    for row in load(index['unlocatedFile']):
        assert row['coordinate'] is None
        validate(row)
    for key,region in regions.items():
        assert region['facilities']==counts[key] and region['unlocated']==missing[key], key
        pop=region['population']
        if pop is not None: assert 0<=pop['age65Plus']<=pop['total']
    shop_count=0
    for shard in index['shopShards']:
        rows=load(shard['file'])
        assert len(rows)==shard['count']
        for x,y,category in rows:
            coordinate_in_tile((x,y),shard['bounds'])
            assert 0<=category<len(index['shopCategories'])
        shop_count+=len(rows)
    assert shop_count==index['diagnostics']['shops']['records']
    print(f"{len(seen):,} institutions, {shop_count:,} shops, {len(regions):,} regions verified")


if __name__=='__main__':check()

