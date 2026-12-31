package com.chengdu.bus;

import android.content.Context;

import com.amap.api.services.busline.BusLineItem;
import com.amap.api.services.busline.BusLineQuery;
import com.amap.api.services.busline.BusLineResult;
import com.amap.api.services.busline.BusLineSearch;
import com.amap.api.services.busline.BusStationItem;
import com.amap.api.services.geocoder.GeocodeSearch;
import com.amap.api.services.geocoder.RegeocodeQuery;
import com.amap.api.services.geocoder.RegeocodeAddress;
import com.amap.api.services.geocoder.RegeocodeResult;
import com.amap.api.services.core.LatLonPoint;
import com.amap.api.services.core.PoiItem;
import com.amap.api.services.core.ServiceSettings;
import com.amap.api.services.poisearch.PoiResult;
import com.amap.api.services.poisearch.PoiSearch;
import com.amap.api.services.route.BusPath;
import com.amap.api.services.route.BusRouteResult;
import com.amap.api.services.route.BusStep;
import com.amap.api.services.route.RouteBusLineItem;
import com.amap.api.services.route.RouteBusWalkItem;
import com.amap.api.services.route.RouteSearch;
import com.amap.api.services.route.WalkPath;
import com.amap.api.services.route.WalkRouteResult;
import com.amap.api.services.route.WalkStep;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * 高德搜索/规划桥接。只做 POI 搜索和公交路径规划，实时到站仍走车来了。
 * 输出结构与 ChelaileClient.searchPois / transit 保持一致，前端无需感知数据源。
 * key 从 AndroidManifest 的 meta-data 读取，绑定包名+SHA1。
 */
final class AmapBridge {
    private final Context context;

    AmapBridge(Context context) {
        this.context = context.getApplicationContext();
        /* 高德搜索 SDK 必须先声明隐私合规（updatePrivacyShow / updatePrivacyAgree），
           不调用的话 PoiSearch / RouteSearch / GeocodeSearch 一律失败：
           POI 搜索和换乘规划会悄悄回退到车来了（页面看不出来），
           「我的位置」逆地理永远返回空 → 一直显示「我的位置」。 */
        try {
            ServiceSettings.updatePrivacyShow(this.context, true, true);
            ServiceSettings.updatePrivacyAgree(this.context, true);
        } catch (Throwable ignored) {}
    }

    static boolean available(Context context) {
        try {
            String key = key(context);
            return key != null && key.length() > 10;
        } catch (Throwable e) { return false; }
    }

    private static String key(Context context) {
        try {
            android.content.pm.ApplicationInfo info = context.getPackageManager()
                    .getApplicationInfo(context.getPackageName(), android.content.pm.PackageManager.GET_META_DATA);
            if (info == null || info.metaData == null) return null;
            return info.metaData.getString("com.amap.api.v2.apikey");
        } catch (Throwable e) { return null; }
    }

    /** POI 搜索：返回 [{name,address,lat,lng}]，与车来了结构一致。 */
    JSONArray searchPois(String keyword) throws Exception {
        if (keyword == null || keyword.trim().isEmpty()) return new JSONArray();
        PoiSearch.Query query = new PoiSearch.Query(keyword.trim(), "", "");
        query.setPageSize(20);
        query.setPageNum(0);
        PoiSearch search = new PoiSearch(context, query);
        PoiResult result = search.searchPOI();
        JSONArray out = new JSONArray();
        if (result == null || result.getPois() == null) return out;
        for (PoiItem item : result.getPois()) {
            String name = item.getTitle();
            if (name == null || name.isEmpty()) continue;
            JSONObject p = new JSONObject();
            p.put("name", name);
            p.put("address", safe(item.getSnippet()));
            LatLonPoint pos = item.getLatLonPoint();
            if (pos != null) { p.put("lat", pos.getLatitude()); p.put("lng", pos.getLongitude()); }
            out.put(p);
        }
        return out;
    }

