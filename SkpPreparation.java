package local.fieldcad.editor;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.AssetFileDescriptor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.FileChannel;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.CRC32;
import java.util.zip.Inflater;
import java.util.zip.InflaterInputStream;

public final class SkpPreparation extends Service {
 private static final int MIB=1024*1024, NOTIFICATION=1801;
 private static final String CHANNEL="axis-skp-preparation", CANCEL="axis.skp.cancel";
 private static volatile Job current;
 private final Handler handler=new Handler(Looper.getMainLooper());
 private Job running;
 private long lastNotification;
 private final Runnable refresh=this::refresh;

 static synchronized Job begin(Context context,Uri uri,long size) {
  if(uri==null||!"content".equals(uri.getScheme())||size<64||size>8L*1024*MIB)return null;
  if(current!=null)current.close();
  Job job=new Job(context.getApplicationContext(),uri,size);
  current=job;
  return job;
 }
 static void ensure(Context context,Job job) {
  if(job==null||job.closed||job.serviceStarted)return;
  job.serviceStarted=true;
  try {
   context.startForegroundService(new Intent(context,SkpPreparation.class).putExtra("id",job.id));
  }catch(RuntimeException e){job.serviceStarted=false;}
 }
 static void stop(Job job) {
  if(job!=null)job.close();
 }

