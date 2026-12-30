import { useCallback, useEffect, useRef, useState } from 'react'
import { env } from '../config/env.js'
import { sessionStorage } from '../lib/storage.js'
import { useInstallPrompt } from '../hooks/useInstallPrompt.js'
import '../App.css'

const API_URL = env.apiUrl

async function fetchWithRetry(url, options = {}, attempts = 2) {
  let lastError
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fetch(url, options)
    } catch (error) {
      lastError = error
      if (attempt + 1 < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 800))
      }
    }
  }
  throw lastError
}

function Dialog({ open, title, description, children, onClose, size = 'normal' }) {
  if (!open) return null
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className={`dialog-card ${size === 'large' ? 'dialog-large' : ''}`} role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <div className="dialog-heading">
          <div><h2 id="dialog-title">{title}</h2>{description && <p>{description}</p>}</div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Close dialog">×</button>
        </div>
        {children}
      </section>
    </div>
  )
}

function LoadingButton({ loading, children, loadingText = 'Please wait...', className = 'dialog-primary', ...props }) {
  return (
    <button type="submit" className={className} disabled={loading} {...props}>
      {loading ? <><span className="button-spinner" />{loadingText}</> : children}
    </button>
  )
}

function FloatingVoiceAssistant({ token }) {
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [answer, setAnswer] = useState('')
  const recognitionRef = useRef(null)
  const shouldListenRef = useRef(false)
  const wakeModeRef = useRef(false)
  const wakeActiveRef = useRef(false)
  const speakingRef = useRef(false)
  const lastProcessedRef = useRef('')
  const commandTimerRef = useRef(null)

  const sendCommand = useCallback(async (command) => {
    const normalizedCommand = command.trim().toLowerCase()
    if (!normalizedCommand || normalizedCommand === lastProcessedRef.current) return
    lastProcessedRef.current = normalizedCommand
    if (commandTimerRef.current) window.clearTimeout(commandTimerRef.current)
    commandTimerRef.current = window.setTimeout(() => {
      lastProcessedRef.current = ''
    }, 2500)
    setTranscript(command)
    setAnswer('Thinking...')
    try {
      const response = await fetch(`${API_URL}/api/ai/chat`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: command }),
      })
      const data = await response.json()
      const assistantAnswer = response.ok ? data.answer : data.error
      setAnswer(assistantAnswer)
      if (response.ok && data.action) {
        window.dispatchEvent(new CustomEvent('attendly-voice-action', { detail: data.action }))
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(assistantAnswer)
        speakingRef.current = true
        utterance.onend = () => { speakingRef.current = false }
        utterance.onerror = () => { speakingRef.current = false }
        window.speechSynthesis.speak(utterance)
      }
    } catch {
      setAnswer('Voice assistant could not reach the server.')
    }
  }, [token])

  useEffect(() => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) return undefined

    const recognition = new Recognition()
    recognition.lang = 'en-US'
    recognition.continuous = false
    recognition.interimResults = true
    recognition.onstart = () => setListening(true)
    recognition.onend = () => {
      setListening(false)
      if (shouldListenRef.current) {
        window.setTimeout(() => {
          try {
            recognition.start()
          } catch {
            // Recognition may already be restarting.
          }
        }, 100)
      }
    }
    recognition.onerror = (event) => {
      setListening(false)
      if (event.error === 'not-allowed') {
        setAnswer('Microphone permission denied. Allow microphone access in browser settings.')
      } else if (event.error === 'no-speech') {
        setAnswer('No speech detected. Please try again.')
      } else if (event.error === 'network') {
        setAnswer('Voice recognition network failed. Check your internet connection.')
      } else {
        setAnswer(`Voice recognition stopped: ${event.error}`)
      }
    }
    recognition.onresult = (event) => {
      if (speakingRef.current) return
      let currentTranscript = ''
      let finalTranscript = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index][0].transcript
        currentTranscript += result
        if (event.results[index].isFinal) finalTranscript += result
      }
      setTranscript(currentTranscript.trim())
      if (finalTranscript.trim()) {
        const spoken = finalTranscript.trim()
        const normalized = spoken.toLowerCase().replace(/[?.!]/g, '').replace(/\s+/g, ' ').trim()

        if (wakeModeRef.current) {
          const wakeMatch = normalized.match(/^(?:hey|hi|hello)\s+(?:attendly|attend lee|attendli)\b\s*(.*)$/)
          if (!wakeMatch) {
            if (!wakeActiveRef.current) return
            void sendCommand(spoken)
            return
          }

          wakeActiveRef.current = true
          const command = wakeMatch[1].trim()
          setAnswer("Yes, I'm listening.")
          if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel()
            window.speechSynthesis.speak(new SpeechSynthesisUtterance("Yes, I'm listening"))
          }
          if (command) void sendCommand(command)
          return
        }

        void sendCommand(spoken)
      }
    }
    recognitionRef.current = recognition

    function startRecognition() {
      shouldListenRef.current = true
      wakeModeRef.current = true
      wakeActiveRef.current = false
      if (recognitionRef.current?.abort) recognitionRef.current.abort()
      try {
        recognitionRef.current?.start()
      } catch {
        setAnswer('Voice recognition is already starting. Please try again.')
      }
    }
    window.addEventListener('attendly-activate-voice', startRecognition)
    return () => {
      window.removeEventListener('attendly-activate-voice', startRecognition)
      recognition.abort()
    }
  }, [sendCommand])

  function toggleListening() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) {
      setAnswer('Voice recognition needs Chrome or Edge over HTTPS.')
      return
    }
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') {
      setAnswer('Voice recognition requires an HTTPS website.')
      return
    }
    if (listening) {
      shouldListenRef.current = false
      wakeModeRef.current = false
      wakeActiveRef.current = false
      recognitionRef.current?.stop()
      return
    }
    setTranscript('')
    setAnswer('')
    shouldListenRef.current = true
    wakeModeRef.current = true
    wakeActiveRef.current = false
    if (!navigator.mediaDevices?.getUserMedia) {
      try {
        recognitionRef.current?.start()
      } catch {
        setAnswer('Could not start the microphone. Check browser permission.')
      }
      return
    }

    navigator.mediaDevices.getUserMedia({ audio: true })
      .then((stream) => {
        stream.getTracks().forEach((track) => track.stop())
        try {
          recognitionRef.current?.start()
        } catch {
          setAnswer('Microphone is already active. Tap the mic again.')
        }
      })
      .catch((error) => {
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
          setAnswer('Microphone permission denied. Allow microphone access in browser settings, then reload the page.')
        } else if (error.name === 'NotFoundError') {
          setAnswer('No microphone was found. Connect or enable a microphone.')
        } else if (error.name === 'NotReadableError') {
          setAnswer('Microphone is busy or unavailable in another app.')
        } else {
          setAnswer('Could not access the microphone. Check browser and device settings.')
        }
      })
  }

  return (
    <aside className={`floating-voice ${answer ? 'has-answer' : ''}`} aria-live="polite">
      {(transcript || answer) && (
        <div className="floating-voice-result">
          {transcript && <small>You: {transcript}</small>}
          {answer && <p>{answer}</p>}
        </div>
      )}
      <button
        type="button"
        className={`floating-voice-button ${listening ? 'listening' : ''}`}
        onClick={toggleListening}
        aria-label={listening ? 'Stop voice assistant' : 'Start voice assistant'}
        title="Wake word: Hey Attendly"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8" />
        </svg>
      </button>
    </aside>
  )
}

