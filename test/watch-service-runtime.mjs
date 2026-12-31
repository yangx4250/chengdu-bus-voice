import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Compiles the COMPLETE production WatchService; only Android and external side
// effects are faked. All generated sources/classes live under /tmp.
const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-runtime-'));
const sources = [];
function java(name, body) {
  const file = path.join(tmp, 'src', name + '.java');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  sources.push(file);
}
java('android/content/SharedPreferences', `package android.content;
public class SharedPreferences {
 public String getString(String k,String d){return d;} public int getInt(String k,int d){return d;}
 public float getFloat(String k,float d){return d;} public Editor edit(){return new Editor();}
 public static class Editor { public Editor putString(String k,String v){return this;} public Editor putInt(String k,int v){return this;} public Editor putFloat(String k,float v){return this;} public Editor clear(){return this;} public void apply(){} }
}`);
java('android/content/Intent', `package android.content;
public class Intent {
 public static final int FLAG_ACTIVITY_SINGLE_TOP=1; public Intent(){} public Intent(Object c,Class<?> t){}
 public Intent setFlags(int f){return this;} public String getAction(){return null;}
 public String getStringExtra(String k){return null;} public int getIntExtra(String k,int d){return d;}
 public double getDoubleExtra(String k,double d){return d;}
}`);
java('android/app/Service', `package android.app;
public class Service {
 public static final int START_STICKY=1,START_NOT_STICKY=2,MODE_PRIVATE=0;
 public static final String NOTIFICATION_SERVICE="notification", POWER_SERVICE="power";
 public final NotificationManager notifications=new NotificationManager();
 public final android.os.PowerManager power=new android.os.PowerManager();
 public Object getSystemService(String n){return n.equals(NOTIFICATION_SERVICE)?notifications:power;}
 public android.content.SharedPreferences getSharedPreferences(String n,int m){return new android.content.SharedPreferences();}
 public void onCreate(){} public void onDestroy(){} public int onStartCommand(android.content.Intent i,int f,int id){return 0;}
 public android.os.IBinder onBind(android.content.Intent i){return null;}
 public void startForeground(int id,Notification n){} public void stopForeground(boolean r){} public void stopSelf(){}
}`);
java('android/app/Notification', `package android.app;
public class Notification {
 public static final int VISIBILITY_PUBLIC=1,PRIORITY_HIGH=2; public static final String CATEGORY_REMINDER="reminder";
 public String text="",subText=""; public boolean onlyAlertOnce;
 public static class Builder {
 final Notification n=new Notification(); public Builder(Object c){} public Builder(Object c,String ch){}
 public Builder setContentTitle(String s){return this;} public Builder setContentText(String s){n.text=s;return this;}
 public Builder setSubText(String s){n.subText=s;return this;} public Builder setSmallIcon(int i){return this;}
 public Builder setOngoing(boolean b){return this;} public Builder setContentIntent(PendingIntent i){return this;}
 public Builder setOnlyAlertOnce(boolean b){n.onlyAlertOnce=b;return this;} public Builder setCategory(String s){return this;}
 public Builder setPriority(int i){return this;} public Builder setWhen(long t){return this;} public Builder setShowWhen(boolean b){return this;}
 public Builder setVisibility(int i){return this;} public Builder setForegroundServiceBehavior(int b){return this;} public Notification build(){return n;}
 }
}`);
java('android/app/NotificationManager', `package android.app;
public class NotificationManager {
 public static final int IMPORTANCE_HIGH=4; public static final int IMPORTANCE_DEFAULT=3; public final java.util.List<Notification> sent=new java.util.concurrent.CopyOnWriteArrayList<>(); public final java.util.List<Integer> ids=new java.util.concurrent.CopyOnWriteArrayList<>();
 public void createNotificationChannel(NotificationChannel c){} public void notify(int id,Notification n){sent.add(n);ids.add(id);}
}`);
java('android/app/NotificationChannel', `package android.app;
public class NotificationChannel { public NotificationChannel(String i,String n,int v){} public void setDescription(String s){}
 public void enableVibration(boolean b){} public void setVibrationPattern(long[] p){} public void setSound(Object u,Object a){}
 public void setLockscreenVisibility(int i){} }`);
