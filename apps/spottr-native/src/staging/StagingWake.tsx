import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { drawerDesign } from '@packages/app-core/presentation/drawerDesign';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { API_URL } from '../config';
import { REMOTE_API_URL } from '../config.shared';
import { queryClient } from '../data/queries';
import { simulatorPreview } from '../simulatorPreview';
import { ActionButton } from '../ui/ActionButton';
import { AppSheet } from '../ui/AppSheet';
import { AppSheetScrollView } from '../ui/AppSheetScrollView';
import { Field } from '../ui/Field';
import { FormInput } from '../ui/FormInput';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { useReducedMotionPreference } from '../ui/useReducedMotionPreference';
import { usePreferences } from '../usePreferences';
import { isReady, sendCode, startServer, wakeConfig, WakeError, type WakeConfig, type WakeIssue } from './wake';

export const stagingWake = simulatorPreview
  ? null
  : wakeConfig(
      REMOTE_API_URL,
      API_URL,
      process.env.EXPO_PUBLIC_STAGING_WAKE_API_ID,
      process.env.EXPO_PUBLIC_STAGING_WAKE_CLIENT_ID,
    );

type Props = { config: WakeConfig; active: boolean; unavailable: boolean; retry: () => void };

export function StagingWake({ config, active, unavailable, retry }: Props) {
  const { copy } = usePreferences('copy');
  const [open, setOpen] = useState(false);
  return (
    <>
      {unavailable && (
        <View style={s.card} testID="staging-unavailable">
          <Text style={s.title}>{copy('localHome.wake.offline')}</Text>
          <ActionButton
            title={copy('localHome.wake.start')}
            testID="staging-open"
            onPress={() => setOpen(true)}
          />
          <ActionButton title={copy('localHome.wake.retry')} size="compact" tone="ghost" onPress={retry} />
        </View>
      )}
      {open && <WakeSheet config={config} active={active} onClose={() => setOpen(false)} />}
    </>
  );
}