function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const response = await fetchWithRetry(`${API_URL}/api/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      sessionStorage.set({ token: data.token, user: data.user })
      onLogin(data.token, data.user)
    } catch (loginError) {
      const message = loginError instanceof TypeError
        ? 'Network failed. Internet aur live backend URL check karo.'
        : loginError.message || 'Unable to log in.'
      setError(message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="login-layout min-h-[100dvh] px-4 sm:px-6">
      <section className="login-card">
        <div className="login-brand">
          <div className="brand-mark">
            <svg viewBox="0 0 24 24"><path d="M4 20V8l8-4 8 4v12M8 20v-6h8v6M8 10h.01M12 10h.01M16 10h.01"/></svg>
          </div>
          <span>Attend<span>ly</span></span>
        </div>
        <h1>Welcome back</h1>
        <p>Sign in to your attendance account</p>
        <form onSubmit={handleSubmit}>
          <label htmlFor="username">Username or employee ID</label>
          <input id="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Enter your username" autoComplete="username" />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" autoComplete="current-password" />
          {error && <div className="login-error">{error}</div>}
          <button type="submit" disabled={loading}>
            {loading ? 'Please wait...' : 'Sign in'}
          </button>
        </form>
      </section>
    </main>
  )
}

function AIAssistant({ token, compact = false }) {
  const [insights, setInsights] = useState(null)
  const [message, setMessage] = useState('')
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(true)
  const [chatLoading, setChatLoading] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const recognitionRef = useRef(null)

  useEffect(() => {
    async function loadInsights() {
      try {
        const response = await fetch(`${API_URL}/api/ai/insights`, {
          credentials: 'include',
          headers: { Authorization: `Bearer ${token}` },
        })
        if (response.ok) setInsights((await response.json()).insights)
      } finally {
        setLoading(false)
      }
    }
    loadInsights()
  }, [token])

  const askAI = useCallback(async (command) => {
    const spokenMessage = typeof command === 'string' ? command : message
    if (!spokenMessage.trim()) return
    setChatLoading(true)
    setAnswer('')
    try {
      const response = await fetch(`${API_URL}/api/ai/chat`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: spokenMessage }),
      })
      const data = await response.json()
      const assistantAnswer = response.ok ? data.answer : data.error
      setAnswer(assistantAnswer)
      if (response.ok && data.action) {
        window.dispatchEvent(new CustomEvent('attendly-voice-action', { detail: data.action }))
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && assistantAnswer) {
        window.speechSynthesis.cancel()
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(assistantAnswer))
      }
    } catch {
      setAnswer('AI assistant could not reach the server.')
    } finally {
      setChatLoading(false)
    }
  }, [message, token])

  useEffect(() => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) return undefined

    const recognition = new Recognition()
    recognition.lang = 'en-US'
    recognition.interimResults = true
    recognition.continuous = false
    recognition.onresult = (event) => {
      let transcript = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        transcript += event.results[index][0].transcript
        if (event.results[index].isFinal) {
          const finalTranscript = transcript.trim()
          setMessage(finalTranscript)
          askAI(finalTranscript)
        }
      }
    }
    recognition.onend = () => setIsListening(false)
    recognition.onerror = () => setIsListening(false)
    recognitionRef.current = recognition
    return () => recognition.abort()
  }, [askAI])

  function toggleListening() {
    if (!recognitionRef.current) {
      setAnswer('Voice recognition is not supported in this browser. Use Chrome or Edge.')
      return
    }
    if (isListening) {
      recognitionRef.current.stop()
      setIsListening(false)
      return
    }
    setMessage('')
    try {
      recognitionRef.current.start()
      setIsListening(true)
    } catch {
      setIsListening(false)
    }
  }

  return (
    <section className={`ai-card ${compact ? 'compact' : ''}`}>
      <div className="ai-card-heading">
        <div><span className="ai-spark">✦</span><div><p>AI attendance assistant</p><h2>{loading ? 'Analyzing...' : 'Smart insights'}</h2></div></div>
        {insights?.aiEnabled && <span className="ai-live-pill">AI live</span>}
      </div>
      {loading ? (
        <p className="ai-loading">Checking recent records...</p>
      ) : insights ? (
        <>
          <p className="ai-summary">{insights.summary}</p>
          {insights.anomalies?.length > 0 && (
            <div className="ai-anomalies">
              {insights.anomalies.slice(0, compact ? 2 : 4).map((item, index) => (
                <div key={`${item.type}-${index}`} className={`ai-anomaly ${item.severity}`}>
                  <strong>{item.type}</strong><span>{item.message}</span>
                </div>
              ))}
            </div>
          )}
          <form
            className="ai-chat"
            onSubmit={(event) => {
              event.preventDefault()
              askAI(message)
            }}
          >
            <input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Try: find today's attendance"
              aria-label="Ask AI assistant"
            />
            <button
              type="button"
              className={`voice-button ${isListening ? 'listening' : ''}`}
              onClick={toggleListening}
              aria-label={isListening ? 'Stop voice assistant' : 'Start voice assistant'}
              title={isListening ? 'Listening...' : 'Speak a command'}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8" />
              </svg>
            </button>
            <button type="submit" disabled={chatLoading}>{chatLoading ? '...' : 'Ask'}</button>
          </form>
          {answer && <p className="ai-answer"><span>AI</span>{answer}</p>}
        </>
      ) : (
        <p className="ai-loading">Insights are unavailable right now.</p>
      )}
    </section>
  )
}

function Clock() {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="clock">
      <strong>{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
      <span>{now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</span>
    </div>
  )
}

function Topbar({ user, onLogout, onInstall, onProfile, profileOpen, onAI, aiOpen, onDashboard, onBranches, branchesOpen, onRequests, requestsOpen, dashboardOpen, standalone }) {
  return (
    <nav className="topbar px-4 sm:px-10">
      <div className="brand">
        <div className="brand-mark"><svg viewBox="0 0 24 24"><path d="M4 20V8l8-4 8 4v12M8 20v-6h8v6M8 10h.01M12 10h.01M16 10h.01"/></svg></div>
        <span>Attend<span>ly</span></span>
      </div>
      <div className="sidebar-navigation" aria-label="Main navigation">
        <button type="button" className={dashboardOpen ? 'active' : ''} onClick={onDashboard}>
          <span>⌂</span> Dashboard
        </button>
        {user.role === 'admin' && (
          <button type="button" className={branchesOpen ? 'active' : ''} onClick={onBranches}>
            <span>▦</span> Branches
          </button>
        )}
        <button type="button" className={requestsOpen ? 'active' : ''} onClick={onRequests}>
          <span>✓</span> Requests
        </button>
        <button type="button" className={aiOpen ? 'active' : ''} onClick={onAI}>
          <span>✦</span> AI
        </button>
        <button type="button" className={profileOpen ? 'active' : ''} onClick={onProfile}>
          <span>◉</span> Profile
        </button>
      </div>
      <div className="topbar-actions">
        <button
          type="button"
          className={`profile-nav-button ${profileOpen ? 'active' : ''}`}
          onClick={onProfile}
        >
          Profile
        </button>
        {!standalone && (
          <button type="button" className="install-button" onClick={onInstall}>
            Install app
          </button>
        )}
        <div className="topbar-avatar">{user.name.charAt(0).toUpperCase()}</div>
        <button type="button" className="logout-button" onClick={onLogout}>Logout</button>
      </div>
    </nav>
  )
}

function EmployeeProfile({ user, token, onBack, onAI }) {
  const [profile, setProfile] = useState(user)
  const [loading, setLoading] = useState(true)
  const [summary, setSummary] = useState({ streak: 0, reliability: 100, monthlyCheckIns: 0 })

  useEffect(() => {
    async function loadProfile() {
      try {
        const [response, summaryResponse] = await Promise.all([
          fetch(`${API_URL}/api/auth/me`, { credentials: 'include', headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/api/attendance/summary/me`, { credentials: 'include', headers: { Authorization: `Bearer ${token}` } }),
        ])
        if (response.ok) setProfile((await response.json()).user)
        if (summaryResponse.ok) setSummary((await summaryResponse.json()).summary)
      } finally {
        setLoading(false)
      }
    }
    loadProfile()
  }, [token])

  return (
    <main className="profile-layout">
      <section className="profile-page-card">
        <div className="profile-cover employee-cover">
          <span>MY ACCOUNT</span>
        </div>
        <div className="profile-content">
          <div className="profile-identity-row">
            <div className="profile-3d-avatar">{profile.name?.charAt(0).toUpperCase()}<span /></div>
            <div className="profile-identity-copy">
              <p>Employee profile</p>
              <h1>{profile.name}</h1>
              <div className="profile-status-row"><span className="profile-role-pill">{profile.role}</span><span className="profile-active-status"><i /> Active</span></div>
            </div>
            <div className="profile-action-buttons">
              <button type="button" className="profile-ai-button" onClick={onAI}>✦ AI Insights</button>
              <button type="button" className="profile-back-button" onClick={onBack}>← Back to attendance</button>
            </div>
          </div>
          <div className="profile-stats-row">
            <article><span className="profile-stat-icon">🔥</span><div><strong>{summary.streak}</strong><small>Day streak</small></div></article>
            <article><span className="profile-stat-icon">◎</span><div><strong>{summary.reliability}%</strong><small>Reliability</small></div></article>
            <article><span className="profile-stat-icon">✓</span><div><strong>{summary.monthlyCheckIns}</strong><small>This month</small></div></article>
          </div>
          <div className="profile-section-grid">
            <section className="profile-detail-card">
              <div className="profile-section-heading"><div><p>Account</p><h2>Personal information</h2></div></div>
              <div className="profile-detail-list">
                <div><span>Full name</span><strong>{loading ? 'Loading...' : profile.name}</strong></div>
                <div><span>Username</span><strong>{loading ? 'Loading...' : profile.username}</strong></div>
                <div><span>Account role</span><strong>Employee</strong></div>
                <div><span>Account status</span><strong className="active-text">Active</strong></div>
              </div>
            </section>
            <section className="profile-detail-card profile-summary-card">
              <div className="profile-section-heading"><div><p>Overview</p><h2>Attendance insights</h2></div></div>
              <div className="profile-progress-list">
                <div><div><span>Reliability score</span><strong>{summary.reliability}%</strong></div><i><b style={{ width: `${summary.reliability}%` }} /></i></div>
                <div><div><span>Monthly attendance</span><strong>{summary.monthlyCheckIns} check-ins</strong></div><i><b style={{ width: `${Math.min(100, summary.monthlyCheckIns * 4)}%` }} /></i></div>
              </div>
              <div className="profile-tip"><span>✦</span><div><strong>Great consistency</strong><p>Keep your office check-ins and breaks accurate.</p></div></div>
            </section>
          </div>
        </div>
      </section>
    </main>
  )
}

