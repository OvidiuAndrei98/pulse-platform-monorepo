import {useChatMatte} from './useChatMatte';
import {Animated,StyleSheet,View,type ViewInstance} from 'react-native';

export const ChatBackdrop=View;

export function ChatEdge({top,height,opacity}:{top?:number;height?:number;opacity:Animated.Value;target:React.RefObject<ViewInstance|null>}) {
 const upper=height!==undefined;
 const maskImage=upper
  ?'linear-gradient(to top,transparent,#00000008 2px,#0000002a 6px,#00000058 10px,#00000089 14px,#000000b7 18px,#000000da 23px,#000000f0 29px,#000000fb 35px,black 42px)'
  :'linear-gradient(transparent,#0000001f 6px,#0000004d 12px,#00000087 20px,#000000c2 28px,#000000ed 35px,black 40px)';
 const matte=useChatMatte();
 const blur=matte?'none':upper?'blur(14px)':'blur(11px)';
 const material={backdropFilter:blur,WebkitBackdropFilter:blur,maskImage,WebkitMaskImage:maskImage,backgroundColor:matte?'#07070b':upper?'#07070bb3':'#07070b6e'};
 return <Animated.View pointerEvents="none" testID={upper?'group-header-fade':'group-dock-fade'} style={[StyleSheet.absoluteFill,material,upper?{height,bottom:undefined}:{top,left:-16,right:-16},{opacity}]}/>;
}
