import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Compile and execute the complete production helper, not a JavaScript port.
// Minimal Android stubs expose only the supported, read-only public API surface.
const root = fileURLToPath(new URL('..', import.meta.url));
const helper = path.join(root, 'app/src/com/chengdu/bus/BackgroundSupport.java');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'background-support-'));
const sources = [];
function java(name, source) {
  const file = path.join(tmp, 'src', name + '.java');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
  sources.push(file);
}
function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 60000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} failed\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}
try {
  java('android/os/Build', `package android.os;
public class Build { public static String MANUFACTURER="HUAWEI", BRAND="HONOR";
 public static class VERSION {public static int SDK_INT=34;} }`);
  java('android/content/Context', `package android.content;
public class Context {
 public static final String POWER_SERVICE="power", ACTIVITY_SERVICE="activity",
  NOTIFICATION_SERVICE="notification", AUDIO_SERVICE="audio";
 public final java.util.Map<String,Object> services=new java.util.HashMap<>();
 public boolean broken;
 public Object getSystemService(String key){if(broken)throw new SecurityException("denied");return services.get(key);}
 public String getPackageName(){return "com.chengdu.bus";}
}`);
  java('android/os/PowerManager', `package android.os;
public class PowerManager {public boolean exempt; public String queriedPackage;
 public boolean isIgnoringBatteryOptimizations(String name){
  if(Build.VERSION.SDK_INT<23)throw new AssertionError("power API before 23");
  queriedPackage=name;return exempt;
 }}`);
  java('android/app/ActivityManager', `package android.app;
public class ActivityManager {public boolean restricted;
 public boolean isBackgroundRestricted(){
  if(android.os.Build.VERSION.SDK_INT<28)throw new AssertionError("background API before 28");
  return restricted;
 }}`);
  java('android/app/NotificationManager', `package android.app;
public class NotificationManager {public boolean enabled;
 public boolean areNotificationsEnabled(){
  if(android.os.Build.VERSION.SDK_INT<24)throw new AssertionError("notification API before 24");
  return enabled;
 }}`);
  java('android/media/AudioManager', `package android.media;
public class AudioManager {public static final int STREAM_NOTIFICATION=5;
 public int volume=3,max=7;
 public int getStreamVolume(int stream){if(stream!=5)throw new AssertionError("wrong stream");return volume;}
 public int getStreamMaxVolume(int stream){if(stream!=5)throw new AssertionError("wrong stream");return max;}
}`);
  java('android/net/Uri', `package android.net;
public class Uri {private final String value;private Uri(String v){value=v;}
 public static Uri fromParts(String s,String p,String f){return new Uri(s+":"+p);}
 public String toString(){return value;}}`);
  java('android/content/Intent', `package android.content;
public class Intent {private final String action;private final android.net.Uri data;
 public Intent(String a,android.net.Uri d){action=a;data=d;}
 public String getAction(){return action;} public android.net.Uri getData(){return data;}}`);
  java('android/provider/Settings', `package android.provider;
public class Settings {public static final String ACTION_APPLICATION_DETAILS_SETTINGS="android.settings.APPLICATION_DETAILS_SETTINGS";}`);
  java('org/json/JSONException', `package org.json;
public class JSONException extends Exception {public JSONException(String m){super(m);}}`);
  java('org/json/JSONObject', `package org.json;
public class JSONObject {private final java.util.Map<String,Object> values=new java.util.HashMap<>();
 public JSONObject put(String k,Object v)throws JSONException{values.put(k,v);return this;}
 public Object get(String k){if(!values.containsKey(k))throw new AssertionError("missing "+k);return values.get(k);}
 public String getString(String k){return (String)get(k);} public int getInt(String k){return (Integer)get(k);}
 public boolean getBoolean(String k){return (Boolean)get(k);}
}`);
  java('com/chengdu/bus/Notify', `package com.chengdu.bus;
public class Notify {static boolean allowed;static int calls;
 static boolean canPost(android.content.Context c){calls++;return allowed;}}`);
  java('com/chengdu/bus/BackgroundSupportTest', `package com.chengdu.bus;
import android.content.*;import android.os.*;import android.app.*;import android.media.*;
import org.json.*;import java.util.*;
public class BackgroundSupportTest {
 static int checks;
 static void eq(Object actual,Object expected,String label){checks++;if(!Objects.equals(actual,expected))
  throw new AssertionError(label+": expected "+expected+", got "+actual);}
 static void yes(boolean value,String label){eq(value,true,label);}
 static void family(String m,String b,String expected){eq(BackgroundSupport.family(m,b),expected,m+"/"+b);}
 public static void main(String[] args){
  family("HUAWEI","HONOR","honor");family("HONOR","Huawei","honor");
  family("Huawei","huawei","huawei");family("Xiaomi","Redmi","redmi");
  family("Xiaomi","POCO","poco");family(" Xiaomi "," xIaOmI ","xiaomi");
  family("OPPO","OnePlus","oneplus");family("OPPO","realme","realme");
  family("OPPO","oppo","oppo");family("vivo","iQOO","iqoo");
  family("vivo","vivo","vivo");family("Samsung","SAMSUNG","samsung");
  family(null,null,"other");family("unknown","","other");family("notxiaomi","fakehonor","other");
  Locale old=Locale.getDefault();Locale.setDefault(new Locale("tr","TR"));
  try{family("XIAOMI","REDMI","redmi");}finally{Locale.setDefault(old);}
  for(String f:new String[]{"xiaomi","redmi","poco","honor","huawei","oppo","oneplus","realme","vivo","iqoo","samsung","other"}){
   String guide=BackgroundSupport.guideFor(f);
   yes(guide.contains("→"),f+" concrete menu path");yes(guide.contains("本应用"),f+" per-app only");
   yes(guide.contains("因系统版本而异"),f+" version caveat");
   yes(guide.contains("Doze") && guide.contains("厂商规则状态未知"),f+" independent policy");
  }
  yes(BackgroundSupport.guideFor("honor").contains("MagicOS"),"HONOR guide");
  yes(BackgroundSupport.guideFor("huawei").contains("HarmonyOS"),"Huawei guide");
  yes(BackgroundSupport.guideFor(null).contains("常见路径"),"null guide fallback");
  yes(BackgroundSupport.guideFor("future").contains("常见路径"),"unknown guide fallback");

  Context c=new Context();PowerManager power=new PowerManager();ActivityManager activity=new ActivityManager();
  NotificationManager notifications=new NotificationManager();AudioManager audio=new AudioManager();
  c.services.put(Context.POWER_SERVICE,power);c.services.put(Context.ACTIVITY_SERVICE,activity);
  c.services.put(Context.NOTIFICATION_SERVICE,notifications);c.services.put(Context.AUDIO_SERVICE,audio);
  power.exempt=true;activity.restricted=true;notifications.enabled=true;Notify.allowed=false;
  JSONObject s=BackgroundSupport.status(c);
  eq(s.getString("manufacturer"),"HUAWEI","raw manufacturer");eq(s.getString("brand"),"HONOR","raw brand");
  eq(s.getInt("sdk"),34,"sdk");eq(s.getString("deviceFamily"),"honor","runtime family");
  yes(s.getBoolean("batteryExempt"),"standard Doze exemption");
  eq(power.queriedPackage,"com.chengdu.bus","standard query uses app package");
  eq(s.getString("oemPolicy"),"unknown","Doze exemption never grants OEM policy");
  yes(s.getBoolean("backgroundRestricted"),"independent activity restriction");
  yes(s.getBoolean("notificationsEnabled"),"notification manager enabled");
  eq(s.getBoolean("notificationPermission"),false,"Notify permission separate from manager");
  eq(Notify.calls,1,"delegates to Notify.canPost");
  eq(s.getInt("stream"),5,"notification stream");eq(s.getInt("volume"),3,"notification volume");
  eq(s.getInt("maxVolume"),7,"notification max volume");
  for(String k:new String[]{"batteryExemptKnown","backgroundRestrictedKnown","notificationsEnabledKnown"})yes(s.getBoolean(k),k);
  power.exempt=false;activity.restricted=false;notifications.enabled=false;Notify.allowed=true;audio.volume=0;
  s=BackgroundSupport.status(c);
  eq(s.getBoolean("batteryExempt"),false,"standard exemption off");
  eq(s.getString("oemPolicy"),"unknown","OEM still unknown when standard exemption off");
  eq(s.getBoolean("backgroundRestricted"),false,"background unrestricted");
  eq(s.getBoolean("notificationsEnabled"),false,"manager blocked");
  yes(s.getBoolean("notificationPermission"),"Notify independent granted");eq(s.getInt("volume"),0,"muted notification");

  for(int sdk:new int[]{22,23,24,27,28,33,34}){
   Build.VERSION.SDK_INT=sdk;s=BackgroundSupport.status(c);
   eq(s.getBoolean("batteryExemptKnown"),sdk>=23,"power API gate "+sdk);
   eq(s.getBoolean("notificationsEnabledKnown"),sdk>=24,"notification API gate "+sdk);
   eq(s.getBoolean("backgroundRestrictedKnown"),sdk>=28,"background API gate "+sdk);
  }
  Build.VERSION.SDK_INT=34;
  for(Context absent:new Context[]{null,new Context()}){
   s=BackgroundSupport.status(absent);
   eq(s.getBoolean("batteryExempt"),false,"absent service no claimed exemption");
   eq(s.getBoolean("batteryExemptKnown"),false,"absent power unknown");
   eq(s.getBoolean("backgroundRestrictedKnown"),false,"absent activity unknown");
   eq(s.getBoolean("notificationsEnabledKnown"),false,"absent notifications unknown");
   eq(s.getString("oemPolicy"),"unknown","absent context keeps OEM unknown");
   eq(s.getInt("volume"),-1,"absent volume unknown");
  }
  c.broken=true;s=BackgroundSupport.status(c);
  eq(s.getBoolean("batteryExemptKnown"),false,"denied power unknown");
  eq(s.getBoolean("backgroundRestrictedKnown"),false,"denied activity unknown");
  eq(s.getBoolean("notificationsEnabledKnown"),false,"denied notifications unknown");
  eq(s.getInt("volume"),-1,"denied audio unknown");
  eq(s.getString("oemPolicy"),"unknown","denied service never grants OEM policy");
  Build.MANUFACTURER=null;Build.BRAND=null;s=BackgroundSupport.status(null);
  eq(s.getString("manufacturer"),"","null manufacturer");eq(s.getString("brand"),"","null brand");
  eq(s.getString("deviceFamily"),"other","null build family");
  Intent intent=BackgroundSupport.appSettings(c);
  eq(intent.getAction(),"android.settings.APPLICATION_DETAILS_SETTINGS","standard settings action");
  eq(intent.getData().toString(),"package:com.chengdu.bus","package URI");
  System.out.println("PASS BackgroundSupport: "+checks+" runtime assertions");
 }
}`);
  sources.push(helper);
  const classes = path.join(tmp, 'classes');
  fs.mkdirSync(classes);
  run('javac', ['-encoding', 'UTF-8', '-source', '8', '-target', '8', '-d', classes, ...sources]);
  process.stdout.write(run('java', ['-cp', classes, 'com.chengdu.bus.BackgroundSupportTest']));

  // If available, also type-check against the project's real SDK. The Notify
  // collaborator remains a tiny stub; the actual helper and Android APIs compile.
  const sdk = path.join(root, 'sdk/android.jar');
  if (fs.existsSync(sdk)) {
    const sdkClasses = path.join(tmp, 'sdk-classes');
    fs.mkdirSync(sdkClasses);
    run('javac', ['-encoding', 'UTF-8', '-source', '8', '-target', '8', '-bootclasspath', sdk,
      '-d', sdkClasses, path.join(tmp, 'src/com/chengdu/bus/Notify.java'), helper]);
    console.log('PASS BackgroundSupport: project Android SDK compilation');
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
