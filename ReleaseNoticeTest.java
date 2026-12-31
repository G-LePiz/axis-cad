package local.fieldcad.editor;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Arrays;
public class ReleaseNoticeTest {
 static void require(boolean ok){if(!ok)throw new AssertionError();}
 static ReleaseNotice parse(String s,int current)throws IOException{
  return ReleaseNotice.read(new ByteArrayInputStream(s.getBytes(StandardCharsets.UTF_8)),current);
 }
 static void reject(ReleaseNotice r,byte[] b)throws IOException{
  try{r.copy(new ByteArrayInputStream(b),new ByteArrayOutputStream(),p->{});throw new AssertionError();}
  catch(IOException expected){}
 }
 public static void main(String[] args)throws Exception{
  String h="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  String head="0.27.0 58 3 "+h;
  for(String invalid:new String[]{"","<html>login</html>",head+" junk","0.27.0 -1 3 "+h,"0.27.0 58 250000000 "+h,head.replace("0.27.0","../file"),head+"\n"+String.format("%2100s","x")}){
   try{parse(invalid,57);throw new AssertionError();}catch(IOException expected){}
  }
  require(parse(head,58)==null && parse(head,59)==null);
  ReleaseNotice r=parse(head+"\n개선\t한글\n수정\t<script>\n",57);
  require(r.notes.equals("개선\t한글") && r.apk().endsWith("/v0.27.0/AXIS-CAD-0.27.0.apk"));
  for(String u:new String[]{"https://github.com.evil.test","https://github.com@evil.test","https://github.com:555","http://github.com","https://example.org"})
    require(!ReleaseNotice.allowed(new URL(u)));
  require(ReleaseNotice.allowed(new URL("https://release-assets.githubusercontent.com/download")));
  byte[] abc={97,98,99};
  ByteArrayOutputStream out=new ByteArrayOutputStream();
  r.copy(new ByteArrayInputStream(abc),out,p->require(p==100));
  require(Arrays.equals(abc,out.toByteArray()));
  reject(r,new byte[]{97,98});reject(r,new byte[]{97,98,99,100});reject(r,new byte[]{97,98,100});
  if(args.length==2){
   try(InputStream feed=Files.newInputStream(Paths.get(args[0]));InputStream apk=Files.newInputStream(Paths.get(args[1]))){
    ReleaseNotice live=ReleaseNotice.read(feed,0);
    require(live.notes.length()>0 && live.apk().endsWith("/"+Paths.get(args[1]).getFileName()));
    live.copy(apk,new ByteArrayOutputStream(),p->{});
    System.out.println(live.version+" / "+live.code+" / "+live.bytes);
   }
  }
  System.out.println("PASS");
 }
}
