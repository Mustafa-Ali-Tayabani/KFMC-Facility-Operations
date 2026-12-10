import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { applyLang, getLang } from './i18n'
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
import { installScrollAffordances } from './ui/hscroll'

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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
)

installScrollAffordances()

import { installDateText } from "./ui/dateText"
installDateText()
