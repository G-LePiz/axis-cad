package local.fieldcad.editor;

import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.InputType;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.function.Consumer;

/** Shows WebView confirmations and prompts using the editor's colors and typography. */
final class EditorDialogs {
 private static final int SURFACE=0xff111f36, BORDER=0xff3e6089;
 private static final int TITLE=0xfff4f8ff, TEXT=0xffdceaff;
 private final Main host;
 private Dialog active;

 EditorDialogs(Main host){this.host=host;}

 boolean dismiss(){
  if(active==null)return false;
  active.dismiss();
  return true;
 }

 void resize(){
  if(active==null)return;
  int available=host.getResources().getDisplayMetrics().widthPixels-dp(32);
  active.getWindow().setLayout(Math.min(dp(460),Math.max(1,available)),WindowManager.LayoutParams.WRAP_CONTENT);
 }

 void show(String title,String message,String initial,String action,boolean cancel,Consumer<String> result){
  if(active!=null||!host.isEditorAvailable()){
   result.accept(null);
   return;
  }
  Dialog dialog=new Dialog(host);
  dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
  Window window=dialog.getWindow();
  window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
  window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
  window.setDimAmount(.62f);
  dialog.setCanceledOnTouchOutside(false);

  ScrollView scroll=new ScrollView(host);
  scroll.setBackground(card(SURFACE,BORDER,20));
  scroll.setClipToOutline(true);
  LinearLayout content=new LinearLayout(host);
  content.setOrientation(LinearLayout.VERTICAL);
  content.setPadding(dp(20),dp(18),dp(20),dp(16));
  scroll.addView(content);
  dialog.setContentView(scroll);

  TextView heading=new TextView(host);
  heading.setText(title);
  heading.setTextSize(21);
  heading.setTextColor(TITLE);
  heading.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
  if(android.os.Build.VERSION.SDK_INT>=28)heading.setAccessibilityHeading(true);
  content.addView(heading);
  TextView description=new TextView(host);
  description.setText(message);
  description.setTextSize(15);
  description.setTextColor(TEXT);
  description.setLineSpacing(dp(3),1);
  addWithGap(content,description,8);

  EditText field;
  if(initial!=null){
   field=new EditText(host);
   field.setInputType(InputType.TYPE_CLASS_TEXT);
   field.setSingleLine(true);
   field.setImeOptions(EditorInfo.IME_ACTION_DONE);
   field.setText(initial);
   field.setTextColor(TITLE);
   field.setTextSize(16);
   field.setBackground(card(0xff162945,BORDER,10));
   field.setPadding(dp(12),dp(8),dp(12),dp(8));
   field.setMinHeight(dp(48));
   field.setContentDescription(message);
   addWithGap(content,field,14);
   window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE|
     WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
   field.requestFocus();
   field.setSelectAllOnFocus(true);
  }else field=null;

  LinearLayout actions=new LinearLayout(host);
  addWithGap(content,actions,18);
  if(cancel){
   Button back=button("취소",false);
   LinearLayout.LayoutParams backLayout=new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1);
   backLayout.setMarginEnd(dp(8));
   actions.addView(back,backLayout);
   back.setOnClickListener(v->dialog.dismiss());
   if(field==null)back.requestFocus();
  }
  Button accept=button(action,true);
  actions.addView(accept,new LinearLayout.LayoutParams(0,LinearLayout.LayoutParams.WRAP_CONTENT,1));
  if(field==null&&!cancel)accept.requestFocus();

  // Resolve each WebView result once, including Back and activity destruction.
  String[] answer={null};
  accept.setOnClickListener(v->{
   answer[0]=field==null?"":field.getText().toString();
   dialog.dismiss();
  });
  if(field!=null)field.setOnEditorActionListener((v,id,event)->{
   if(id!=EditorInfo.IME_ACTION_DONE)return false;
   accept.performClick();
   return true;
  });
  dialog.setOnDismissListener(d->{
   active=null;
   result.accept(answer[0]);
  });
  active=dialog;
  try{
   dialog.show();
  }catch(WindowManager.BadTokenException e){
   active=null;
   result.accept(null);
   return;
  }
  resize();
 }

 private void addWithGap(LinearLayout parent,View child,int gap){
  LinearLayout.LayoutParams layout=new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,LinearLayout.LayoutParams.WRAP_CONTENT);
  layout.topMargin=dp(gap);
  parent.addView(child,layout);
 }

 private Button button(String label,boolean primary){
  Button button=new Button(host);
  button.setText(label);
  button.setAllCaps(false);
  button.setTextColor(primary?Color.WHITE:TEXT);
  button.setTextSize(15);
  button.setMinHeight(dp(48));
  button.setMinimumHeight(dp(48));
  button.setPadding(dp(10),dp(8),dp(10),dp(8));
  GradientDrawable fill=card(primary?0xff235ee4:0xff1b304e,primary?0xff4a85ff:0xff294466,11);
  button.setBackgroundTintList(null);
  button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x26ffffff),fill,null));
  return button;
 }

 private GradientDrawable card(int color,int stroke,int radius){
  GradientDrawable shape=new GradientDrawable();
  shape.setColor(color);
  shape.setCornerRadius(dp(radius));
  shape.setStroke(dp(1),stroke);
  return shape;
 }

 private int dp(int amount){return Math.round(amount*host.getResources().getDisplayMetrics().density);}
}