function AdminProfile({ user, token, onBack, onAI }) {
  const [profile, setProfile] = useState(user)
  const [loading, setLoading] = useState(true)
  const [employeeCount, setEmployeeCount] = useState(0)

  useEffect(() => {
    async function loadProfile() {
      try {
        const [profileResponse, employeeResponse] = await Promise.all([
          fetch(`${API_URL}/api/auth/me`, { credentials: 'include', headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL}/api/auth/employees`, { credentials: 'include', headers: { Authorization: `Bearer ${token}` } }),
        ])
        if (profileResponse.ok) setProfile((await profileResponse.json()).user)
        if (employeeResponse.ok) setEmployeeCount((await employeeResponse.json()).employees.length)
      } finally {
        setLoading(false)
      }
    }
    loadProfile()
  }, [token])

  return (
    <main className="profile-layout">
      <section className="profile-page-card">
        <div className="profile-cover admin-cover">
          <span>ADMIN ACCOUNT</span>
        </div>
        <div className="profile-content">
          <div className="profile-identity-row">
            <div className="profile-3d-avatar admin-avatar">{profile.name?.charAt(0).toUpperCase()}<span /></div>
            <div className="profile-identity-copy">
              <p>Administrator profile</p>
              <h1>{profile.name}</h1>
              <div className="profile-status-row"><span className="profile-role-pill admin">Admin</span><span className="profile-active-status"><i /> Active</span></div>
            </div>
            <div className="profile-action-buttons">
              <button type="button" className="profile-ai-button" onClick={onAI}>✦ AI Insights</button>
              <button type="button" className="profile-back-button" onClick={onBack}>← Back to dashboard</button>
            </div>
          </div>
          <div className="profile-stats-row admin-profile-stats">
            <article><span className="profile-stat-icon">👥</span><div><strong>{employeeCount}</strong><small>Employees</small></div></article>
            <article><span className="profile-stat-icon">◆</span><div><strong>Full</strong><small>Access level</small></div></article>
            <article><span className="profile-stat-icon">✓</span><div><strong>Active</strong><small>Account status</small></div></article>
          </div>
          <div className="profile-section-grid">
            <section className="profile-detail-card">
              <div className="profile-section-heading"><div><p>Account</p><h2>Administrator details</h2></div></div>
              <div className="profile-detail-list">
                <div><span>Full name</span><strong>{loading ? 'Loading...' : profile.name}</strong></div>
                <div><span>Username</span><strong>{loading ? 'Loading...' : profile.username}</strong></div>
                <div><span>Account role</span><strong>Administrator</strong></div>
                <div><span>Access level</span><strong className="active-text">Full access</strong></div>
              </div>
            </section>
            <section className="profile-detail-card profile-summary-card">
              <div className="profile-section-heading"><div><p>Workspace</p><h2>Management overview</h2></div></div>
              <div className="profile-progress-list">
                <div><div><span>Employee accounts</span><strong>{employeeCount} managed</strong></div><i><b style={{ width: `${Math.min(100, employeeCount * 10)}%` }} /></i></div>
                <div><div><span>Dashboard access</span><strong>Enabled</strong></div><i><b style={{ width: '100%' }} /></i></div>
              </div>
              <div className="profile-tip"><span>◆</span><div><strong>Administrator workspace</strong><p>You can manage employees and review attendance.</p></div></div>
            </section>
          </div>
        </div>
      </section>
    </main>
  )
}

function EmployeeView({ notify, user, token }) {
  const [status, setStatus] = useState(() => navigator.geolocation ? 'idle' : 'error')
  const [message, setMessage] = useState(() =>
    navigator.geolocation ? 'Waiting for your location' : 'Location services are not supported by this browser.',
  )
  const [distance, setDistance] = useState(null)
  const [profile, setProfile] = useState(user)
  const [ownRecords, setOwnRecords] = useState([])
  const [profileLoading, setProfileLoading] = useState(true)
  const [liveLocation, setLiveLocation] = useState(null)
  const [, setBreaks] = useState([])
  const [activeBreak, setActiveBreak] = useState(null)
  const [breakLoading, setBreakLoading] = useState('')
  const [breakElapsed, setBreakElapsed] = useState(0)
  const [summary, setSummary] = useState({
    totalCheckIns: 0,
    monthlyCheckIns: 0,
    streak: 0,
    reliability: 100,
  })
  const sentToday = useRef(false)

  useEffect(() => {
    async function loadProfile() {
      try {
        const requestOptions = { credentials: 'include', headers: { Authorization: `Bearer ${token}` } }
        const [profileResponse, attendanceResponse, breaksResponse, summaryResponse] = await Promise.all([
          fetch(`${API_URL}/api/auth/me`, requestOptions),
          fetch(`${API_URL}/api/attendance/me`, requestOptions),
          fetch(`${API_URL}/api/breaks/me`, requestOptions),
          fetch(`${API_URL}/api/attendance/summary/me`, requestOptions),
        ])
        if (profileResponse.ok) setProfile((await profileResponse.json()).user)
        if (attendanceResponse.ok) setOwnRecords((await attendanceResponse.json()).records)
        if (summaryResponse.ok) setSummary((await summaryResponse.json()).summary)
        if (breaksResponse.ok) {
          const breakData = await breaksResponse.json()
          setBreaks(breakData.breaks)
          const active = breakData.breaks.find((record) => !record.endedAt)
          if (active) setActiveBreak(active)
        }
      } finally {
        setProfileLoading(false)
      }
    }
    loadProfile()
  }, [token])

  useEffect(() => {
    if (!navigator.geolocation) {
      return
    }
    const watchId = navigator.geolocation.watchPosition(
      async ({ coords }) => {
        setLiveLocation({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
        })
        if (sentToday.current) return
        try {
          const response = await fetch(`${API_URL}/api/attendance/check-in`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              employeeName: user.name,
              latitude: coords.latitude,
              longitude: coords.longitude,
              accuracy: coords.accuracy,
            }),
          })
          const data = await response.json()
          if (!response.ok) {
            setStatus('outside')
            setDistance(data.distance ?? null)
            setMessage(data.reason === 'LOW_LOCATION_ACCURACY'
              ? 'GPS accuracy is too low for the 15 m geofence. Enable high-accuracy location.'
              : data.error)
            return
          }
          sentToday.current = true
          setStatus('checked')
          setDistance(data.record.distance)
          setMessage(data.alreadyCheckedIn ? 'You have already checked in today.' : 'Attendance marked successfully!')
          notify('Attendance status updated')
        } catch {
          setStatus('error')
          setMessage('Cannot reach the server. Please try again.')
        }
      },
      (error) => {
        setStatus('error')
        setMessage(error.code === 1 ? 'Please allow location access to continue.' : 'Unable to read your location.')
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    )
    return () => navigator.geolocation.clearWatch(watchId)
  }, [notify, token, user.name])

  useEffect(() => {
    if (!activeBreak) {
      return
    }
    const updateElapsed = () => {
      setBreakElapsed(Math.max(0, Math.floor((Date.now() - new Date(activeBreak.startedAt).getTime()) / 1000)))
    }
    const timer = window.setInterval(updateElapsed, 1000)
    return () => window.clearInterval(timer)
  }, [activeBreak])

  async function toggleBreak(type) {
    setBreakLoading(type)
    try {
      const action = activeBreak?.type === type ? 'end' : 'start'
      const response = await fetch(`${API_URL}/api/breaks/${action}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ type }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      if (action === 'start') {
        setActiveBreak(data.breakRecord)
        setBreakElapsed(0)
        notify(`${type} break started`)
      } else {
        setActiveBreak(null)
        setBreakElapsed(0)
        setBreaks((current) => current.map((record) =>
          record._id === data.breakRecord._id ? data.breakRecord : record,
        ))
        notify(`${type} break ended`)
      }
    } catch (error) {
      notify(error.message || 'Could not update break')
    } finally {
      setBreakLoading('')
    }
  }

  return (
    <main className="employee-layout">
      <section className="employee-card">
        <div className="employee-page-header">
          <div>
            <p className="eyebrow">Attendance workspace</p>
            <h1>Good morning, {profile.name}</h1>
          </div>
          <Clock />
        </div>
        <div className="employee-card-header">
          <div className="live-employee-identity">
            <div className={`live-avatar ${status}`}>
              {profile.name.charAt(0).toUpperCase()}
              <span className="live-presence-dot" />
            </div>
            <div>
              <strong>{profile.name}</strong>
              <span className="live-status-label">
                <i /> {status === 'checked' ? 'Checked in live' : status === 'outside' ? 'Outside office area' : 'Location live'}
              </span>
            </div>
          </div>
          <span className={`employee-status-chip ${status}`}>
            {status === 'checked' ? 'Present' : status === 'outside' ? 'Outside geofence' : 'Tracking'}
          </span>
        </div>
        <div className="employee-dashboard-grid">
          <div className="employee-location-column">
            <div className={`location-visual ${status}`}>
              <div className="radar-ring ring-one" />
              <div className="radar-ring ring-two" />
              <div className="location-icon">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.1 7-12A7 7 0 1 0 5 9c0 5.9 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/></svg>
              </div>
            </div>
            <h1>Mark attendance</h1>
            <p className="employee-subtitle">Stay inside the 15 m office radius.</p>
          </div>
          <div className="employee-status-column">
            <div className={`status-box ${status}`}>
              <span className="status-dot" />
              <div>
                <strong>{status === 'checked' ? 'Checked in' : status === 'outside' ? 'Outside geofence' : 'Location tracking'}</strong>
                <p>{message}</p>
                {distance !== null && <p className="distance">{distance} m away</p>}
              </div>
            </div>
            {liveLocation && (
              <div className="live-location-card">
                <div className="live-location-heading">
                  <span><i /> Live location</span>
                  <strong>± {Math.round(liveLocation.accuracy)} m</strong>
                </div>
                <div className="live-coordinates">
                  <span>{liveLocation.latitude.toFixed(6)}</span>
                  <span>{liveLocation.longitude.toFixed(6)}</span>
                </div>
              </div>
            )}
            <button type="button" className="employee-request-action" onClick={() => window.dispatchEvent(new CustomEvent('attendly-open-requests'))}>
              <span>✓</span>
              <div><strong>Leave & Half-day</strong><small>View or submit requests</small></div>
              <b>›</b>
            </button>
          </div>
        </div>
        <div className="insight-grid">
          <div className="insight-card">
            <span className="insight-icon">🔥</span>
            <div><strong>{summary.streak} day</strong><small>Attendance streak</small></div>
          </div>
          <div className="insight-card">
            <span className="insight-icon">◎</span>
            <div><strong>{summary.reliability}%</strong><small>Check-in reliability</small></div>
          </div>
          <div className="insight-card">
            <span className="insight-icon">✓</span>
            <div><strong>{summary.monthlyCheckIns}</strong><small>This month</small></div>
          </div>
        </div>
        <div className="break-panel">
          <div className="break-panel-heading">
            <div>
              <strong>Break center</strong>
              <span>{activeBreak ? `${activeBreak.type} break in progress` : 'Take a short break'}</span>
            </div>
            {activeBreak && (
              <div className="break-timer">
                {String(Math.floor(breakElapsed / 60)).padStart(2, '0')}:
                {String(breakElapsed % 60).padStart(2, '0')}
              </div>
            )}
          </div>
          <div className="break-actions">
            {['Lunch', 'Tea'].map((type) => {
              const isActive = activeBreak?.type === type
              return (
                <button
                  type="button"
                  key={type}
                  className={`break-button ${isActive ? 'active' : ''}`}
                  disabled={Boolean(activeBreak && !isActive) || breakLoading === type}
                  onClick={() => toggleBreak(type)}
                >
                  <span>{type === 'Lunch' ? '🍽' : '☕'}</span>
                  <div><strong>{isActive ? 'End break' : `Start ${type.toLowerCase()}`}</strong><small>{type} break</small></div>
                  {breakLoading === type && <i className="break-spinner" />}
                </button>
              )
            })}
          </div>
        </div>
        <AIAssistant token={token} compact />
        <div className="employee-profile">
          <div className="profile-heading">
            <strong>My profile</strong>
            <span>{profileLoading ? 'Loading...' : profile.role}</span>
          </div>
          <div className="profile-details">
            <div><small>Name</small><strong>{profile.name}</strong></div>
            <div><small>Username</small><strong>{profile.username}</strong></div>
            <div><small>My check-ins</small><strong>{ownRecords.length}</strong></div>
          </div>
        </div>
      </section>
    </main>
  )
}

function RequestView({ token, role, onToast }) {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [submittingRequest, setSubmittingRequest] = useState(false)
  const [submittingDecision, setSubmittingDecision] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [type, setType] = useState('Leave')
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const [decisionDialog, setDecisionDialog] = useState(null)
  const [decisionStatus, setDecisionStatus] = useState('Approved')
  const [adminNote, setAdminNote] = useState('')

  const loadRequests = useCallback(async () => {
    setLoading(true)
    try {
      const response = await fetch(`${API_URL}/api/attendance-requests`, {
        credentials: 'include',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) throw new Error('Could not load requests.')
      setRequests((await response.json()).requests)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timer = window.setTimeout(loadRequests, 0)
    return () => window.clearTimeout(timer)
  }, [loadRequests])

  async function submitRequest(event) {
    event.preventDefault()
    setMessage('')
    setSubmittingRequest(true)
    try {
      const response = await fetch(`${API_URL}/api/attendance-requests`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ type, fromDate, toDate: type === 'Half-day' ? fromDate : toDate, reason }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setDialogOpen(false)
      setReason('')
      setMessage('Request submitted. Waiting for admin approval.')
      onToast?.('Leave/Half-day request submitted')
      await loadRequests()
    } catch (error) {
      setMessage(error.message)
      onToast?.(error.message)
    } finally {
      setSubmittingRequest(false)
    }
  }

  async function submitDecision(event) {
    event.preventDefault()
    setMessage('')
    const requestId = decisionDialog?.id || decisionDialog?._id
    if (!requestId) {
      setMessage('Could not identify this request. Reload and try again.')
      onToast?.('Could not identify this request')
      return
    }
    setSubmittingDecision(true)
    try {
      const response = await fetch(`${API_URL}/api/attendance-requests/${requestId}/decision`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: decisionStatus, adminNote }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setDecisionDialog(null)
      setAdminNote('')
      setMessage(`Request ${decisionStatus.toLower()} successfully.`)
      onToast?.(`Request ${decisionStatus.toLower()} successfully`)
      await loadRequests()
    } catch (error) {
      setMessage(error.message)
      onToast?.(error.message)
    } finally {
      setSubmittingDecision(false)
    }
  }

  const pending = requests.filter((request) => request.status === 'Pending')

  return (
    <main className="admin-layout">
      <header className="admin-header">
        <div><p className="eyebrow">{role === 'admin' ? 'Approval center' : 'My requests'}</p><h1>Leave & Half-day</h1></div>
        {role === 'employee' && <button type="button" className="refresh-button" onClick={() => setDialogOpen(true)}>+ New request</button>}
      </header>
      {message && <div className="employee-message">{message}</div>}
      {role === 'admin' && <section className="stats-grid request-stats"><article><div className="stat-icon orange"><span>!</span></div><div><p>Pending</p><strong>{pending.length}</strong></div></article></section>}
      <section className="table-card">
        <div className="table-heading"><div><h2>{role === 'admin' ? 'All requests' : 'Request history'}</h2><p>{requests.length} requests</p></div></div>
        {loading ? <div className="empty-state">Loading requests...</div> : requests.length === 0 ? (
          <div className="empty-state"><strong>No requests</strong><p>{role === 'employee' ? 'Submit a leave or half-day request.' : 'Employee requests will appear here.'}</p></div>
        ) : (
          <div className="table-wrap"><table><thead><tr>{role === 'admin' && <th>Employee</th>}<th>Type</th><th>Dates</th><th>Reason</th><th>Status</th>{role === 'admin' && <th>Action</th>}</tr></thead><tbody>
            {requests.map((request) => (
              <tr key={request.id || request._id}>
                {role === 'admin' && <td><strong>{request.employeeName}</strong><small className="table-subtext">{request.branch || 'No branch'}</small></td>}
                <td><span className={`request-type ${request.type === 'Leave' ? 'leave' : 'half'}`}>{request.type}</span></td>
                <td>{request.fromDate}{request.toDate !== request.fromDate ? ` → ${request.toDate}` : ''}</td>
                <td>{request.reason}</td>
                <td><span className={`request-status ${request.status.toLowerCase()}`}>{request.status}</span></td>
                {role === 'admin' && <td>{request.status === 'Pending' ? <button type="button" className="table-text-button" onClick={() => { setDecisionDialog(request); setDecisionStatus('Approved'); setAdminNote('') }}>Review</button> : <small>{request.reviewedBy || ''}</small>}</td>}
              </tr>
            ))}
          </tbody></table></div>
        )}
      </section>
      <Dialog open={dialogOpen} title="New attendance request" description="Your request will be visible to the administrator until approval." onClose={() => setDialogOpen(false)}>
        <form className="dialog-form" onSubmit={submitRequest}>
          <label>Request type<select value={type} onChange={(event) => setType(event.target.value)}><option>Leave</option><option>Half-day</option></select></label>
          <label>{type === 'Leave' ? 'Start date' : 'Date'}<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
          {type === 'Leave' && <label>End date<input type="date" min={fromDate} value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>}
          <label>Reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Example: medical appointment" /></label>
          <div className="dialog-actions"><button type="button" className="dialog-secondary" onClick={() => setDialogOpen(false)}>Cancel</button><LoadingButton loading={submittingRequest} loadingText="Submitting...">Submit request</LoadingButton></div>
        </form>
      </Dialog>
      <Dialog open={Boolean(decisionDialog)} title="Review request" description={decisionDialog ? `${decisionDialog.employeeName} · ${decisionDialog.type} · ${decisionDialog.reason}` : ''} onClose={() => setDecisionDialog(null)}>
        {decisionDialog && (
          <form className="dialog-form" onSubmit={submitDecision}>
            <label>Decision<select value={decisionStatus} onChange={(event) => setDecisionStatus(event.target.value)}><option>Approved</option><option>Rejected</option></select></label>
            <label>{decisionStatus === 'Rejected' ? 'Rejection note (required)' : 'Admin note (optional)'}<textarea value={adminNote} onChange={(event) => setAdminNote(event.target.value)} placeholder={decisionStatus === 'Rejected' ? 'Reason for rejection' : 'Optional note'} /></label>
            <div className="dialog-actions"><button type="button" className="dialog-secondary" onClick={() => setDecisionDialog(null)}>Cancel</button><LoadingButton loading={submittingDecision} loadingText={`${decisionStatus === 'Approved' ? 'Approving' : 'Rejecting'}...`} className={decisionStatus === 'Approved' ? 'dialog-primary' : 'dialog-danger'}>{decisionStatus}</LoadingButton></div>
          </form>
        )}
      </Dialog>
    </main>
  )
}

function BranchView({ token, onToast }) {
  const [branches, setBranches] = useState([])
  const [loading, setLoading] = useState(true)
  const [submittingBranch, setSubmittingBranch] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [address, setAddress] = useState('')
  const [message, setMessage] = useState('')

  const loadBranches = useCallback(async () => {
    setLoading(true)
    try {
      const response = await fetch(`${API_URL}/api/auth/branches`, {
        credentials: 'include',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) throw new Error('Could not load branches.')
      setBranches((await response.json()).branches)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timer = window.setTimeout(loadBranches, 0)
    return () => window.clearTimeout(timer)
  }, [loadBranches])

  async function submitBranch(event) {
    event.preventDefault()
    setMessage('')
    setSubmittingBranch(true)
    try {
      const response = await fetch(`${API_URL}/api/auth/branches`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: name.trim(), code: code.trim(), address: address.trim() }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setName('')
      setCode('')
      setAddress('')
      setDialogOpen(false)
      setMessage(`${data.branch.name} branch created successfully.`)
      onToast?.(`${data.branch.name} branch created`)
      await loadBranches()
    } catch (error) {
      setMessage(error.message)
      onToast?.(error.message)
    } finally {
      setSubmittingBranch(false)
    }
  }

  return (
    <main className="admin-layout">
      <header className="admin-header">
        <div><p className="eyebrow">Organization structure</p><h1>Branches</h1></div>
        <button type="button" className="refresh-button" onClick={() => setDialogOpen(true)}>+ Create branch</button>
      </header>
      {message && <div className="employee-message">{message}</div>}
      <section className="table-card">
        <div className="table-heading"><div><h2>Active branches</h2><p>{branches.length} branches</p></div></div>
        {loading ? <div className="empty-state">Loading branches...</div> : branches.length === 0 ? (
          <div className="empty-state"><strong>No branches yet</strong><p>Create the first branch to assign employees.</p></div>
        ) : (
          <div className="table-wrap"><table><thead><tr><th>Branch</th><th>Code</th><th>Address</th></tr></thead><tbody>
            {branches.map((branch) => (
              <tr key={branch.id}><td><strong>{branch.name}</strong></td><td><span className="present-pill">{branch.code}</span></td><td>{branch.address || '—'}</td></tr>
            ))}
          </tbody></table></div>
        )}
      </section>
      <Dialog open={dialogOpen} title="Create branch" description="Add a branch before assigning or transferring employees." onClose={() => setDialogOpen(false)}>
        <form className="dialog-form" onSubmit={submitBranch}>
          <label>Branch name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Example: Ashoka Garden" /></label>
          <label>Branch code<input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="Example: ASH" /></label>
          <label>Address<textarea value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Branch address" /></label>
          <div className="dialog-actions"><button type="button" className="dialog-secondary" onClick={() => setDialogOpen(false)}>Cancel</button><LoadingButton loading={submittingBranch} loadingText="Creating...">Create branch</LoadingButton></div>
        </form>
      </Dialog>
    </main>
  )
}

function AdminView({ token, onToast }) {
  const [records, setRecords] = useState([])
  const [breakRecords, setBreakRecords] = useState([])
  const [employees, setEmployees] = useState([])
  const [branches, setBranches] = useState([])
  const [branchName, setBranchName] = useState('')
  const [branchCode, setBranchCode] = useState('')
  const [branchAddress, setBranchAddress] = useState('')
  const [branchMessage, setBranchMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activePanel, setActivePanel] = useState('attendance')
  const [employeeName, setEmployeeName] = useState('')
  const [employeeUsername, setEmployeeUsername] = useState('')
  const [employeePassword, setEmployeePassword] = useState('')
  const [employeeBranch, setEmployeeBranch] = useState('')
  const [selectedEmployeeHistory, setSelectedEmployeeHistory] = useState(null)
  const [employeeDialog, setEmployeeDialog] = useState(null)
  const [editEmployeeName, setEditEmployeeName] = useState('')
  const [editEmployeeUsername, setEditEmployeeUsername] = useState('')
  const [editEmployeePassword, setEditEmployeePassword] = useState('')
  const [editEmployeeBranch, setEditEmployeeBranch] = useState('')
  const [transferDialog, setTransferDialog] = useState(null)
  const [transferBranch, setTransferBranch] = useState('')
  const [transferEffectiveFrom, setTransferEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10))
  const [transferReason, setTransferReason] = useState('')
  const [employeeMessage, setEmployeeMessage] = useState('')
  const [creatingEmployee, setCreatingEmployee] = useState(false)
  const [creatingBranch, setCreatingBranch] = useState(false)
  const [savingException, setSavingException] = useState(false)
  const [savingTransfer, setSavingTransfer] = useState(false)
  const [savingEmployee, setSavingEmployee] = useState(false)
  const [exceptionName, setExceptionName] = useState('')
  const [exceptionDate, setExceptionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [exceptionStatus, setExceptionStatus] = useState('Half-day')
  const [exceptionReason, setExceptionReason] = useState('')
  const [exceptionMessage, setExceptionMessage] = useState('')

  const loadEmployees = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/auth/employees`, {
        credentials: 'include',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) throw new Error()
      setEmployees((await response.json()).employees)
    } catch {
      setEmployeeMessage('Could not load employee accounts.')
    }
  }, [token])

  const loadBranches = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/auth/branches`, {
        credentials: 'include',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) throw new Error()
      setBranches((await response.json()).branches)
    } catch {
      setBranchMessage('Could not load branches.')
    }
  }, [token])

  async function createBranch(event) {
    event.preventDefault()
    setBranchMessage('')
    setCreatingBranch(true)
    try {
      const response = await fetch(`${API_URL}/api/auth/branches`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: branchName.trim(),
          code: branchCode.trim(),
          address: branchAddress.trim(),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setBranchMessage(`${data.branch.name} branch created successfully.`)
      setBranchName('')
      setBranchCode('')
      setBranchAddress('')
      await loadBranches()
      onToast?.(`${data.branch.name} branch created`)
    } catch (createError) {
      setBranchMessage(createError.message || 'Could not create branch.')
      onToast?.(createError.message || 'Could not create branch.')
    } finally {
      setCreatingBranch(false)
    }
  }

  async function saveException(event) {
    event.preventDefault()
    setExceptionMessage('')
    setSavingException(true)
    try {
      const response = await fetch(`${API_URL}/api/attendance/exception`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          employeeName: exceptionName.trim(),
          date: exceptionDate,
          status: exceptionStatus,
          reason: exceptionReason.trim(),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setExceptionMessage(`${exceptionName} attendance updated to ${exceptionStatus}. Correction was recorded.`)
      setExceptionReason('')
      await loadRecords()
      onToast?.(`${exceptionName} attendance updated to ${exceptionStatus}`)
    } catch (saveError) {
      setExceptionMessage(saveError.message || 'Could not save attendance correction.')
      onToast?.(saveError.message || 'Could not save attendance correction.')
    } finally {
      setSavingException(false)
    }
  }

  async function transferEmployeeBranch(employeeId, branch) {
    setTransferDialog(employeeId)
    setTransferBranch(branch || '')
    setTransferEffectiveFrom(new Date().toISOString().slice(0, 10))
    setTransferReason('')
  }

  async function submitBranchTransfer(event) {
    event.preventDefault()
    if (!transferBranch || !transferEffectiveFrom) return
    setSavingTransfer(true)
    try {
      const response = await fetch(`${API_URL}/api/auth/employees/${transferDialog}/branch`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ branch: transferBranch, effectiveFrom: transferEffectiveFrom, reason: transferReason.trim() }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setEmployeeMessage(`Branch changed to ${transferBranch}, effective ${transferEffectiveFrom}.`)
      setTransferDialog(null)
      await loadEmployees()
      await loadRecords()
      onToast?.(`Employee transferred to ${transferBranch}`)
    } catch (sectionError) {
      setEmployeeMessage(sectionError.message || 'Could not transfer employee.')
      onToast?.(sectionError.message || 'Could not transfer employee.')
    } finally {
      setSavingTransfer(false)
    }
  }

  function openEmployeeDetails(employee) {
    setEmployeeDialog(employee)
    setEditEmployeeName(employee.name)
    setEditEmployeeUsername(employee.username)
    setEditEmployeePassword('')
    setEditEmployeeBranch(employee.branch || '')
  }

  async function saveEmployeeDetails(event) {
    event.preventDefault()
    setSavingEmployee(true)
    try {
      const response = await fetch(`${API_URL}/api/auth/employees/${employeeDialog.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: editEmployeeName.trim(),
          username: editEmployeeUsername.trim(),
          password: editEmployeePassword,
          branch: editEmployeeBranch,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setEmployeeMessage(`${data.employee.name} details updated.`)
      setEmployeeDialog(null)
      await loadEmployees()
      await loadRecords()
      onToast?.(`${data.employee.name} details updated`)
    } catch (editError) {
      setEmployeeMessage(editError.message || 'Could not update employee.')
      onToast?.(editError.message || 'Could not update employee.')
    } finally {
      setSavingEmployee(false)
    }
  }

  async function createEmployee(event) {
    event.preventDefault()
    setEmployeeMessage('')
    setCreatingEmployee(true)
    try {
      const response = await fetch(`${API_URL}/api/auth/employees`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: employeeName.trim(),
          username: employeeUsername.trim(),
          password: employeePassword,
          branch: employeeBranch.trim(),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setEmployeeMessage(`${data.user.name} was created successfully.`)
      setEmployeeName('')
      setEmployeeUsername('')
      setEmployeePassword('')
      setEmployeeBranch('')
      loadEmployees()
      onToast?.(`${data.user.name} employee created`)
    } catch (createError) {
      setEmployeeMessage(createError.message || 'Could not create employee.')
      onToast?.(createError.message || 'Could not create employee.')
    } finally {
      setCreatingEmployee(false)
    }
  }

  const exportAttendance = useCallback(() => {
    const header = ['Employee', 'Date', 'Check-in time', 'Status', 'Branch', 'Reason', 'Distance (m)', 'GPS accuracy (m)', 'Source']
    const rows = records.map((record) => [
      record.employeeName,
      record.date,
      record.checkInAt ? new Date(record.checkInAt).toLocaleTimeString() : '',
      record.status || 'Present',
      record.branch || record.section || '',
      record.reason || '',
      record.distance,
      record.accuracy ?? '',
      record.source || 'Check-in',
    ])
    const csv = [header, ...rows]
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))
      .join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `attendly-attendance-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }, [records])

  const loadRecords = useCallback(async () => {
    try {
      const [response, breaksResponse] = await Promise.all([
        fetch(`${API_URL}/api/attendance`, { credentials: 'include', headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/api/breaks`, { credentials: 'include', headers: { Authorization: `Bearer ${token}` } }),
      ])
      if (!response.ok) throw new Error()
      const data = await response.json()
      setRecords(data.records)
      if (breaksResponse.ok) setBreakRecords((await breaksResponse.json()).breaks)
      setError('')
    } catch {
      setError('Could not load attendance records.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const initialLoad = window.setTimeout(loadRecords, 0)
    const initialEmployeesLoad = window.setTimeout(loadEmployees, 0)
    const initialBranchesLoad = window.setTimeout(loadBranches, 0)
    const timer = window.setInterval(loadRecords, 5000)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearTimeout(initialEmployeesLoad)
      window.clearTimeout(initialBranchesLoad)
      window.clearInterval(timer)
    }
  }, [loadBranches, loadEmployees, loadRecords])

  useEffect(() => {
    function handleVoiceAction(event) {
      const action = event.detail
      if (action?.type === 'navigate' && ['attendance', 'employees', 'ai'].includes(action.panel)) {
        setActivePanel(action.panel)
      }
      if (action?.type === 'exportAttendance') {
        exportAttendance()
      }
      if (action?.type === 'employeeCreated') {
        setEmployeeMessage(`${action.employee.name} was created successfully.`)
        loadEmployees()
      }
      if (action?.type === 'employeeCreateForm') {
        setActivePanel('employees')
        setEmployeeName(action.name || '')
        setEmployeeUsername(action.username || '')
        setEmployeePassword(action.password || '')
        setEmployeeBranch(action.branch || '')
        setEmployeeMessage('Voice details filled. Review and click Create employee.')
      }
      if (action?.type === 'refreshAttendance') {
        loadRecords()
        setActivePanel('attendance')
      }
      if (action?.type === 'refreshEmployees') {
        loadEmployees()
        setActivePanel('employees')
      }
      if (action?.type === 'refreshBranches') {
        loadBranches()
        setActivePanel('employees')
      }
    }
    window.addEventListener('attendly-voice-action', handleVoiceAction)
    return () => window.removeEventListener('attendly-voice-action', handleVoiceAction)
  }, [exportAttendance, loadBranches, loadEmployees, loadRecords])

  const today = new Date().toISOString().slice(0, 10)
  const todayRecords = records.filter((record) => record.date === today)

  return (
    <main className="admin-layout">
      <header className="admin-header">
        <div><p className="eyebrow">Attendance overview</p><h1>Good morning, Admin</h1></div>
        <div className="admin-header-actions">
          <button className="export-button" type="button" onClick={exportAttendance}>
            Export CSV
          </button>
          <button className="refresh-button" type="button" onClick={loadRecords}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7"/></svg>Refresh
          </button>
        </div>
      </header>
      <div className="admin-panel-tabs">
        <button type="button" className={activePanel === 'attendance' ? 'active' : ''} onClick={() => setActivePanel('attendance')}>Attendance</button>
        <button type="button" className={activePanel === 'employees' ? 'active' : ''} onClick={() => setActivePanel('employees')}>Employees</button>
        <button type="button" className={activePanel === 'ai' ? 'active' : ''} onClick={() => setActivePanel('ai')}>AI Insights</button>
      </div>
      {activePanel === 'ai' ? (
      <section className="ai-panel">
        <AIAssistant token={token} />
      </section>
      ) : activePanel === 'attendance' ? (
      <>
      <section className="stats-grid">
        <article><div className="stat-icon green"><svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg></div><div><p>Present today</p><strong>{todayRecords.length}</strong></div></article>
        <article><div className="stat-icon blue"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div><div><p>Total check-ins</p><strong>{records.length}</strong></div></article>
        <article><div className="stat-icon orange"><svg viewBox="0 0 24 24"><path d="M12 21s7-6.1 7-12A7 7 0 1 0 5 9c0 5.9 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/></svg></div><div><p>Office radius</p><strong>15 m</strong></div></article>
        <article><div className="stat-icon purple"><svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6"/></svg></div><div><p>Breaks today</p><strong>{breakRecords.filter((record) => record.date === today).length}</strong></div></article>
      </section>
      <section className="table-card exception-card">
        <div className="table-heading"><div><h2>Leave & attendance correction</h2><p>Handle half-day, leave, absence and late corrections with an audit trail</p></div></div>
        <form className="exception-form" onSubmit={saveException}>
          <label htmlFor="exception-name">Employee</label>
          <input id="exception-name" list="exception-employees" value={exceptionName} onChange={(event) => setExceptionName(event.target.value)} placeholder="Employee name" />
          <datalist id="exception-employees">
            {employees.map((employee) => <option key={employee.id} value={employee.name} />)}
          </datalist>
          <label htmlFor="exception-date">Date</label>
          <input id="exception-date" type="date" value={exceptionDate} onChange={(event) => setExceptionDate(event.target.value)} />
          <label htmlFor="exception-status">Status</label>
          <select id="exception-status" value={exceptionStatus} onChange={(event) => setExceptionStatus(event.target.value)}>
            <option>Present</option>
            <option>Half-day</option>
            <option>Absent</option>
            <option>Leave</option>
            <option>On-duty</option>
          </select>
          <label htmlFor="exception-reason">Reason / correction note</label>
          <input id="exception-reason" value={exceptionReason} onChange={(event) => setExceptionReason(event.target.value)} placeholder="Example: medical leave approved" />
          <LoadingButton loading={savingException} loadingText="Saving..." className="exception-save-button">Save correction</LoadingButton>
        </form>
        {exceptionMessage && <div className="employee-message">{exceptionMessage}</div>}
      </section>
      <section className="table-card break-log-card">
        <div className="table-heading"><div><h2>Break activity</h2><p>Lunch and tea break logs</p></div><span className="live-pill"><i /> Live</span></div>
        {breakRecords.length === 0 ? (
          <div className="empty-state"><strong>No break activity</strong><p>Employee breaks will appear here.</p></div>
        ) : (
          <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Break</th><th>Started</th><th>Duration</th></tr></thead><tbody>
            {breakRecords.slice(0, 8).map((record) => (
              <tr key={record._id || record.id}><td><strong>{record.employeeName}</strong></td><td><span className="present-pill">{record.type}</span></td><td>{new Date(record.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td><td>{record.endedAt ? `${record.durationMinutes} min` : 'In progress'}</td></tr>
            ))}
          </tbody></table></div>
        )}
      </section>
      </>
      ) : (
      <>
      <section className="employee-management">
        <div className="employee-setup-column">
        <form className="employee-create-card" onSubmit={createBranch}>
          <div className="employee-create-heading"><h2>Create branch</h2><p>Add an office branch before assigning employees</p></div>
          <label htmlFor="branch-name">Branch name</label>
          <input id="branch-name" value={branchName} onChange={(event) => setBranchName(event.target.value)} placeholder="Example: Bhopal" />
          <label htmlFor="branch-code">Branch code</label>
          <input id="branch-code" value={branchCode} onChange={(event) => setBranchCode(event.target.value.toUpperCase())} placeholder="Example: BPL" />
          <label htmlFor="branch-address">Address</label>
          <input id="branch-address" value={branchAddress} onChange={(event) => setBranchAddress(event.target.value)} placeholder="Branch address" />
          {branchMessage && <div className="employee-message">{branchMessage}</div>}
          <LoadingButton loading={creatingBranch} loadingText="Creating...">Create branch</LoadingButton>
        </form>
        <form className="employee-create-card" onSubmit={createEmployee}>
          <div className="employee-create-heading"><h2>Add employee</h2><p>Create a login for a new employee</p></div>
          <label htmlFor="employee-name">Full name</label>
          <input id="employee-name" value={employeeName} onChange={(event) => setEmployeeName(event.target.value)} placeholder="Employee full name" />
          <label htmlFor="employee-username">Email or username</label>
          <input id="employee-username" value={employeeUsername} onChange={(event) => setEmployeeUsername(event.target.value)} placeholder="employee@company.com" />
          <label htmlFor="employee-password">Password</label>
          <input id="employee-password" type="password" value={employeePassword} onChange={(event) => setEmployeePassword(event.target.value)} placeholder="Minimum 6 characters" />
          <label htmlFor="employee-branch">Branch</label>
          <select id="employee-branch" value={employeeBranch} onChange={(event) => setEmployeeBranch(event.target.value)}>
            <option value="">Select branch</option>
            {branches.map((branch) => <option key={branch.id} value={branch.name}>{branch.name} ({branch.code})</option>)}
          </select>
          {employeeMessage && <div className="employee-message">{employeeMessage}</div>}
          <button type="submit" className="employee-create-button" disabled={creatingEmployee}>
            {creatingEmployee ? (
              <><span className="button-spinner" />Creating employee...</>
            ) : 'Create employee'}
          </button>
        </form>
        {branches.length > 0 && (
          <div className="branch-list">
            <strong>Active branches</strong>
            {branches.map((branch) => <span key={branch.id}>{branch.name} · {branch.code}</span>)}
          </div>
        )}
        </div>
        <div className="employee-list-card">
          <div className="table-heading"><div><h2>Employee accounts</h2><p>{employees.length} employees</p></div></div>
          {employees.length === 0 ? (
            <div className="empty-state"><strong>No employee accounts</strong><p>Create one using the form.</p></div>
          ) : (
            <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Username</th><th>Branch</th><th>Role</th></tr></thead><tbody>
              {employees.map((employee) => (
                <tr key={employee.id}><td><button type="button" className="employee-history-button" onClick={() => openEmployeeDetails(employee)}><div className="employee-name"><span>{employee.name.charAt(0).toUpperCase()}</span><strong>{employee.name}</strong></div></button></td><td>{employee.username}</td><td>{employee.branch ? <><strong>{employee.branch}</strong><button type="button" className="table-text-button" onClick={() => transferEmployeeBranch(employee.id, employee.branch)}>Transfer</button></> : <button type="button" className="table-text-button" onClick={() => transferEmployeeBranch(employee.id, '')}>Assign branch</button>}</td><td><span className="present-pill">Employee</span></td></tr>
              ))}
            </tbody></table></div>
          )}
        </div>
      </section>
      {selectedEmployeeHistory && (
        <section className="table-card transfer-history-card">
          <div className="table-heading">
            <div><h2>{selectedEmployeeHistory.name} – Branch history</h2><p>{selectedEmployeeHistory.branchHistory?.length || 0} branch assignments recorded</p></div>
            <button type="button" className="table-text-button" onClick={() => setSelectedEmployeeHistory(null)}>Close</button>
          </div>
          {selectedEmployeeHistory.branchHistory?.length ? (
            <div className="transfer-timeline">
              {[...selectedEmployeeHistory.branchHistory].reverse().map((item, index) => (
                <article key={`${item.effectiveFrom}-${index}`} className="transfer-timeline-item">
                  <span className="transfer-dot" />
                  <div>
                    <strong>{item.previousBranch ? `${item.previousBranch} → ${item.branch}` : `Assigned to ${item.branch}`}</strong>
                    <p>Effective from <b>{item.effectiveFrom}</b></p>
                    {item.reason && <p>Reason: {item.reason}</p>}
                    <small>Recorded by {item.changedBy || 'Admin'}{item.changedAt ? ` on ${new Date(item.changedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</small>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state"><strong>No branch transfers</strong><p>The initial branch assignment will appear here after an employee is added or transferred.</p></div>
          )}
        </section>
      )}
      </>
      )}
      <Dialog open={Boolean(transferDialog)} title="Transfer employee" description="Transfer will affect attendance records from the effective date." onClose={() => setTransferDialog(null)}>
        <form className="dialog-form" onSubmit={submitBranchTransfer}>
          <label>New branch
            <select value={transferBranch} onChange={(event) => setTransferBranch(event.target.value)}>
              <option value="">Select branch</option>
              {branches.map((branch) => <option key={branch.id} value={branch.name}>{branch.name} ({branch.code})</option>)}
            </select>
          </label>
          <label>Effective from<input type="date" value={transferEffectiveFrom} onChange={(event) => setTransferEffectiveFrom(event.target.value)} /></label>
          <label>Transfer reason<textarea value={transferReason} onChange={(event) => setTransferReason(event.target.value)} placeholder="Example: shifted to Ashoka Garden" /></label>
          <div className="dialog-actions"><button type="button" className="dialog-secondary" onClick={() => setTransferDialog(null)}>Cancel</button><LoadingButton loading={savingTransfer} loadingText="Transferring...">Confirm transfer</LoadingButton></div>
        </form>
      </Dialog>
      <Dialog open={Boolean(employeeDialog)} title={employeeDialog?.name || 'Employee details'} description="Edit account details and branch assignment." onClose={() => setEmployeeDialog(null)} size="large">
        {employeeDialog && (
          <form className="dialog-form employee-details-form" onSubmit={saveEmployeeDetails}>
            <label>Full name<input value={editEmployeeName} onChange={(event) => setEditEmployeeName(event.target.value)} /></label>
            <label>Username<input value={editEmployeeUsername} onChange={(event) => setEditEmployeeUsername(event.target.value)} /></label>
            <label>New password <small>(leave blank to keep current password)</small><input type="password" value={editEmployeePassword} onChange={(event) => setEditEmployeePassword(event.target.value)} placeholder="Minimum 6 characters" /></label>
            <label>Branch
              <select value={editEmployeeBranch} onChange={(event) => setEditEmployeeBranch(event.target.value)}>
                <option value="">Unassigned</option>
                {branches.map((branch) => <option key={branch.id} value={branch.name}>{branch.name} ({branch.code})</option>)}
              </select>
            </label>
            <div className="employee-modal-history">
              <h3>Branch history</h3>
              {employeeDialog.branchHistory?.length ? [...employeeDialog.branchHistory].reverse().map((item, index) => (
                <article key={`${item.effectiveFrom}-${index}`}>
                  <strong>{item.previousBranch ? `${item.previousBranch} → ${item.branch}` : `Assigned to ${item.branch}`}</strong>
                  <p>Effective: {item.effectiveFrom}{item.reason ? ` · ${item.reason}` : ''}</p>
                </article>
              )) : <p>No branch changes recorded.</p>}
            </div>
            <div className="dialog-actions"><button type="button" className="dialog-secondary" onClick={() => setEmployeeDialog(null)}>Cancel</button><LoadingButton loading={savingEmployee} loadingText="Saving...">Save changes</LoadingButton></div>
          </form>
        )}
      </Dialog>
      {activePanel === 'attendance' && (
      <section className="table-card">
        <div className="table-heading"><div><h2>Today&apos;s attendance</h2><p>{todayRecords.length} employees checked in</p></div><span className="live-pill"><i /> Live</span></div>
        {error && <div className="table-error">{error}</div>}
        {loading ? <div className="empty-state">Loading records...</div> : todayRecords.length === 0 ? (
          <div className="empty-state"><div className="empty-icon">✓</div><strong>No check-ins yet</strong><p>Employee records will appear here automatically.</p></div>
        ) : (
          <div className="table-wrap"><table><thead><tr><th>Employee</th><th>Check-in time</th><th>Status</th><th>Branch</th><th>Distance</th><th>GPS signal</th></tr></thead><tbody>
            {todayRecords.map((record) => (
              <tr key={record.id}><td><div className="employee-name"><span>{record.employeeName.charAt(0).toUpperCase()}<i className="table-live-dot" /></span><strong>{record.employeeName}</strong></div></td><td>{record.checkInAt ? new Date(record.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td><td><span className="present-pill">{record.status || 'Present'}</span></td><td>{record.branch || record.section || '—'}</td><td>{record.distance != null ? `${record.distance} m` : '—'}</td><td>{record.accuracy && record.accuracy > 50 ? <span className="anomaly-pill">Review GPS</span> : record.accuracy ? <span className="signal-pill">Good</span> : '—'}</td></tr>
            ))}
          </tbody></table></div>
        )}
      </section>
      )}
    </main>
  )
}

function App() {
  const [session, setSession] = useState(() => sessionStorage.get())
  const [toast, setToast] = useState('')
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [waitingWorker, setWaitingWorker] = useState(null)
  const { install } = useInstallPrompt()
  const [profileOpen, setProfileOpen] = useState(false)
  const [aiOpen, setAIOpen] = useState(false)
  const [branchesOpen, setBranchesOpen] = useState(false)
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [standalone] = useState(
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true,
  )

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 3000)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const handleRegistrationReady = (event) => {
      const registration = event.detail.registration
      setWaitingWorker(registration.waiting)
      if (registration.waiting) setUpdateAvailable(true)

      const refreshTimer = window.setInterval(() => {
        registration.update().catch(() => {})
      }, 60 * 1000)
      window.__attendanceUpdateTimer = refreshTimer
    }
    const handleUpdateReady = () => setUpdateAvailable(true)
    const handleControllerChanged = () => window.location.reload()

    window.addEventListener('sw-registration-ready', handleRegistrationReady)
    window.addEventListener('sw-update-ready', handleUpdateReady)
    window.addEventListener('sw-controller-changed', handleControllerChanged)

    return () => {
      window.removeEventListener('sw-registration-ready', handleRegistrationReady)
      window.removeEventListener('sw-update-ready', handleUpdateReady)
      window.removeEventListener('sw-controller-changed', handleControllerChanged)
      if (window.__attendanceUpdateTimer) {
        window.clearInterval(window.__attendanceUpdateTimer)
      }
    }
  }, [])

  useEffect(() => {
    function handleGlobalVoiceAction(event) {
      const action = event.detail
      if (action?.type !== 'navigate') return
      if (action.panel === 'ai') {
        setProfileOpen(false)
        setAIOpen(true)
      } else if (action.panel === 'attendance' || action.panel === 'employees') {
        setProfileOpen(false)
        setAIOpen(false)
        setBranchesOpen(false)
        setRequestsOpen(false)
      }
    }
    window.addEventListener('attendly-voice-action', handleGlobalVoiceAction)
    return () => window.removeEventListener('attendly-voice-action', handleGlobalVoiceAction)
  }, [])

  useEffect(() => {
    function openRequests() {
      setProfileOpen(false)
      setAIOpen(false)
      setBranchesOpen(false)
      setRequestsOpen(true)
    }
    window.addEventListener('attendly-open-requests', openRequests)
    return () => window.removeEventListener('attendly-open-requests', openRequests)
  }, [])

  useEffect(() => {
    async function findWaitingWorker() {
      const registration = await navigator.serviceWorker?.getRegistration()
      if (registration?.waiting) {
        setWaitingWorker(registration.waiting)
        setUpdateAvailable(true)
      }
    }
    if ('serviceWorker' in navigator) findWaitingWorker()
  }, [])

  function login(token, user) {
    setSession({ token, user })
  }

  function logout() {
    fetch(`${API_URL}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => {})
    sessionStorage.clear()
    setSession(null)
    setProfileOpen(false)
    setAIOpen(false)
  }

  async function installApp() {
    const installed = await install()
    if (!installed) {
      setToast(/iPhone|iPad|iPod/i.test(navigator.userAgent)
        ? 'iPhone/iPad: Share button dabao, phir Add to Home Screen.'
        : 'Chrome menu > Install app ya Add to Home screen use karo.')
    }
  }

  function applyUpdate() {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' })
      return
    }
    navigator.serviceWorker?.getRegistration().then((registration) => {
      registration?.waiting?.postMessage({ type: 'SKIP_WAITING' })
    })
  }

  if (!session) return <Login onLogin={login} />

  return (
    <div className="app-shell">
      <Topbar
        user={session.user}
        onLogout={logout}
        onInstall={installApp}
        onProfile={() => {
          setAIOpen(false)
          setBranchesOpen(false)
          setRequestsOpen(false)
          setProfileOpen(true)
        }}
        profileOpen={profileOpen}
        onAI={() => {
          setProfileOpen(false)
          setBranchesOpen(false)
          setRequestsOpen(false)
          setAIOpen(true)
          window.dispatchEvent(new CustomEvent('attendly-activate-voice'))
        }}
        aiOpen={aiOpen}
        onDashboard={() => {
          setProfileOpen(false)
          setBranchesOpen(false)
          setRequestsOpen(false)
          setAIOpen(false)
        }}
        onBranches={() => {
          setProfileOpen(false)
          setAIOpen(false)
          setRequestsOpen(false)
          setBranchesOpen(true)
        }}
        onRequests={() => {
          setProfileOpen(false)
          setAIOpen(false)
          setBranchesOpen(false)
          setRequestsOpen(true)
        }}
        branchesOpen={branchesOpen}
        requestsOpen={requestsOpen}
        dashboardOpen={!profileOpen && !aiOpen && !branchesOpen && !requestsOpen}
        standalone={standalone}
      />
      <FloatingVoiceAssistant token={session.token} />
      {requestsOpen
        ? <RequestView token={session.token} role={session.user.role} onToast={setToast} />
        : branchesOpen
        ? session.user.role === 'admin'
          ? <BranchView token={session.token} onToast={setToast} />
          : null
        : aiOpen
        ? (
          <main className={session.user.role === 'admin' ? 'admin-layout ai-page' : 'employee-layout ai-page'}>
            <AIAssistant token={session.token} />
          </main>
        )
        : profileOpen
        ? session.user.role === 'admin'
          ? <AdminProfile user={session.user} token={session.token} onBack={() => setProfileOpen(false)} onAI={() => { setProfileOpen(false); setAIOpen(true) }} />
          : <EmployeeProfile user={session.user} token={session.token} onBack={() => setProfileOpen(false)} onAI={() => { setProfileOpen(false); setAIOpen(true) }} />
        : session.user.role === 'admin'
        ? <AdminView token={session.token} onToast={setToast} />
        : <EmployeeView notify={setToast} user={session.user} token={session.token} />}
      {toast && <div className="toast">{toast}</div>}
      {updateAvailable && (
        <div className="update-banner" role="status" aria-live="polite">
          <div>
            <strong>New update available</strong>
            <span>Latest features and fixes are ready.</span>
          </div>
          <button type="button" onClick={applyUpdate}>Update now</button>
          <button type="button" className="update-dismiss" onClick={() => setUpdateAvailable(false)} aria-label="Dismiss update">×</button>
        </div>
      )}
    </div>
  )
}

export default App
