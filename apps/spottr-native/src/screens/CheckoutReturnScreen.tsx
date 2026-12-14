import { pageTop } from "../ui/pageLayout";
import { openAccountPage } from '../navigation/accountNavigation';
import { AccentPressable } from '../ui/AccentPressable';
import { ActionIcon } from '../ui/ActionIcon';
﻿import '../checkout/paymentRecoveryStorage';
import { acknowledgeNativePayment, getNativePayment, resolveNativePayment, restoreNativePayments } from '../checkout/nativePayment';
import { canRecheckPayment, canRestartCheckout, confirmPayment, type PaymentResult } from '../checkout/confirmation';
import { purchaseCompletion } from '../checkout/purchaseCompletion';
import { canResumePaymentBrowser, forgetPaymentBrowser, resumePaymentBrowser } from '../checkout/paymentBrowser';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { AlertCircle, ArrowRight, Clock3, Mail, RotateCcw, Ticket, WifiOff } from 'lucide-react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { validCheckoutSession } from '@packages/app-core/checkout/nativeReturn';
import { accountApi, useAuth } from '../auth/AuthProvider';
import { queryClient } from '../data/queries';
import { isEventId } from '../data/events';
import { usePreferences } from '../usePreferences';
import { Text } from '../ui/Text';
import { MotionPressable as Pressable } from '../ui/MotionPressable';
import { colors } from '../ui/theme';
import type { RootParamList } from '../navigation/types';
import { returnToEvent } from '../navigation/returnToEvent';
import {ActionButton as UIActionButton} from '../ui/ActionButton';
import {parseRecoveredCheckout} from '../checkout/recoverCheckout';
import {WEB_URL} from '../config';
import {paymentReturnOrigin} from '../checkout/paymentBrowser';
import { resultPresentation } from '../checkout/resultPresentation';
import { AppSheetScrollView } from '../ui/AppSheetScrollView';

type ReturnStatus = 'checking' | 'invalid' | 'cancelled' | PaymentResult;

export function CheckoutReturnScreen({ route, navigation }: NativeStackScreenProps<RootParamList, 'CheckoutReturn'>) {
  const { ready, user, controller } = useAuth('account');
  const token = controller.getToken();
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const params = route.params ?? {};
    void (async () => {
      const identity = params.nativeOrderId ?? params.sessionId;
      const suppressed = identity ? await resultPresentation.read(user?.id ?? null, identity) : null;
      if (!active || controller.getToken() !== token) return;
      if (suppressed) { navigation.popTo('Tabs', {screen:'Explore'}); return; }
      if (!isEventId(params.eventId)) { navigation.popTo('Tabs', {screen:'Explore'}); return; }
      if (params.nativeOrderId && Platform.OS !== 'web') {
        await restoreNativePayments(user?.id ?? null, token);
        if (!active || controller.getToken() !== token) return;
        const legacy = getNativePayment(params.nativeOrderId, params.eventId, token);
        if (legacy && legacy.presentationVersion !== 2) {
          const result = await resolveNativePayment(legacy, accountApi);
          if (!active || controller.getToken() !== token) return;
          if (result.status !== 'pending') {
            await acknowledgeNativePayment(legacy);
            if (active && controller.getToken() === token) navigation.popTo('Tabs', { screen: 'Explore' });
            return;
          }
        }
      }
      purchaseCompletion.begin(params.eventId, token, params);
      returnToEvent(navigation, params.eventId);
    })().catch(() => { if (active) navigation.popTo('Tabs', {screen:'Explore'}); });
    return () => { active = false; };
  }, [ready, user?.id, token, controller, route.params, navigation]);
  return null;
}

