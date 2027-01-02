package local.fieldcad.editor;
import android.content.*;
import android.content.pm.*;
import android.net.*;
import android.os.Build;
import android.provider.Settings;
import java.io.*;
import javax.net.ssl.HttpsURLConnection;

final class UpdateFlow {
 static final int SETTINGS=762;
 private enum Stage{IDLE,CHECKING,CONFIRM,DOWNLOADING,PERMISSION,SETTINGS,VERIFYING,COMPLETE}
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
 private static final String PIN="05bccd9b4700b1f0081b8fd226af8dac5eaf7ff01516b9a602bc8ab5e94dde79";
 static boolean trusted(PackageInfo info){
  try{
   Signature[] signers=info.signingInfo.getApkContentsSigners();
   if(signers.length!=1)return false;
   byte[] digest=java.security.MessageDigest.getInstance("SHA-256").digest(signers[0].toByteArray());
   StringBuilder value=new StringBuilder();
   for(byte b:digest)value.append(Integer.toHexString(256+(b&255)).substring(1));
   return PIN.contentEquals(value);
  }catch(Exception e){return false;}
 }
 boolean installedTrusted(){
  try{return trusted(host.getPackageManager().getPackageInfo(host.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES));}
  catch(Exception e){return false;}
 }
 private void verifyPackage(File file,ReleaseNotice r)throws Exception{
  PackageInfo apk=host.getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(),PackageManager.GET_SIGNING_CERTIFICATES);
  if(apk==null||!host.getPackageName().equals(apk.packageName)||!r.version.equals(apk.versionName)||
    apk.getLongVersionCode()!=r.code||r.code<=host.appBuild()||!installedTrusted()||!trusted(apk))throw new IOException();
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
  stage=Stage.VERIFYING;
  host.updateState(request,"verifying");
  new Thread(()->{
   File file=UpdateFile.file(host);
   try(InputStream stream=new FileInputStream(file)){
    release.copy(stream,new OutputStream(){
     public void write(int b){}
     public void write(byte[] data,int off,int length){}
    },progress->{if(request!=activeRequest)throw new IOException();});
    verifyPackage(file,release);
    host.runOnUiThread(()->{if(live(request)&&stage==Stage.VERIFYING)launchInstaller(request,release);});
   }catch(Exception ex){
    host.runOnUiThread(()->{
     if(live(request)&&stage==Stage.VERIFYING){
      file.delete();
      complete(request,"error","설치 파일의 서명 또는 무결성을 확인하지 못했습니다. 다시 다운로드하세요.");
     }
    });
   }
  },"AXIS-verify").start();
 }
 private void launchInstaller(int request,ReleaseNotice release){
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