java('android/app/PendingIntent', `package android.app;
public class PendingIntent { public static final int FLAG_UPDATE_CURRENT=1,FLAG_IMMUTABLE=2;
 public static PendingIntent getActivity(Object c,int r,android.content.Intent i,int f){return new PendingIntent();} }`);
java('android/os/Build', `package android.os; public class Build { public static class VERSION { public static int SDK_INT=34; } public static class VERSION_CODES {public static final int O=26,M=23;} }`);
java('android/os/Looper', `package android.os; public class Looper { public static Looper getMainLooper(){return new Looper();} }`);
java('android/os/Handler', `package android.os;
public class Handler { public final java.util.List<Runnable> delayed=new java.util.concurrent.CopyOnWriteArrayList<>(); public final java.util.List<Long> delays=new java.util.concurrent.CopyOnWriteArrayList<>();
 public Handler(Looper l){} public boolean post(Runnable r){r.run();return true;}
 public boolean postDelayed(Runnable r,long ms){delayed.add(r);delays.add(ms);return true;} public void removeCallbacks(Runnable r){delayed.remove(r);} }`);
java('android/os/IBinder', `package android.os; public interface IBinder {}`);
java('android/os/PowerManager', `package android.os; public class PowerManager {public boolean interactive=true; public boolean isInteractive(){return interactive;} }`);
java('android/os/SystemClock', `package android.os; public class SystemClock {public static long elapsedRealtime(){return System.currentTimeMillis();} }`);
java('android/util/Log', `package android.util; public class Log {public static int i(String t,String s){return 0;} public static int w(String t,String s){return 0;} public static int w(String t,String s,Throwable e){return 0;} }`);
java('android/media/AudioAttributes', `package android.media; public class AudioAttributes {public static final int USAGE_NOTIFICATION=1,CONTENT_TYPE_SONIFICATION=2;
 public static class Builder { public Builder setUsage(int i){return this;} public Builder setContentType(int i){return this;} public AudioAttributes build(){return new AudioAttributes();} } }`);
java('android/provider/Settings', `package android.provider; public class Settings {public static class System {public static final Object DEFAULT_NOTIFICATION_URI=new Object();} }`);
java('android/R', `package android; public class R {public static class drawable {public static final int ic_menu_directions=1;} }`);
java('org/json/JSONObject', `package org.json;
public class JSONObject {
 final java.util.Map<String,Object> values=new java.util.HashMap<>();
 public JSONObject put(String k,Object v){values.put(k,v);return this;} public boolean isNull(String k){return values.get(k)==null;}
 public String optString(String k){return optString(k,"");} public String optString(String k,String d){Object v=values.get(k);return v==null?d:v.toString();}
 public int optInt(String k,int d){Object v=values.get(k);return v instanceof Number?((Number)v).intValue():d;}
 public double optDouble(String k,double d){Object v=values.get(k);return v instanceof Number?((Number)v).doubleValue():d;}
 public JSONArray optJSONArray(String k){return (JSONArray)values.get(k);} public String toString(){return values.toString();}
}`);
java('org/json/JSONArray', `package org.json;
public class JSONArray {final java.util.List<JSONObject> values=new java.util.ArrayList<>(); public JSONArray put(JSONObject v){values.add(v);return this;}
 public int length(){return values.size();} public JSONObject getJSONObject(int n){return values.get(n);} }`);
java('com/chengdu/bus/MainActivity', `package com.chengdu.bus; public class MainActivity {public static boolean VISIBLE=true; public static boolean frontAndScreenOn(Object c){return VISIBLE && ((WatchService)c).power.isInteractive();} }`);
java('com/chengdu/bus/Speech', `package com.chengdu.bus;
public class Speech {public final java.util.List<String> calls=new java.util.ArrayList<>(); public Speech(Object c){}
 public interface Callback {void onResult(boolean spoken,String detail);} public void speak(String s,Callback cb){calls.add(s);cb.onResult(true,s);} public void shutdown(){} public org.json.JSONObject diag(){return new org.json.JSONObject();} }`);
