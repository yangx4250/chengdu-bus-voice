/* Pure ES5 helper. No network, storage, timers or DOM. Distances/ETA are estimates. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.YibinArt = api;
}(typeof window !== "undefined" ? window : (typeof global !== "undefined" ? global : this), function () {
  "use strict";
  var SOURCE = "yibin-art", R = 6378137, LIMIT = 1500;
  var COLOURS = { T1: "#278658", T2: "#367cc0", T4: "#a360b8" }; // UI choices, not official colours.
  function str(v) { return v === null || v === undefined ? "" : String(v); }
  function num(v) { return v === null || v === undefined || v === "" ? NaN : Number(v); }
  function valid(v) { return typeof v === "number" && isFinite(v); }
  function canon(v) { return str(v).replace(/^\s+|\s+$/g, "").replace(/天旋路站/g, "天璇路站"); }
  function time(v) {
    if (v instanceof Date) return v.getTime();
    return v === undefined ? Date.now() : num(v);
  }
  function stamp(s) {
    var m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(str(s));
    if (!m) return NaN;
    var a = [], i;
    for (i = 1; i < 7; i++) a.push(Number(m[i]));
    var local = Date.UTC(a[0], a[1] - 1, a[2], a[3], a[4], a[5]), d = new Date(local);
    if (d.getUTCFullYear() !== a[0] || d.getUTCMonth() !== a[1] - 1 || d.getUTCDate() !== a[2] ||
        d.getUTCHours() !== a[3] || d.getUTCMinutes() !== a[4] || d.getUTCSeconds() !== a[5]) return NaN;
    return local - 8 * 3600000; // infoUpdateTime uses Asia/Shanghai, independent of host TZ.
  }
  function fresh(at, now) { return valid(at) && valid(now) && now - at <= 120000 && now - at >= -30000; }
  function coordinate(lat, lng) { return valid(lat) && valid(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180; }
  function metres(a, b) {
    var p = Math.PI / 180, x = (b.lat - a.lat) * p, y = (b.lng - a.lng) * p;
    var q = Math.sin(x / 2) * Math.sin(x / 2) + Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(y / 2) * Math.sin(y / 2);
    return 2 * R * Math.asin(Math.sqrt(Math.max(0, Math.min(1, q))));
  }
  function index(stations, name) {
    var n = canon(name), found = -1, i;
    if (!n) return -1;
    for (i = 0; i < stations.length; i++) if (canon(stations[i].name) === n) {
      if (found !== -1) return -1; // Duplicate names are ambiguous, never pick first.
      found = i;
    }
    return found;
  }
  function buildLines(info) {
    var out = [];
    if (!Array.isArray(info)) return out;
    info.forEach(function (entry) {
      var m = /^T(1|2|4)线$/.exec(str(entry.lineName));
      if (!m || !Array.isArray(entry.subsectionInfo)) return;
      entry.subsectionInfo.forEach(function (section) {
        var branch = str(section.subsectionSeq), stations = [], seqs = {}, bad = false;
        if (!/^\d+$/.test(branch) || !Array.isArray(section.stationList)) return;
        section.stationList.forEach(function (s) {
          var seq = num(s.STATION_SEQ), lat = num(s.STATION_LATITUDE), lng = num(s.STATION_LONGITUDE);
          if (!canon(s.STAION_NAME) || !coordinate(lat, lng) || !valid(seq) || seq % 1 || seqs[seq]) bad = true;
          seqs[seq] = true;
          stations.push({ name: canon(s.STAION_NAME), lat: lat, lng: lng, stationId: str(s.STATION_ID), seq: seq,
            upDistance: num(s.UP_DISTANCE), downDistance: num(s.DOWN_DISTANCE) });
        });
        stations.sort(function (a, b) { return a.seq - b.seq; });
        if (bad || stations.length < 2) return;
        var from = stations[0].name, to = stations[stations.length - 1].name;
        var suffix = entry.subsectionInfo.length > 1 ? (branch === "1" ? "主线" : branch === "3" ? "高铁支线" : "支线") : "";
        var label = "宜宾智轨" + entry.lineName + suffix;
        out.push({ id: "YB-T" + m[1] + "-" + branch, source: SOURCE, city: "宜宾", kind: "art",
          artLineName: entry.lineName, artBranch: branch,
          shortName: label, name: label,
          from: from, to: to, colour: COLOURS["T" + m[1]], colourNote: "仅界面配色，非官方线路色", stations: stations });
      });
    });
    out.forEach(function (line) {
      line._artPaths = out.filter(function (x) { return x.artLineName === line.artLineName; }).map(function (x) {
        return { branch: x.artBranch, stations: x.stations };
      });
    });
    return out;
  }
  function isLine(line) { return !!(line && line.source === SOURCE && line.kind === "art" && /^YB-T[124]-\d+$/.test(line.id) && Array.isArray(line.stations)); }
  function segment(p, a, b) {
    var rad = Math.PI / 180, cos = Math.cos((a.lat + b.lat) * rad / 2);
    var bx = (b.lng - a.lng) * rad * R * cos, by = (b.lat - a.lat) * rad * R;
    var px = (p.lng - a.lng) * rad * R * cos, py = (p.lat - a.lat) * rad * R;
    var square = bx * bx + by * by;
    if (square < 1) return null;
    var t = (px * bx + py * by) / square, clipped = Math.max(0, Math.min(1, t));
    var off = Math.sqrt(Math.pow(px - clipped * bx, 2) + Math.pow(py - clipped * by, 2));
    if (off > LIMIT) return null;
    var da = metres(p, a), db = metres(p, b), ratio = da / (da + db);
    // Offset coordinates should not create confident endpoint arrival claims.
    var progress = off <= 100 ? clipped : ratio;
    return { progress: Math.max(0.01, Math.min(0.99, progress)), offset: off, fromDistance: da, toDistance: db };
  }
  function prepareTrains(line, raw, now) {
    var out = [], rejected = [], latest = {}, clock = time(now);
    out.rejected = rejected;
    if (!isLine(line) || !Array.isArray(raw)) return out;
    raw.forEach(function (r) {
      if (!r || !str(r.tramCode)) return;
      var id = str(r.tramCode), at = stamp(r.infoUpdateTime), old = latest[id];
      if (!old || (!valid(old.at) && valid(at)) || at > old.at) latest[id] = { raw: r, at: at };
    });
    Object.keys(latest).sort().forEach(function (id) {
      var item = latest[id], r = item.raw, stations = line.stations;
      function reject(reason) { rejected.push({ trainNo: id, reason: reason, rawDirection: str(r.isUpDown), rawFromId: str(r.fromTerminus), rawToId: str(r.toTerminus) }); }
      if (!fresh(item.at, clock)) { reject("invalid-or-stale-update-time"); return; }
      var a = index(stations, r.fromTerminusName), b = index(stations, r.toTerminusName);
      if (a < 0 || b < 0 || a === b) { reject("endpoints-not-unique-in-selected-branch"); return; }
      var step = b > a ? 1 : -1, direction = step === 1 ? "01" : "02";
      // T2 的运营 up/down 与 querySites 站序相反；轨道方向由两端站序决定。
      var conflict = (r.isUpDown === "up" || r.isUpDown === "down") && (r.isUpDown === "up") !== (step === 1);
      var p = { lat: num(r.latitude), lng: num(r.longitude) };
      if (!coordinate(p.lat, p.lng)) { reject("invalid-vehicle-coordinate"); return; }
      var projection = segment(p, stations[a], stations[b]);
      if (!projection) { reject("coordinate-outside-segment-tolerance-1500m"); return; }
      var candidates = (line._artPaths || [{ branch: line.artBranch, stations: stations }]).filter(function (path) {
        var ai = index(path.stations, r.fromTerminusName), bi = index(path.stations, r.toTerminusName);
        return ai >= 0 && bi >= 0 && (bi - ai) * step > 0;
      });
      var stationAt = -1;
      if (r.atStation === true) {
        if (projection.fromDistance <= 100 && projection.fromDistance <= projection.toDistance) stationAt = a;
        else if (projection.toDistance <= 100) stationAt = b;
      }
      var progress = stationAt === a ? 0 : (stationAt === b ? 1 : projection.progress);
      var actualNext = stationAt === b ? b + step : b;
      var shared = candidates.length > 1;
      out.push({ trainNo: id, source: SOURCE, lineId: line.id, direction: direction,
        stationName: stations[stationAt >= 0 ? stationAt : a].name,
        nextStationName: stations[actualNext] ? stations[actualNext].name : "",
        atStation: stationAt >= 0, status: stationAt >= 0 ? 1 : 0, lat: p.lat, lng: p.lng,
        artProgress: stationAt >= 0 ? 0 : progress, artSegmentProgress: progress,
        artFromIndex: a, artToIndex: b, artAtIndex: stationAt,
        artUpdatedAt: item.at, infoUpdateTime: str(r.infoUpdateTime), rawSpeed: r.speed, speedUnitVerified: false,
        rawFromId: str(r.fromTerminus), rawToId: str(r.toTerminus), rawDirection: r.isUpDown,
        operatingDirection: str(r.isUpDown), rawDirectionConflict: conflict,
        directionNote: conflict ? "运营up/down与站序方向不同，01/02依据唯一站序方向" : "01/02依据唯一站序方向",
        idMismatch: num(r.fromTerminus) !== stations[a].seq || num(r.toTerminus) !== stations[b].seq,
        artSegmentOffsetMeters: projection.offset, artLineCode: str(r.lineCode), artBranchFlag: str(r.isBranchLine),
        artMatch: shared ? "shared-segment" : "branch-segment", artBranchAmbiguous: shared,
        artCandidateBranches: candidates.map(function (x) { return x.branch; }), artDestinationKnown: false,
        artAmbiguity: shared ? "共同区段匹配，车辆实际分支和终点未确认" : "仅当前分支区段匹配，车辆全程终点未确认",
        _artPaths: candidates });
    });
    return out;
  }
  function routeDistance(stations, a, b, step) {
    var sum = 0, i, d;
    for (i = a; i !== b; i += step) {
      if (i < 0 || i >= stations.length || (b - i) * step < 0) return NaN;
      d = step > 0 ? stations[i].upDistance : stations[i].downDistance;
      if (!valid(d) || d <= 0) return NaN;
      sum += d;
    }
    return sum;
  }
  function targetIndex(line, station) {
    if (typeof station === "string") return index(line.stations, station);
    if (!station || typeof station !== "object") return -1;
    var i, found = -1;
    for (i = 0; i < line.stations.length; i++) {
      var s = line.stations[i];
      if ((station.name === undefined || canon(station.name) === s.name) &&
          (station.stationId === undefined || str(station.stationId) === s.stationId) &&
          (station.seq === undefined || num(station.seq) === s.seq)) {
        if (found !== -1) return -1;
        found = i;
      }
    }
    return found;
  }
  function pathNames(stations, a, b, step) {
    var names = [], i;
    for (i = a; (b - i) * step >= 0; i += step) names.push(stations[i].name);
    return names.join("|");
  }
  function allowedTarget(t, line, target, step) {
    var paths = t._artPaths || [], expected = pathNames(line.stations, t.artFromIndex, target, step);
    if (!t.artBranchAmbiguous) return true;
    return paths.length > 1 && paths.every(function (p) {
      var a = index(p.stations, line.stations[t.artFromIndex].name), b = index(p.stations, line.stations[target].name);
      return a >= 0 && b >= 0 && (b - a) * step >= 0 && pathNames(p.stations, a, b, step) === expected;
    });
  }
  function arrivals(line, prepared, station, dir, now) {
    if (!isLine(line) || !Array.isArray(prepared)) return [];
    var target = targetIndex(line, station), clock = time(now);
    if (target < 0 || (dir !== undefined && dir !== null && dir !== "01" && dir !== "02")) return [];
    var directions = dir ? [dir] : ["01", "02"];
    return directions.map(function (direction) {
      var step = direction === "01" ? 1 : -1, cars = [], seen = {};
      prepared.forEach(function (t) {
        if (!t || t.source !== SOURCE || t.lineId !== line.id || t.direction !== direction || !fresh(t.artUpdatedAt, clock)) return;
        var a = t.artFromIndex, b = t.artToIndex, at = t.artAtIndex;
        if (!line.stations[a] || !line.stations[b] || (b - a) * step <= 0 || !valid(t.artProgress) || t.artProgress < 0 || t.artProgress > 1) return;
        var distance, stops;
        if (at >= 0) {
          if ((target - at) * step < 0) return;
          if (!allowedTarget(t, line, target, step)) return;
          distance = routeDistance(line.stations, at, target, step); stops = Math.abs(target - at);
        } else {
          // Endpoints may skip stations; don't invent an interpolated ETA inside that unknown span.
          if ((target - b) * step < 0 || !allowedTarget(t, line, target, step)) return;
          var segmentDistance = routeDistance(line.stations, a, b, step);
          distance = segmentDistance * (1 - t.artProgress) + routeDistance(line.stations, b, target, step);
          // 非相邻原始端点不足以证明已越过中间站，站数按起点保守计。
          stops = Math.abs(target - a);
        }
        if (!valid(distance) || distance < 0) return;
        var speed = line.artLineName === "T4线" ? (distance > 2000 ? 45 : 42) : 26;
        var car = { trainNo: t.trainNo, duration: distance === 0 ? 0 : distance / (speed / 3.6) + 0.6,
          estimated: true, remainingStops: stops, distanceMeters: distance, assumedSpeedKmh: speed,
          artBranchAmbiguous: t.artBranchAmbiguous, destinationKnown: false, updatedAt: t.artUpdatedAt };
        if (!seen[t.trainNo] || t.artUpdatedAt > seen[t.trainNo].updatedAt) seen[t.trainNo] = car;
      });
      Object.keys(seen).forEach(function (id) { cars.push(seen[id]); });
      cars.sort(function (a, b) { return a.duration - b.duration || (a.trainNo < b.trainNo ? -1 : 1); });
      return { direction: direction, endName: direction === "01" ? line.to : line.from,
        endNameRole: "view-direction-end", endStationName: direction === "01" ? line.to : line.from,
        source: SOURCE, cars: cars.slice(0, 3) };
    });
  }
  return { buildLines: buildLines, isLine: isLine, prepareTrains: prepareTrains, arrivals: arrivals };
}));