 @Override public IBinder onBind(Intent intent){return null;}
 @Override public int onStartCommand(Intent intent,int flags,int startId) {
  Job job=current;
  if(intent!=null&&CANCEL.equals(intent.getAction())){
   if(running!=null&&running.id.equals(intent.getStringExtra("id"))){
    running.close();stopSelf();
   }
   return START_NOT_STICKY;
  }
  if(job==null||intent==null||!job.id.equals(intent.getStringExtra("id"))){
   if(running==null)stopSelf(startId);
   return START_NOT_STICKY;
  }
  running=job;
  NotificationManager manager=getSystemService(NotificationManager.class);
  manager.createNotificationChannel(new NotificationChannel(CHANNEL,"SKP 백그라운드 준비",NotificationManager.IMPORTANCE_LOW));
  try {
   startForeground(NOTIFICATION,notification(job),ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
   handler.removeCallbacks(refresh);handler.post(refresh);
  }catch(RuntimeException error){job.serviceStarted=false;stopSelf();}
  return START_NOT_STICKY;
 }
 private Notification notification(Job job) {
  Intent open=new Intent(this,Main.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
  PendingIntent display=PendingIntent.getActivity(this,NOTIFICATION,open,PendingIntent.FLAG_IMMUTABLE);
  Intent stop=new Intent(this,SkpPreparation.class).setAction(CANCEL).putExtra("id",job.id)
   .setData(Uri.parse("axis-skp:"+job.id));
  PendingIntent cancel=PendingIntent.getService(this,NOTIFICATION,stop,PendingIntent.FLAG_IMMUTABLE);
  int percent=job.progress();
  return new Notification.Builder(this,CHANNEL).setContentTitle("AXIS CAD · SKP 준비")
   .setContentText(job.label()).setSmallIcon(android.R.drawable.stat_sys_download)
   .setOnlyAlertOnce(true).setOngoing(true).setVisibility(Notification.VISIBILITY_PRIVATE)
   .setContentIntent(display).addAction(new Notification.Action.Builder(
     android.R.drawable.ic_menu_close_clear_cancel,"취소",cancel).build())
   .setProgress(100,Math.max(0,percent),percent<0).build();
 }
 private void refresh() {
  Job job=running;
  if(job==null||job!=current||job.closed||
    (SystemClock.elapsedRealtime()-job.touched>600000||
      !job.geometry&&job.pending()==0&&SystemClock.elapsedRealtime()-job.touched>12000)){
   if(job!=null)job.serviceStarted=false;
   stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();return;
  }
  long now=SystemClock.elapsedRealtime();
  if(now-lastNotification>=750){
   getSystemService(NotificationManager.class).notify(NOTIFICATION,notification(job));
   lastNotification=now;
  }
  handler.postDelayed(refresh,750);
 }
 @Override public void onTimeout(int startId,int type) {
  if(running!=null)running.close();
  stopForeground(STOP_FOREGROUND_REMOVE);stopSelf(startId);
 }
 @Override public void onDestroy() {
  handler.removeCallbacks(refresh);
  if(running!=null)running.serviceStarted=false;
  super.onDestroy();
 }

 static final class Job {
  final String id=java.util.UUID.randomUUID().toString();
  final Context context;
  final Uri uri;
  final long size;
  final ExecutorService reader=Executors.newSingleThreadExecutor();
  final Map<String,Result> entries=new LinkedHashMap<>();
  volatile boolean closed,serviceStarted,geometry=true;
  volatile long touched=SystemClock.elapsedRealtime();
  volatile int percent=-1;
  volatile String phase="파일 확인 중";
  private long held;
  private int textureTotal,textureFinished;
  Job(Context context,Uri uri,long size){this.context=context;this.uri=uri;this.size=size;}
  synchronized String label(){
   if(geometry)return phase;
   return pending()>0?"재질 준비 "+textureFinished+" / "+textureTotal+"개":"SKP 준비 완료";
  }
  synchronized int progress(){
   return geometry?percent:textureTotal==0?100:(int)(100L*textureFinished/textureTotal);
  }
  void update(int step,String label,boolean geometry) {
   if(closed)return;
   this.percent=geometry?Math.max(-1,Math.min(100,step)):-1;
   this.phase=label;
   this.geometry=geometry;
   touched=SystemClock.elapsedRealtime();
  }
  synchronized int pending(){
   int n=0;for(Result result:entries.values())if(result.state==0)n++;
   return n;
  }
  synchronized boolean enqueue(String key,long local,int method,int packed,int bytes,long crc,long end,int edge){
   if(closed||!key.equals(local+"/"+edge)||local<0||local>size-30||end>size||end<local+30
     ||(method!=0&&method!=8)||packed<=0||packed>16*MIB||bytes<=0||bytes>16*MIB
     ||bytes>1100L*packed||(method==0&&bytes!=packed)||edge<128||edge>1536)return false;
   if(entries.containsKey(key))return true;
   if(pending()>=6)return false;
   while(entries.size()>=12||held>12*MIB){
    String remove=null;
    for(Map.Entry<String,Result> item:entries.entrySet())if(item.getValue().state!=0){remove=item.getKey();break;}
    if(remove==null)return false;
    drop(remove);
   }
   Result result=new Result();
   entries.put(key,result);textureTotal++;touched=SystemClock.elapsedRealtime();
   reader.execute(()->{
    byte[] output=null;
    try{if(!closed)output=convert(local,method,packed,bytes,crc,end,edge);}
    catch(IOException|RuntimeException|OutOfMemoryError ignored){}
    synchronized(this){
     if(entries.get(key)!=result)return;
     textureFinished++;
     if(output!=null&&held+output.length<=18*MIB){result.bytes=output;held+=output.length;result.state=1;}
     else result.state=-1;
     touched=SystemClock.elapsedRealtime();
    }
   });
   return true;
  }
  synchronized int status(String key){
   Result result=entries.get(key);
   if(closed||result==null||result.state<0)return -1;
   return result.state==0?0:result.bytes.length;
  }
  synchronized String part(String key,int offset){
   Result r=entries.get(key);
   if(closed||r==null||r.state!=1||offset<0||offset>=r.bytes.length)return "";
   return Base64.encodeToString(r.bytes,offset,Math.min(192*1024,r.bytes.length-offset),Base64.NO_WRAP);
  }
  synchronized void drop(String key){
   Result result=entries.remove(key);
   if(result!=null){
    if(result.bytes!=null)held-=result.bytes.length;
    if(result.state==0)textureFinished++;
   }
  }
  synchronized void close(){
   if(closed)return;
   closed=true;reader.shutdownNow();entries.clear();held=0;
  }
  private byte[] convert(long local,int method,int packed,int bytes,long expected,long end,int edge)throws IOException {
   byte[] zip=new byte[packed];
   try(AssetFileDescriptor afd=context.getContentResolver().openAssetFileDescriptor(uri,"r")){
    if(afd==null||(afd.getDeclaredLength()!=AssetFileDescriptor.UNKNOWN_LENGTH&&afd.getDeclaredLength()!=size))throw new IOException();
    try(FileInputStream input=afd.createInputStream()){
     FileChannel channel=input.getChannel();
     long base=afd.getStartOffset();
     ByteBuffer header=ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN);
     read(channel,base+local,header);
     if(header.getInt(0)!=0x04034b50||header.getShort(8)!=method||(header.getShort(6)&1)!=0)throw new IOException();
     long offset=local+30L+Short.toUnsignedInt(header.getShort(26))+Short.toUnsignedInt(header.getShort(28));
     if(offset+packed>end)throw new IOException();
     read(channel,base+offset,ByteBuffer.wrap(zip));
    }
   }
   byte[] source=method==0?zip:new byte[bytes];
   if(method==8){
    Inflater inflater=new Inflater(true);
    try(InputStreamExact in=new InputStreamExact(zip,inflater)){
     in.readExactly(source);
    }finally{inflater.end();}
   }
   CRC32 crc=new CRC32();crc.update(source);
   if(crc.getValue()!=expected||closed||Thread.currentThread().isInterrupted())throw new IOException();
   return sample(source,edge);
  }
  private static void read(FileChannel channel,long offset,ByteBuffer target)throws IOException {
   while(target.hasRemaining()){
    int n=channel.read(target,offset);
    if(n<=0||Thread.currentThread().isInterrupted())throw new IOException();
    offset+=n;
   }
  }
  private byte[] sample(byte[] bytes,int edge)throws IOException {
   android.app.ActivityManager.MemoryInfo memory=new android.app.ActivityManager.MemoryInfo();
   context.getSystemService(android.app.ActivityManager.class).getMemoryInfo(memory);
   if(memory.lowMemory||memory.availMem-memory.threshold<192L*MIB)throw new IOException();
   BitmapFactory.Options options=new BitmapFactory.Options();
   options.inJustDecodeBounds=true;
   BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
   boolean jpeg="image/jpeg".equals(options.outMimeType);
   int w=options.outWidth,h=options.outHeight;
   if(!jpeg&&!"image/png".equals(options.outMimeType))throw new IOException();
   if(w<=0||h<=0||w>32768||h>32768||(long)w*h>(jpeg?160L:96L)*MIB||closed)throw new IOException();
   int sample=1;
   while(Math.max(w,h)/(sample*2)>=edge)sample*=2;
   options.inSampleSize=sample;options.inJustDecodeBounds=false;
   options.inPreferredConfig=Bitmap.Config.ARGB_8888;
   Bitmap decoded=BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
   if(decoded==null)throw new IOException();
   Bitmap scaled=decoded;
   try{
    if(closed)throw new IOException();
    double scale=Math.min(1d,edge/(double)Math.max(decoded.getWidth(),decoded.getHeight()));
    if(scale<1)scaled=Bitmap.createScaledBitmap(decoded,Math.max(1,(int)Math.round(decoded.getWidth()*scale)),
     Math.max(1,(int)Math.round(decoded.getHeight()*scale)),true);
    ByteArrayOutputStream out=new ByteArrayOutputStream();
    if(!scaled.compress(Bitmap.CompressFormat.WEBP_LOSSLESS,65,out)||out.size()>8*MIB)throw new IOException();
    return out.toByteArray();
   }finally{if(scaled!=decoded)scaled.recycle();decoded.recycle();}
  }
  private static final class Result {int state;byte[] bytes;}
  private static final class InputStreamExact extends InflaterInputStream {
   InputStreamExact(byte[] bytes,Inflater inflater){super(new ByteArrayInputStream(bytes),inflater);}
   void readExactly(byte[] dest)throws IOException {
    int offset=0;
    while(offset<dest.length){
     if(Thread.currentThread().isInterrupted())throw new IOException();
     int count=read(dest,offset,dest.length-offset);
     if(count<=0)throw new IOException();
     offset+=count;
    }
    if(read()!=-1)throw new IOException();
   }
  }
 }
}