function WakeSheet({ config, active, onClose }: Omit<Props, 'unavailable' | 'retry'> & { onClose: () => void }) {
  const { copy } = usePreferences('copy');
  const { controller, offline } = useAuth('account');
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotionPreference();
  const [measured, measure] = useState(280 + insets.bottom);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [session, setSession] = useState('');
  const [busy, setBusy] = useState(false);
  const [deadline, setDeadline] = useState(0);
  const [issue, setIssue] = useState<WakeIssue>();
  const [closing, setClosing] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const ready = useRef(false);
  const address = email.trim().toLowerCase();
  const valid = session ? /^\d{6,8}$/.test(code) : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
  const close = () => {
    pending.current?.abort();
    Keyboard.dismiss();
    setClosing(true);
  };
  useEffect(() => () => pending.current?.abort(), []);

  // Don't lose the challenge when the user switches to Mail. Only the health
  // checks pause in background, and returning doesn't repeat the start request.
  useEffect(() => {
    if (!active || closing || !deadline) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const healthy = await isReady(config, abort.signal);
      if (abort.signal.aborted) return;
      if (healthy) {
        ready.current = true;
        setClosing(true);
      } else if (Date.now() >= deadline) {
        setIssue('timeout');
        setDeadline(0);
      } else {
        timer = setTimeout(poll, 5000);
      }
    };
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [active, closing, config, deadline]);

  function closed() {
    onClose();
    if (!ready.current) return;
    if (offline) void controller.refresh().catch(() => {});
    // Recover failed reads (including Home with cached data), never replay mutations.
    void queryClient.invalidateQueries({ predicate: (query) => query.state.status === 'error' });
  }

  async function submit() {
    if (!valid || closing || deadline || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setIssue(undefined);
    Keyboard.dismiss();
    try {
      if (!session) {
        const challenge = await sendCode(config, address, request.signal);
        if (!request.signal.aborted) setSession(challenge);
      } else {
        await startServer(config, address, session, code, request.signal);
        if (!request.signal.aborted) {
          setSession('');
          setDeadline(Date.now() + 180000);
        }
      }
    } catch (error) {
      if (!request.signal.aborted) {
        const reason = error instanceof WakeError ? error.issue : 'unavailable';
        setIssue(reason);
        if (reason !== 'credentials') setSession('');
      }
    } finally {
      pending.current = null;
      if (!request.signal.aborted) {
        setCode('');
        setBusy(false);
      }
    }
  }

  const title = copy('localHome.wake.' + (deadline ? 'waiting' : 'start'));
  return (
    <AppSheet
      open
      closing={closing}
      onClose={closed}
      onRequestClose={close}
      onDismissStart={() => pending.current?.abort()}
      label={copy('common.close')}
      testID="staging-sheet"
      contentSized
      animateOnMount={!reduced}
      height={Math.min(0.9, (drawerDesign.handleAreaHeight + measured) / Math.max(1, height))}
      maxSurfaceWidth={500}
    >
      <AppSheetScrollView keyboardShouldPersistTaps="handled">
        <View onLayout={({ nativeEvent }) => measure(Math.ceil(nativeEvent.layout.height))}>
          <View style={s.heading}>
            <Text style={[s.title, { flex: 1 }]} accessibilityRole="header">
              {title}
            </Text>
            <Pressable
              testID="staging-close"
              accessibilityRole="button"
              accessibilityLabel={copy('common.close')}
              onPress={close}
              style={s.close}
            >
              <X size={20} color={colors.text} />
            </Pressable>
          </View>
          <View style={[s.content, { paddingBottom: Math.max(22, insets.bottom) }]}>
            {deadline ? (
              <View style={s.wait} testID="staging-wait">
                <ActivityIndicator color={colors.accent} />
                <Text style={s.hint} accessibilityLiveRegion="polite">
                  {copy('localHome.wake.waitingHint')}
                </Text>
              </View>
            ) : issue === 'timeout' ? (
              <>
                <Text accessibilityRole="alert" style={s.hint}>
                  {copy('localHome.wake.timeout')}
                </Text>
                <ActionButton
                  title={copy('localHome.wake.retry')}
                  onPress={() => {
                    setIssue(undefined);
                    setDeadline(Date.now() + 180000);
                  }}
                />
              </>
            ) : (
              <>
                <Text style={s.hint}>
                  {session ? copy('localHome.wake.sent', { email: address }) : copy('localHome.wake.hint')}
                </Text>
                <Field
                  label={copy('localHome.wake.' + (session ? 'code' : 'email'))}
                  error={issue && copy('localHome.wake.' + issue)}
                >
                  {(props) =>
                    session ? (
                      <FormInput
                        {...props}
                        key="code"
                        inSheet
                        testID="staging-code"
                        keyboardType="number-pad"
                        autoComplete="one-time-code"
                        textContentType="oneTimeCode"
                        editable={!busy}
                        maxLength={8}
                        value={code}
                        onChangeText={(value) => {
                          setCode(value.replace(/\D/g, ''));
                          setIssue(undefined);
                        }}
                        onSubmitEditing={submit}
                      />
                    ) : (
                      <FormInput
                        {...props}
                        key="email"
                        inSheet
                        testID="staging-email"
                        keyboardType="email-address"
                        autoComplete="email"
                        autoCapitalize="none"
                        autoCorrect={false}
                        editable={!busy}
                        maxLength={254}
                        value={email}
                        onChangeText={(value) => {
                          setEmail(value);
                          setIssue(undefined);
                        }}
                        onSubmitEditing={submit}
                      />
                    )
                  }
                </Field>
                <ActionButton
                  testID="staging-submit"
                  busy={busy}
                  disabled={!valid}
                  title={copy('localHome.wake.' + (session ? 'start' : 'send'))}
                  onPress={submit}
                />
                {!!session && (
                  <ActionButton
                    title={copy('localHome.wake.change')}
                    disabled={busy}
                    tone="ghost"
                    size="compact"
                    onPress={() => {
                      setCode('');
                      setSession('');
                      setIssue(undefined);
                    }}
                  />
                )}
              </>
            )}
          </View>
        </View>
      </AppSheetScrollView>
    </AppSheet>
  );
}

const s = StyleSheet.create({
  card: { padding: 18, gap: 12, marginTop: 16, backgroundColor: colors.surface, borderRadius: 20 },
  heading: { paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center' },
  title: { color: colors.text, fontSize: 19, fontWeight: '700' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 22, paddingTop: 12, gap: 16 },
  hint: { color: colors.muted, fontSize: 15, lineHeight: 22, flexShrink: 1 },
  wait: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
