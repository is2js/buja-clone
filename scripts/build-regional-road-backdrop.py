"""Build two road-only offline display extracts from the same dated Geofabrik PBF as the walks."""
import argparse
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

import osmium

ROOT = Path(__file__).resolve().parents[1]
BOUNDS = {'gimhae': (128.68,35.14,129.02,35.40), 'namhae': (127.68,34.65,128.20,35.07)}
CLASSES = {
    'major': 'motorway trunk primary secondary tertiary motorway_link trunk_link primary_link secondary_link tertiary_link',
    'street': 'residential unclassified living_street road pedestrian',
    'lane': 'service track footway steps path cycleway bridleway',
}
KINDS = {name:kind for kind,names in CLASSES.items() for name in names.split()}
SCALE = 100000
CELL = 2500  # 0.025 degree, expressed in stored integer coordinates


def simplify(points, tolerance):
    """Iterative Douglas–Peucker; scale longitude to local latitude for distance comparisons."""
    keep = {0,len(points)-1}
    pending = [(0,len(points)-1)]
    while pending:
        start,end = pending.pop()
        ax,ay=points[start]; bx,by=points[end]
        dx,dy=(bx-ax)*.82,by-ay
        length=dx*dx+dy*dy
        best=tolerance*tolerance
        split=None
        for i in range(start+1,end):
            px,py=(points[i][0]-ax)*.82,points[i][1]-ay
            t=max(0,min(1,(px*dx+py*dy)/length)) if length else 0
            deviation=(px-t*dx)**2+(py-t*dy)**2
            if deviation>best:
                best,split=deviation,i
        if split is not None:
            keep.add(split)
            pending.extend([(start,split),(split,end)])
    return [points[i] for i in sorted(keep)]


def store_run(pack, coords, kind):
    if len(coords)<2:
        return
    points=simplify(coords,2.5)
    if len(points)==2 and points[0]==points[1]:
        return
    xs,ys=zip(*points)
    row=[list(CLASSES).index(kind),xs[0],ys[0]]
    for a,b in zip(points,points[1:]):
        row.extend((b[0]-a[0],b[1]-a[1]))
    idx=len(pack['ways'])
    pack['ways'].append(row)
    for x in range(min(xs)//CELL,max(xs)//CELL+1):
        for y in range(min(ys)//CELL,max(ys)//CELL+1):
            pack['cells'].setdefault(f'{x},{y}',[]).append(idx)


def build(pbf,output):
    with osmium.io.Reader(str(pbf)) as r:
        stamp=r.header().get('osmosis_replication_timestamp')
    if not stamp: raise ValueError('PBF 기준 시각 없음')
    packs={slug:{'asOf':stamp[:10],'bounds':box,'source':'https://download.geofabrik.de/asia/south-korea.html',
                 'license':'ODbL-1.0','cell':CELL,'scale':SCALE,'classes':list(CLASSES),'ways':[],'cells':{}}
           for slug,box in BOUNDS.items()}
    # Build the regional node lookup first. Iterating only highway ways afterwards also captures
    # a way that enters the extract, leaves it and enters it again.
    points={}
    for n in osmium.FileProcessor(str(pbf),osmium.osm.NODE):
        x=n.location.lon
        if not (127.68<=x<=129.02): continue
        y=n.location.lat
        for slug,(w,s,e,b) in BOUNDS.items():
            if w<=x<=e and s<=y<=b:
                points[n.id]=(slug,(round(x*SCALE),round(y*SCALE)))
                break
    tags=osmium.filter.TagFilter(*[('highway',tag) for tag in KINDS])
    for way in osmium.FileProcessor(str(pbf),osmium.osm.WAY).with_filter(tags):
        if way.tags.get('area')=='yes': continue
        kind=KINDS[way.tags['highway']]
        last=None
        run=[]
        for ref in way.nodes:
            pair=points.get(ref.ref)
            slug=pair[0] if pair else None
            if last and last!=slug:
                store_run(packs[last],run,kind)
                run=[]
            if pair and (not run or run[-1]!=pair[1]):
                run.append(pair[1])
            last=slug
        if last: store_run(packs[last],run,kind)
    output.mkdir(parents=True,exist_ok=True)
    if any(len(p['ways'])<1000 for p in packs.values()): raise ValueError('도로 수집 범위 부족')
    for slug,pack in packs.items():
        target=output/(slug+'.json')
        with NamedTemporaryFile('w',encoding='utf8',dir=output,delete=False) as tmp:
            json.dump(pack,tmp,separators=(',',':'))
        os.replace(tmp.name,target)
        print(slug,len(pack['ways']),target.stat().st_size,stamp,flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pbf',type=Path)
    parser.add_argument('--output',type=Path,default=ROOT/'src/gimhae-guide/road-backdrop')
    args=parser.parse_args()
    build(args.pbf,args.output)
