/**
 * Connection state for offline drafts (D7). The app is offline when the browser reports no
 * connection, or when the demo switch "Simulate offline" is on. Records written while offline are
 * kept on the device with `pendingSync` and sent when the connection returns.
 */
import { useEffect, useState } from "react"

const FORCE_KEY = "kfmc-offline-sim"
let forced = typeof localStorage !== "undefined" && localStorage.getItem(FORCE_KEY) === "1"

export const isOnline = () => (typeof navigator === "undefined" || navigator.onLine) && !forced
export const isSimulatedOffline = () => forced

const announce = () => window.dispatchEvent(new Event("kfmc-net"))
export function setSimulatedOffline(on: boolean) {
  forced = on
  localStorage.setItem(FORCE_KEY, on ? "1" : "0")
  announce()
}

if (typeof window !== "undefined") {
  window.addEventListener("online", announce)
  window.addEventListener("offline", announce)
}

/** Re-renders when the connection goes up or down. */
export function useOnline() {
  const [online, setOnline] = useState(isOnline)
  useEffect(() => {
    const update = () => setOnline(isOnline())
    window.addEventListener("kfmc-net", update)
    return () => window.removeEventListener("kfmc-net", update)
  }, [])
  return online
}