java('com/chengdu/bus/WakeKeeper', `package com.chengdu.bus; public class WakeKeeper {boolean held; public WakeKeeper(Object c){} public void acquire(){held=true;} public boolean held(){return held;} public void release(){held=false;} }`);
java('com/chengdu/bus/Notify', `package com.chengdu.bus; public class Notify {public static boolean canPost(Object c){return true;} }`);
java('com/chengdu/bus/VoicePrefs', `package com.chengdu.bus; public class VoicePrefs { public static boolean watchOn(Object c){return true;} public static boolean alightOn(Object c){return true;} public static void setWatchOn(Object c,boolean b){} public static void setAlightOn(Object c,boolean b){} }`);
java('com/chengdu/bus/LiveIsland', `package com.chengdu.bus; public class LiveIsland { public static void prepare(Object c){} public static void apply(Object c,Object b,String business,String chip,String title,String text,int progress,boolean ind){} public static void apply(Object c,Object b,String business,String left,String right,String title,String text,int progress,boolean ind){} public static void apply(Object c,Object b,String business,String left,String right,String title,String text,int progress,boolean ind,String actionTitle,Class actionClass,String actionName){} }`);
java('com/chengdu/bus/ChelaileClient', `package com.chengdu.bus;
public class ChelaileClient {public static final String CITY_ID="028",CITY_NAME="成都";
 public org.json.JSONArray buses=new org.json.JSONArray(); public RuntimeException failure; public volatile java.util.concurrent.CountDownLatch entered,release; public final java.util.concurrent.atomic.AtomicInteger requests=new java.util.concurrent.atomic.AtomicInteger();
 public static String cityNameOf(String s){return "成都";} public ChelaileClient setCity(String s){return this;} public ChelaileClient forWatchPolling(){return this;} public ChelaileClient withTimeouts(int c,int r){return this;}
 public org.json.JSONArray arrivals(String id,org.json.JSONObject st){requests.incrementAndGet();if(entered!=null)entered.countDown();if(release!=null)try{if(!release.await(3,java.util.concurrent.TimeUnit.SECONDS))throw new RuntimeException("mock query timeout");}catch(InterruptedException e){Thread.currentThread().interrupt();throw new RuntimeException(e);}if(failure!=null)throw failure;return buses;}
 public org.json.JSONObject lineDetail(String id){return new org.json.JSONObject();} }`);
