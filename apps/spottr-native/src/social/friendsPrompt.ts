import AsyncStorage from '@react-native-async-storage/async-storage';
import {friendsPromptKey} from '@packages/app-core/social/friendsOutings';

const hidden=new Set<string>();

export async function isFriendsPromptHidden(user:string){
  if(hidden.has(user))return true;
  const stored=await AsyncStorage.getItem(friendsPromptKey(user)).catch(()=>null);
  return !!stored||hidden.has(user);
}

export async function hideFriendsPrompt(user:string){
  hidden.add(user);
  await AsyncStorage.setItem(friendsPromptKey(user),'1').catch(()=>undefined);
}
