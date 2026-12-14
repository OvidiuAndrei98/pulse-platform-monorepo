import React, { useEffect, useRef, useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { Check, CheckCircle2 } from "lucide-react-native";
import { usePreferences } from "../usePreferences";
import { accountApi } from "../auth/AuthProvider";
import { Text } from "../ui/Text";
import { Feedback, Loading } from "../ui/common";
import { e } from "../studio/editorStyles";
import { flowColors as c } from "../studio/flowTheme";
import { Action, Field, useAction } from "./common";
import { AGREEMENT_VERSION, type OrganizerProfile } from "./data";

export type CompanyDraft = { cui: string; name: string; agreement: boolean; retrying: boolean };

export function Company({
  draft,
  inSheet = false,
  profile,
  onAgreement,
  onBusyChange,
  loading = false,
  error = false,
  onRetry,
}: {
  inSheet?: boolean;
  profile?: OrganizerProfile;
  draft?: CompanyDraft;
  onAgreement(draft: CompanyDraft): void;
  onBusyChange?(busy: boolean): void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}) {
  const { copy } = usePreferences(),
    wide = useWindowDimensions().width >= 900 && !inSheet,
    action = useAction();
  const [cui, setCui] = useState(draft?.cui ?? profile?.cui ?? ""),
    [name, setName] = useState(draft?.name ?? profile?.companyName ?? ""),
    [agreement, setAgreement] = useState(draft?.agreement ?? false),
    [retrying, setRetrying] = useState(draft?.retrying ?? false),
    [submitted, setSubmitted] = useState<OrganizerProfile>(),
    [notice, setNotice] = useState("");
  const dirty = useRef(!!draft),
    current = submitted ?? profile;
  useEffect(() => { onBusyChange?.(action.busy); }, [action.busy, onBusyChange]);
  useEffect(() => {
    if (profile && !dirty.current) {
      setCui(profile.cui ?? "");
      setName(profile.companyName ?? "");
    }
  }, [profile]);
  useEffect(() => setSubmitted(undefined), [profile]);
  const submit = () => {
    if (!agreement || !cui.trim() || !name.trim()) return;
    setNotice("");
    void action.run(
      () =>
        accountApi<OrganizerProfile>("/dashboard/organizer/profile", {
          method: "POST",
          body: {
            cui: cui.trim(),
            companyName: name.trim(),
            organizerAgreementVersion: AGREEMENT_VERSION,
          },
        }),
      undefined,
      (updated) => {
        setSubmitted(updated);
        setRetrying(false);
        dirty.current = false;
        setNotice(
          copy(
            updated.verificationStatus === "approved"
              ? "validation.companyApproved"
              : "validation.companySubmitted",
          ),
        );
      },
    );
  };
  if (loading) return <Loading />;
  if (error)
    return <Feedback title={copy("feedback.loadFailed")} retry={onRetry} />;

  const message = notice ? <Text accessibilityLiveRegion="polite" style={[e.text, { color: c.green }]}>{notice}</Text> : null;
  if (current?.isVerified && current.verificationStatus === "approved")
    return <View testID="company-verified" style={[e.line, { gap: 14 }]}>
      <CheckCircle2 size={24} color={c.green} />
      <View style={{ flex: 1, gap: 5 }}>
        <Text style={e.section}>{current.companyName}</Text>
        <Text selectable style={e.label}>{copy("validation.verifiedCompany", { cui: current.cui })}</Text>
        {message}
      </View>
    </View>;

  return <View testID="company-verification" style={{ gap: 20 }}>
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={e.section}>{copy("validation.companyVerification")}</Text>
      <Text style={[e.text, { color: c.muted, fontSize: 14 }]}>{copy("validation.companyHint")}</Text>
    </View>
    {current?.verificationStatus === "pending" && !retrying ? (
      <View testID="company-pending" style={{ gap: 14 }}>
        <Text style={e.strong}>{copy("validation.companyPending")}</Text>
        <Action testID="company-retry" title={copy("validation.verifyAgain")} secondary onPress={() => {
          setCui(current.cui);
          setName(current.companyName);
          setRetrying(true);
          setNotice("");
          action.clear();
        }} />
      </View>
    ) : <>
      <View style={{ flexDirection: wide ? "row" : "column", gap: 16 }}>
        <Field testID="company-cui" label={copy("validation.cui")} value={cui}
          inSheet={inSheet} disabled={action.busy} style={wide ? { flex: 1 } : undefined}
          onChange={value => { dirty.current = true; setCui(value); }} />
        <Field testID="company-name" label={copy("validation.companyName")} value={name}
          inSheet={inSheet} disabled={action.busy} style={wide ? { flex: 1.4 } : undefined}
          onChange={value => { dirty.current = true; setName(value); }} />
      </View>
      <View style={[e.line, { gap: 10, alignItems: "flex-start" }]}>
        <Pressable testID="company-agreement" accessibilityRole="checkbox"
          accessibilityLabel={copy("validation.agreementPrefix") + " " + copy("validation.agreementLink")}
          accessibilityState={{ checked: agreement, disabled: action.busy }} disabled={action.busy}
          onPress={() => setAgreement(!agreement)} hitSlop={8}
          style={{ minHeight: 44, minWidth: 32, alignItems: "center", paddingTop: 1 }}>
          <View style={{ width: 23, height: 23, borderRadius: 12, borderWidth: 1.5, alignItems: "center",
            justifyContent: "center", borderColor: agreement ? c.pink : c.muted, backgroundColor: agreement ? c.pink : "transparent" }}>
            {agreement && <Check size={15} color={c.ink} />}
          </View>
        </Pressable>
        <Text style={[e.text, { flex: 1, fontSize: 14, color: c.muted }]}>
          <Text onPress={action.busy ? undefined : () => setAgreement(!agreement)}>{copy("validation.agreementPrefix")} </Text>
          <Text accessibilityRole="link" testID="company-read" onPress={action.busy ? undefined : () => onAgreement({ cui, name, agreement, retrying })}
            style={e.link}>{copy("validation.agreementLink")}</Text>
          {copy("validation.agreementSuffix")}
        </Text>
      </View>
      <Action testID="company-submit" title={copy("validation.verify")} onPress={submit}
        disabled={action.busy || !agreement || !cui.trim() || !name.trim()} />
    </>}
    {action.feedback}
    {message}
  </View>;
}