for (const name of ['MyGolbsClient', 'XichangClient']) {
  const extra = name === 'MyGolbsClient'
    ? 'public MyGolbsClient(String s,String n){} public String cityName(){return "";} public static boolean isSupplementLine(String s){return false;} public static String supplementCity(String s){return "";}'
    : '';
  java('com/chengdu/bus/' + name, `package com.chengdu.bus; public class ${name} {public ${name}(String s){} ${extra} public static boolean isMine(String s){return false;} public org.json.JSONArray arrivals(String id,org.json.JSONObject st){return new org.json.JSONArray();} public org.json.JSONObject lineDetail(String id){return new org.json.JSONObject();} }`);
}
// BusText remains production code too; it has no Android dependencies.
sources.push(path.join(root, 'app/src/com/chengdu/bus/BusText.java'));
sources.push(process.env.WATCH_SERVICE_SOURCE || path.join(root, 'app/src/com/chengdu/bus/WatchService.java'));
java('com/chengdu/bus/WatchRegression', `package com.chengdu.bus;
import java.lang.reflect.*; import java.util.*; import java.util.concurrent.*; import org.json.*;
public class WatchRegression {
 static int passed=0,failed=0;
 interface Case {void run() throws Exception;}
 static void check(String name,Case c){try{c.run();passed++;System.out.println("PASS "+name);}catch(Throwable e){failed++;System.err.println("FAIL "+name+": "+e);}}
 static void require(boolean b,String m){if(!b)throw new AssertionError(m);}
 static Field field(String n)throws Exception{Field f=WatchService.class.getDeclaredField(n);f.setAccessible(true);return f;}
 static Object get(WatchService s,String n)throws Exception{return field(n).get(s);}
 static void set(WatchService s,String n,Object v)throws Exception{field(n).set(s,v);}
 static void call(WatchService s,String n)throws Exception{Method m=WatchService.class.getDeclaredMethod(n);m.setAccessible(true);try{m.invoke(s);}catch(InvocationTargetException e){throw new RuntimeException(e.getCause());}}
 static WatchService fresh(boolean visible,boolean screen)throws Exception{
  WatchService s=new WatchService();s.onCreate(); MainActivity.VISIBLE=visible;s.power.interactive=screen;
  set(s,"RUNNING",true);set(s,"DIAG_SPEAK",false);set(s,"LAST_SUCCESS_AT",0L);set(s,"currentBusId","");
  for(String n:new String[]{"spoke10m","spoke5m","spoke2s","spokeArrived","spokeDepart"})set(s,n,false);
  set(s,"lineId","716");set(s,"lineName","716");set(s,"stationId","target");set(s,"stationName","测试站");set(s,"order",10);
  return s;
 }
 static void bus(WatchService s,int away,int eta)throws Exception{((ChelaileClient)get(s,"client")).buses=new JSONArray().put(new JSONObject().put("busId","bus-A").put("stationsAway",away).put("etaSeconds",eta).put("distanceMeters",800));}
 static Speech speech(WatchService s)throws Exception{return (Speech)get(s,"speech");}
 static class HoldingPool extends AbstractExecutorService {
  final List<Runnable> work=new ArrayList<>();boolean stopped;
  public void execute(Runnable r){work.add(r);} public void shutdown(){stopped=true;} public List<Runnable> shutdownNow(){stopped=true;return work;}
  public boolean isShutdown(){return stopped;}public boolean isTerminated(){return stopped;}public boolean awaitTermination(long t,TimeUnit u){return stopped;}
 }
 static HoldingPool hold(WatchService s)throws Exception{((ExecutorService)get(s,"netPool")).shutdownNow();HoldingPool p=new HoldingPool();set(s,"netPool",p);return p;}
 static void tick(WatchService s)throws Exception{((Runnable)get(s,"ticker")).run();}
 static String notice(WatchService s){List<android.app.Notification> n=s.notifications.sent;return n.get(n.size()-1).text;}
 static void spokenOnce(boolean visible,boolean screen)throws Exception{
  WatchService s=fresh(visible,screen);try{bus(s,1,120);call(s,"poll");
   require((Boolean)get(s,"spoke2s"),"two-stop marker was not set");
   require(speech(s).calls.size()==1,"marker set but speech count="+speech(s).calls.size());
   require(speech(s).calls.get(0).contains("一站"),"wrong spoken text");call(s,"poll");
   require(speech(s).calls.size()==1,"same node repeated");}finally{s.onDestroy();}
 }
 public static void main(String[] args)throws Exception{
  /* 亮屏前台由**页面**播报，服务 announce() 会直接 return（两边条件互斥、不重复）。
   这里断言的就是「服务在亮屏前台不播」。 */
  check("VISIBLE + interactive foreground stays silent (page speaks instead)",()->{
   WatchService s=fresh(true,true);try{int before=speech(s).calls.size();bus(s,2,240);call(s,"poll");
    require(speech(s).calls.size()==before,"foreground poll must not speak from service");}finally{s.onDestroy();}
  });
  check("background speaks once",()->spokenOnce(false,true));
  check("VISIBLE + screen off speaks once",()->spokenOnce(true,false));
  check("foreground/background transition never repeats same node",()->{
   WatchService s=fresh(true,true);try{int before=speech(s).calls.size();bus(s,2,240);call(s,"poll");
    require(speech(s).calls.size()==before,"front poll must not speak");
    MainActivity.VISIBLE=false;call(s,"poll");
    /* 这个节点在前台已经被页面播过（节点标记已置），转后台不该重播 */
    require(speech(s).calls.size()==before,"same node must not replay after going background");
    MainActivity.VISIBLE=true;call(s,"poll");
    require(speech(s).calls.size()==before,"returning to front must not replay");}finally{s.onDestroy();}
  });
  check("fresh ETA nodes each speak once; no weaker node replay",()->{
   WatchService s=fresh(false,true);try{int base=speech(s).calls.size();bus(s,8,600);call(s,"poll");call(s,"poll");bus(s,5,240);call(s,"poll");call(s,"poll");bus(s,2,180);call(s,"poll");call(s,"poll");require(speech(s).calls.size()==base+3,"expected ten/five/two nodes, got "+(speech(s).calls.size()-base));}finally{s.onDestroy();}
  });
  check("ticker publishes immediately while new network request is pending",()->{
   WatchService s=fresh(false,true);try{bus(s,8,700);call(s,"poll");String last=(String)get(s,"lastMessage");long success=(Long)get(s,"LAST_SUCCESS_AT");HoldingPool p=hold(s);s.notifications.sent.clear();tick(s);
    require(p.work.size()==1,"network task missing");
    /* singleflight：网络还在跑时不再排新任务，但仍发心跳通知、沿用旧数据 */
    require(s.notifications.sent.size()>=1,"ticker should emit heartbeat while query pending");
    require(notice(s).contains(last),"pending tick lost lastMessage");
    require((Long)get(s,"LAST_SUCCESS_AT")==success,"tick forged successful data timestamp");
   }finally{s.onDestroy();}
  });
  check("notification ID1001 persists; changed data updates without speech replay",()->{
    WatchService s=fresh(true,true);try{int speechBase=speech(s).calls.size();bus(s,1,120);call(s,"poll");String first=notice(s);int count=s.notifications.sent.size();bus(s,1,180);call(s,"poll");
     require(s.notifications.sent.size()>count,"same node did not refresh notification");require(!notice(s).equals(first),"changed ETA not reflected");require(notice(s).contains("3 分钟"),"new ETA missing");require(speech(s).calls.size()==speechBase,"data update replayed node (service must stay silent in foreground)");
     for(int id:s.notifications.ids)require(id==1001,"notification ID "+id);
    }finally{s.onDestroy();}
   });
   check("real slow query leaves ticker independent with 15s cadence and singleflight",()->{
    WatchService s=fresh(false,true);ChelaileClient c=(ChelaileClient)get(s,"client");try{
     bus(s,8,700);call(s,"poll");long success=(Long)get(s,"LAST_SUCCESS_AT");String last=(String)get(s,"lastMessage");c.requests.set(0);
     c.entered=new CountDownLatch(1);c.release=new CountDownLatch(1);tick(s);require(c.entered.await(2,TimeUnit.SECONDS),"query never entered");
     set(s,"LAST_TICK_AT",1L);int before=s.notifications.sent.size();tick(s);tick(s);
     require(c.requests.get()==1,"overlapping queries");require(s.notifications.sent.size()>=before+2,"ticker stopped publishing during query");require((Long)get(s,"LAST_TICK_AT")>1L,"heartbeat stopped");
     require((Long)get(s,"LAST_SUCCESS_AT")==success,"ticker forged data timestamp");require(last.equals(get(s,"lastMessage")),"ticker overwrote data");require(notice(s).contains(last),"notification lost data");
     require(((java.util.concurrent.atomic.AtomicBoolean)get(s,"pollInFlight")).get(),"inflight status lost");require(WatchService.statusJson().contains("pollInFlight=true"),"status JSON lost query state");
     android.os.Handler h=(android.os.Handler)get(s,"handler");require(h.delays.size()>=3,"ticker did not reschedule");for(long delay:h.delays)require(delay==15000L||delay==4000L,"unexpected cadence "+delay);
     for(int id:s.notifications.ids)require(id==1001,"heartbeat changed notification ID");
     c.release.countDown();((ExecutorService)get(s,"netPool")).submit(()->{}).get(2,TimeUnit.SECONDS);require(!((java.util.concurrent.atomic.AtomicBoolean)get(s,"pollInFlight")).get(),"singleflight stuck");
    }finally{if(c.release!=null)c.release.countDown();s.onDestroy();}
   });
   System.out.println("Java WatchService: "+passed+" passed, "+failed+" failed");if(failed>0)System.exit(1);
 }
}`);

function command(binary, args) {
 const result = spawnSync(binary, args, { encoding: 'utf8', cwd: root, timeout: 30000 });
 if (result.stdout) process.stdout.write(result.stdout);
 if (result.stderr) process.stderr.write(result.stderr);
 if (result.error) throw result.error;
 return result.status;
}
console.log('Temporary Java runtime harness: ' + tmp);
const compiled = command('javac', ['-encoding', 'UTF-8', '-d', path.join(tmp, 'classes'), ...sources]);
process.exitCode = compiled === 0 ? command('java', ['-cp', path.join(tmp, 'classes'), 'com.chengdu.bus.WatchRegression']) : 1;
console.log('Coverage: complete production WatchService + BusText; Android/Speech/network mocks; no device TTS or ROM scheduling.');
