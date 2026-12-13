import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { Copy, Plus } from "lucide-react-native";
import type { DashboardEvent } from "../dashboard/data";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { Text } from "../ui/Text";
import { FlowBack } from "./FlowControls";
import { StudioPages, type PageActions } from "./StudioPages";
import { e, EditorAction, EditorCard, useEditorText } from "./StudioEditorControls";
import { Templates } from "./StudioEditorSteps";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Start = { page: "method" | "templates" } | { page: "form"; source?: string };
type Props = {
  candidates: readonly DashboardEvent[];
  active: boolean;
  template?: boolean;
  exit(): void;
  form(active: boolean, source?: DashboardEvent, previous?: () => void): React.ReactElement;
};

/** Mount the draft only after the method and source are known. Refreshes cannot
 * replace an open blank form with a picker when another event ends. */
export function StudioCreate(props: Props) {
  const [offer] = useState(props.candidates.length > 0);
  if (!offer) return props.form(props.active);
  return <StudioPages<Start> initial={{ page: props.template ? "templates" : "method" }} exit={props.exit}>
    {pages => <StartPage {...props} pages={pages} active={props.active && pages.focused} />}
  </StudioPages>;
}

function StartPage({ candidates, pages, active, form }: Props & { pages: PageActions<Start> }) {
  const { t } = useEditorText();
  const { top, inset, pad, wide } = useFlowLayout();
  const [selected, select] = useState(candidates.length === 1 ? candidates[0]?.id : undefined);
  const { current, back } = pages;
  const boundary = useStudioBack(active && current.page !== "form", back);
  const templates = current.page === "templates";
  const choice = candidates.find(event => event.id === selected);
  const source = current.page === "form" && current.source;
  const edition = source ? candidates.find(event => event.id === source) : undefined;
  if (current.page === "form" && (!source || edition)) return form(active, edition, back);
  return <StudioBackBoundary {...boundary} enabled={active}>
    <View testID="flow-create-start" style={{ flex: 1, backgroundColor: c.bg, paddingTop: top + 4, paddingBottom: inset + 10, paddingHorizontal: pad }}>
      <View style={{ flex: 1, width: "100%", maxWidth: 620, alignSelf: "center" }}>
        <View style={[e.line, { gap: 12, marginBottom: 26 }]}>
          <FlowBack onPress={back} />
          <Text accessibilityRole="header" style={[e.title, { fontSize: wide ? 30 : 23, lineHeight: wide ? 38 : 29 }]}>
            {t(templates ? "useTemplate" : "newEvent")}
          </Text>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingBottom: 18 }}>
          {current.page === "form" ? <Text style={e.label}>{t("blocked")}</Text> : templates ?
            <Templates events={candidates} selected={choice?.id} change={select} /> : <>
              <EditorCard id="flow-start-scratch" label={t("scratch")} hint={t("scratchHint")} icon={Plus} color={c.pink}
                onPress={() => pages.push({ page: "form" })} />
              {!!candidates.length && <EditorCard id="flow-template" label={t("useTemplate")} hint={t("templateHint")} icon={Copy} color={c.pink}
                onPress={() => pages.push({ page: "templates" })} />}
            </>}
        </ScrollView>
        {templates && !!candidates.length && <EditorAction id="flow-advance" label={choice ? t("use", { name: choice.title }) : t("choose")}
          icon={Copy} disabled={!choice} onPress={() => { if (choice) pages.push({ page: "form", source: choice.id }); }} />}
      </View>
    </View>
  </StudioBackBoundary>;
}
