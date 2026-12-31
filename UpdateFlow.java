package local.fieldcad.editor;
import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.net.*;
import android.os.Build;
import android.provider.Settings;
import java.io.*;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;

final class UpdateFlow {
 static final int SETTINGS=762;
 private final Main host;
 private volatile int generation;
 private AlertDialog dialog;
 private ReleaseNotice pending;
 UpdateFlow(Main host){this.host=host;}
 private boolean live(int g){return g==generation&&!host.isFinishing()&&!host.isDestroyed();}
 void close(){generation++;if(dialog!=null)dialog.dismiss();dialog=null;pending=null;}
 private void show(AlertDialog next){
  if(dialog!=null)dialog.dismiss();
  dialog=next;
  next.setOnCancelListener(d->generation++);
  next.show();
 }
 private AlertDialog.Builder box(String title){return new AlertDialog.Builder(host).setTitle(title);}
 private void retry(String message){
  show(box("업데이트를 완료하지 못했어요").setMessage(message)
   .setNegativeButton("닫기",null).setPositiveButton("다시 시도",(d,w)->check()).create());
 }
 void check(){
  if(host.isFinishing()||host.isDestroyed()||(dialog!=null&&dialog.isShowing()))return;
  int g=++generation;
  show(box("최신 버전 확인 중").setMessage("GitHub Releases에 연결하고 있어요.")
    .setNegativeButton("취소",(d,w)->generation++).create());
  new Thread(()->{
   try{
    int current=host.appBuild();
    if(current==Integer.MAX_VALUE)throw new IOException();
    ReleaseNotice r=ReleaseNotice.check(current);
    host.runOnUiThread(()->{
     if(!live(g))return;
     if(r==null){dialog.dismiss();host.notice("최신 버전을 사용 중이에요.");return;}
     confirm(r);
    });
   }catch(Exception error){
    host.runOnUiThread(()->{if(live(g))retry("GitHub에서 버전 정보를 받지 못했어요. 인터넷 연결과 공개 릴리스를 확인하세요.");});
   }
  },"AXIS-check").start();
 }
 private boolean metered(){
  ConnectivityManager cm=host.getSystemService(ConnectivityManager.class);
  return cm==null||cm.isActiveNetworkMetered();
 }
 private void confirm(ReleaseNotice r){
  boolean mobile=metered();
  String size=String.format(Locale.KOREA,"%.1f MB",r.bytes/1000000d);
  String text="GitHub Releases · "+size+"\n\n"+r.notes.replace("\t","  ")+
   (mobile?"\n\n모바일 데이터 등 사용량에 따라 요금이 발생할 수 있어요.":"")+
   "\n\n도면을 저장한 후 진행하세요. 설치 전 Android에서 한 번 더 확인합니다.";
  show(box("AXIS CAD "+r.version).setMessage(text).setNegativeButton("나중에",null)
   .setPositiveButton("다운로드",(d,w)->download(r,mobile)).create());
 }
 private void download(ReleaseNotice r,boolean allowMetered){
  if(!allowMetered&&metered()){confirm(r);return;}
  int g=++generation;
  android.widget.ProgressBar bar=new android.widget.ProgressBar(host,null,android.R.attr.progressBarStyleHorizontal);
  bar.setMax(100);
  show(box("업데이트 다운로드 · 0%").setView(bar)
   .setNegativeButton("취소",(d,w)->generation++).create());
  new Thread(()->{
   File part=null;
   try{
    part=File.createTempFile("axis-",".apk",host.getCacheDir());
    HttpsURLConnection c=ReleaseNotice.open(r.apk());
    try(InputStream in=c.getInputStream();OutputStream out=new FileOutputStream(part)){
     r.copy(in,out,percent->{
      if(g!=generation||(!allowMetered&&metered()))throw new IOException();
      host.runOnUiThread(()->{
       if(!live(g))return;
       bar.setProgress(percent);
       dialog.setTitle(percent==100?"서명 확인 중":"업데이트 다운로드 · "+percent+"%");
      });
     });
    }finally{c.disconnect();}
    verifyPackage(part,r);
    final File ready=part;
    host.runOnUiThread(()->{
     if(!live(g)){ready.delete();return;}
     if(!ready.renameTo(UpdateFile.file(host))){ready.delete();retry("기기의 저장 공간을 확인하세요.");return;}
     dialog.dismiss();
     install(r);
    });
   }catch(Exception failure){
    if(part!=null)part.delete();
    host.runOnUiThread(()->{if(live(g))retry("연결이 바뀌었거나 파일을 다운로드하고 검증하는 데 실패했어요. 설치를 중단했습니다.");});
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
  ReleaseNotice r=pending;
  pending=null;
  if(r==null)return;
  if(host.getPackageManager().canRequestPackageInstalls())install(r);
  else host.notice("설치 권한이 없어 업데이트를 중단했어요.");
 }
 private void install(ReleaseNotice r){
  if(!host.getPackageManager().canRequestPackageInstalls()){
   show(box("설치 권한 확인").setMessage("AXIS CAD에서 받은 APK를 설치하려면 Android 설정에서 이 출처를 허용해야 합니다.")
    .setNegativeButton("취소",null).setPositiveButton("설정 열기",(d,w)->{
     try{
      pending=r;
      host.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:"+host.getPackageName())),SETTINGS);
     }catch(RuntimeException e){pending=null;retry("설정에서 이 앱의 설치 권한을 확인하세요.");}
    }).create());
   return;
  }
  try{
   if(UpdateFile.file(host).length()!=r.bytes){retry("설치 파일이 만료되었어요.");return;}
   host.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(UpdateFile.URI,UpdateFile.TYPE)
     .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
  }catch(RuntimeException e){retry("Android 설치 화면을 열 수 없어요. 기기의 설치 정책을 확인하세요.");}
 }
}
