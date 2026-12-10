/** Language switch (D6) and connection controls (D7) shared by every top bar. */
import { getLang, setLang, t } from "./i18n"
import { isSimulatedOffline, setSimulatedOffline, useOnline } from "./net"

/** English ↔ العربية. Each label is written in its own language so anyone can find their way back. */
export function LangSwitch({ compact }: { compact?: boolean }) {
  const ar = getLang() === "ar"
  return (
    <button
      type="button"
      className={`lang-switch ${compact ? "compact" : ""}`}
      translate="no"
      data-bilingual
      lang={ar ? "en" : "ar"}
      title={ar ? "Switch to English" : "التبديل إلى العربية"}
      aria-label={ar ? "Switch to English" : "التبديل إلى العربية"}
      onClick={() => setLang(ar ? "en" : "ar")}
    >
      {compact ? (ar ? "EN" : "ع") : ar ? "EN" : "ع"}
    </button>
  )
}

/** Shows the connection state; in this demonstration it can also simulate a dropped connection. */
export function NetSwitch({ compact }: { compact?: boolean }) {
  const online = useOnline()
  const simulated = isSimulatedOffline()
  return (
    <button
      type="button"
      className={`net-switch ${online ? "" : "offline"} ${compact || online ? "compact" : ""}`}
      title={online ? t("Simulate a dropped connection (demonstration)") : simulated ? t("Reconnect") : t("No connection — forms are kept on this device")}
      onClick={() => setSimulatedOffline(online)}
    >
      <i />
      {compact || online ? null : t("Offline – will sync")}
    </button>
  )
}
