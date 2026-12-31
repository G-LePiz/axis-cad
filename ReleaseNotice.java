package local.fieldcad.editor;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.regex.*;
import javax.net.ssl.HttpsURLConnection;

/** A release is pinned to one immutable version path for the duration of an update. */
final class ReleaseNotice {
 static final String ROOT="https://github.com/G-LePiz/axis-cad/releases/";
 static final String FEED=ROOT+"latest/download/axis-update.txt";
 static final long MAX=128L*1024*1024;
 final String version,sha,notes;
 final int code;
 final long bytes;
 ReleaseNotice(String v,int c,long b,String s,String n){
  version=v;code=c;bytes=b;sha=s;notes=n;
 }
 String apk(){return ROOT+"download/v"+version+"/AXIS-CAD-"+version+".apk";}
 static ReleaseNotice read(InputStream in,int current)throws IOException{
  ByteArrayOutputStream body=new ByteArrayOutputStream();
  for(int b;(b=in.read())!=-1;){
   if(body.size()>=2048)throw new IOException("size");
   body.write(b);
  }
  String[] lines=new String(body.toByteArray(),StandardCharsets.UTF_8).replace("\r\n","\n").split("\n",-1);
  Matcher header=Pattern.compile("([0-9]{1,6}(?:\\.[0-9]{1,6}){2}) ([1-9][0-9]{0,8}) ([1-9][0-9]{0,8}) ([a-f0-9]{64})").matcher(lines[0]);
  if(!header.matches())throw new IOException("format");
  int code=Integer.parseInt(header.group(2));
  long bytes=Long.parseLong(header.group(3));
  if(bytes>MAX)throw new IOException("limit");
  StringBuilder summary=new StringBuilder();
  int end=lines.length-(lines[lines.length-1].isEmpty()?1:0);
  for(int i=1;i<end && i<=3;i++){
   if(!lines[i].matches("(새 기능|개선|수정)\t[^\\p{Cc}\\p{Cf}<>\\u2028\\u2029\\ufffd]{1,90}"))continue;
   if(summary.length()>0)summary.append('\n');
   summary.append(lines[i]);
  }
  return code>current?new ReleaseNotice(header.group(1),code,bytes,header.group(4),summary.toString()):null;
 }
 static boolean allowed(URL u){
  return "https".equals(u.getProtocol())&&u.getUserInfo()==null&&(u.getPort()==-1||u.getPort()==443)&&
   ("github.com".equals(u.getHost())||"release-assets.githubusercontent.com".equals(u.getHost())||
    "objects.githubusercontent.com".equals(u.getHost()));
 }
 static HttpsURLConnection open(String address)throws IOException{
  URL u=new URL(address);
  for(int hops=0;hops<5&&allowed(u);hops++){
   HttpsURLConnection c=(HttpsURLConnection)u.openConnection();
   c.setConnectTimeout(6000);c.setReadTimeout(15000);
   c.setInstanceFollowRedirects(false);c.setUseCaches(false);
   c.setRequestProperty("User-Agent","AXIS-CAD-Update");
   c.setRequestProperty("Cache-Control","no-cache");
   c.setRequestProperty("Accept-Encoding","identity");
   boolean keep=false;
   try{
    int status=c.getResponseCode();
    if(status==200){keep=true;return c;}
    String loc=c.getHeaderField("Location");
    if(loc==null||!(status==301||status==302||status==303||status==307||status==308))
     throw new IOException("HTTP "+status);
    u=new URL(u,loc);
   }finally{if(!keep)c.disconnect();}
  }
  throw new IOException("redirect");
 }
 static ReleaseNotice check(int current)throws IOException{
  HttpsURLConnection c=open(FEED);
  try(InputStream in=c.getInputStream()){return read(in,current);}
  finally{c.disconnect();}
 }
 interface Progress{void update(int percent)throws IOException;}
 void copy(InputStream in,OutputStream out,Progress listener)throws IOException{
  MessageDigest digest;
  try{digest=MessageDigest.getInstance("SHA-256");}
  catch(NoSuchAlgorithmException ex){throw new IOException(ex);}
  byte[] buf=new byte[65536];
  long total=0;
  int last=-1;
  for(int n;(n=in.read(buf))!=-1;){
   if((total+=n)>bytes)throw new IOException("size");
   digest.update(buf,0,n);
   out.write(buf,0,n);
   int percent=(int)(100*total/bytes);
   if(percent!=last)listener.update(last=percent);
  }
  StringBuilder hash=new StringBuilder();
  for(byte b:digest.digest())hash.append(Integer.toHexString(256+(b&255)).substring(1));
  if(total!=bytes||!sha.contentEquals(hash))throw new IOException("integrity");
 }
}
