import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { Module, createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Repository is type:module; explicitly compile UMD as CommonJS without adding a .cjs file.
const helperPath = path.join(root, 'app/assets/yibin-art.js');
const common = new Module(helperPath);
common.filename = helperPath;
common.paths = Module._nodeModulePaths(path.dirname(helperPath));
common._compile(fs.readFileSync(helperPath, 'utf8'), helperPath);
const api = common.exports;
// Sanitized embedded public API fixtures; tests have no external files/network dependency.
const info = [{"subsectionInfo":[{"subsectionSeq":"1","stationList":[{"TRANSFER_INFO":"","STATION_LONGITUDE":104.605993,"UP_DISTANCE":1368,"DOWN_DISTANCE":0,"STAION_NAME":"高铁宜宾西站","STATION_SEQ":1,"STATION_ID":"0120","STATION_LATITUDE":28.72571},{"TRANSFER_INFO":"0001","STATION_LONGITUDE":104.614661,"UP_DISTANCE":1154,"DOWN_DISTANCE":1368,"STAION_NAME":"天璇路站","STATION_SEQ":2,"STATION_ID":"0121","STATION_LATITUDE":28.731427},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.621016,"UP_DISTANCE":1219,"DOWN_DISTANCE":1154,"STAION_NAME":"大湾路站","STATION_SEQ":3,"STATION_ID":"0122","STATION_LATITUDE":28.740203},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.62659,"UP_DISTANCE":1095,"DOWN_DISTANCE":1219,"STAION_NAME":"时代广场站","STATION_SEQ":4,"STATION_ID":"0123","STATION_LATITUDE":28.749985},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.63236,"UP_DISTANCE":987.17,"DOWN_DISTANCE":1095,"STAION_NAME":"新世纪广场站","STATION_SEQ":5,"STATION_ID":"0124","STATION_LATITUDE":28.758179},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.641117,"UP_DISTANCE":781.164,"DOWN_DISTANCE":987.17,"STAION_NAME":"酒都路站","STATION_SEQ":6,"STATION_ID":"0125","STATION_LATITUDE":28.761956},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.648956,"UP_DISTANCE":2049.313,"DOWN_DISTANCE":781.164,"STAION_NAME":"长江桥南站","STATION_SEQ":7,"STATION_ID":"0126","STATION_LATITUDE":28.763337},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.663138,"UP_DISTANCE":1026.93,"DOWN_DISTANCE":2049.313,"STAION_NAME":"学堂路站","STATION_SEQ":8,"STATION_ID":"0127","STATION_LATITUDE":28.77666},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.670045,"UP_DISTANCE":1283.5,"DOWN_DISTANCE":1026.93,"STAION_NAME":"二医院临港站","STATION_SEQ":9,"STATION_ID":"0128","STATION_LATITUDE":28.783644},{"TRANSFER_INFO":"0001","STATION_LONGITUDE":104.679959,"UP_DISTANCE":1345.029,"DOWN_DISTANCE":1283.5,"STAION_NAME":"长翠路站","STATION_SEQ":10,"STATION_ID":"0129","STATION_LATITUDE":28.790997},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.693202,"UP_DISTANCE":1340.946,"DOWN_DISTANCE":1345.029,"STAION_NAME":"紫金城站","STATION_SEQ":11,"STATION_ID":"0132","STATION_LATITUDE":28.79416},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.705755,"UP_DISTANCE":688.322,"DOWN_DISTANCE":1340.946,"STAION_NAME":"西南交通大学站","STATION_SEQ":12,"STATION_ID":"0133","STATION_LATITUDE":28.798701},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.7118,"UP_DISTANCE":972.638,"DOWN_DISTANCE":688.322,"STAION_NAME":"牌坊路站","STATION_SEQ":13,"STATION_ID":"0134","STATION_LATITUDE":28.802674},{"TRANSFER_INFO":"0001,0004","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.720215,"UP_DISTANCE":3400,"DOWN_DISTANCE":972.638,"STAION_NAME":"智轨产业园站","STATION_SEQ":14,"STATION_ID":"0135","STATION_LATITUDE":28.806454}]},{"subsectionSeq":"2","stationList":[{"TRANSFER_INFO":"","STATION_LONGITUDE":104.605993,"UP_DISTANCE":1368,"DOWN_DISTANCE":0,"STAION_NAME":"高铁宜宾西站","STATION_SEQ":1,"STATION_ID":"0120","STATION_LATITUDE":28.72571},{"TRANSFER_INFO":"0001","STATION_LONGITUDE":104.614661,"UP_DISTANCE":1154,"DOWN_DISTANCE":1368,"STAION_NAME":"天璇路站","STATION_SEQ":2,"STATION_ID":"0121","STATION_LATITUDE":28.731427},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.621016,"UP_DISTANCE":1219,"DOWN_DISTANCE":1154,"STAION_NAME":"大湾路站","STATION_SEQ":3,"STATION_ID":"0122","STATION_LATITUDE":28.740203},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.62659,"UP_DISTANCE":1095,"DOWN_DISTANCE":1219,"STAION_NAME":"时代广场站","STATION_SEQ":4,"STATION_ID":"0123","STATION_LATITUDE":28.749985},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.63236,"UP_DISTANCE":987.17,"DOWN_DISTANCE":1095,"STAION_NAME":"新世纪广场站","STATION_SEQ":5,"STATION_ID":"0124","STATION_LATITUDE":28.758179},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.641117,"UP_DISTANCE":781.164,"DOWN_DISTANCE":987.17,"STAION_NAME":"酒都路站","STATION_SEQ":6,"STATION_ID":"0125","STATION_LATITUDE":28.761956},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.648956,"UP_DISTANCE":2049.313,"DOWN_DISTANCE":781.164,"STAION_NAME":"长江桥南站","STATION_SEQ":7,"STATION_ID":"0126","STATION_LATITUDE":28.763337},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.663138,"UP_DISTANCE":1026.93,"DOWN_DISTANCE":2049.313,"STAION_NAME":"学堂路站","STATION_SEQ":8,"STATION_ID":"0127","STATION_LATITUDE":28.77666},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.670045,"UP_DISTANCE":1283.5,"DOWN_DISTANCE":1026.93,"STAION_NAME":"二医院临港站","STATION_SEQ":9,"STATION_ID":"0128","STATION_LATITUDE":28.783644},{"TRANSFER_INFO":"0001","STATION_LONGITUDE":104.679959,"UP_DISTANCE":875,"DOWN_DISTANCE":1283.5,"STAION_NAME":"长翠路站","STATION_SEQ":10,"STATION_ID":"0129","STATION_LATITUDE":28.790997},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.67751,"UP_DISTANCE":1295,"DOWN_DISTANCE":875,"STAION_NAME":"新楼路站","STATION_SEQ":11,"STATION_ID":"0130","STATION_LATITUDE":28.798474},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.673963,"UP_DISTANCE":1227,"DOWN_DISTANCE":1295,"STAION_NAME":"四川轻化工大学站","STATION_SEQ":12,"STATION_ID":"0131","STATION_LATITUDE":28.809722},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.681875,"UP_DISTANCE":881,"DOWN_DISTANCE":1227,"STAION_NAME":"成都外国语学院站","STATION_SEQ":13,"STATION_ID":"0137","STATION_LATITUDE":28.817717},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.691866,"UP_DISTANCE":1016,"DOWN_DISTANCE":881,"STAION_NAME":"成都理工大学站","STATION_SEQ":14,"STATION_ID":"0138","STATION_LATITUDE":28.821214},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.697794,"UP_DISTANCE":0,"DOWN_DISTANCE":1016,"STAION_NAME":"成都工业学院站","STATION_SEQ":15,"STATION_ID":"0139","STATION_LATITUDE":28.828122}]},{"subsectionSeq":"3","stationList":[{"TRANSFER_INFO":"0001","STATION_LONGITUDE":104.614661,"UP_DISTANCE":1747,"DOWN_DISTANCE":0,"STAION_NAME":"天璇路站","STATION_SEQ":1,"STATION_ID":"0121","STATION_LATITUDE":28.731427},{"TRANSFER_INFO":"","STATION_LONGITUDE":104.630808,"UP_DISTANCE":0,"DOWN_DISTANCE":1747,"STAION_NAME":"高铁宜宾站","STATION_SEQ":2,"STATION_ID":"0140","STATION_LATITUDE":28.729219}]}],"bifurcateStationInfo":["0121","0129"],"lineId":"0001","lineName":"T1线","separateDisplayFlag":"0"},{"subsectionInfo":[{"subsectionSeq":"1","stationList":[{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.6196481993,"UP_DISTANCE":1632,"DOWN_DISTANCE":0,"STAION_NAME":"大观楼站","STATION_SEQ":1,"STATION_ID":"0220","STATION_LATITUDE":28.7674473444},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.6135259083,"UP_DISTANCE":981,"DOWN_DISTANCE":1632,"STAION_NAME":"银龙广场站","STATION_SEQ":2,"STATION_ID":"0221","STATION_LATITUDE":28.7605552678},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.6058508677,"UP_DISTANCE":1019,"DOWN_DISTANCE":981,"STAION_NAME":"新业街站","STATION_SEQ":3,"STATION_ID":"0222","STATION_LATITUDE":28.7549571174},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.598144594,"UP_DISTANCE":852,"DOWN_DISTANCE":1019,"STAION_NAME":"金帝庄园站","STATION_SEQ":4,"STATION_ID":"0223","STATION_LATITUDE":28.7487681923},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.5908648051,"UP_DISTANCE":2725,"DOWN_DISTANCE":852,"STAION_NAME":"春江盛景站","STATION_SEQ":5,"STATION_ID":"0224","STATION_LATITUDE":28.744537994},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.5730566484,"UP_DISTANCE":543,"DOWN_DISTANCE":2725,"STAION_NAME":"半岛大院站","STATION_SEQ":6,"STATION_ID":"0225","STATION_LATITUDE":28.7261469188},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.5688270782,"UP_DISTANCE":760,"DOWN_DISTANCE":543,"STAION_NAME":"天池家园站","STATION_SEQ":7,"STATION_ID":"0226","STATION_LATITUDE":28.722969004},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.5628935648,"UP_DISTANCE":1540,"DOWN_DISTANCE":760,"STAION_NAME":"天池站","STATION_SEQ":8,"STATION_ID":"0227","STATION_LATITUDE":28.7185350817},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.5519863098,"UP_DISTANCE":973,"DOWN_DISTANCE":1540,"STAION_NAME":"啤酒广场站","STATION_SEQ":9,"STATION_ID":"0228","STATION_LATITUDE":28.7086789324},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.5515955174,"UP_DISTANCE":1215,"DOWN_DISTANCE":973,"STAION_NAME":"振兴路站","STATION_SEQ":10,"STATION_ID":"0229","STATION_LATITUDE":28.708408462},{"TRANSFER_INFO":"0002","STATION_LONGITUDE":104.5347942621,"UP_DISTANCE":0,"DOWN_DISTANCE":1215,"STAION_NAME":"育才路站","STATION_SEQ":11,"STATION_ID":"0230","STATION_LATITUDE":28.6998864795}]}],"bifurcateStationInfo":["0228","0230"],"lineId":"0002","lineName":"T2线","separateDisplayFlag":"0"},{"subsectionInfo":[{"subsectionSeq":"1","stationList":[{"TRANSFER_INFO":"0001,0004","STATION_LONGITUDE":104.720215,"UP_DISTANCE":1472,"DOWN_DISTANCE":0,"STAION_NAME":"智轨产业园站","STATION_SEQ":1,"STATION_ID":"0135","STATION_LATITUDE":28.806454},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.736365,"UP_DISTANCE":1116,"DOWN_DISTANCE":1472,"STAION_NAME":"临港车辆段站","STATION_SEQ":2,"STATION_ID":"0410","STATION_LATITUDE":28.808411},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.747058,"UP_DISTANCE":891,"DOWN_DISTANCE":1116,"STAION_NAME":"磅礴路站","STATION_SEQ":3,"STATION_ID":"0411","STATION_LATITUDE":28.811774},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.755725,"UP_DISTANCE":7843,"DOWN_DISTANCE":891,"STAION_NAME":"汽车产业园站","STATION_SEQ":4,"STATION_ID":"0412","STATION_LATITUDE":28.809291},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.828145,"UP_DISTANCE":4889,"DOWN_DISTANCE":7843,"STAION_NAME":"石鼓快速路站","STATION_SEQ":5,"STATION_ID":"0413","STATION_LATITUDE":28.818987},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.876236,"UP_DISTANCE":2212,"DOWN_DISTANCE":4889,"STAION_NAME":"南溪经开区站","STATION_SEQ":6,"STATION_ID":"0414","STATION_LATITUDE":28.80887},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.897641,"UP_DISTANCE":1870,"DOWN_DISTANCE":2212,"STAION_NAME":"罗龙站","STATION_SEQ":7,"STATION_ID":"0415","STATION_LATITUDE":28.810655},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.914411,"UP_DISTANCE":2994.094,"DOWN_DISTANCE":1870,"STAION_NAME":"朝阳洞站","STATION_SEQ":8,"STATION_ID":"0416","STATION_LATITUDE":28.818767},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.941032,"UP_DISTANCE":1420,"DOWN_DISTANCE":2994.094,"STAION_NAME":"高职园站","STATION_SEQ":9,"STATION_ID":"0417","STATION_LATITUDE":28.820085},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.953388,"UP_DISTANCE":1563,"DOWN_DISTANCE":1420,"STAION_NAME":"仙源长江大桥站","STATION_SEQ":10,"STATION_ID":"0418","STATION_LATITUDE":28.814354},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.962813,"UP_DISTANCE":961.431,"DOWN_DISTANCE":1563,"STAION_NAME":"南溪古街站","STATION_SEQ":11,"STATION_ID":"0419","STATION_LATITUDE":28.825789},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.966969,"UP_DISTANCE":1045,"DOWN_DISTANCE":961.431,"STAION_NAME":"钻石城站","STATION_SEQ":12,"STATION_ID":"0420","STATION_LATITUDE":28.831927},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.961691,"UP_DISTANCE":1249,"DOWN_DISTANCE":1045,"STAION_NAME":"客运中心站","STATION_SEQ":13,"STATION_ID":"0421","STATION_LATITUDE":28.84013},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.970648,"UP_DISTANCE":0,"DOWN_DISTANCE":1249,"STAION_NAME":"南溪区政府站","STATION_SEQ":14,"STATION_ID":"0422","STATION_LATITUDE":28.845721}]},{"subsectionSeq":"2","stationList":[{"TRANSFER_INFO":"0001,0004","STATION_LONGITUDE":104.720215,"UP_DISTANCE":1472,"DOWN_DISTANCE":0,"STAION_NAME":"智轨产业园站","STATION_SEQ":1,"STATION_ID":"0135","STATION_LATITUDE":28.806454},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.736365,"UP_DISTANCE":1116,"DOWN_DISTANCE":1472,"STAION_NAME":"临港车辆段站","STATION_SEQ":2,"STATION_ID":"0410","STATION_LATITUDE":28.808411},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.747058,"UP_DISTANCE":891,"DOWN_DISTANCE":1116,"STAION_NAME":"磅礴路站","STATION_SEQ":3,"STATION_ID":"0411","STATION_LATITUDE":28.811774},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.755725,"UP_DISTANCE":7843,"DOWN_DISTANCE":891,"STAION_NAME":"汽车产业园站","STATION_SEQ":4,"STATION_ID":"0412","STATION_LATITUDE":28.809291},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.828145,"UP_DISTANCE":4540,"DOWN_DISTANCE":7843,"STAION_NAME":"石鼓快速路站","STATION_SEQ":5,"STATION_ID":"0413","STATION_LATITUDE":28.818987},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.87235,"UP_DISTANCE":1116,"DOWN_DISTANCE":4540,"STAION_NAME":"启航路站","STATION_SEQ":6,"STATION_ID":"0423","STATION_LATITUDE":28.80845},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.882343,"UP_DISTANCE":1556,"DOWN_DISTANCE":1116,"STAION_NAME":"医用基地站","STATION_SEQ":7,"STATION_ID":"0424","STATION_LATITUDE":28.803548},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.896206,"UP_DISTANCE":3293.834,"DOWN_DISTANCE":1556,"STAION_NAME":"三块石站","STATION_SEQ":8,"STATION_ID":"0425","STATION_LATITUDE":28.796633},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.916408,"UP_DISTANCE":1452,"DOWN_DISTANCE":3293.834,"STAION_NAME":"欢乐田园站","STATION_SEQ":9,"STATION_ID":"0426","STATION_LATITUDE":28.77334},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.925635,"UP_DISTANCE":4498,"DOWN_DISTANCE":1452,"STAION_NAME":"长江第一湾站","STATION_SEQ":10,"STATION_ID":"0427","STATION_LATITUDE":28.764592},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.948216,"UP_DISTANCE":1220,"DOWN_DISTANCE":4498,"STAION_NAME":"漂海楼站","STATION_SEQ":11,"STATION_ID":"0428","STATION_LATITUDE":28.795479},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.952544,"UP_DISTANCE":1749,"DOWN_DISTANCE":1220,"STAION_NAME":"未来之门站","STATION_SEQ":12,"STATION_ID":"0429","STATION_LATITUDE":28.805781},{"TRANSFER_INFO":"","IS_FORK_IN_THE_ROAD_STATION":1,"STATION_LONGITUDE":104.962159,"UP_DISTANCE":1815,"DOWN_DISTANCE":1749,"STAION_NAME":"文体中心站","STATION_SEQ":13,"STATION_ID":"0430","STATION_LATITUDE":28.819129},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.966969,"UP_DISTANCE":1045,"DOWN_DISTANCE":1815,"STAION_NAME":"钻石城站","STATION_SEQ":14,"STATION_ID":"0420","STATION_LATITUDE":28.831927},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.961691,"UP_DISTANCE":1249,"DOWN_DISTANCE":1045,"STAION_NAME":"客运中心站","STATION_SEQ":15,"STATION_ID":"0421","STATION_LATITUDE":28.84013},{"TRANSFER_INFO":"0004","STATION_LONGITUDE":104.970648,"UP_DISTANCE":0,"DOWN_DISTANCE":1249,"STAION_NAME":"南溪区政府站","STATION_SEQ":16,"STATION_ID":"0422","STATION_LATITUDE":28.845721}]}],"bifurcateStationInfo":["0413","0420"],"lineId":"0004","lineName":"T4线","separateDisplayFlag":"0"}];
const rawFixtures = {"T1":[{"atStation":false,"fromTerminus":"4","fromTerminusName":"时代广场站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"down","latitude":28.7422418,"lineCode":"101","longitude":104.6223371,"pathCode":"","speed":3.9,"toTerminus":"3","toTerminusName":"大湾路站","tramCode":"1007"},{"atStation":true,"fromTerminus":"4","fromTerminusName":"时代广场站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"up","latitude":28.7499942,"lineCode":"101","longitude":104.6265941,"pathCode":"","speed":0.6,"toTerminus":"5","toTerminusName":"新世纪广场站","tramCode":"1008"},{"atStation":true,"fromTerminus":"13","fromTerminusName":"牌坊路站","infoUpdateTime":"20261212085122","isBranchLine":"0","isUpDown":"up","latitude":28.8062759,"lineCode":"414","longitude":104.7197639,"pathCode":"","speed":2.7,"toTerminus":"101","toTerminusName":"智轨产业园站","tramCode":"1303"},{"atStation":true,"fromTerminus":"13","fromTerminusName":"牌坊路站","infoUpdateTime":"20261212083730","isBranchLine":"0","isUpDown":"up","latitude":28.8063191,"lineCode":"414","longitude":104.7198665,"pathCode":"","speed":2.7,"toTerminus":"101","toTerminusName":"智轨产业园站","tramCode":"1323"},{"atStation":true,"fromTerminus":"9","fromTerminusName":"光明路站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"up","latitude":28.7835269,"lineCode":"101","longitude":104.6699285,"pathCode":"","speed":0.0,"toTerminus":"10","toTerminusName":"长翠路站","tramCode":"1011"},{"atStation":true,"fromTerminus":"11","fromTerminusName":"紫金城站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"up","latitude":28.7941553,"lineCode":"414","longitude":104.6931876,"pathCode":"","speed":0.0,"toTerminus":"12","toTerminusName":"西南交通大学站","tramCode":"1308"},{"atStation":true,"fromTerminus":"6","fromTerminusName":"酒都路站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"down","latitude":28.757874,"lineCode":"414","longitude":104.632034,"pathCode":"","speed":0.0,"toTerminus":"5","toTerminusName":"新世纪广场站","tramCode":"1114"},{"atStation":true,"fromTerminus":"25","fromTerminusName":"成都外国语学院站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"down","latitude":28.8176986,"lineCode":"101","longitude":104.6818708,"pathCode":"","speed":0.0,"toTerminus":"22","toTerminusName":"四川轻化工大学站","tramCode":"1020"},{"atStation":false,"fromTerminus":"6","fromTerminusName":"酒都路站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"up","latitude":28.7625393,"lineCode":"414","longitude":104.6443252,"pathCode":"","speed":4.0,"toTerminus":"7","toTerminusName":"长江桥南站","tramCode":"1113"},{"atStation":false,"fromTerminus":"11","fromTerminusName":"紫金城站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"down","latitude":28.7913693,"lineCode":"414","longitude":104.6806265,"pathCode":"","speed":2.9,"toTerminus":"10","toTerminusName":"长翠路站","tramCode":"1307"},{"atStation":true,"fromTerminus":"1","fromTerminusName":"高铁宜宾西站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"up","latitude":28.7254943,"lineCode":"101","longitude":104.6060781,"pathCode":"","speed":0.0,"toTerminus":"2","toTerminusName":"天旋路站","tramCode":"1002"},{"atStation":false,"fromTerminus":"9","fromTerminusName":"光明路站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"down","latitude":28.7775939,"lineCode":"101","longitude":104.6639332,"pathCode":"","speed":2.7,"toTerminus":"8","toTerminusName":"学堂路站","tramCode":"1013"},{"atStation":true,"fromTerminus":"26","fromTerminusName":"成都理工大学站","infoUpdateTime":"20261212085122","isBranchLine":"1","isUpDown":"up","latitude":28.8235137,"lineCode":"101","longitude":104.6882586,"pathCode":"","speed":0.4,"toTerminus":"27","toTerminusName":"成都工业学院站","tramCode":"1006"},{"atStation":false,"fromTerminus":"2","fromTerminusName":"天旋路站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"up","latitude":0.0,"lineCode":"414","longitude":0.0,"pathCode":"","speed":6.1,"toTerminus":"3","toTerminusName":"大湾路站","tramCode":"1302"}],"T2":[{"atStation":false,"fromTerminus":"203","fromTerminusName":"天池站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"down","latitude":28.7133996,"lineCode":"201","longitude":104.5567344,"pathCode":"","speed":4.0,"toTerminus":"201","toTerminusName":"啤酒广场站","tramCode":"1106"},{"atStation":false,"fromTerminus":"207","fromTerminusName":"半岛大院站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"up","latitude":28.7431792,"lineCode":"201","longitude":104.5883704,"pathCode":"","speed":3.5,"toTerminus":"209","toTerminusName":"春江盛景站","tramCode":"1105"},{"atStation":false,"fromTerminus":"217","fromTerminusName":"南门大桥站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"down","latitude":28.7642232,"lineCode":"201","longitude":104.6134465,"pathCode":"","speed":1.3,"toTerminus":"215","toTerminusName":"银龙广场站","tramCode":"1108"}],"T4":[{"atStation":false,"fromTerminus":"127","fromTerminusName":"三块石站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"up","latitude":28.7939228,"lineCode":"401","longitude":104.9000507,"pathCode":"","speed":6.4,"toTerminus":"129","toTerminusName":"欢乐田园站","tramCode":"1012"},{"atStation":false,"fromTerminus":"107","fromTerminusName":"汽车产业园站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"up","latitude":28.8207784,"lineCode":"414","longitude":104.8099557,"pathCode":"","speed":7.0,"toTerminus":"109","toTerminusName":"石鼓快速路站","tramCode":"1303"},{"atStation":false,"fromTerminus":"111","fromTerminusName":"南溪经开区站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"down","latitude":28.8189018,"lineCode":"414","longitude":104.8407038,"pathCode":"","speed":5.9,"toTerminus":"109","toTerminusName":"石鼓快速路站","tramCode":"1310"},{"atStation":false,"fromTerminus":"111","fromTerminusName":"南溪经开区站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"up","latitude":28.8135603,"lineCode":"414","longitude":104.8942498,"pathCode":"","speed":4.8,"toTerminus":"113","toTerminusName":"罗龙站","tramCode":"1323"},{"atStation":true,"fromTerminus":"105","fromTerminusName":"磅礴路站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"down","latitude":28.8151491,"lineCode":"414","longitude":104.7442801,"pathCode":"","speed":0.0,"toTerminus":"103","toTerminusName":"临港车辆段站","tramCode":"1312"},{"atStation":false,"fromTerminus":"139","fromTerminusName":"钻石城站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"up","latitude":28.8370342,"lineCode":"414","longitude":104.963021,"pathCode":"","speed":4.3,"toTerminus":"141","toTerminusName":"客运中心站","tramCode":"1319"},{"atStation":false,"fromTerminus":"119","fromTerminusName":"仙源长江大桥站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"down","latitude":28.8218236,"lineCode":"414","longitude":104.941584,"pathCode":"","speed":3.3,"toTerminus":"117","toTerminusName":"高职园站","tramCode":"1314"},{"atStation":false,"fromTerminus":"141","fromTerminusName":"客运中心站","infoUpdateTime":"20261212090414","isBranchLine":"0","isUpDown":"down","latitude":28.8384281,"lineCode":"414","longitude":104.9620756,"pathCode":"","speed":0.7,"toTerminus":"139","toTerminusName":"钻石城站","tramCode":"1321"},{"atStation":false,"fromTerminus":"103","fromTerminusName":"临港车辆段站","infoUpdateTime":"20261212083730","isBranchLine":"0","isUpDown":"down","latitude":28.8079026,"lineCode":"414","longitude":104.7236243,"pathCode":"","speed":3.3,"toTerminus":"101","toTerminusName":"智轨产业园站","tramCode":"1114"},{"atStation":false,"fromTerminus":"129","fromTerminusName":"欢乐田园站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"down","latitude":28.782204,"lineCode":"401","longitude":104.9083381,"pathCode":"","speed":6.3,"toTerminus":"127","toTerminusName":"三块石站","tramCode":"1010"},{"atStation":false,"fromTerminus":"103","fromTerminusName":"临港车辆段站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"up","latitude":28.8143303,"lineCode":"401","longitude":104.7407206,"pathCode":"","speed":5.5,"toTerminus":"105","toTerminusName":"磅礴路站","tramCode":"1016"},{"atStation":false,"fromTerminus":"105","fromTerminusName":"磅礴路站","infoUpdateTime":"20261212085122","isBranchLine":"0","isUpDown":"down","latitude":28.8121026,"lineCode":"414","longitude":104.7345503,"pathCode":"","speed":5.6,"toTerminus":"103","toTerminusName":"临港车辆段站","tramCode":"1307"},{"atStation":true,"fromTerminus":"143","fromTerminusName":"南溪区政府站","infoUpdateTime":"20261212090357","isBranchLine":"1","isUpDown":"down","latitude":28.8490466,"lineCode":"401","longitude":104.9676754,"pathCode":"","speed":0.0,"toTerminus":"143","toTerminusName":"南溪区政府站","tramCode":"1018"},{"atStation":false,"fromTerminus":"103","fromTerminusName":"临港车辆段站","infoUpdateTime":"20261212090414","isBranchLine":"1","isUpDown":"down","latitude":0.0,"lineCode":"401","longitude":0.0,"pathCode":"","speed":5.0,"toTerminus":"101","toTerminusName":"智轨产业园站","tramCode":"1004"}]};
const lines = api.buildLines(info), byId = Object.fromEntries(lines.map(l => [l.id, l]));
const now = Date.UTC(2026, 11, 12, 1, 4, 14); // 09:04:14 Asia/Shanghai
let n = 0;
function check(name, fn) { fn(); n++; console.log('✓ ' + name); }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
function stamp(ms = now) { return new Date(ms + 8 * 3600000).toISOString().replace(/[-:TZ.]/g, '').slice(0, 14); }
function raw(line, a, b, more = {}) {
  const from = line.stations[a], to = line.stations[b];
  return {
    tramCode: 'test1', fromTerminus: String(from.seq), toTerminus: String(to.seq),
    fromTerminusName: from.name, toTerminusName: to.name,
    isUpDown: b > a ? 'up' : 'down', atStation: false,
    latitude: (from.lat + to.lat) / 2, longitude: (from.lng + to.lng) / 2,
    infoUpdateTime: stamp(), speed: 3.9, ...more,
  };
}
check('真实资料生成六个独立分支，ES5 UMD 同时支持浏览器和 require', () => {
  assert.deepEqual(lines.map(l => l.id), ['YB-T1-1', 'YB-T1-2', 'YB-T1-3', 'YB-T2-1', 'YB-T4-1', 'YB-T4-2']);
  for (const l of lines) {
    assert.ok(api.isLine(l)); assert.equal(l.source, 'yibin-art'); assert.equal(l.city, '宜宾');
    assert.equal(l.kind, 'art'); assert.ok(l.colourNote.includes('非官方'));
    assert.match(l.shortName, /^宜宾智轨T[124]线(?:主线|支线|高铁支线)?$/);
    assert.equal(l.name, l.shortName);
    assert.ok(!('startTime' in l) && !('endTime' in l));
    assert.equal(l.from, l.stations[0].name); assert.equal(l.to, l.stations.at(-1).name);
    assert.ok(l.stations.every(s => s.stationId && Number.isFinite(s.lat) && Number.isFinite(s.seq)));
  }
  const context = vm.createContext({ window: {} });
  vm.runInContext(fs.readFileSync(path.join(root, 'app/assets/yibin-art.js'), 'utf8'), context);
  assert.equal(typeof context.window.YibinArt.prepareTrains, 'function');
  assert.equal(api.isLine({kind:'metro'}), false); assert.deepEqual(api.buildLines(null), []);
});
check('线路输入不被修改、坏坐标和重复序号分支不输出', () => {
  const initial = JSON.stringify(info); api.buildLines(info); assert.equal(JSON.stringify(info), initial);
  const bad = clone(info.slice(0,1)); bad[0].subsectionInfo[0].stationList[0].STATION_LATITUDE = null;
  assert.ok(!api.buildLines(bad).some(l => l.id === 'YB-T1-1'));
  const duplicate = clone(info.slice(0,1)); duplicate[0].subsectionInfo[0].stationList[1].STATION_SEQ = 1;
  assert.ok(!api.buildLines(duplicate).some(l => l.id === 'YB-T1-1'));
});
check('真实 T1/T2/T4 快照按名匹配，不把两套 ID 强行等同', () => {
  for (const name of ['T1', 'T2', 'T4']) {
    const rr = rawFixtures[name];
    const relevant = lines.filter(l => l.artLineName === name + '线');
    assert.ok(relevant.some(l => api.prepareTrains(l, rr, now).length > 0), name + ' 应有可用的真实快照');
    for (const l of relevant) {
      for (const t of api.prepareTrains(l, rr, now)) {
        assert.ok(t.artProgress >= 0 && t.artProgress <= 1); assert.equal(t.source, 'yibin-art');
        assert.equal(t.speedUnitVerified, false); assert.equal(t.rawSpeed, rr.find(r => r.tramCode === t.trainNo).speed);
      }
    }
  }
  const t2 = byId['YB-T2-1'];
  const rr = rawFixtures.T2;
  assert.ok(api.prepareTrains(t2, rr, now).some(t => t.idMismatch));
});
check('北京时间解析独立于宿主时区，过期/未来/不合法日期拒绝', () => {
  const l = byId['YB-T2-1'];
  const cases = [[stamp(now-120000),true],[stamp(now-121000),false],[stamp(now+30000),true],[stamp(now+31000),false],['20260230090414',false],['20261312090414',false],['',false]];
  for (const [value, accepted] of cases) {
    const p = api.prepareTrains(l,[raw(l,2,3,{infoUpdateTime:value})],now);
    assert.equal(p.length>0,accepted,value);
    if (!accepted) assert.equal(p.rejected[0].reason,'invalid-or-stale-update-time');
  }
  assert.equal(api.prepareTrains(l,[raw(l,2,3)],now)[0].artUpdatedAt,now);
});
check('天旋/天璇明确别名可匹配，其他站名错误和重复名称不猜', () => {
  const l = byId['YB-T1-1'];
  assert.equal(api.prepareTrains(l,[raw(l,0,1,{toTerminusName:'天旋路站'})],now).length,1);
  assert.equal(api.prepareTrains(l,[raw(l,0,1,{toTerminusName:'另一站'})],now).length,0);
  const ambiguous = clone(l); ambiguous.stations[2].name = ambiguous.stations[1].name;
  assert.equal(api.prepareTrains(ambiguous,[raw(l,0,1)],now).length,0);
});
check('运营up/down与站序方向不同，按唯一站序输出方向并记录歧义', () => {
  const l = byId['YB-T2-1'];
  const p = api.prepareTrains(l,[raw(l,2,3,{isUpDown:'down'})],now);
  assert.equal(p.length,1); assert.equal(p[0].rawDirectionConflict,true);
  assert.equal(p[0].rawDirection,'down'); assert.equal(p[0].direction,'01');
  assert.equal(api.arrivals(l,p,l.stations[4],'01',now)[0].cars.length,1);
});
check('坐标偏离容忍 500 米，超过 1500 米及非法经纬度拒绝', () => {
  const l = byId['YB-T2-1']; const rr = raw(l,2,3);
  const near = {...rr,latitude:rr.latitude+0.004}; assert.equal(api.prepareTrains(l,[near],now).length,1);
  const absurd = {...rr,latitude:rr.latitude+0.04}; assert.equal(api.prepareTrains(l,[absurd],now).length,0);
  assert.equal(api.prepareTrains(l,[{...rr,latitude:999}],now).length,0);
  assert.equal(api.prepareTrains(l,[{...rr,longitude:null}],now).length,0);
});
check('raw atStation 仅在两端站点100米内成立，接近端点不自动宣称到站', () => {
  const l = byId['YB-T2-1']; const a=l.stations[2],b=l.stations[3];
  const middle=api.prepareTrains(l,[raw(l,2,3,{atStation:true})],now)[0]; assert.equal(middle.atStation,false);
  const at=api.prepareTrains(l,[raw(l,2,3,{atStation:true,latitude:a.lat,longitude:a.lng})],now)[0];
  assert.equal(at.atStation,true); assert.equal(at.stationName,a.name); assert.equal(at.artProgress,0);
  const to=api.prepareTrains(l,[raw(l,2,3,{atStation:true,latitude:b.lat,longitude:b.lng})],now)[0];
  assert.equal(to.atStation,true); assert.equal(to.stationName,b.name); assert.equal(to.artProgress,0);
  assert.equal(to.artSegmentProgress,1); assert.equal(to.nextStationName,l.stations[4].name);
  const notAt=api.prepareTrains(l,[raw(l,2,3,{atStation:false,latitude:b.lat,longitude:b.lng})],now)[0];
  assert.equal(notAt.atStation,false); assert.ok(notAt.artProgress<1);
});
check('分支独有段不串线，T1共享101/414只标共享段而不猜全程终点', () => {
  const main=byId['YB-T1-1'],branch=byId['YB-T1-2'];
  const own=raw(branch,10,11);
  assert.equal(api.prepareTrains(main,[own],now).length,0); assert.equal(api.prepareTrains(branch,[own],now).length,1);
  for (const [code,flag] of [['101','1'],['414','0']]) {
    const r=raw(main,3,4,{lineCode:code,isBranchLine:flag});
    const p=api.prepareTrains(main,[r],now); const t=p[0];
    assert.equal(t.artMatch,'shared-segment'); assert.equal(t.artBranchAmbiguous,true); assert.equal(t.artDestinationKnown,false);
    assert.equal(t.artLineCode,code); assert.equal(t.artBranchFlag,flag);
    assert.equal(api.arrivals(main,p,main.stations[6],'01',now)[0].cars.length,1);
    assert.equal(api.arrivals(main,p,main.stations[12],'01',now)[0].cars.length,0,'共享段不预测分叉后的未知终点');
  }
});
check('车号重复保留最新，最新记录站名错误不回退到旧位置', () => {
  const l=byId['YB-T2-1'];
  const old=raw(l,2,3,{infoUpdateTime:stamp(now-10000),speed:1});
  const latest=raw(l,3,4,{speed:8});
  const p=api.prepareTrains(l,[old,latest,old],now); assert.equal(p.length,1); assert.equal(p[0].rawSpeed,8); assert.equal(p[0].artFromIndex,3);
  assert.equal(api.prepareTrains(l,[old,{...latest,toTerminusName:'不存在的站'}],now).length,0);
});
check('上行/下行站间距离分别累计，当前区间按progress扣除', () => {
  const l=clone(byId['YB-T2-1']);
  l.stations.forEach(s=>{s.upDistance=1000;s.downDistance=2000;});
  const up=api.prepareTrains(l,[raw(l,2,3)],now);
  let g=api.arrivals(l,up,l.stations[4],'01',now)[0];
  const expected=1000*(1-up[0].artProgress)+1000;
  assert.ok(Math.abs(g.cars[0].distanceMeters-expected)<0.0001);
  assert.ok(Math.abs(g.cars[0].duration-(expected/(26/3.6)+0.6))<0.0001);
  assert.equal(g.cars[0].remainingStops,2); assert.equal(g.cars[0].estimated,true);
  assert.equal(g.endNameRole,'view-direction-end'); assert.equal(g.endName,l.to);
  const down=api.prepareTrains(l,[raw(l,4,3)],now);
  g=api.arrivals(l,down,l.stations[2],'02',now)[0];
  assert.ok(Math.abs(g.cars[0].distanceMeters-(2000*(1-down[0].artProgress)+2000))<0.0001);
  assert.equal(g.direction,'02'); assert.equal(g.endName,l.from);
});
check('跳站区段可预测其后目标，不伪造区间内部未定位站 ETA', () => {
  const l=byId['YB-T2-1'],p=api.prepareTrains(l,[raw(l,2,5)],now);
  assert.equal(p.length,1);
  assert.equal(api.arrivals(l,p,l.stations[4],'01',now)[0].cars.length,0);
  const g=api.arrivals(l,p,l.stations[6],'01',now)[0]; assert.equal(g.cars.length,1);
  const distance=(l.stations[2].upDistance+l.stations[3].upDistance+l.stations[4].upDistance)*(1-p[0].artProgress)+l.stations[5].upDistance;
  assert.ok(Math.abs(g.cars[0].distanceMeters-distance)<0.0001);
});
check('T4设定速度按2000米边界，公式只加0.01分钟', () => {
  const l=clone(byId['YB-T4-2']); l.stations[7].upDistance=2000;
  const r=raw(l,7,8,{atStation:true,latitude:l.stations[7].lat,longitude:l.stations[7].lng});
  let p=api.prepareTrains(l,[r],now), c=api.arrivals(l,p,l.stations[8],'01',now)[0].cars[0];
  assert.equal(c.assumedSpeedKmh,42); assert.ok(Math.abs(c.duration-(2000/(42/3.6)+0.6))<1e-9);
  l.stations[7].upDistance=2001;p=api.prepareTrains(l,[r],now);c=api.arrivals(l,p,l.stations[8],'01',now)[0].cars[0];
  assert.equal(c.assumedSpeedKmh,45);
});
check('到站零秒仅真实站坐标证据；已过站、负/缺距离、过期prepared均跳过', () => {
  const l=clone(byId['YB-T2-1']); const s=l.stations[3];
  const p=api.prepareTrains(l,[raw(l,2,3,{atStation:true,latitude:s.lat,longitude:s.lng})],now);
  assert.equal(api.arrivals(l,p,s,'01',now)[0].cars[0].duration,0);
  assert.equal(api.arrivals(l,p,l.stations[2],'01',now)[0].cars.length,0);
  assert.equal(api.arrivals(l,p,l.stations[4],'01',now+121000)[0].cars.length,0);
  l.stations[3].upDistance=-10;
  assert.equal(api.arrivals(l,p,l.stations[4],'01',now)[0].cars.length,0);
  l.stations[3].upDistance=NaN;
  assert.equal(api.arrivals(l,p,l.stations[4],'01',now)[0].cars.length,0);
});
check('每方向最多三车，按秒数排序且保留最新重复车号', () => {
  const l=byId['YB-T2-1']; const rr=[];
  for(let i=0;i<6;i++)rr.push(raw(l,2,3,{tramCode:'c'+i}));
  const p=api.prepareTrains(l,rr,now); p.push(p[0]);
  const g=api.arrivals(l,p,l.stations[6],null,now);
  assert.equal(g.length,2); assert.equal(g[0].cars.length,3); assert.equal(g[1].cars.length,0);
  assert.equal(new Set(g[0].cars.map(c=>c.trainNo)).size,3);
  assert.deepEqual(api.arrivals(l,p,'不存在','01',now),[]);
  assert.deepEqual(api.arrivals(l,p,l.stations[4],'up',now),[]);
});
console.log('YibinArt 离线回归通过：'+n+'项；所有请求均未发生（helper无网络功能）');
