import React, { useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { usePreferences } from '../usePreferences';
import { ActionButton } from '../ui/ActionButton';
import { Field } from '../ui/Field';
import { FormInput } from '../ui/FormInput';
import { Feedback } from '../ui/common';

export function ProfileDetailsEditor({initialName,initialBio,onSave,onSaved}:{
  initialName:string;
  initialBio:string;
  onSave:(details:{username:string;bio:string})=>Promise<boolean|undefined>;
  onSaved:()=>void;
}) {
  const {copy}=usePreferences('copy');
  const [initial]=useState(()=>({name:initialName.trim(),bio:initialBio.trim()}));
  const [name,setName]=useState(initialName),[bio,setBio]=useState(initialBio);
  const [busy,setBusy]=useState(false),[error,setError]=useState(false),pending=useRef(false),nameEdited=useRef(false);
  const username=name.trim(),description=bio.trim();
  const invalid=nameEdited.current&&username.length<3;
  const canSave=username.length>=3&&username.length<=50&&description.length<=500&&(username!==initial.name||description!==initial.bio);
  const save=async()=>{
    if(!canSave||pending.current)return;
    pending.current=true;setBusy(true);setError(false);
    try {
      const saved=await onSave({username,bio:description});
      if(saved){Keyboard.dismiss();onSaved();}else if(saved===false)setError(true);
    }catch{setError(true);}
    finally{pending.current=false;setBusy(false);}
  };
  return <View testID="profile-details-editor" style={styles.form}>
      <Field label={copy('profile.displayName')} error={invalid?copy('profile.displayNameTooShort'):undefined}>{props=><FormInput {...props} testID="profile-edit-name" variant="profile" value={name} onChangeText={value=>{nameEdited.current=true;setName(value);setError(false);}} maxLength={50} editable={!busy} />}</Field>
      <Field label={copy('profile.bio')}>{props=><FormInput {...props} testID="profile-edit-bio" variant="profile" value={bio} onChangeText={value=>{setBio(value);setError(false);}} maxLength={500} multiline editable={!busy} style={{minHeight:136}}/>}</Field>
    <ActionButton testID="profile-details-save" size="large" title={copy('profileWallet.save')} disabled={!canSave} busy={busy} onPress={()=>void save()}/>
    {error&&<View testID="profile-details-feedback"><Feedback compact title={copy('profile.updateFailed')}/></View>}
  </View>;
}

const styles=StyleSheet.create({form:{paddingHorizontal:16,paddingTop:14,paddingBottom:16,gap:14}});
