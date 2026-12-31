package local.fieldcad.editor;
import android.content.*;
import android.content.pm.*;
import android.net.*;
import android.os.Build;
import android.provider.Settings;
import java.io.*;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;

final class UpdateFlow {
 static final int SETTINGS=762;
 private enum Stage{IDLE,CHECKING,CONFIRM,DOWNLOADING,PERMISSION,SETTINGS,COMPLETE}
 private final Main host;
 private volatile int activeRequest;
 private Stage stage=Stage.IDLE;
 private ReleaseNotice pending;
 private boolean allowMetered;
 UpdateFlow(Main host){this.host=host;}
 private boolean live(int request){return request!=0&&request==activeRequest&&host.isEditorAvailable();}
 void close(){
  activeRequest=0;
  stage=Stage.IDLE;
  pending=null;
 }
 void cancel(int request){
  if(request==activeRequest)close();
 }
 private void complete(int request,String phase,Object... details){
  stage=Stage.COMPLETE;
  pending=null;
  host.updateState(request,phase,details);
 }
 void check(int request){
  if(request<=0||request<=activeRequest||!host.isEditorAvailable())return;
  pending=null;
  activeRequest=request;
  stage=Stage.CHECKING;
  new Thread(()->{
   try{
    int current=host.appBuild();
    if(current==Integer.MAX_VALUE)throw new IOException();
    ReleaseNotice r=ReleaseNotice.check(current);
    host.runOnUiThread(()->{
     if(!live(request))return;
     if(r==null){complete(request,"current");return;}
     confirm(request,r);
    });
   }catch(Exception error){
    host.runOnUiThread(()->{
     if(live(request))complete(request,"error","GitHub에서 버전 정보를 받지 못했어요. 인터넷 연결을 확인하세요.");
    });
   }
  },"AXIS-check").start();
 }
 private boolean metered(){
  ConnectivityManager cm=host.getSystemService(ConnectivityManager.class);
  return cm==null||cm.isActiveNetworkMetered();
 }
 private void confirm(int request,ReleaseNotice release){
  pending=release;
  allowMetered=metered();
  stage=Stage.CONFIRM;
  host.updateState(request,"confirm",release.version,release.bytes,release.notes,allowMetered);
 }
 void download(int request){
  if(!live(request)||stage!=Stage.CONFIRM)return;
  ReleaseNotice release=pending;
  if(!allowMetered&&metered()){confirm(request,release);return;}
  final boolean meteredAccepted=allowMetered;
  stage=Stage.DOWNLOADING;
  host.updateState(request,"download",0);
  new Thread(()->{
   File part=null;
   try{
    part=File.createTempFile("axis-",".apk",host.getCacheDir());
    HttpsURLConnection c=ReleaseNotice.open(release.apk());
    try(InputStream in=c.getInputStream();OutputStream out=new FileOutputStream(part)){
     release.copy(in,out,percent->{
      if(activeRequest!=request||(!meteredAccepted&&metered()))throw new IOException();
      host.runOnUiThread(()->{
       if(live(request))host.updateState(request,"download",percent);
      });
     });
    }finally{c.disconnect();}
    verifyPackage(part,release);
    final File ready=part;
    host.runOnUiThread(()->{
     if(!live(request)){ready.delete();return;}
     if(!ready.renameTo(UpdateFile.file(host))){
      ready.delete();
      complete(request,"error","기기의 저장 공간을 확인하세요.");
      return;
     }
     install(request,release);
    });
   }catch(Exception failure){
    if(part!=null)part.delete();
    host.runOnUiThread(()->{
     if(live(request))complete(request,"error","다운로드 또는 파일 검증에 실패했어요. 인터넷 연결을 확인하고 다시 시도하세요.");
    });
   }
  },"AXIS-APK").start();
 }
 private static Signature[] signatures(PackageInfo p){
  if(Build.VERSION.SDK_INT>=28)return p.signingInfo.getApkContentsSigners();
  return p.signatures;
 }
 private void verifyPackage(File file,ReleaseNotice r)throws Exception{
  PackageManager pm=host.getPackageManager();
  int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
  PackageInfo installed=pm.getPackageInfo(host.getPackageName(),flags);
  PackageInfo apk=pm.getPackageArchiveInfo(file.getAbsolutePath(),flags);
  if(apk==null||!host.getPackageName().equals(apk.packageName)||!r.version.equals(apk.versionName)||
    (Build.VERSION.SDK_INT>=28?apk.getLongVersionCode():apk.versionCode)!=r.code||
    r.code<=host.appBuild()||signatures(installed).length==0||
    !Arrays.equals(signatures(installed),signatures(apk)))throw new IOException();
 }
 void afterSettings(){
  int request=activeRequest;
  if(!live(request)||stage!=Stage.SETTINGS)return;
  if(host.getPackageManager().canRequestPackageInstalls())install(request,pending);
  else showPermission(request);
 }
 private void showPermission(int request){
  stage=Stage.PERMISSION;
  host.updateState(request,"permission");
 }
 void openSettings(int request){
  if(!live(request)||stage!=Stage.PERMISSION)return;
  if(host.getPackageManager().canRequestPackageInstalls()){
   install(request,pending);
   return;
  }
  stage=Stage.SETTINGS;
  host.updateState(request,"settings");
  try{
   host.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
     Uri.parse("package:"+host.getPackageName())),SETTINGS);
  }catch(RuntimeException e){
   complete(request,"error","Android에서 이 앱의 설치 권한 설정을 열 수 없어요.");
  }
 }
 private void install(int request,ReleaseNotice release){
  if(!host.getPackageManager().canRequestPackageInstalls()){
   showPermission(request);
   return;
  }
  try{
   if(UpdateFile.file(host).length()!=release.bytes){
    complete(request,"error","설치 파일이 만료되었어요.");
    return;
   }
   host.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(UpdateFile.URI,UpdateFile.TYPE)
     .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
   complete(request,"installer");
  }catch(RuntimeException e){
   complete(request,"error","Android 설치 화면을 열 수 없어요. 기기의 설치 정책을 확인하세요.");
  }
 }
}
