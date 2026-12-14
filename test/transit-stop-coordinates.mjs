import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Offline: compile and execute the production helper, not a JS reimplementation.
const source = readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const start = source.indexOf('    private static void putTransitStopCoordinates(');
const end = source.indexOf('    private static String fmt(', start);
assert.ok(start >= 0 && end > start, 'production Java helper must exist');
const helper = source.slice(start, end);
assert.match(source, /putTransitStopCoordinates\(rs, "from", from\);/);
assert.match(source, /putTransitStopCoordinates\(rs, "to", to\);/);
assert.match(source, /rs\.put\("from", from == null \? "" : from\.optString\("name", ""\)\);/);
assert.match(source, /rs\.put\("to", to == null \? "" : to\.optString\("name", ""\)\);/);
assert.match(source, /double\[\] fromGcj = Geo\.wgsToGcj\(fromLat, fromLng\);/);
assert.match(source, /extra\.put\("origin_lat", fmt\(fromGcj\[0\]\)\);/);
assert.match(source, /extra\.put\("origin_lng", fmt\(fromGcj\[1\]\)\);/);
assert.match(source, /extra\.put\("dest_lat", fmt\(destLat\)\);/);
assert.match(source, /extra\.put\("dest_lng", fmt\(destLng\)\);/);
assert.match(source, /extra\.put\("gpstype", "gcj"\);/);
assert.match(source, /extra\.put\("geo_type", "gcj"\);/);

