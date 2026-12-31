package local.fieldcad.editor;
import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

/** Expose only a verified APK to the system installer, via a temporary read grant. */
public final class UpdateFile extends ContentProvider {
 static final String TYPE="application/vnd.android.package-archive";
 static final Uri URI=Uri.parse("content://local.fieldcad.editor.updates/AXIS-CAD.apk");
 static File file(Context c){return new File(c.getCacheDir(),"verified-update.apk");}
 public boolean onCreate(){return true;}
 public String getType(Uri u){return URI.equals(u)?TYPE:null;}
 public ParcelFileDescriptor openFile(Uri u,String mode)throws FileNotFoundException{
  if(!URI.equals(u)||!"r".equals(mode))throw new FileNotFoundException();
  return ParcelFileDescriptor.open(file(getContext()),ParcelFileDescriptor.MODE_READ_ONLY);
 }
 public Cursor query(Uri u,String[] cols,String selection,String[] args,String order){
  if(!URI.equals(u))return null;
  if(cols==null)cols=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
  MatrixCursor result=new MatrixCursor(cols);
  MatrixCursor.RowBuilder row=result.newRow();
  for(String k:cols){
   if(OpenableColumns.DISPLAY_NAME.equals(k))row.add("AXIS-CAD.apk");
   else if(OpenableColumns.SIZE.equals(k))row.add(file(getContext()).length());
   else row.add(null);
  }
  return result;
 }
 public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
 public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
 public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
}
