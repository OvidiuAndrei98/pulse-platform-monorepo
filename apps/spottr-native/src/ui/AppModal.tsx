import React from 'react';
import {useEffect,useRef,useState} from 'react';
import {Animated,Easing,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,StyleSheet,View,useWindowDimensions,type ViewInstance} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {X} from 'lucide-react-native';
import {usePreferences} from '../usePreferences';
import {colors,tokens} from './theme';
import {Text} from './Text';
import {ActionButton} from './ActionButton';
import {useReducedMotionPreference} from './useReducedMotionPreference';
export function AppModal({open,onClose,title,children,footer,dismissible=true}:{open:boolean;onClose:()=>void;title:string;children:React.ReactNode;footer?:React.ReactNode;dismissible?:boolean}){
 const {copy}=usePreferences('copy'),reduced=useReducedMotionPreference(),insets=useSafeAreaInsets(),{height}=useWindowDimensions(),close=useRef<ViewInstance>(null);
 return <Modal visible={open} transparent animationType={reduced?'none':'fade'} accessibilityLabel={title} onShow={()=>{if(Platform.OS==='web')close.current?.focus();}} onRequestClose={()=>{if(dismissible)onClose();}} accessibilityViewIsModal>
  <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':'height'} style={[s.backdrop,{paddingTop:Math.max(16,insets.top),paddingBottom:Math.max(16,insets.bottom),paddingLeft:Math.max(16,insets.left),paddingRight:Math.max(16,insets.right)}]}>
   <Pressable accessible={false} disabled={!dismissible} onPress={onClose} style={StyleSheet.absoluteFill}/>
   <View style={[s.panel,{maxHeight:Math.max(0,height-Math.max(16,insets.top)-Math.max(16,insets.bottom))}]} accessibilityLabel={title} accessibilityViewIsModal>
    <View style={s.header}><Text accessibilityRole="header" style={s.title}>{title}</Text><ActionButton ref={close} tone="secondary" accessibilityLabel={copy('common.close')} disabled={!dismissible} onPress={onClose} style={{width:44,paddingHorizontal:10}} icon={<X size={18}/>}/></View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:24,gap:16}} style={{flexShrink:1}}>{children}</ScrollView>
    {footer&&<View style={s.footer}>{footer}</View>}
   </View>
  </KeyboardAvoidingView>
 </Modal>;
}
export function AppSideMenu({open,onClose,title,children}:{open:boolean;onClose:()=>void;title:string;children:React.ReactNode}) {
  const {copy}=usePreferences('copy');
  const reduced=useReducedMotionPreference();
  const insets=useSafeAreaInsets();
  const {width}=useWindowDimensions();
  const panelWidth=Math.min(480,width*0.88);
  const close=useRef<ViewInstance>(null);
  const progress=useRef(new Animated.Value(0)).current;
  const [presented,setPresented]=useState(false);
  const [webEntered,setWebEntered]=useState(false);
  const mounted=useRef(false);
  const web=Platform.OS==='web';

  useEffect(()=>{
    if(open){mounted.current=true;setPresented(true);}
    if(!mounted.current)return;
    if(reduced){
      progress.setValue(open?1:0);
      if(!open){mounted.current=false;setPresented(false);}
      return;
    }
    if(web){
      if(open)return;
      const timer=setTimeout(()=>{mounted.current=false;setPresented(false);},180);
      return ()=>clearTimeout(timer);
    }
    const motion=Animated.timing(progress,{
      toValue:open?1:0,
      duration:open?260:180,
      easing:open?Easing.bezier(0.22,0.8,0.24,1):Easing.inOut(Easing.cubic),
      useNativeDriver:true,
    });
    motion.start(({finished})=>{
      if(finished&&!open){mounted.current=false;setPresented(false);}
    });
    return ()=>motion.stop();
  },[open,progress,reduced,web]);

  useEffect(()=>{
    if(!web)return;
    if(!open){setWebEntered(false);return;}
    if(reduced){setWebEntered(true);return;}

    // Let the web modal paint its closed position before transitioning the panel.
    let enterFrame=0;
    const paintFrame=requestAnimationFrame(()=>{
      enterFrame=requestAnimationFrame(()=>setWebEntered(true));
    });
    return ()=>{
      cancelAnimationFrame(paintFrame);
      cancelAnimationFrame(enterFrame);
    };
  },[open,reduced,web]);

  const webOpen=open&&(reduced||webEntered);
  return <Modal visible={open||presented} transparent animationType="none" accessibilityLabel={title}
    onShow={()=>{if(web)(close.current as unknown as HTMLElement|null)?.focus({preventScroll:true});}} onRequestClose={onClose} accessibilityViewIsModal>
    <View nativeID={web?'spottr-drawer-viewport':undefined} tabIndex={web?-1:undefined} style={s.sideRoot}>
      {web && React.createElement('style', null, webMenuMotion)}
      <Animated.View pointerEvents="none" nativeID={web?(webOpen?'spottr-drawer-scrim-open':'spottr-drawer-scrim-closed'):undefined}
        style={[StyleSheet.absoluteFill,s.sideScrim,!web&&{opacity:reduced?1:progress}]} />
      <Pressable accessible={false} onPress={onClose} style={StyleSheet.absoluteFill} />
      <Animated.View testID="dashboard-side-panel" accessibilityLabel={title} accessibilityViewIsModal
        nativeID={web?(webOpen?'spottr-drawer-panel-open':'spottr-drawer-panel-closed'):undefined}
        style={[s.sidePanel,{width:panelWidth,paddingTop:insets.top,paddingBottom:insets.bottom,paddingRight:insets.right},
          !web&&{transform:[{translateX:reduced?0:progress.interpolate({inputRange:[0,1],outputRange:[panelWidth,0]})}]}]}>
        <View style={s.header}>
          <Text accessibilityRole="header" style={s.title}>{title}</Text>
          <ActionButton ref={close} testID="dashboard-menu-close" tone="secondary" accessibilityLabel={copy('common.close')}
            onPress={onClose} style={{width:44,paddingHorizontal:10}} icon={<X size={18}/>} />
        </View>
        <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:24,gap:16}}>
          {children}
        </ScrollView>
      </Animated.View>
    </View>
  </Modal>;
}
const webMenuMotion=`
#spottr-drawer-viewport{overflow:clip;outline:none}
#spottr-drawer-panel-closed{transform:translateX(100%);transition:transform 180ms ease-in-out}
#spottr-drawer-panel-open{transform:translateX(0);transition:transform 260ms cubic-bezier(.22,.8,.24,1)}
#spottr-drawer-scrim-closed{opacity:0;transition:opacity 180ms ease-out}
#spottr-drawer-scrim-open{opacity:1;transition:opacity 180ms ease-out}
@media(prefers-reduced-motion:reduce){
  #spottr-drawer-panel-open,#spottr-drawer-panel-closed,#spottr-drawer-scrim-open,#spottr-drawer-scrim-closed{transition:none}
}
`;
const s=StyleSheet.create({backdrop:{flex:1,backgroundColor:'#000000b3',justifyContent:'center',alignItems:'center'},panel:{width:'100%',maxWidth:520,flexShrink:1,backgroundColor:colors.overlay,borderRadius:tokens.radius.overlay,borderWidth:1,borderColor:colors.line,overflow:'hidden'},header:{padding:24,paddingBottom:0,flexDirection:'row',gap:12,alignItems:'center'},title:{flex:1,color:colors.text,fontSize:18,lineHeight:25,fontWeight:'700'},footer:{padding:24,paddingTop:12,flexDirection:'row',gap:12,flexWrap:'wrap'},
  sideRoot:{flex:1,alignItems:'flex-end',overflow:'hidden'},
  sideScrim:{backgroundColor:'#000000a6'},
  sidePanel:{height:'100%',backgroundColor:colors.profilePanel,borderLeftWidth:1,borderColor:colors.line},
});
