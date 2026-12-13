"use client";

import { useTranslation } from "react-i18next";
import { wallTime } from "@packages/app-core/events/dateTimeValues";
import { DateTimePicker, TimePicker } from "@/features/events/form/DateTimePicker";
import s from "./choice.module.css";

export function StudioWhen({ label, value, onChange, error, disabled, id }: {
  label:string; value:string; onChange(value:string):void; error?:string; disabled?:boolean; id:string;
}) {
  const { t } = useTranslation();
  const day = value.slice(0,10);
  const time = value.slice(11,16);
  return <fieldset className={s.when} data-testid={"studio-when-"+id} disabled={disabled} aria-label={label}>
    <div>{label}
      <DateTimePicker dateOnly sheetClassName={s.sheet} value={day ? day+"T12:00" : ""} onChange={date=>onChange(date+"T"+(time || "20:00"))}
        label={label} invalid={!!error} placeholder="—" />
    </div>
    <div>{t("datePicker.time")}
      <TimePicker sheetClassName={s.sheet} label={label + ", " + t("datePicker.time")} value={time}
        onChange={next=>onChange((day || wallTime(new Date().toISOString()).slice(0,10))+"T"+next)}/>
    </div>
    {error && <small role="alert">{error}</small>}
  </fieldset>;
}