/** Reconciliation lives inside the result host, including bank/cold returns. */
export function CheckoutResultContent({ route, navigation, embedded = false, onDefer, onResult }: NativeStackScreenProps<RootParamList, 'CheckoutReturn'> & { embedded?: boolean; onDefer?: () => void; onResult?: (status: string) => void }) {
  const { eventId = '', sessionId, nativeOrderId, cancelled } = route.params ?? {};
  const { user, controller, ready } = useAuth('account'), { copy } = usePreferences(), safe = useSafeAreaInsets();
  const token = controller.getToken(), focused = useIsFocused();
  const [status, setStatus] = useState<ReturnStatus>('checking'), [attempt, setAttempt] = useState(0);
  const [manualUsed, setManualUsed] = useState(false), manualRequested = useRef(false);
  const [orderId, setOrderId] = useState<string | undefined>();
  const [supportError, setSupportError] = useState(false);
  const [resumeError, setResumeError] = useState(false);
  const lastResume = useRef(0);
  const initialCheck = useRef(true);

  useEffect(() => {
    manualRequested.current = false; initialCheck.current = true; setManualUsed(false); setOrderId(undefined); setSupportError(false); setResumeError(false); lastResume.current = 0;
  }, [eventId, sessionId, nativeOrderId, token]);

  useEffect(() => {
    if (!ready) return;
    if (!isEventId(eventId)) { setStatus('invalid'); return; }
    let active = true;
    const isActive = () => active && controller.getToken() === token;
    setStatus('checking');
    void (async () => {
      if (nativeOrderId && Platform.OS !== 'web') await restoreNativePayments(user?.id ?? null, token);
      if (!isActive()) return;
      const native = nativeOrderId ? getNativePayment(nativeOrderId, eventId, token) : undefined;
      if (nativeOrderId && !isEventId(nativeOrderId)) { setStatus('invalid'); return; }
      if (!native && sessionId === undefined && cancelled === '1') { setStatus('cancelled'); return; }
      if (!native && !nativeOrderId && !validCheckoutSession(sessionId)) { setStatus('invalid'); return; }
      const attempts = initialCheck.current ? 4 : 1;
      initialCheck.current = false;
      let preparedOnly=false;
      const result = await confirmPayment(async () => {
        if(native)return resolveNativePayment(native,accountApi);
        if(nativeOrderId){const recovered=parseRecoveredCheckout(await accountApi('/checkout/recover',{method:'POST',body:{eventId,orderId:nativeOrderId},token}),nativeOrderId,WEB_URL,paymentReturnOrigin());preparedOnly=recovered.status==='pending'&&!recovered.paymentAttempted;return recovered}
        return accountApi('/checkout/reconcile',{method:'POST',body:{eventId,sessionId},token});
      }, isActive, undefined, attempts);
      if (!isActive() || !result) return;
      if(preparedOnly){onDefer?.();returnToEvent(navigation,eventId);return}
      setOrderId(result.orderId ?? native?.session.orderId);
      if (['completed', 'failed', 'refunded'].includes(result.status)) {
        forgetPaymentBrowser(eventId, sessionId, token);
        for (const key of ['tickets', 'orders', 'event']) void queryClient.invalidateQueries({ queryKey: [key] });
      }
      onResult?.(result.status);
      setStatus(native?.cancelRequested && native.status === 'failed' ? 'cancelled' : result.status);
      if (result.status === 'completed') {
        for (const key of ['event-social', 'event-friends', 'social-feed', 'notifications']) void queryClient.invalidateQueries({ queryKey: [key] });
        purchaseCompletion.confirm({ status: result.status, orderId: result.orderId ?? native?.session.orderId }, eventId, token);
      }
    })().catch(() => { if (isActive()) setStatus('unavailable'); });
    return () => { active = false; };
  }, [eventId, sessionId, nativeOrderId, cancelled, attempt, controller, token, user?.id, ready]);

  useEffect(() => {
    if (!focused || !['pending', 'unavailable'].includes(status)) return;
    // Returning from the provider can complete an existing payment after the
    // manual check. It never creates a purchase or consumes the manual retry.
    const resume = () => {
      if (Date.now() - lastResume.current < 30_000) return;
      lastResume.current = Date.now(); setAttempt(value => value + 1);
    };
    if (Platform.OS === 'web') {
      let left = document.visibilityState === 'hidden' || !document.hasFocus();
      const blur = () => { left = true; };
      const focus = () => { if (left && document.visibilityState !== 'hidden') { left = false; resume(); } };
      const visibility = () => document.visibilityState === 'hidden' ? blur() : focus();
      window.addEventListener('blur', blur); window.addEventListener('focus', focus); document.addEventListener('visibilitychange', visibility);
      return () => { window.removeEventListener('blur', blur); window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', visibility); };
    }
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') resume(); });
    return () => subscription.remove();
  }, [focused, status]);

  useEffect(() => () => {
    // The event confirmation now owns acknowledgment of successful purchases.
    // The visible final result owns the durable marker and secure cleanup.
    const entry = nativeOrderId ? getNativePayment(nativeOrderId, eventId, token) : undefined;
    const receipt = purchaseCompletion.getSnapshot();
    if (entry?.status === 'completed' && receipt && receipt.orderId === nativeOrderId && receipt.owner === token) return;
    if (entry) void acknowledgeNativePayment(entry).catch(() => undefined);
  }, [nativeOrderId, eventId, token]);

  const completed = status === 'completed', checking = status === 'checking';
  const canResume = (status === 'pending' || status === 'unavailable') && canResumePaymentBrowser(eventId, sessionId, token);
  const unresolved = ['pending', 'unavailable', 'missing', 'invalid'].includes(status);
  const title = 'checkoutResult.' + (completed ? 'checking' : status) + 'Title';
  const hint = status === 'pending' && manualUsed ? 'checkoutResult.pendingAfterCheckHint'
    : status === 'unavailable' && manualUsed ? 'checkoutResult.unavailableAfterCheckHint' : 'checkoutResult.' + (completed ? 'checking' : status) + 'Hint';
  const acknowledge = () => {
    const entry = nativeOrderId ? getNativePayment(nativeOrderId, eventId, token) : undefined;
    if (entry) void acknowledgeNativePayment(entry).catch(() => undefined);
  };
  const cancelAttempt = () => {
    const entry = nativeOrderId ? getNativePayment(nativeOrderId, eventId, token) : undefined;
    if (!entry || entry.status !== 'pending' || entry.cancelRequested || checking) return;
    entry.cancelRequested = true; setStatus('checking'); setAttempt(value => value + 1);
  };
  const recheck = () => {
    if (!canRecheckPayment(status, manualRequested.current)) return;
    manualRequested.current = true; setManualUsed(true); setStatus('checking'); setAttempt(value => value + 1);
  };
  const contact = () => {
    setSupportError(false);
    void Linking.openURL('mailto:contact@code-lab.ro?subject=' + encodeURIComponent('SPOTTR' + (orderId ? ' · ' + orderId : ''))).catch(() => setSupportError(true));
  };
  const canCancel = nativeOrderId && (status === 'pending' || status === 'unavailable') && getNativePayment(nativeOrderId, eventId, token)?.status === 'pending' && !getNativePayment(nativeOrderId, eventId, token)?.cancelRequested;

  const ResultScroll = embedded ? AppSheetScrollView : ScrollView;
  return <ResultScroll testID="checkout-return" style={s.screen} contentContainerStyle={[s.content, { paddingTop: embedded ? 44 : pageTop(safe.top), paddingBottom: embedded ? 20 : Math.max(28, safe.bottom + 16) }]}>
    <View style={s.card}>

      <Text accessibilityRole="header" style={s.title}>{copy(title)}</Text>
      <Text accessibilityLiveRegion="polite" style={s.hint}>{copy(hint)}</Text>
      <View style={{minHeight:142,justifyContent:"center",paddingVertical:22}}>      <View style={s.icon}>{checking || completed ? <ActivityIndicator size="small" color={colors.accent} /> : status === 'pending' ? <Clock3 size={30} color={colors.accent} /> : status === 'unavailable' ? <WifiOff size={28} color={colors.accent} /> : <AlertCircle size={28} color={colors.accent} />}</View></View>
      {status === 'pending' && Platform.OS === 'web' && !canResume && <Text style={s.providerHint}>{copy('checkoutResult.providerWindowHint')}</Text>}

      {canResume && <UIActionButton testID="checkout-resume-payment" accessibilityRole="button" onPress={() => {
        setResumeError(false); lastResume.current = 0;
        try { if (!resumePaymentBrowser(eventId, sessionId, token)) setResumeError(true); } catch { setResumeError(true); }
      }} style={s.primary}><Text style={s.buttonText}>{copy('checkoutResult.resumePayment')}</Text><ArrowRight size={16} color="white" /></UIActionButton>}
      {resumeError && <Text accessibilityRole="alert" style={s.providerHint}>{copy('checkoutResult.resumeFailed')}</Text>}
      {canRecheckPayment(status, manualUsed) && <Pressable testID="checkout-recheck" accessibilityRole="button" onPress={recheck} style={canResume ? s.secondary : s.primary}><RotateCcw size={16} color="white" /><Text style={s.buttonText}>{copy('feedback.checkAgain')}</Text></Pressable>}
      {unresolved && user && <Pressable testID="checkout-check-tickets" accessibilityRole="button" onPress={() => { onDefer?.(); openAccountPage(navigation, 'Tickets', true); }} style={!canResume && (manualUsed || status === 'missing' || status === 'invalid') ? s.primary : s.secondary}><Ticket size={16} color="white" /><Text style={s.buttonText}>{copy('checkoutResult.checkTickets')}</Text></Pressable>}
      {canRestartCheckout(status) && isEventId(eventId) && <UIActionButton testID="checkout-return-to-event" accessibilityRole="button" onPress={() => { onDefer?.(); acknowledge(); returnToEvent(navigation, eventId); }} style={s.primary}><Text style={s.buttonText}>{copy('checkoutResult.chooseTickets')}</Text><ArrowRight size={16} color="white" /></UIActionButton>}
      {canCancel && <Pressable testID="checkout-cancel-attempt" accessibilityRole="button" onPress={cancelAttempt} style={s.secondary}><Text style={s.secondaryText}>{copy('checkout.cancelPaymentAttempt')}</Text></Pressable>}
      {!checking && !completed && <Pressable testID="checkout-contact-support" accessibilityRole="button" onPress={contact} style={s.secondary}><Mail size={16} color="#ffffffb3" /><Text style={s.secondaryText}>{copy('checkoutResult.contactSupport')}</Text></Pressable>}
      {supportError && <Text selectable accessibilityRole="alert" style={s.deliveryText}>{copy('checkoutResult.supportFallback')} contact@code-lab.ro</Text>}
      <Pressable testID="checkout-back-events" accessibilityRole="button" onPress={() => { onDefer?.(); acknowledge(); navigation.popTo('Tabs', { screen: 'Explore' }); }} style={s.back}><ActionIcon name="back" size={15} color="#ffffff80" /><Text style={s.backText}>{copy('checkoutSuccess.backToEvents')}</Text></Pressable>
    </View>
  </ResultScroll>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.profilePanel }, content: { flexGrow: 1, paddingHorizontal: 24, justifyContent: 'center', alignItems: 'center' },
  card: { width: '100%', maxWidth: 520, padding: 0 },
  icon: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#ff004414', alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  eyebrow: { marginTop: 24, color: colors.accent, textAlign: 'center', textTransform: 'uppercase', fontSize: 11, fontWeight: '700', letterSpacing: 2 },
  title: { color: 'white', textAlign: 'center', fontSize: 28, lineHeight: 33, letterSpacing: -.8, fontWeight: '800', marginTop: 10 },
  hint: { color: '#ffffff8c', textAlign: 'center', fontSize: 14, lineHeight: 22, marginTop: 14 },
  providerHint: { color: '#ffffff66', textAlign: 'center', fontSize: 12, lineHeight: 19, marginTop: 12 },
  primary: { backgroundColor: colors.accent, minHeight: 46, borderRadius: 99, paddingHorizontal: 18, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', marginTop: 24, flexDirection: 'row', gap: 10 },
  secondary: { minHeight: 44, borderRadius: 99, backgroundColor: '#ffffff08', paddingVertical: 12, paddingHorizontal: 18, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 8, marginTop: 12 },
  buttonText: { color: 'white', fontSize: 14, fontWeight: '600', textAlign: 'center', flexShrink: 1 }, secondaryText: { color: '#ffffffb3', fontSize: 13, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  back: { minHeight: 44, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 8, marginTop: 16 }, backText: { color: '#ffffff80', fontSize: 13, fontWeight: '500' },
  delivery: { marginTop: 18, flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, deliveryText: { color: '#ffffff73', fontSize: 12, lineHeight: 19, flexShrink: 1 },
});
