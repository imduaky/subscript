import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import zhCN from "./zh-CN.js";
import enUS from "./en-US.js";

const STORAGE_LANG_KEY = "subscript_lang";

const savedLang =
  typeof localStorage !== "undefined"
    ? localStorage.getItem(STORAGE_LANG_KEY)
    : null;

i18n.use(initReactI18next).init({
  resources: {
    "zh-CN": { translation: zhCN },
    "en-US": { translation: enUS },
  },
  lng: savedLang || "zh-CN",
  fallbackLng: "en-US",
  interpolation: {
    escapeValue: false,
  },
});

export function setAppLanguage(lang) {
  i18n.changeLanguage(lang);
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_LANG_KEY, lang);
  }
}

export default i18n;
