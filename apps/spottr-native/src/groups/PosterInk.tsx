import React,{createContext,useContext} from 'react';
import {paperPoster} from '@packages/app-core/presentation/posterTone';
import {colors} from '../ui/theme';
import {Text} from '../ui/Text';

const darkPoster = {surface:colors.surface,text:colors.text,secondary:colors.muted,control:colors.raised,danger:colors.danger};
export const PosterInk = createContext(darkPoster);
export const getPosterInk = (paper: boolean) => paper ? paperPoster : darkPoster;
export function PosterText(props: React.ComponentProps<typeof Text> & {secondary?: boolean}) {
  const ink = useContext(PosterInk);
  const {secondary,style,...rest} = props;
  return <Text {...rest} style={[style,{color:secondary?ink.secondary:ink.text}]}/>;
}
