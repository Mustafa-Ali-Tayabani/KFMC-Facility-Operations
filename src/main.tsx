import './demo/clock'
import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { applyLang, getLang } from './i18n'
import './i18n-demo-ar'
import './i18n-r4-support'
import './i18n-r4-housing'
import './i18n-r4-calendar'
import './i18n-r4-fixes'
import './index.css'
import './rtl.css'
import './theme.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/500.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
import './ui/tokens.css'
import './ui/theme-kfmc.css'
import './ui/r4-support.css'
import './ui/r4-housing.css'
import './ui/r4-calendar.css'
import './ui/r4-fixes.css'
import { installScrollAffordances } from './ui/hscroll'
import { demoMode } from './ss-config'
import { needsSeed, seedDemo } from './demo/seed'

/** Re-renders the whole app when the language changes (English ↔ Arabic, LTR ↔ RTL). */
function Root() {
  const [lang, setLang] = useState(getLang)
  useEffect(() => {
    applyLang()
    const change = () => setLang(getLang())
    window.addEventListener('kfmc-lang', change)
    return () => window.removeEventListener('kfmc-lang', change)
  }, [])
  return <App key={lang} />
}

// First visit (or after Reset): build the seeded demo data before anything reads the stores.
if (demoMode() && needsSeed()) seedDemo()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
)

installScrollAffordances()

import { installDateText } from "./ui/dateText"
installDateText()
