import React,{useEffect,useState} from 'react';
import {Keyboard,Modal,Platform,View,useWindowDimensions,type KeyboardEvent} from 'react-native';
import {X} from 'lucide-react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {AppSheet} from '../ui/AppSheet';
import {AppSheetScrollView} from '../ui/AppSheetScrollView';
import {GroupGlassButton} from './GroupGlassControls';
import {GroupBack} from './GroupBack';
import {Text} from '../ui/Text';
import {colors} from '../ui/theme';
import {usePreferences} from '../usePreferences';
import {g} from './GroupPage';
import {drawerDesign} from '@packages/app-core/presentation/drawerDesign';

// AppSheet already moves with Gorhom on native. Measure the available window
// to cap the form without subtracting the keyboard again under adjustResize.
// RN Web reports the visual viewport as its own window size. The modal is still
// fixed to the layout viewport, so measure the difference against that instead.
function useFormViewport(enabled:boolean,threshold:number) {
 const [area,setArea]=useState<{top:number;bottom:number}>();
 useEffect(()=>{
  if(!enabled)return;
  if(Platform.OS==='web'){
   const viewport=window.visualViewport;
   const measure=()=>setArea(viewport&&Math.abs(viewport.scale-1)<.01&&window.innerHeight-viewport.height>threshold
    ?{top:viewport.offsetTop,bottom:viewport.offsetTop+viewport.height}:undefined);
   measure();
   viewport?.addEventListener('resize',measure);
   viewport?.addEventListener('scroll',measure);
   return()=>{viewport?.removeEventListener('resize',measure);viewport?.removeEventListener('scroll',measure)};
  }
  const measure=({endCoordinates:r}:KeyboardEvent)=>setArea(r.height>0&&r.screenY>0?{top:0,bottom:r.screenY}:undefined);
  const shown=Keyboard.addListener('keyboardDidShow',measure);
  const frame=Platform.OS==='ios'&&Keyboard.addListener('keyboardWillChangeFrame',measure);
  const hidden=Keyboard.addListener('keyboardDidHide',()=>setArea(undefined));
  return()=>{shown.remove();if(frame)frame.remove();hidden.remove()};
 },[enabled,threshold]);
 return enabled?area:undefined;
}

/** A short, single-purpose surface. Navigation may run only after onDismiss. */
export function GroupActionSheet({keyboardForm,onPresented,title,children,footer,closing,onRequestClose,onDismiss,height=.88,testID='group-action-sheet',contentEstimate=240,horizontalContent=false,onBack,scrollRef,onScroll}:{keyboardForm?:'rename'|'invite';onPresented?:()=>void;title:string;children:React.ReactNode;footer?:React.ReactNode;closing:boolean;onRequestClose:()=>void;onDismiss:()=>void;height?:number;testID?:string;contentEstimate?:number;horizontalContent?:boolean;onBack?:()=>void;scrollRef?:React.ComponentProps<typeof AppSheetScrollView>['ref'];onScroll?:React.ComponentProps<typeof AppSheetScrollView>['onScroll']}){
 const safe=useSafeAreaInsets(),viewport=useWindowDimensions(),{copy}=usePreferences();
 const webForm=keyboardForm&&Platform.OS==='web';
 // AppSheet already owns the native keyboard animation and clips its viewport
 // on short screens. A second inset update during a rename changes its snap point.
 const rename=keyboardForm==='rename';
 const area=useFormViewport(!!webForm||keyboardForm==='invite',rename?1:80);
 const footerInset=area&&!rename?10:Math.max(20,safe.bottom+8);
 const [bodyHeight,setBodyHeight]=useState(contentEstimate),[headerHeight,setHeaderHeight]=useState(64),[footerHeight,setFooterHeight]=useState(footer?(rename?56:68)+footerInset:0);
 // The attached footer owns the device inset. A view with no footer owns it here.
 const bodyPaddingBottom=footer?12:Math.max(24,safe.bottom+16);
 const desired=drawerDesign.handleAreaHeight+headerHeight+bodyHeight+(footer?footerHeight:0)+8+bodyPaddingBottom;
 const available=area?Math.min(viewport.height,area.bottom-area.top):viewport.height;
 const ratio=Math.min(height,(available-safe.top-8)/viewport.height,Math.max(180,desired)/viewport.height);
 const sheet=<AppSheet open contentSized onPresented={onPresented} embedded={webForm} horizontalContent={horizontalContent} closing={closing} onClose={onDismiss} height={ratio} label={title} testID={testID} footer={footer?<View onLayout={event=>setFooterHeight(event.nativeEvent.layout.height)} style={{paddingHorizontal:20,paddingTop:12,paddingBottom:footerInset,gap:10}}>{footer}</View>:undefined}>
  <View onLayout={event=>setHeaderHeight(event.nativeEvent.layout.height)} style={{paddingHorizontal:20,paddingBottom:8,paddingTop:12,flexDirection:'row',gap:12,alignItems:'center'}}>{onBack&&<GroupBack testID={testID+'-back'} onPress={onBack}/>}<Text accessibilityRole="header" style={[g.heading,{flex:1}]}>{title}</Text><GroupGlassButton testID={testID+'-close'} accessibilityRole="button" accessibilityLabel={copy('common.close')} onPress={onRequestClose} style={{width:44,height:44,borderRadius:22,backgroundColor:colors.raised,alignItems:'center',justifyContent:'center'}}><X size={20} color={colors.text}/></GroupGlassButton></View>
  <AppSheetScrollView keyboardDismissMode={rename?'on-drag':undefined} style={keyboardForm?{flex:1,minHeight:0}:undefined} ref={scrollRef} onScroll={onScroll} enableFooterMarginAdjustment={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingHorizontal:20,paddingTop:8,paddingBottom:bodyPaddingBottom,gap:18}}><View onLayout={event=>setBodyHeight(event.nativeEvent.layout.height)} style={{gap:16}}>{children}</View></AppSheetScrollView>
 </AppSheet>;
 if(!webForm)return sheet;
 // Keep the web sheet's layout height constant during keyboard travel so
 // Gorhom does not start a second resize spring on each visualViewport frame.
 const lift=area?Math.max(0,window.innerHeight-area.bottom):0;
 return <Modal visible transparent animationType="none" onRequestClose={onRequestClose}>
   <View style={rename?{flex:1,transform:[{translateY:-lift}]}:{flex:1,paddingTop:area?.top,paddingBottom:lift}}>
     {sheet}
   </View>
 </Modal>;
}
