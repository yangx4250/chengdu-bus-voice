"""OCR 识别官方图站名文字，并与线路数据站名做精确匹配。"""
import cv2, numpy as np, subprocess, csv, io, json, re

IMG = 'app/assets/metro-map/wuhan-official.jpg'
# 放大 2x + 二值化
img = cv2.imread(IMG)
big = cv2.resize(img, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
gray = cv2.cvtColor(big, cv2.COLOR_BGR2GRAY)
bw = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 8)
cv2.imwrite('/tmp/ocr_big.png', bw)

# 用 psm 6（假设一块均匀文本）配合按行切片，提升小字识别
r = subprocess.run(['tesseract','/tmp/ocr_big.png','stdout','-l','chi_sim','--psm','11','tsv'],
                   capture_output=True, text=True)
rows = list(csv.DictReader(io.StringIO(r.stdout), delimiter='\t'))
chars = []
for x in rows:
    t = x['text'].strip()
    if len(t)==1 and re.search(r'[\u4e00-\u9fff]', t) and float(x['conf'])>25:
        chars.append({'c':t, 'x':int(x['left'])/2, 'y':int(x['top'])/2,
                      'w':int(x['width'])/2, 'h':int(x['height'])/2, 'conf':float(x['conf'])})
print('字符:', len(chars))

# 按行聚类：y 中心差 <= 6，x 间距 <= 6（站名小字字距很紧）
chars.sort(key=lambda w:(w['y'], w['x']))
lines=[]
for ch in chars:
    cy=ch['y']+ch['h']/2
    best=None;bestd=999
    for ln in lines:
        if abs(cy-ln['cy'])<=7 and -4<=ch['x']-ln['x2']<=14:
            d=abs(cy-ln['cy'])+max(0,ch['x']-ln['x2'])
            if d<bestd:bestd=d;best=ln
    if best:
        best['chars'].append(ch)
        best['x2']=max(best['x2'],ch['x']+ch['w'])
        best['cy']=sum(c['y']+c['h']/2 for c in best['chars'])/len(best['chars'])
    else:
        lines.append({'cy':cy,'x2':ch['x']+ch['w'],'chars':[ch]})

merged=[]
for ln in lines:
    cs=sorted(ln['chars'],key=lambda c:c['x'])
    text=''.join(c['c'] for c in cs)
    x1=min(c['x'] for c in cs);x2=max(c['x']+c['w'] for c in cs)
    y1=min(c['y'] for c in cs);y2=max(c['y']+c['h'] for c in cs)
    merged.append({'text':text,'x':x1,'y':y1,'w':x2-x1,'h':y2-y1})
print('行:',len(merged))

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
# 按长度降序，优先长名精确匹配
station_names.sort(key=lambda s:-len(s))

matched={}
for sn in station_names:
    core=re.sub(r'[（(].*?[）)]','',sn)
    if len(core)<2: continue
    # 优先找完全相等的 OCR 行
    cands=[m for m in merged if m['text']==core or m['text']==sn]
    if not cands:
        cands=[m for m in merged if core in m['text'] and len(m['text'])<=len(core)+2]
    if not cands: continue
    # 取置信度/长度最接近的
    m=min(cands,key=lambda m:abs(len(m['text'])-len(core)))
    matched[sn]={'x':round(m['x']+m['w']/2),'y':round(m['y']+m['h']/2),
                 'w':round(m['w']),'h':round(m['h']),'ocr':m['text']}
print('精确匹配:',len(matched),'/',len(station_names))
json.dump(matched, open('/tmp/ocr_matched.json','w'), ensure_ascii=False, indent=1)
for k,v in list(matched.items())[:30]:
    print(' ',k,'←',v['ocr'],v['x'],v['y'])