const java = `
import java.util.LinkedHashMap;
import java.util.Map;

public class TransitStopCoordinatesTest {
    // Minimal org.json-compatible methods used by the extracted production code.
    static final class JSONObject {
        final Map<String, Object> values = new LinkedHashMap<>();
        JSONObject put(String key, Object value) {
            values.put(key, value);
            return this;
        }
        Object opt(String key) { return values.get(key); }
        double optDouble(String key, double fallback) {
            Object value = opt(key);
            if (value instanceof Number) return ((Number) value).doubleValue();
            if (value instanceof String) {
                try { return Double.parseDouble((String) value); }
                catch (NumberFormatException ignored) { }
            }
            return fallback;
        }
    }

${helper}
    static int checks;
    static JSONObject stop(Object... pairs) {
        JSONObject stop = new JSONObject();
        for (int i = 0; i < pairs.length; i += 2) stop.put((String) pairs[i], pairs[i + 1]);
        return stop;
    }
    static void check(boolean condition, String label) {
        checks++;
        if (!condition) throw new AssertionError(label);
    }
    static void accepted(String label, JSONObject stop, String prefix, double lat, double lng) throws Exception {
        JSONObject out = new JSONObject().put("from", "上车站").put("to", "下车站");
        putTransitStopCoordinates(out, prefix, stop);
        check(out.opt(prefix + "Lat") instanceof Double, label + ": numeric latitude");
        check(out.opt(prefix + "Lng") instanceof Double, label + ": numeric longitude");
        check((Double) out.opt(prefix + "Lat") == lat, label + ": latitude preserved");
        check((Double) out.opt(prefix + "Lng") == lng, label + ": longitude preserved");
        check("gcj02".equals(out.opt(prefix + "CoordType")), label + ": GCJ-02 provenance");
        check("上车站".equals(out.opt("from")) && "下车站".equals(out.opt("to")), label + ": names preserved");
        check(out.values.size() == 5, label + ": only requested prefix written");
    }
    static void rejected(String label, JSONObject stop) throws Exception {
        JSONObject out = new JSONObject().put("from", "上车站").put("to", "下车站");
        putTransitStopCoordinates(out, "from", stop);
        putTransitStopCoordinates(out, "to", stop);
        check(out.values.size() == 2, label + ": no coordinates or coordinate type emitted");
        check("上车站".equals(out.opt("from")) && "下车站".equals(out.opt("to")), label + ": names preserved");
    }
    public static void main(String[] args) throws Exception {
        accepted("numeric lat/lng", stop("lat", 30.65, "lng", 104.06), "from", 30.65, 104.06);
        accepted("string lat/lng", stop("lat", "30.65", "lng", "104.06"), "to", 30.65, 104.06);
        accepted("location lng,lat", stop("location", "104.06,30.65"), "from", 30.65, 104.06);
        accepted("location whitespace", stop("location", " 104.06 , 30.65 "), "to", 30.65, 104.06);
        accepted("named coordinates", stop("longitude", 104.06, "latitude", 30.65), "from", 30.65, 104.06);
        accepted("named coordinate strings", stop("longitude", "104.06", "latitude", "30.65"), "to", 30.65, 104.06);
        accepted("lat/lng priority", stop("lat", 31.0, "lng", 105.0, "location", "104.06,30.65", "latitude", 32.0, "longitude", 106.0), "from", 31.0, 105.0);
        accepted("location priority", stop("location", "104.06,30.65", "latitude", 32.0, "longitude", 106.0), "to", 30.65, 104.06);
        accepted("invalid primary falls back", stop("lat", 0, "lng", 104.06, "location", "104.06,30.65"), "from", 30.65, 104.06);
        accepted("invalid location falls back", stop("location", "bad,30.65", "latitude", 30.65, "longitude", 104.06), "to", 30.65, 104.06);
        accepted("incomplete primary falls back", stop("lat", 31.0, "latitude", 30.65, "longitude", 104.06), "from", 30.65, 104.06);
        accepted("boundary coordinates", stop("lat", -90, "lng", 180), "to", -90, 180);
        accepted("negative coordinates", stop("location", "-104.06,-30.65"), "from", -30.65, -104.06);
        accepted("ambiguous numbers keep documented order", stop("location", "40,30"), "to", 30, 40);
        rejected("null stop", null);
        rejected("missing fields", stop());
        rejected("null fields", stop("lat", null, "lng", null, "location", null));
        rejected("empty fields", stop("lat", "", "lng", "", "location", ""));
        rejected("whitespace fields", stop("lat", " ", "lng", " ", "location", " , "));
        rejected("zero latitude", stop("lat", 0, "lng", 104.06));
        rejected("zero longitude", stop("lat", 30.65, "lng", 0));
        rejected("negative zero", stop("location", "104.06,-0.0"));
        rejected("location zeros", stop("location", "0,0"));
        rejected("latitude range", stop("lat", 90.01, "lng", 104.06));
        rejected("longitude range", stop("lat", 30.65, "lng", -180.01));
        rejected("location latitude range", stop("location", "104.06,-90.01"));
        rejected("named longitude range", stop("latitude", 30.65, "longitude", 181));
        rejected("missing latitude", stop("lng", 104.06));
        rejected("missing longitude", stop("lat", 30.65));
        rejected("missing named latitude", stop("longitude", 104.06));
        rejected("missing named longitude", stop("latitude", 30.65));
        rejected("no mixing field pairs", stop("lat", 30.65, "longitude", 104.06));
        rejected("no swapping lat lng", stop("lat", 104.06, "lng", 30.65));
        rejected("no swapping location", stop("location", "30.65,104.06"));
        rejected("no guessed field names", stop("wgsLat", 30.65, "wgsLng", 104.06, "x", 104.06, "y", 30.65));
        rejected("location one item", stop("location", "104.06"));
        rejected("location three items", stop("location", "104.06,30.65,1"));
        rejected("location missing final item", stop("location", "104.06,"));
        rejected("location missing first item", stop("location", ",30.65"));
        rejected("location suffix", stop("location", "104.06,30.65north"));
        rejected("location nonstring", stop("location", new double[] {104.06, 30.65}));
        rejected("location object", stop("location", stop("lng", 104.06, "lat", 30.65)));
        rejected("NaN", stop("lat", Double.NaN, "lng", 104.06));
        rejected("infinity", stop("lat", 30.65, "lng", Double.POSITIVE_INFINITY));
        rejected("location NaN", stop("location", "NaN,30.65"));
        rejected("location infinity", stop("location", "104.06,Infinity"));
        rejected("named NaN", stop("latitude", "NaN", "longitude", 104.06));
        rejected("boolean values", stop("lat", true, "lng", false));
        System.out.println("PASS: production Java transit stop helper (48 cases, " + checks + " checks)");
    }
}
`;

const directory = mkdtempSync(join(tmpdir(), 'transit-stop-coordinates-'));
try {
  const javaPath = join(directory, 'TransitStopCoordinatesTest.java');
  writeFileSync(javaPath, java);
  for (const [command, args] of [
    ['javac', ['-encoding', 'UTF-8', '-d', directory, javaPath]],
    ['java', ['-cp', directory, 'TransitStopCoordinatesTest']],
  ]) {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30_000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, `${command} failed:\n${result.stdout}\n${result.stderr}`);
    if (result.stdout) process.stdout.write(result.stdout);
  }
  console.log('PASS: transit helper wiring, station names, and GCJ planning inputs');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
