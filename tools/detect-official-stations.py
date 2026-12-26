import cv2, numpy as np, json, subprocess, math

IMG = 'app/assets/metro-map/wuhan-official.jpg'
img = cv2.imread(IMG)
rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB).astype(float)
H, W = img.shape[:2]

js = subprocess.run(['node','-e','''
global.window={};
const src=require("fs").readFileSync("./app/assets/metro-wh-data.js","utf8");
new Function(src)();
console.log(JSON.stringify(window.WUHAN_METRO_DATA.lines.map(l=>({id:l.id,short:l.shortName,color:l.colour,stations:l.stations.map(s=>s.name)}))));
'''],capture_output=True,text=True).stdout
lines = json.loads(js)
colors = {}
for l in lines:
    h = l['color'].lstrip('#')
    colors[l['id']] = np.array([int(h[i:i+2],16) for i in (0,2,4)], float)
# 官方图颜色校准：5号线深红 #C00000, 16号线深褐 #8B3A3A, 4号线黄绿 #8CC63F
colors['WH5'] = np.array([192,0,0], float)
colors['WH16'] = np.array([139,58,58], float)
colors['WH4'] = np.array([140,198,63], float)

# 颜色掩码
masks = {}
for lid, c in colors.items():
    dist = np.linalg.norm(rgb - c, axis=2)
    masks[lid] = (dist < 60).astype(np.uint8)

# 1. Hough 圆检测
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, dp=1, minDist=11,
                           param1=100, param2=13, minRadius=4, maxRadius=10)
cands = np.round(circles[0]).astype(int) if circles is not None else []
print('Hough 圆:', len(cands))

# 2. 过滤：圆周围 12~22px 环带内应有线路颜色像素
def ring_score(cx, cy, r, mask):
    y1, y2 = max(0,cy-24), min(H,cy+25)
    x1, x2 = max(0,cx-24), min(W,cx+25)
    patch = mask[y1:y2, x1:x2]
    yy, xx = np.ogrid[y1:y2, x1:x2]
    d = np.hypot(xx-cx, yy-cy)
    ring = (d >= r+2) & (d <= r+16)
    return int(np.sum(patch[ring]))

# 按圆归一化半径重检
clean = []
for cx, cy, r in cands:
    # 圆内应为白色或浅色
    patch = rgb[max(0,cy-r):cy+r+1, max(0,cx-r):cx+r+1]
    if patch.size == 0: continue
    bright = np.mean(np.mean(patch, axis=2))
    if bright < 150: continue
    # 周围线路色
    best = None; bestScore = 0
    for lid, m in masks.items():
        s = ring_score(cx, cy, r, m)
        if s > bestScore: bestScore = s; best = lid
    if bestScore < 8: continue
    clean.append({'x':int(cx), 'y':int(cy), 'r':int(r), 'line':best, 'score':bestScore})
print('带线路色圆:', len(clean))

# 3. 合并邻近圆（换乘双圆 -> 单站）
clean.sort(key=lambda p:(p['y'], p['x']))
merged = []
for p in clean:
    found = False
    for m in merged:
        if math.hypot(p['x']-m['x'], p['y']-m['y']) < 13:
            m['lines'].append(p['line'])
            m['x'] = (m['x']*m['n'] + p['x'])/(m['n']+1)
            m['y'] = (m['y']*m['n'] + p['y'])/(m['n']+1)
            m['n'] += 1
            found = True
            break
    if not found:
        merged.append({'x':float(p['x']), 'y':float(p['y']), 'lines':[p['line']], 'n':1})
print('合并后圆:', len(merged))

with open('/tmp/stations_raw.json','w') as f:
    json.dump(merged, f)