    /**
     * 公交线路道路几何（高德公交线路搜索）。给没有 jxPath 的线路/掌上公交城市兜底。
     * 返回 {points:[{lat,lng}], gpsType:"gcj", source:"amap", lineName}；查不到返回 null。
     * directionsCoordinates 是沿道路的完整折线，比站点直线连起来准。
     */
    JSONObject busLineGeometry(String cityName, String lineName, String startSn, String endSn) throws Exception {
        if (lineName == null || lineName.trim().isEmpty()) return null;
        String city = cityName == null ? "" : cityName.trim();
        BusLineQuery query = new BusLineQuery(lineName.trim(), BusLineQuery.SearchType.BY_LINE_NAME, city);
        query.setPageSize(30);
        query.setExtensions(BusLineSearch.EXTENSIONS_ALL);
        BusLineSearch search = new BusLineSearch(context, query);
        BusLineResult result = search.searchBusLine();
        if (result == null || result.getBusLines() == null) return null;
        BusLineItem best = null;
        int bestScore = -1;
        for (BusLineItem item : result.getBusLines()) {
            if (item == null) continue;
            List<LatLonPoint> pts = item.getDirectionsCoordinates();
            if (pts == null || pts.size() < 2) continue;
            int score = 1;
            if (sameStationName(item.getOriginatingStation(), startSn)) score += 2;
            if (sameStationName(item.getTerminalStation(), endSn)) score += 2;
            if (score > bestScore) { bestScore = score; best = item; }
        }
        if (best == null || best.getDirectionsCoordinates() == null) return null;
        JSONArray points = new JSONArray();
        for (LatLonPoint p : best.getDirectionsCoordinates()) {
            if (p == null) continue;
            double lat = p.getLatitude(), lng = p.getLongitude();
            if (Double.isNaN(lat) || Double.isNaN(lng) || Double.isInfinite(lat) || Double.isInfinite(lng)) continue;
            if (lat == 0 && lng == 0) continue;
            if (lat < -85 || lat > 85 || lng < -180 || lng > 180) continue;
            points.put(new JSONObject().put("lat", lat).put("lng", lng));
        }
        if (points.length() < 2) return null;
        JSONObject out = new JSONObject();
        out.put("points", points);
        out.put("gpsType", "gcj");
        out.put("source", "amap");
        out.put("lineName", safe(best.getBusLineName()));
        return out;
    }

    private static boolean sameStationName(String a, String b) {
        String x = normStation(a), y = normStation(b);
        if (x.isEmpty() || y.isEmpty()) return false;
        return x.equals(y) || x.contains(y) || y.contains(x);
    }
    private static String normStation(String raw) {
        String s = raw == null ? "" : raw.trim().replaceAll("\\s+", "");
        s = s.replaceAll("\\([^)]*\\)|（[^）]*）", "").replaceAll("[市县区]$", "");
        return s;
    }

    /** 公交路径规划：返回 {transits:[...]}，与车来了结构一致。 */
    JSONObject transit(double fromLat, double fromLng, String fromName,
                       double destLat, double destLng, String destName) throws Exception {
        RouteSearch routeSearch = new RouteSearch(context);
        LatLonPoint from = new LatLonPoint(fromLat, fromLng);
        LatLonPoint to = new LatLonPoint(destLat, destLng);
        RouteSearch.FromAndTo fat = new RouteSearch.FromAndTo(from, to);
        RouteSearch.BusRouteQuery query = new RouteSearch.BusRouteQuery(fat, 0, "成都", 0);
        BusRouteResult result = routeSearch.calculateBusRoute(query);
        JSONObject out = new JSONObject();
        JSONArray plans = new JSONArray();
        if (result != null && result.getPaths() != null) {
            for (BusPath path : result.getPaths()) {
                JSONObject plan = new JSONObject();
                plan.put("duration", Math.round(path.getDuration() / 60f)); // 秒 → 分钟
                plan.put("walkingDistance", Math.round(path.getWalkDistance()));
                plan.put("tag", "");
                JSONArray segs = new JSONArray();
                int rideCount = 0;
                List<BusStep> steps = path.getSteps();
                if (steps != null) {
                    for (BusStep step : steps) {
                        RouteBusWalkItem walk = step.getWalk();
                        if (walk != null && walk.getDistance() > 0) {
                            JSONObject ws = new JSONObject();
                            ws.put("mode", "walk");
                            ws.put("walkDistance", Math.round(walk.getDistance()));
                            segs.put(ws);
                        }
                        RouteBusLineItem line = step.getBusLine();
                        if (line != null) {
                            rideCount++;
                            JSONObject sg = new JSONObject();
                            String lineName = safe(line.getBusLineName());
                            String type = safe(line.getBusLineType());
                            boolean metro = lineName.contains("地铁") || type.contains("地铁");
                            sg.put("mode", metro ? "metro" : "bus");
                            sg.put("name", lineName);
                            sg.put("viaNum", Math.max(0, line.getPassStationNum()));
                            BusStationItem dep = line.getDepartureBusStation();
                            BusStationItem arr = line.getArrivalBusStation();
                            sg.put("from", dep == null ? "" : safe(dep.getBusStationName()));
                            sg.put("to", arr == null ? "" : safe(arr.getBusStationName()));
                            segs.put(sg);
                        }
                    }
                }
                plan.put("transferCount", Math.max(0, rideCount - 1));
                plan.put("segments", segs);
                plans.put(plan);
            }
        }
        out.put("transits", plans);
        return out;
    }

