"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ClipboardPaste } from "lucide-react";
import { formatEntryCode, scannerLabels } from "@packages/app-core/tickets/scanner";
import { Input } from "@/components/ui/Field";
import { ActionButton, IconButton } from "@/components/ui/ActionButton";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import s from "@/features/studio/entry.module.css";

export function ScannerManualDialog({ onSubmit, onClose, online }: {
  onSubmit(code: string): void; onClose(): void; online: boolean;
}) {
  const { t, i18n } = useTranslation("studio");
  const ro = i18n.language.startsWith("ro");
  const [value, setValue] = useState("");
  const [failed, fail] = useState(false);
  const title = t("enterCode");
  function change(text: string) {
    fail(false);
    setValue(formatEntryCode(text));
  }
  async function paste() {
    try { change(await navigator.clipboard.readText()); }
    catch { fail(true); }
  }
  return <ModalFrame open sheet onClose={onClose} label={title} className={s.sheet}>
    <ModalHeader title={title} onClose={onClose} />
    <form className={s.manual} onSubmit={event => {
      event.preventDefault();
      if (!value.trim()) return;
      onSubmit(value);
      onClose();
    }}>
      <div className={s.code + " ui-input-shell ui-input-shell--brand"}>
        <Input bare data-dialog-initial-focus data-testid="scanner-code-input" aria-label={title} value={value}
          onChange={event => change(event.target.value)} aria-describedby="code-instructions"
          autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
          enterKeyHint="go" maxLength={128} placeholder="XXXX XXXX XXXX" />
        <IconButton label={ro ? "Lipește" : "Paste"} onClick={paste}><ClipboardPaste size={20} /></IconButton>
      </div>
      <p id="code-instructions">{failed ? (ro ? "Lipește direct în câmp." : "Paste directly into the field.") :
        !online ? scannerLabels(ro).onlineOnly : ro ? "Codul scurt sau codul complet din e-mail." : "Enter the short code or the full code from the email."}</p>
      <ActionButton size="large" data-testid="scanner-validate" type="submit" disabled={!value.trim()}>{t("verify")}</ActionButton>
    </form>
  </ModalFrame>;
}
