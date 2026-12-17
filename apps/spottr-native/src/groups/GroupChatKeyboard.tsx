import React,{forwardRef} from 'react';
import {ScrollView,View,type ScrollViewInstance,type ScrollViewProps} from 'react-native';
export type GroupChatScrollProps=ScrollViewProps&{bottomInset:number;active?:boolean;onViewportInset?:(top:number)=>void};
export function GroupChatKeyboardProvider({children}:{children:React.ReactNode;bottomInset:number}){return <>{children}</>}
/** Browser viewport owns its keyboard layout; native-only controllers stay native. */
export const GroupChatScrollView=forwardRef<ScrollViewInstance,GroupChatScrollProps>(function GroupChatScrollView({bottomInset:_inset,onViewportInset:_viewport,active:_active,...props},ref){return <ScrollView {...props} ref={ref}/>});
export function GroupComposerDock({children,onDockHeight}:{children:React.ReactNode;bottomInset:number;active?:boolean;onDockHeight?:(height:number)=>void}){
 return <View pointerEvents="box-none" style={{position:'absolute',bottom:0,left:0,right:0,paddingHorizontal:16}}
  onLayout={e=>onDockHeight?.(e.nativeEvent.layout.height)}>{children}</View>;
}