    /**
     * 步行路径规划（应用内导航用，不依赖第三方地图 App）。
     * 返回 {ok:true,distance,duration,steps:[{instruction,road,distance,duration,action,orientation,polyline:[{lat,lng}]}],path:[{lat,lng}]}；
     * 没有结果或失败返回 {ok:false,error:"..."}。
     */
    JSONObject walkRoute(double fromLat, double fromLng, double destLat, double destLng) {
        JSONObject out = new JSONObject();
        try {
            LatLonPoint from = new LatLonPoint(fromLat, fromLng);
            LatLonPoint to = new LatLonPoint(destLat, destLng);
            RouteSearch.FromAndTo fat = new RouteSearch.FromAndTo(from, to);
            RouteSearch.WalkRouteQuery query = new RouteSearch.WalkRouteQuery(fat, RouteSearch.WalkDefault);
            RouteSearch search = new RouteSearch(context);
            WalkRouteResult result = search.calculateWalkRoute(query);
            if (result == null || result.getPaths() == null || result.getPaths().isEmpty()) {
                return out.put("ok", false).put("error", "没有查到步行路线");
            }
            WalkPath path = result.getPaths().get(0);
            out.put("ok", true);
            out.put("distance", Math.round(path.getDistance()));
            out.put("duration", Math.round(path.getDuration()));
            JSONArray stepsOut = new JSONArray();
            JSONArray pathOut = new JSONArray();
            if (path.getSteps() != null) {
                for (WalkStep step : path.getSteps()) {
                    JSONObject st = new JSONObject();
                    st.put("instruction", safe(step.getInstruction()));
                    st.put("road", safe(step.getRoad()));
                    st.put("action", safe(step.getAction()));
                    st.put("assistantAction", safe(step.getAssistantAction()));
                    st.put("orientation", safe(step.getOrientation()));
                    st.put("distance", Math.round(step.getDistance()));
                    st.put("duration", Math.round(step.getDuration()));
                    JSONArray poly = new JSONArray();
                    if (step.getPolyline() != null) {
                        for (LatLonPoint p : step.getPolyline()) {
                            if (p == null) continue;
                            double lat = p.getLatitude(), lng = p.getLongitude();
                            if (!validCoord(lat, lng)) continue;
                            poly.put(new JSONObject().put("lat", lat).put("lng", lng));
                            pathOut.put(new JSONObject().put("lat", lat).put("lng", lng));
                        }
                    }
                    st.put("polyline", poly);
                    stepsOut.put(st);
                }
            }
            out.put("steps", stepsOut);
            out.put("path", pathOut);
            return out;
        } catch (Throwable e) {
            JSONObject err = new JSONObject();
            try {
                err.put("ok", false);
                err.put("error", e.getMessage() == null ? "步行路线规划失败" : e.getMessage());
            } catch (Throwable ignored) {}
            return err;
        }
    }

    private static boolean validCoord(double lat, double lng) {
        return Double.isFinite(lat) && Double.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
                && !(lat == 0 && lng == 0);
    }

    /**
     * 逆地理编码：坐标 → 地址。用于「我的位置」自动替换成真实地址。
     * 返回 {name, address, lat, lng}；取不到返回 null。
     * 注意 GeocodeSearch 这个版本只有 getFromLocation(...) 同步接口（search 不存在）。
     */
    JSONObject reverseGeocode(double lat, double lng) throws Exception {
        GeocodeSearch search = new GeocodeSearch(context);
        RegeocodeQuery query = new RegeocodeQuery(
                new LatLonPoint(lat, lng), 1000f, GeocodeSearch.AMAP);
        RegeocodeAddress addr = search.getFromLocation(query);
        if (addr == null) return null;
        JSONObject out = new JSONObject();
        String fmt = addr.getFormatAddress();
        String poi = addr.getPois() != null && addr.getPois().size() > 0
                ? safe(addr.getPois().get(0).getTitle()) : "";
        if (poi.isEmpty()) poi = safe(addr.getBuilding());
        if (poi.isEmpty()) poi = safe(addr.getNeighborhood());
        out.put("name", poi.isEmpty() ? (fmt == null ? "" : fmt) : poi);
        out.put("address", fmt == null ? "" : fmt);
        out.put("street", safe(addr.getBuilding()) + safe(addr.getNeighborhood()));
        out.put("lat", lat);
        out.put("lng", lng);
        return out;
    }

    private static String safe(String s) { return s == null ? "" : s; }
}
