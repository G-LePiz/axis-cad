package local.fieldcad.editor;
import android.app.*;
import android.os.*;
import android.webkit.*;
import android.content.*;
import android.net.Uri;
import android.util.Base64;
import android.widget.Toast;
import java.io.*;
public class Main extends Activity {
 WebView web;
 private final UpdateFlow updates=new UpdateFlow(this);
 private final EditorDialogs dialogs=new EditorDialogs(this);
 private final java.util.concurrent.atomic.AtomicBoolean checkingVersion=new java.util.concurrent.atomic.AtomicBoolean();
 private volatile boolean editorGone;
 private void requestLaunchNotice(){
  if(editorGone||!checkingVersion.compareAndSet(false,true))return;
  new Thread(()->{
   try{
    ReleaseNotice update=ReleaseNotice.check(appBuild());
    if(update!=null)runOnUiThread(()->{
     if(!editorGone&&!isFinishing()&&!isDestroyed())
      web.evaluateJavascript("window.onReleaseAvailable?.("+update.code+",'"+update.version+"',"+org.json.JSONObject.quote(update.notes)+")",null);
    });
   }catch(IOException|RuntimeException ignored){
    // Opening drawings must be independent of network availability.
   }finally{checkingVersion.set(false);}
  },"AXIS-version").start();
 }
 int appBuild(){
  try{return getPackageManager().getPackageInfo(getPackageName(),0).versionCode;}
  catch(Exception e){return Integer.MAX_VALUE;}
 }
 boolean isEditorAvailable(){
  return !editorGone&&!isFinishing()&&!isDestroyed();
 }
 void updateState(int request,String phase,Object... details){
  if(!isEditorAvailable())return;
  org.json.JSONArray args=new org.json.JSONArray();
  args.put(request).put(phase);
  for(Object detail:details)args.put(detail);
  web.evaluateJavascript("window.onUpdateState?.(..."+args+")",null);
 }
 String webVersion="?";
 ValueCallback<Uri[]> callback;
 private volatile String recentChoice="";
 private volatile Uri selectedDocument;
 private final java.util.Map<String,Uri> documentPicks=new java.util.LinkedHashMap<>();
 private volatile SkpPreparation.Job skpJob;
 private volatile boolean editorForeground;
 private int skpRendererPriority;
 private boolean skpRendererWaived;
 private boolean skpRendererPinned;
 private void keepSkpRenderer(boolean keep){
  if(!isEditorAvailable()||web==null||keep==skpRendererPinned)return;
  if(keep){
   skpRendererPriority=web.getRendererRequestedPriority();
   skpRendererWaived=web.getRendererPriorityWaivedWhenNotVisible();
   web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT,false);
  }else web.setRendererPriorityPolicy(skpRendererPriority,skpRendererWaived);
  skpRendererPinned=keep;
 }
 private SkpPreparation.Job skpJob(String id){
  SkpPreparation.Job job=skpJob;
  return job!=null&&job.id.equals(id)?job:null;
 }
 private synchronized String beginSkp(String token,long size){
  if(!editorForeground||!isEditorAvailable())return "";
  if(skpJob!=null)SkpPreparation.stop(skpJob);
  SkpPreparation.Job job=SkpPreparation.begin(this,documentPicks.get(token),size);
  skpJob=job;
  if(job==null)return "";
  runOnUiThread(()->{if(skpJob==job&&!job.closed){keepSkpRenderer(true);SkpPreparation.ensure(this,job);}});
  return job.id;
 }
 private void reportSkpVisibility(){
  if(isEditorAvailable())web.evaluateJavascript("window.axisSkpVisibility?.("+editorForeground+")",null);
 }
 private synchronized String claimDocument(){
  if(selectedDocument==null)return "";
  String id=java.util.UUID.randomUUID().toString();
  documentPicks.put(id,selectedDocument);
  selectedDocument=null;
  if(documentPicks.size()>12)documentPicks.remove(documentPicks.keySet().iterator().next());
  return id;
 }
 private synchronized void rememberDocument(String id,String name,long size){
  Uri uri=documentPicks.remove(id);
  if(uri==null||name==null||!name.toLowerCase(java.util.Locale.ROOT).matches(".*[.](dwg|skp)"))return;
  SharedPreferences prefs=getSharedPreferences("documents",MODE_PRIVATE);
  try{
   org.json.JSONArray old=new org.json.JSONArray(prefs.getString("items","[]"));
   if(!DrawingProvider.AUTH.equals(uri.getAuthority()))getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
   org.json.JSONArray list=new org.json.JSONArray();
   list.put(new org.json.JSONObject().put("uri",uri.toString()).put("name",name).put("size",size).put("time",System.currentTimeMillis()));
   for(int i=0;i<old.length();i++){
    org.json.JSONObject item=old.getJSONObject(i);
    Uri previous=Uri.parse(item.getString("uri"));
    if(uri.equals(previous))continue;
    if(list.length()<12)list.put(item);
    else if(!DrawingProvider.AUTH.equals(previous.getAuthority()))try{getContentResolver().releasePersistableUriPermission(previous,Intent.FLAG_GRANT_READ_URI_PERMISSION);}catch(SecurityException ignored){}
   }
   prefs.edit().putString("items",list.toString()).apply();
  }catch(Exception ignored){}
 }
 private void reopen(String choice,ValueCallback<Uri[]> cb){
  new Thread(()->{
   Uri match=null;
   try{
    org.json.JSONArray items=new org.json.JSONArray(getSharedPreferences("documents",MODE_PRIVATE).getString("items","[]"));
    if(scanned.contains(choice)){
     Uri uri=Uri.parse(choice);
     try(android.content.res.AssetFileDescriptor fd=getContentResolver().openAssetFileDescriptor(uri,"r")){
      if(fd!=null)match=uri;
     }
    }
    for(int i=0;match==null&&i<items.length();i++){
     if(!choice.equals(items.getJSONObject(i).getString("uri")))continue;
     Uri uri=Uri.parse(choice);
     try(android.content.res.AssetFileDescriptor fd=getContentResolver().openAssetFileDescriptor(uri,"r")){
      if(fd!=null)match=uri;
     }
     break;
    }
   }catch(Exception ignored){}
   final Uri result=match;
   runOnUiThread(()->{
    if(callback!=cb||!isEditorAvailable())return;
    callback=null;
    selectedDocument=result;
    cb.onReceiveValue(result==null?null:new Uri[]{result});
    if(result==null)notice("파일을 다시 선택하세요. 위치나 접근 권한이 변경되었을 수 있어요.");
   });
  },"AXIS-recent").start();
 }
 private volatile int scanGeneration;
 private volatile java.util.Set<String> scanned=java.util.Collections.emptySet();
 private final java.util.concurrent.ExecutorService thumbnails=java.util.concurrent.Executors.newSingleThreadExecutor();
 private void thumbnail(String choice,int id){
  thumbnails.execute(()->{
   try{
    if(!scanned.contains(choice)){
     org.json.JSONArray items=new org.json.JSONArray(getSharedPreferences("documents",MODE_PRIVATE).getString("items","[]"));
     int i=0;
     while(i<items.length()&&!choice.equals(items.getJSONObject(i).getString("uri")))i++;
     if(i==items.length())return;
    }
    byte[] image;
    try(InputStream stream=getContentResolver().openInputStream(Uri.parse(choice))){
     image=embedded(new DataInputStream(new BufferedInputStream(stream)));
    }
    if(image==null)return;
    android.graphics.BitmapFactory.Options opt=new android.graphics.BitmapFactory.Options();
    opt.inJustDecodeBounds=true;
    android.graphics.BitmapFactory.decodeByteArray(image,0,image.length,opt);
    int side=Math.max(opt.outWidth,opt.outHeight);
    if(side<3||side>8192)return;
    opt.inJustDecodeBounds=false;
    opt.inSampleSize=1;
    while(side/opt.inSampleSize>320)opt.inSampleSize*=2;
    android.graphics.Bitmap bmp=android.graphics.BitmapFactory.decodeByteArray(image,0,image.length,opt);
    if(bmp==null)return;
    ByteArrayOutputStream bytes=new ByteArrayOutputStream();
    bmp.compress(android.graphics.Bitmap.CompressFormat.PNG,100,bytes);
    bmp.recycle();
    String js="window.showThumb?.("+id+",'"+Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP)+"')";
    runOnUiThread(()->{if(isEditorAvailable())web.evaluateJavascript(js,null);});
   }catch(Exception ignored){}
  });
 }
 static int little(byte[] b,int i){return (b[i]&255)|((b[i+1]&255)<<8)|((b[i+2]&255)<<16)|(b[i+3]<<24);}
 static byte[] embedded(DataInputStream in)throws IOException{
  final int limit=2048*1024;
  byte[] h=new byte[64];in.readFully(h);
  if(h[0]=='A'&&h[1]=='C'){
   int pos=little(h,13);
   if(pos<64||pos>limit||in.skipBytes(pos-64)!=pos-64)return null;
   byte[] header=new byte[21];in.readFully(header);
   int count=header[20]&255;
   for(int i=0;i<count;i++){
    byte[] entry=new byte[9];in.readFully(entry);
    int type=entry[0],size=little(entry,5),skip=little(entry,1)-pos-21-9*(i+1);
    if(type!=2&&type!=6)continue;
    if(size<40||size>limit||skip<0||skip>limit||in.skipBytes(skip)!=skip)return null;
    byte[] data=new byte[size+(type==2?14:0)];
    in.readFully(data,data.length-size,size);
    if(type==2){
     if(little(data,14)!=40)return null;
     int bits=data[28]&255,colors=little(data,46);
     if(colors==0&&bits<=8)colors=1<<bits;
     if(colors<0||colors>256)return null;
     java.nio.ByteBuffer b=java.nio.ByteBuffer.wrap(data).order(java.nio.ByteOrder.LITTLE_ENDIAN);
     b.put((byte)'B').put((byte)'M').putInt(data.length).putInt(0).putInt(54+4*colors);
    }
    return data;
   }
   return null;
  }
  // SketchUp ZIP local header follows the version preamble.
  byte[] prefix=new byte[4096];System.arraycopy(h,0,prefix,0,64);
  int n=64;
  while(n<prefix.length){int got=in.read(prefix,n,prefix.length-n);if(got<0)break;n+=got;}
  for(int i=0;i+30<n;i++){
   if(little(prefix,i)!=0x04034b50)continue;
   int len=little(prefix,i+26)&65535,start=i+30+len+(little(prefix,i+28)&65535);
   if(start>n||!new String(prefix,i+30,len,"UTF-8").equalsIgnoreCase("meta/model_thumbnail.png"))continue;
   InputStream source=new SequenceInputStream(new ByteArrayInputStream(prefix,start,n-start),in);
   java.util.zip.Inflater decoder=new java.util.zip.Inflater(true);
   try{
    if(prefix[i+8]==8)source=new java.util.zip.InflaterInputStream(source,decoder);
    else if(prefix[i+8]!=0)return null;
    DataInputStream png=new DataInputStream(source);
    ByteArrayOutputStream out=new ByteArrayOutputStream();
    DataOutputStream d=new DataOutputStream(out);
    long sig=png.readLong();if(sig!=0x89504e470d0a1a0aL)return null;
    d.writeLong(sig);
    for(int j=0;j<512;j++){
     int length=png.readInt(),kind=png.readInt();
     if(length<0||length>limit-out.size())return null;
     d.writeInt(length);d.writeInt(kind);
     byte[] chunk=new byte[length+4];png.readFully(chunk);d.write(chunk);
     if(kind==0x49454e44)return out.toByteArray();
    }
   }finally{decoder.end();}
  }
  return null;
 }
 private boolean manualOnly(){
  return getSharedPreferences("documents",MODE_PRIVATE).getBoolean("manual",false);
 }
 private synchronized void clearRecent(){
  getSharedPreferences("documents",MODE_PRIVATE).edit().remove("items").apply();
  scanned=java.util.Collections.emptySet();
  for(UriPermission p:getContentResolver().getPersistedUriPermissions()){
   if(p.isReadPermission())try{getContentResolver().releasePersistableUriPermission(p.getUri(),Intent.FLAG_GRANT_READ_URI_PERMISSION);}
   catch(SecurityException ignored){}
  }
 }
 private boolean storageAllowed(){
  return !manualOnly()&&Environment.isExternalStorageManager();
 }
 private void askStorage(){
  try{
   startActivityForResult(new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
     Uri.parse("package:"+getPackageName())),88);
  }catch(RuntimeException e){notice("설정에서 AXIS CAD의 모든 파일 접근 권한을 확인하세요.");}
 }
 private void scanStorage(String format,int request){
  scanGeneration=request;
  if(!storageAllowed()||!("dwg".equals(format)||"skp".equals(format)))return;
  new Thread(()->{
   java.util.ArrayDeque<File> folders=new java.util.ArrayDeque<>();
   java.util.Set<String> seen=new java.util.HashSet<>();
   java.util.Set<String> found=new java.util.HashSet<>();
   org.json.JSONArray batch=new org.json.JSONArray();
   folders.add(Environment.getExternalStorageDirectory());
   if(Build.VERSION.SDK_INT>=30){
    for(android.os.storage.StorageVolume volume:getSystemService(android.os.storage.StorageManager.class).getStorageVolumes()){
     File root=volume.getDirectory();
     if(root!=null)folders.add(root);
    }
   }
   while(!folders.isEmpty()&&request==scanGeneration){
    File folder=folders.pop();
    if(!seen.add(folder.getAbsolutePath()))continue;
    File[] files;
    try{files=folder.listFiles();}catch(SecurityException e){continue;}
    if(files==null)continue;
    for(File file:files){
     if(request!=scanGeneration)return;
     try{
      if(java.nio.file.Files.isSymbolicLink(file.toPath()))continue;
      if(file.isDirectory()){
       if(!file.isHidden()&&!(file.getName().equalsIgnoreCase("Android")&&folder.equals(Environment.getExternalStorageDirectory())))folders.push(file);
       continue;
      }
      if(!file.getName().toLowerCase(java.util.Locale.ROOT).endsWith("."+format)||!file.canRead()||!file.isFile())continue;
      String uri=DrawingProvider.uri(file).toString();
      found.add(uri);
      batch.put(new org.json.JSONArray().put(file.getName()).put(file.getParent()).put(file.length()).put(file.lastModified()).put(uri));
      if(batch.length()==100){sendBatch(request,batch,false);batch=new org.json.JSONArray();}
     }catch(SecurityException ignored){}
    }
   }
   if(request!=scanGeneration)return;
   scanned=found;
   sendBatch(request,batch,true);
  },"AXIS-files").start();
 }
 private void sendBatch(int request,org.json.JSONArray batch,boolean done){
  String js="libraryBatch("+request+","+batch+","+done+")";
  runOnUiThread(()->{if(request==scanGeneration&&isEditorAvailable())web.evaluateJavascript(js,null);});
 }
 public static class DrawingProvider extends ContentProvider {
  static final String AUTH="local.fieldcad.editor.drawings";
  static Uri uri(File file){return new Uri.Builder().scheme("content").authority(AUTH).appendPath(file.getAbsolutePath()).build();}
  private File resolve(Uri uri)throws IOException{
   if(!Environment.isExternalStorageManager()||getContext().getSharedPreferences("documents",MODE_PRIVATE).getBoolean("manual",false)||!AUTH.equals(uri.getAuthority())||uri.getPathSegments().size()!=1)throw new FileNotFoundException();
   File f=new File(uri.getLastPathSegment()).getCanonicalFile();
   String path=f.getPath();
   if(!path.toLowerCase(java.util.Locale.ROOT).matches(".*[.](dwg|skp)")||!f.isFile())throw new FileNotFoundException();
   if(path.startsWith(Environment.getExternalStorageDirectory().getCanonicalPath()+"/"))return f;
   if(Build.VERSION.SDK_INT>=30){
    for(android.os.storage.StorageVolume volume:getContext().getSystemService(android.os.storage.StorageManager.class).getStorageVolumes()){
     File root=volume.getDirectory();
     if(root!=null&&path.startsWith(root.getCanonicalPath()+"/"))return f;
    }
   }
   throw new FileNotFoundException();
  }
  public boolean onCreate(){return true;}
  public String getType(Uri uri){return "application/octet-stream";}
  public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
   if(!"r".equals(mode))throw new FileNotFoundException();
   try{return ParcelFileDescriptor.open(resolve(uri),ParcelFileDescriptor.MODE_READ_ONLY);}
   catch(IOException e){throw new FileNotFoundException();}
  }
  public android.database.Cursor query(Uri uri,String[] columns,String selection,String[] args,String order){
   try{
    File f=resolve(uri);
    if(columns==null)columns=new String[]{"_display_name","_size"};
    android.database.MatrixCursor cursor=new android.database.MatrixCursor(columns);
    android.database.MatrixCursor.RowBuilder row=cursor.newRow();
    for(String col:columns)row.add("_display_name".equals(col)?f.getName():"_size".equals(col)?Long.valueOf(f.length()):null);
    return cursor;
   }catch(IOException e){return null;}
  }
  public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
  public int update(Uri uri,ContentValues values,String s,String[] args){throw new UnsupportedOperationException();}
  public int delete(Uri uri,String s,String[] args){throw new UnsupportedOperationException();}
 }
 byte[] pending;
 private final long[] frameTimes=new long[240];
 private int frames=0;
 private volatile long touchUntil;
 private android.view.Window.OnFrameMetricsAvailableListener monitor;
 private synchronized void capture(long ns){
  if(ns>0&&SystemClock.uptimeMillis()<touchUntil)frameTimes[frames++%240]=ns;
 }
 private synchronized String frameSummary(){
  int n=Math.min(240,frames);
  if(n==0)return "Android 창 프레임 · 이동 후 표시";
  long[] sorted=java.util.Arrays.copyOf(frameTimes,n);
  java.util.Arrays.sort(sorted);
  return String.format(java.util.Locale.ROOT,"Android 창 프레임 %d개 · P95 %.1f ms · 최대 %.1f ms",n,sorted[(n*95+99)/100-1]/1e6,sorted[n-1]/1e6);
 }
 public boolean dispatchTouchEvent(android.view.MotionEvent e){
  int action=e.getActionMasked();
  if(Build.VERSION.SDK_INT>=36&&web!=null&&isEditorAvailable()){
   if(action==android.view.MotionEvent.ACTION_DOWN)web.setRequestedFrameRate(android.view.View.REQUESTED_FRAME_RATE_CATEGORY_HIGH);
   if(action==android.view.MotionEvent.ACTION_UP||action==android.view.MotionEvent.ACTION_CANCEL)
    web.setRequestedFrameRate(android.view.View.REQUESTED_FRAME_RATE_CATEGORY_DEFAULT);
  }
  if(action==android.view.MotionEvent.ACTION_MOVE)touchUntil=SystemClock.uptimeMillis()+160;
  return super.dispatchTouchEvent(e);
 }
 protected void onResume(){
  super.onResume();
  editorForeground=true;reportSkpVisibility();
  if(isEditorAvailable())web.evaluateJavascript("window.axisResume?.()",null);
 }
 protected void onPause(){
  editorForeground=false;reportSkpVisibility();
  if(web!=null)web.evaluateJavascript("if(typeof flushDraft==='function')flushDraft()",null);
  super.onPause();
 }
 public void onTrimMemory(int level){
  super.onTrimMemory(level);
  if(isEditorAvailable() && level>=ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW)
   web.evaluateJavascript("window.axisTrim?.()",null);
 }
 protected void onDestroy(){
  SkpPreparation.Job job=skpJob;
  if(job!=null){if(isFinishing())SkpPreparation.stop(job);else job.update(-1,"재질 준비 중",false);}
  thumbnails.shutdownNow();
  if(monitor!=null)getWindow().removeOnFrameMetricsAvailableListener(monitor);
  editorGone=true;
  dialogs.dismiss();
  scanGeneration++;
  updates.close();
  super.onDestroy();
 }
 public void onConfigurationChanged(android.content.res.Configuration config){
  super.onConfigurationChanged(config);
  dialogs.resize();
  if(web!=null&&isEditorAvailable()){web.requestApplyInsets();web.evaluateJavascript("window.applyTheme?.(true)",null);}
 }
 public void onCreate(Bundle state){
  super.onCreate(state);
  web=new WebView(this);
  if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::handleBack);
  android.content.pm.PackageInfo pkg=WebView.getCurrentWebViewPackage();
  if(pkg!=null)webVersion=pkg.versionName;
  android.widget.FrameLayout frame=new android.widget.FrameLayout(this);
  frame.setBackgroundColor(0xff101b30);
  frame.addView(web,new android.widget.FrameLayout.LayoutParams(-1,-1));
  if(Build.VERSION.SDK_INT>=30){
   android.view.Window window=getWindow();
   window.setDecorFitsSystemWindows(false);
   window.addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
   window.setStatusBarColor(android.graphics.Color.TRANSPARENT);
   window.setNavigationBarColor(android.graphics.Color.TRANSPARENT);
   window.setStatusBarContrastEnforced(false);
   window.setNavigationBarContrastEnforced(false);
   frame.setOnApplyWindowInsetsListener((v,i)->{
    int mask=android.view.WindowInsets.Type.systemBars()|android.view.WindowInsets.Type.displayCutout();
    android.graphics.Insets safe=i.getInsetsIgnoringVisibility(mask);
    int bottom=Math.max(safe.bottom,i.getInsets(android.view.WindowInsets.Type.ime()).bottom);
    v.setPadding(safe.left,safe.top,safe.right,bottom);
    return android.view.WindowInsets.CONSUMED;
   });
  }
  setContentView(frame);
  monitor=(w,m,d)->capture(m.getMetric(android.view.FrameMetrics.TOTAL_DURATION));
  getWindow().addOnFrameMetricsAvailableListener(monitor,new Handler(Looper.getMainLooper()));
  frame.requestApplyInsets();
  WebSettings s=web.getSettings();
  s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setBlockNetworkLoads(true);
  s.setAllowContentAccess(true);
  s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  s.setAllowFileAccessFromFileURLs(false);
  s.setAllowUniversalAccessFromFileURLs(false);
  web.setWebViewClient(new WebViewClient(){
   public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){
    SkpPreparation.stop(skpJob);
    editorGone=true;dialogs.dismiss();frame.removeView(view);view.destroy();callback=null;
    if(!isFinishing()&&!isDestroyed()){
     notice("화면이 종료되어 앱을 다시 엽니다. 설정에서 자동 저장 복구를 선택하세요.");
     recreate();
    }
    return true;
   }
   public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return true;}
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onJsAlert(WebView view,String url,String message,JsResult result){
    dialogs.show("AXIS CAD 알림",message,null,"확인",false,answer->result.confirm());
    return true;
   }
   @Override public boolean onJsConfirm(WebView view,String url,String message,JsResult result){
    dialogs.show("작업 확인",message,null,"확인",true,answer->{
     if(answer==null)result.cancel();
     else result.confirm();
    });
    return true;
   }
   @Override public boolean onJsPrompt(WebView view,String url,String message,String value,JsPromptResult result){
    dialogs.show("값 입력",message,value==null?"":value,"확인",true,answer->{
     if(answer==null)result.cancel();
     else result.confirm(answer);
    });
    return true;
   }
   public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> cb,FileChooserParams p){
    if(callback!=null)callback.onReceiveValue(null);
    callback=cb;
    selectedDocument=null;
    String choice=recentChoice;
    recentChoice="";
    if(!choice.isEmpty()){reopen(choice,cb);return true;}
    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_LOCAL_ONLY,true),1);
    return true;
   }
  });
  web.addJavascriptInterface(new Object(){
   @JavascriptInterface public boolean manualMode(){return manualOnly();}
   @JavascriptInterface public void manualModeSet(boolean value){
    scanGeneration++;
    scanned=java.util.Collections.emptySet();
    getSharedPreferences("documents",MODE_PRIVATE).edit().putBoolean("manual",value).apply();
   }
   @JavascriptInterface public boolean storageGrant(){return Environment.isExternalStorageManager();}
   @JavascriptInterface public boolean installGrant(){return getPackageManager().canRequestPackageInstalls();}
   @JavascriptInterface public boolean trustedBuild(){return updates.installedTrusted();}
   @JavascriptInterface public void clearRecentFiles(){clearRecent();}
   @JavascriptInterface public String licenseText(int id){
    String[] docs={"COPYING","viewer-LICENSES.txt","acad-LICENSE","shx-LICENSE","pretendard-LICENSE"};
    if(id<0||id>=docs.length)return "";
    try(InputStream in=getAssets().open(docs[id]);ByteArrayOutputStream out=new ByteArrayOutputStream()){
     byte[] buf=new byte[4096];
     for(int n;(n=in.read(buf))!=-1;)out.write(buf,0,n);
     return out.toString("UTF-8");
    }catch(IOException e){return "";}
   }
   @JavascriptInterface public boolean hasStorage(){return storageAllowed();}
   @JavascriptInterface public void allowStorage(){runOnUiThread(Main.this::askStorage);}
   @JavascriptInterface public void previewFile(String uri,int id){thumbnail(uri,id);}
   @JavascriptInterface public void scanFiles(String format,int request){scanStorage(format,request);}
   @JavascriptInterface public boolean systemDark(){
    return (getResources().getConfiguration().uiMode&android.content.res.Configuration.UI_MODE_NIGHT_MASK)==android.content.res.Configuration.UI_MODE_NIGHT_YES;
   }
   @JavascriptInterface public void setLightUi(final boolean light,final String topColor){runOnUiThread(()->{
    if(!isEditorAvailable())return;
    int bottom=light?0xffeef2f7:0xff101b30;
    int top=topColor!=null&&topColor.matches("#[0-9a-fA-F]{6}")?android.graphics.Color.parseColor(topColor):bottom;
    android.graphics.drawable.GradientDrawable background=new android.graphics.drawable.GradientDrawable(
      android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,new int[]{top,top,bottom,bottom});
    ((android.view.View)web.getParent()).setBackground(background);
    android.view.WindowInsetsController bars=getWindow().getInsetsController();
    int mask=android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
    if(bars!=null)bars.setSystemBarsAppearance(light?mask:0,mask);
   });}
   @JavascriptInterface public String recentFiles(){return getSharedPreferences("documents",MODE_PRIVATE).getString("items","[]");}
   @JavascriptInterface public void chooseRecent(String uri){recentChoice=uri==null?"":uri;}
   @JavascriptInterface public String claimFile(){return claimDocument();}
   @JavascriptInterface public void rememberFile(String id,String name,long size){rememberDocument(id,name,size);}
   @JavascriptInterface public boolean skpForeground(){return editorForeground;}
   @JavascriptInterface public String beginSkpJob(String token,long size){return beginSkp(token,size);}
   @JavascriptInterface public boolean skpJobActive(String id){
    SkpPreparation.Job job=skpJob(id);return job!=null&&!job.closed;
   }
   @JavascriptInterface public void stopSkpJob(String id){
    SkpPreparation.Job job=skpJob(id);
    if(job!=null){
     SkpPreparation.stop(job);
     runOnUiThread(()->{if(skpJob==job)keepSkpRenderer(false);});
    }
   }
   @JavascriptInterface public boolean skpNotificationsAllowed(){
    return Build.VERSION.SDK_INT<33||checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)==android.content.pm.PackageManager.PERMISSION_GRANTED;
   }
   @JavascriptInterface public void askSkpNotifications(){
    runOnUiThread(()->{
     if(editorForeground&&Build.VERSION.SDK_INT>=33&&!skpNotificationsAllowed())
      requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},89);
    });
   }
   @JavascriptInterface public void skpStage(String id,int percent,String phase,boolean geometry){
    SkpPreparation.Job job=skpJob(id);
    if(job!=null&&phase!=null&&phase.length()<=52){
     boolean wasGeometry=job.geometry;
     job.update(percent,phase,geometry);
     if(wasGeometry!=geometry)runOnUiThread(()->{if(skpJob==job&&!job.closed)keepSkpRenderer(geometry);});
    }
   }
   @JavascriptInterface public boolean skpTexture(String id,String key,long local,int method,int packed,int size,long crc,long end,int limit){
    SkpPreparation.Job job=skpJob(id);
    if(job==null||key==null||!job.enqueue(key,local,method,packed,size,crc,end,limit))return false;
    if(editorForeground&&!job.serviceStarted)runOnUiThread(()->SkpPreparation.ensure(Main.this,job));
    return true;
   }
   @JavascriptInterface public int skpTextureSize(String id,String key){
    SkpPreparation.Job job=skpJob(id);return job==null?-1:job.status(key);
   }
   @JavascriptInterface public String skpTexturePart(String id,String key,int offset){
    SkpPreparation.Job job=skpJob(id);return job==null?"":job.part(key,offset);
   }
   @JavascriptInterface public void forgetSkpTexture(String id,String key){
    SkpPreparation.Job job=skpJob(id);if(job!=null)job.drop(key);
   }
   @JavascriptInterface public int installedBuild(){return appBuild();}
   @JavascriptInterface public void requestVersion(){requestLaunchNotice();}
   @JavascriptInterface public void openUpdates(int request){runOnUiThread(()->updates.check(request));}
   @JavascriptInterface public void downloadUpdate(int request){runOnUiThread(()->updates.download(request));}
   @JavascriptInterface public void openUpdateSettings(int request){runOnUiThread(()->updates.openSettings(request));}
   @JavascriptInterface public void cancelUpdate(int request){runOnUiThread(()->updates.cancel(request));}
   private long lastFeedback;
   @JavascriptInterface public void pulse(){feedback(false);}
   @JavascriptInterface public void snapPulse(){feedback(true);}
   private void feedback(boolean snap){
    runOnUiThread(()->{
     long now=SystemClock.uptimeMillis();
     if(!isEditorAvailable()||!web.hasWindowFocus()||now-lastFeedback<45)return;
     lastFeedback=now;
     web.performHapticFeedback(snap?android.view.HapticFeedbackConstants.CONFIRM:
       android.view.HapticFeedbackConstants.KEYBOARD_TAP);
    });
   }
   @JavascriptInterface public void choosePdf(int page){
    if(page<1)return;
    runOnUiThread(()->{
     pdfPage=page;pdfBytes=null;
     try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/pdf").putExtra(Intent.EXTRA_LOCAL_ONLY,true),3);}
     catch(Exception e){notice("PDF 파일 선택기를 열 수 없습니다.");}
    });
   }
   @JavascriptInterface public String pdfPart(int index){
    byte[] data=pdfBytes;
    if(data==null||index<0||(long)index*196608>=data.length)return "";
    int start=index*196608;
    return Base64.encodeToString(data,start,Math.min(196608,data.length-start),Base64.NO_WRAP);
   }
   @JavascriptInterface public void clearPdf(){pdfBytes=null;}
   @JavascriptInterface public void resetFrames(){synchronized(Main.this){frames=0;touchUntil=0;}}
   @JavascriptInterface public int drawingHeadroom(){
    ActivityManager manager=(ActivityManager)getSystemService(ACTIVITY_SERVICE);
    ActivityManager.MemoryInfo info=new ActivityManager.MemoryInfo();
    manager.getMemoryInfo(info);
    return info.lowMemory?0:(int)Math.max(0,(info.availMem-info.threshold)/1048576);
   }
   @JavascriptInterface public String deviceInfo(){
    android.util.DisplayMetrics m=getResources().getDisplayMetrics();

    Runtime runtime=Runtime.getRuntime();
    return Build.MODEL+" · Android "+Build.VERSION.RELEASE+" · WebView "+webVersion
      +"\n창 "+m.widthPixels+" × "+m.heightPixels+" px · "+m.densityDpi+" dpi"
      +"\n앱 PSS "+Debug.getPss()/1024+" MiB · Java 힙 "+(runtime.totalMemory()-runtime.freeMemory())/1048576+" MiB (별도 WebView 프로세스 제외)"+"\n"+frameSummary();
   }
   @JavascriptInterface public String getBook(String key){return getSharedPreferences("measures",MODE_PRIVATE).getString(key,"");}
   @JavascriptInterface public boolean putBook(String key,String value){return key.matches("(cad|log)[0-9a-f]{64}") && getSharedPreferences("measures",MODE_PRIVATE).edit().putString(key,value).commit();}
   private final android.util.AtomicFile recovery=new android.util.AtomicFile(new File(getFilesDir(),"recovery.bin"));
   // Same on-disk format as 0.10.4. Publish only a complete draft.
   private FileOutputStream stream;
   private int remaining;
   private DataInputStream input;
   private int unread;
   @JavascriptInterface public synchronized void abortDraft(){
    if(stream!=null)recovery.failWrite(stream);
    stream=null;remaining=0;
   }
   @JavascriptInterface public synchronized boolean beginDraft(String name,int size){
    abortDraft();
    if(size<=0||!name.matches("AXIS-[0-9]+[.](fcad|json)"))return false;
    try{
     stream=recovery.startWrite();
     DataOutputStream d=new DataOutputStream(stream);
     d.writeUTF(name);d.writeInt(size);
     remaining=size;return true;
    }catch(Exception ex){abortDraft();return false;}
   }
   @JavascriptInterface public synchronized boolean appendDraft(String chunk){
    if(stream==null)return false;
    try{
     if(chunk.length()>262144)throw new IOException();
     byte[] bytes=Base64.decode(chunk,Base64.NO_WRAP);
     if(bytes.length==0||bytes.length>remaining)throw new IOException();
     stream.write(bytes);remaining-=bytes.length;
     if(remaining==0){stream.getFD().sync();recovery.finishWrite(stream);stream=null;}
     return true;
    }catch(Exception ex){abortDraft();return false;}
   }
   @JavascriptInterface public synchronized void endRead(){
    try{if(input!=null)input.close();}catch(IOException ignored){}
    input=null;unread=0;
   }
   @JavascriptInterface public synchronized String draftHeader(){
    endRead();
    if(stream!=null)return "";
    try{
     input=new DataInputStream(recovery.openRead());
     String name=input.readUTF();unread=input.readInt();
     if(unread<=0||unread!=input.available())throw new IOException();
     return name+"\n"+unread;
    }catch(IOException e){endRead();return "";}
   }
   @JavascriptInterface public synchronized String draftChunk(){
    if(input==null)return "";
    try{
     byte[] b=new byte[Math.min(196608,unread)];
     input.readFully(b);unread-=b.length;
     if(unread==0)endRead();
     return Base64.encodeToString(b,Base64.NO_WRAP);
    }catch(IOException e){endRead();return "";}
   }
   @JavascriptInterface public synchronized void clearDraft(){abortDraft();endRead();recovery.delete();}
   @JavascriptInterface public void save(String ext,String payload){
    if(!ext.matches("dwg|dxf|fcad|json|csv|xlsx|txt"))return;
    final byte[] data=Base64.decode(payload,Base64.DEFAULT);
    runOnUiThread(()->{
     if(pending!=null){notice("진행 중인 저장을 먼저 마쳐 주세요.");return;}
     pending=data;
     try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream").putExtra(Intent.EXTRA_LOCAL_ONLY,true).putExtra(Intent.EXTRA_TITLE,"AXIS-CAD-"+System.currentTimeMillis()+"."+ext),2);}catch(Exception ex){pending=null;notice("파일 저장 위치를 열 수 없습니다.");}
    });
   }
  },"Device");
  web.addJavascriptInterface(new Object(){
   @JavascriptInterface public void confirmExit(boolean dirty){
    runOnUiThread(()->showExitDialog(dirty));
   }
   @JavascriptInterface public void closeApp(){runOnUiThread(()->finish());}
  },"DeviceExit");
  web.loadUrl("file:///android_asset/index.html");
 }
 private int pdfPage;
 private volatile byte[] pdfBytes;
 private void loadPdf(Uri uri,int page){
  final WebView target=web;
  new Thread(()->{
   byte[] result=null;
   try(ParcelFileDescriptor fd=getContentResolver().openFileDescriptor(uri,"r");
       android.graphics.pdf.PdfRenderer renderer=new android.graphics.pdf.PdfRenderer(fd);
       android.graphics.pdf.PdfRenderer.Page sheet=renderer.openPage(page-1)){
    int w=sheet.getWidth(),h=sheet.getHeight();
    double factor=Math.min(3072.0/Math.max(w,h),Math.sqrt(5000000.0/((double)w*h)));
    android.graphics.Bitmap image=android.graphics.Bitmap.createBitmap(Math.max(1,(int)(w*factor)),Math.max(1,(int)(h*factor)),android.graphics.Bitmap.Config.ARGB_8888);
    try{
     image.eraseColor(android.graphics.Color.WHITE);
     sheet.render(image,null,null,android.graphics.pdf.PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
     ByteArrayOutputStream buffer=new ByteArrayOutputStream();
     if(image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,buffer))result=buffer.toByteArray();
    }finally{image.recycle();}
   }catch(Exception ignored){}
   final byte[] ready=result;
   runOnUiThread(()->{
    if(isDestroyed()||isFinishing()||target!=web)return;
    pdfBytes=ready;
    target.evaluateJavascript("window.axisPdfReady("+page+","+(ready==null)+")",null);
   });
  }).start();
 }
 protected void onActivityResult(int code,int result,Intent intent){
  super.onActivityResult(code,result,intent);
  if(code==88){if(isEditorAvailable())web.evaluateJavascript("refreshLibrary()",null);return;}
  if(code==UpdateFlow.SETTINGS){updates.afterSettings();return;}
  Uri uri=result==RESULT_OK&&intent!=null?intent.getData():null;
  if(code==3&&uri!=null&&"content".equals(uri.getScheme()))loadPdf(uri,pdfPage);
  if(code==1&&callback!=null){selectedDocument=uri;callback.onReceiveValue(uri!=null&&"content".equals(uri.getScheme())?new Uri[]{uri}:null);callback=null;}
  if(code==2){
   final byte[] data=pending;pending=null;
   if(uri==null){notice("저장을 취소했습니다.");return;}
   if(data==null||!"content".equals(uri.getScheme())){notice("저장 요청이 만료되었습니다. 다시 저장하세요.");return;}
   new Thread(()->{
    try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){out.write(data);}
    catch(Exception ex){notice("저장 실패 · 다른 위치를 선택하세요");return;}
    try(InputStream in=getContentResolver().openInputStream(uri)){
     if(!CopyCheck.matches(in,data)){notice("저장본이 원래 데이터와 다릅니다. 다른 위치에 다시 저장하세요.");return;}
    }catch(Exception ex){notice("저장 후 파일을 다시 읽을 수 없습니다. 사본을 확인하세요.");return;}
    notice("사본 저장 및 파일 대조 완료");
    runOnUiThread(()->{if(isEditorAvailable())web.evaluateJavascript("window.onCopySaved?.()",null);});
   }).start();
  }
 }
 void notice(String text){runOnUiThread(()->Toast.makeText(this,text,Toast.LENGTH_LONG).show());}
 private void showExitDialog(boolean dirty){
  String message=dirty?"편집한 도면의 사본을 저장하려면 취소를 누르세요.":"AXIS CAD를 종료할까요?";
  dialogs.show("앱 종료",message,null,"종료",true,answer->{
   if(answer!=null&&isEditorAvailable())
    web.evaluateJavascript("flushDraft().then(()=>DeviceExit.closeApp())",null);
  });
 }
 public void onBackPressed(){handleBack();}
 private void handleBack(){
  if(dialogs.dismiss()||!isEditorAvailable())return;
  web.evaluateJavascript("window.handleAndroidBack?.()",null);
 }
}
