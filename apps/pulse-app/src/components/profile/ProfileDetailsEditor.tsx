"use client";

import {useRef,useState,type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import type {User,UserData} from '@/core/DataProvider';
import {ActionButton} from '@/components/ui/ActionButton';
import {Field,Input,TextArea} from '@/components/ui/Field';
import s from './ProfileSettings.module.css';

export function ProfileDetailsEditor({user,getToken,onSaved}:{user:User;getToken:()=>string|null;onSaved:(user:UserData)=>void}){
  const {t}=useTranslation();
  const [initial]=useState(()=>({name:user.properties.username,bio:user.properties.bio??''}));
  const [name,setName]=useState(initial.name),[bio,setBio]=useState(initial.bio);
  const [busy,setBusy]=useState(false),[error,setError]=useState(false),pending=useRef(false),nameEdited=useRef(false);
  const username=name.trim(),description=bio.trim(),invalid=nameEdited.current&&username.length<3;
  const canSave=username.length>=3&&username.length<=50&&description.length<=500&&(username!==initial.name.trim()||description!==initial.bio.trim());
  const save=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if(!canSave||pending.current)return;
    const token=getToken();
    pending.current=true;setBusy(true);setError(false);
    try {
      const updated=await user.updateProfile({username,bio:description});
      if(getToken()===token)onSaved(updated);
    }catch{if(getToken()===token)setError(true);}
    finally{pending.current=false;setBusy(false);}
  };
  return <form onSubmit={save} className={s.editorFields} data-testid="profile-details-editor" noValidate>
        <Field label={t('profile.displayName')} error={invalid?t('profile.displayNameTooShort'):undefined}>
          <Input data-testid="profile-edit-name" value={name} onChange={event=>{nameEdited.current=true;setName(event.target.value);setError(false);}} maxLength={50} readOnly={busy}/>
        </Field>
        <Field label={t('profile.bio')}>
          <TextArea data-testid="profile-edit-bio" value={bio} rows={5} onChange={event=>{setBio(event.target.value);setError(false);}} maxLength={500} readOnly={busy}/>
        </Field>
        <ActionButton type="submit" size="large" disabled={!canSave} busy={busy} data-testid="profile-details-save">{t('profileWallet.save')}</ActionButton>
        {error&&<p role="alert" data-testid="profile-details-feedback" className="text-sm text-destructive">{t('profile.updateFailed')}</p>}
  </form>;
}
