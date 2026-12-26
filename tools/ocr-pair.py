import cv2, numpy as np, subprocess, csv, io, json, re, math, sys
csv.field_size_limit(10**7)

r = subprocess.run(['tesseract','/tmp/ocrA.png','stdout','-l','chi_sim','--psm','11','tsv'],
                   capture_output=True, text=True)
rows=list(csv.DictReader(io.StringIO(r.stdout), delimiter='\t'))
chars=[]
for x in rows:
    t=(x.get('text') or '').strip()
    if len(t)==1 and re.search(r'[\u4e00-\u9fff]',t) and float(x['conf'])>20:
        chars.append({'c':t,'x':int(x['left'])/3,'y':int(x['top'])/3,
                      'w':int(x['width'])/3,'h':int(x['height'])/3,'conf':float(x['conf'])})
print('字符:',len(chars))
chars.sort(key=lambda w:(w['y'],w['x']))
# 行聚类
lines=[]
for ch in chars:
    cy=ch['y']+ch['h']/2; best=None;bestd=999
    for ln in lines:
        if abs(cy-ln['cy'])<=5 and -3<=ch['x']-ln['x2']<=10:
            d=abs(cy-ln['cy'])+max(0,ch['x']-ln['x2'])
            if d<bestd:bestd=d;best=ln
    if best:
        best['chars'].append(ch); best['x2']=max(best['x2'],ch['x']+ch['w'])
        best['cy']=sum(c['y']+c['h']/2 for c in best['chars'])/len(best['chars'])
    else:
        lines.append({'cy':cy,'x2':ch['x']+ch['w'],'chars':[ch]})
merged=[]
for ln in lines:
    cs=sorted(ln['chars'],key=lambda c:c['x'])
    merged.append({'text':''.join(c['c'] for c in cs),
                   'x':min(c['x'] for c in cs),'y':min(c['y'] for c in cs),
                   'w':max(c['x']+c['w'] for c in cs)-min(c['x'] for c in cs),
                   'h':max(c['y']+c['h'] for c in cs)-min(c['y'] for c in cs)})
print('行:',len(merged))

# 站名匹配
js=subprocess.run(['node','-e','''
global.window={};
const src=require("fs").readFileSync("./app/assets/metro-wh-data.js","utf8");
new Function(src)();
const d=window.WUHAN_METRO_DATA;
const names={};
d.lines.forEach(l=>l.stations.forEach(s=>{names[s.name]=1;}));
console.log(JSON.stringify(Object.keys(names)));
'''],capture_output=True,text=True).stdout
station_names=json.loads(js)
station_names.sort(key=lambda s:-len(s))

circles=json.load(open('/tmp/circle_pts.json'))
matched={}
used_circles=set()
for sn in station_names:
    core=re.sub(r'[（(].*?[）)]','',sn)
    if len(core)<2: continue
    best=None;bestscore=-1
    for m in merged:
        if m['text']==core:
            score=1000
        elif core in m['text'] and len(m['text'])<=len(core)+1:
            score=500-len(m['text'])
        elif len(m['text'])>=2 and m['text'] in core and len(m['text'])>=len(core)-1:
            score=100
        else:
            continue
        if score>bestscore: bestscore=score;best=m
    if best is None: continue
    cx=best['x']+best['w']/2; cy=best['y']+best['h']/2
    # 找最近圆点
    cd=None;cbd=999
    for i,(px,py) in enumerate(circles):
        d=math.hypot(px-cx,py-cy)
        if d<cbd: cbd=d;cd=i
    if cd is not None and cbd<45:
        matched[sn]={'x':circles[cd][0],'y':circles[cd][1],
                     'lx':round(cx),'ly':round(cy),'ocr':best['text'],'score':bestscore}
        used_circles.add(cd)
print('匹配:',len(matched),'/',len(station_names))
json.dump(matched, open('/tmp/matched.json','w'), ensure_ascii=False)
for k,v in list(matched.items())[:40]:
    print(' ',k,'←',v['ocr'],'站',round(v['x']),round(v['y']),'字',v['lx'],v['ly'])
