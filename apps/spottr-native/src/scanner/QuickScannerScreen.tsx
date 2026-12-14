import { ActionIcon } from '../ui/ActionIcon';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Clock3, DoorOpen, MapPin, ShieldCheck } from 'lucide-react-native';
import { gateTime } from '@packages/app-core/studio/gateAccess';
import { Wordmark } from '../ui/Logo';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { usePageInsets } from '../ui/usePageInsets';
import { usePreferences } from '../usePreferences';
import { ApiError } from '../data/http';
import { Feedback, IconButton, Loading } from '../ui/common';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { AdmissionGate, isWrongEdition, type Admission, type ScanSource } from './admission';
import { isConnectivityError, type QuickSession } from './data';
import { scannerApi } from './runtime';
import { ScannerPanel } from './ScannerPanel';
import { watchScannerConnection } from './connection';

// Temporary scanner authorization stays in memory and never replaces account auth.
let cachedSession: QuickSession | undefined;
export function QuickScannerScreen({ route }: { route?: { params?: { token?: string } } }) {
  const { copy, language } = usePreferences(), page = usePageInsets(), navigation = useNavigation<any>(), focused = useIsFocused();
  const { width } = useWindowDimensions();
  const [session, setSession] = useState<QuickSession>(), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [result, setResult] = useState<Admission>(), [retry, setRetry] = useState(0);
  const gate = useRef(new AdmissionGate()), revision = useRef(0), suppliedToken = route?.params?.token;
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => watchScannerConnection(setConnected), []);
  useEffect(() => {
    const version = ++revision.current; setLoading(true); setBusy(false); setError(''); setResult(undefined); setSession(undefined); gate.current = new AdmissionGate();
    void (async () => {
      try {
        const result = suppliedToken ? await scannerApi.quickSession(suppliedToken) : cachedSession;
        if (version !== revision.current) return;
        if (!result || Date.parse(result.expiresAt) <= Date.now()) { cachedSession = undefined; setError(copy('scanner.openActiveLink')); return; }
        cachedSession = result; setSession(result);
        // Remove raw access token from navigation state and web URL after exchange.
        if (suppliedToken) navigation.setParams({ token: undefined });
      } catch { if (version === revision.current) { cachedSession = undefined; setError(copy('scanner.invalidLink')); } }
      finally { if (version === revision.current) setLoading(false); }
    })();
    return () => { revision.current++; };
  }, [suppliedToken, retry]);
  useEffect(() => {
    if (!session) return;
    const check = () => { if (Date.parse(session.expiresAt) <= Date.now()) { cachedSession = undefined; setSession(undefined); setError(copy('scanner.sessionUnavailable')); } };
    const timer = setInterval(check, 1000); return () => clearInterval(timer);
  }, [session]);
  const submit = (hash: string, source: ScanSource = 'manual') => {
    if (!session || !focused) return;
    const version = revision.current;
    void gate.current.run(hash, async () => { setBusy(true); setError(''); setResult(undefined); try { return await scannerApi.quickValidate(session, hash); } finally { if (version === revision.current) setBusy(false); } }, source).then(value => { if (version === revision.current && value) setResult(value); }).catch(cause => {
      if (version !== revision.current) return;
      if (isWrongEdition(cause)) { setResult({ status: 'wrong_event' }); return; }
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) { cachedSession = undefined; setSession(undefined); }
      setError(isConnectivityError(cause) ? (language === 'ro' ? 'Rezultat neconfirmat. Verifică din nou online înainte de acces.' : 'Unconfirmed result. Verify again online before admitting.') : copy(cause instanceof ApiError && (cause.status === 401 || cause.status === 403) ? 'scanner.sessionUnavailable' : 'validation.invalidTicket'));
    });
  };
  const compact = width < 350;
  return <View style={s.page}>
    <ScrollView contentContainerStyle={[s.content, { paddingTop: page.top, paddingHorizontal: page.gutter, paddingBottom: page.bottom + 28 }]}>
      <View style={[s.row, s.brand]}>
        <IconButton label={copy('common.back')} onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Tabs')}>
          <ActionIcon name="back" color="white" size={22} />
        </IconButton>
        <Wordmark width={compact ? 78 : 96} />
        <View style={[s.row, s.badge]}>
          <ShieldCheck size={15} color={colors.muted} />
          <Text style={s.label}>{copy('studioFlow.gateTemporary')}</Text>
        </View>
      </View>
      {loading ? <Loading /> : session ? <>
        <View style={{gap: 8}}>
          <Text accessibilityRole="header" style={s.heading}>{session.eventTitle}</Text>
          {!!session.locationName && <View style={s.row}>
            <MapPin size={16} color={colors.accent} />
            <Text style={[s.label,{fontSize:15}]}>{session.locationName}</Text>
          </View>}
        </View>
        <View style={[s.details, compact && {flexDirection:'column'}]}>
          <View style={[s.column, !compact && {flex:1}]}>
            <View style={s.row}><DoorOpen size={16} color={colors.muted} /><Text style={s.label}>{copy('studioFlow.gateStation')}</Text></View>
            <Text style={s.value}>{session.label}</Text>
          </View>
          <View style={[s.column, !compact && s.divider]}>
            <View style={s.row}><Clock3 size={16} color={colors.muted} /><Text style={s.label}>{copy('studioFlow.gateExpires')}</Text></View>
            <Text style={s.value}>{gateTime(language, session.expiresAt)}</Text>
          </View>
        </View>
        <ScannerPanel key={session.sessionToken} eventTitle={session.eventTitle}
          gateStatus={{ connection: connected === false ? 'offline' : connected ? 'online' : 'checking', quick: true }}
          active={focused} busy={busy} error={error} result={result} onScan={submit} />
      </> : <Feedback title={copy('scanner.sessionUnavailable')} detail={error || copy('scanner.openActiveLink')}
        retry={suppliedToken ? () => setRetry(value => value + 1) : undefined} />}
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  page: { flex:1, backgroundColor:colors.bg },
  content: { width:'100%', maxWidth:540, alignSelf:'center', gap:24 },
  row: { flexDirection:'row', gap:7, alignItems:'center' },
  brand: { flexWrap:'wrap', borderBottomWidth:1, borderBottomColor:colors.line, paddingBottom:18 },
  badge: { marginLeft:'auto', backgroundColor:colors.raised, borderRadius:22, paddingHorizontal:10, paddingVertical:6 },
  heading: { color:colors.text, fontSize:28, lineHeight:34, fontWeight:'700', letterSpacing:-1 },
  label: { fontSize:13, fontWeight:'500', color:'#b9b9c6', flexShrink:1 },
  details: { flexDirection:'row', gap:16, padding:18, borderRadius:16, backgroundColor:colors.raised },
  column: { gap:6, minWidth:0 },
  divider: { flex:1.35, paddingLeft:16, borderLeftWidth:1, borderLeftColor:colors.line },
  value: { color:colors.text, fontSize:15, fontWeight:'600' },
});
