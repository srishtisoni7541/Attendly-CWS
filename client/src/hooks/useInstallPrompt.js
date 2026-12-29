import { useEffect, useState } from 'react'

export function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState(null)

  useEffect(() => {
    const handleBeforeInstall = (event) => {
      event.preventDefault()
      setPromptEvent(event)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstall)
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
  }, [])

  async function install() {
    if (!promptEvent) return false
    await promptEvent.prompt()
    await promptEvent.userChoice
    setPromptEvent(null)
    return true
  }

  return { promptEvent, install }
}
