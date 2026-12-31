package local.fieldcad.editor;
import java.io.*;
public class CopyCheckTest {
    public static void main(String[] args) throws Exception {
        byte[] x=new byte[131075];
        for(int j=0;j<x.length;j++)x[j]=(byte)(j%251);
        if(!CopyCheck.matches(new ByteArrayInputStream(x),x))throw new AssertionError();
        for(int n:new int[]{x.length-1,x.length,x.length+1}){
            byte[] y=java.util.Arrays.copyOf(x,n);
            if(n==x.length)y[32768]^=1;
            if(CopyCheck.matches(new ByteArrayInputStream(y),x))throw new AssertionError();
        }
        try{CopyCheck.matches(null,x);throw new AssertionError();}catch(IOException ok){}
        System.out.println("File comparison PASS");
    }
}
