"use client";

import type {ReactNode} from 'react';
import {ArrowLeft} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {BackLink} from '@/components/BackLink';
import {PageHeader} from '@/components/ui/Surface';
import s from './ProfileSettings.module.css';

export function AccountHeader({title,description,actions,allowBackFrom}: {title:string;description?:string;actions?:ReactNode;allowBackFrom?:(path:string)=>boolean}) {
  const {t}=useTranslation();
  return <div className={s.accountHeader} data-testid="account-header">
    <PageHeader title={title} description={description} actions={actions} leading={
      <BackLink href="/users/me" canReturnTo={allowBackFrom} className={s.accountBack} aria-label={t('common.back')} data-testid="account-back">
        <ArrowLeft size={20} aria-hidden />
      </BackLink>
    }/>
  </div>;
}
