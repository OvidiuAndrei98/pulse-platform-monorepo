"use client";

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { resources } from "@packages/app-core/i18n/resources";
import { studioEnglish, studioRomanian } from "./studio";

void i18n.use(initReactI18next).init({
  resources: {
    en: { ...resources.en, studio: studioEnglish },
    ro: { ...resources.ro, studio: studioRomanian },
  },
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
});



export default i18n;
