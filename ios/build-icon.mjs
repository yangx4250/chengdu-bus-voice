import { PNG } from 'pngjs';
import fs from 'fs';
const S=1024;
const png=new PNG({width:S,height:S});
for(let y=0;y<S;y++)for(let x=0;x<S;x++){
  const i=(y*S+x)*4;
  // 蓝色圆角背景 + 白色「公交」意象：简化为蓝底白圆环
  const cx=S/2, cy=S/2;
  const d=Math.hypot(x-cx,y-cy);
  const radius=S*0.42;
  if(d<radius){
    if(d>radius*0.62 && d<radius*0.78){ png.data[i]=255;png.data[i+1]=255;png.data[i+2]=255;png.data[i+3]=255; }
    else { png.data[i]=16;png.data[i+1]=70;png.data[i+2]=170;png.data[i+3]=255; }
  } else { png.data[i]=0;png.data[i+1]=0;png.data[i+2]=0;png.data[i+3]=0; }
}
fs.mkdirSync('ios/ChengduBus/ChengduBus/Assets.xcassets/AppIcon.appiconset',{recursive:true});
png.pack().pipe(fs.createWriteStream('ios/ChengduBus/ChengduBus/Assets.xcassets/AppIcon.appiconset/icon-1024.png'));
console.log('icon written');
