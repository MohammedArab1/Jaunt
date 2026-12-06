import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/manrope'
import './index.css'
import App from './App'
import { ThemeProvider } from '@/context/ThemeContext'
import { KeyboardViewportProvider } from '@/context/KeyboardViewportContext'
import { AuthProvider } from '@/context/AuthContext'
import { ProfileProvider } from '@/context/ProfileContext'
import { ToastProvider } from '@/context/ToastContext'
import { InstallProvider } from '@/context/InstallContext'
import { SyncProvider } from '@/context/SyncContext'
import { installFocusOriginTracker } from '@/lib/focusOrigin'
import { resetStandaloneViewportZoom } from '@/lib/standaloneViewport'

installFocusOriginTracker()
resetStandaloneViewportZoom()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <KeyboardViewportProvider>
          <AuthProvider>
            <ProfileProvider>
              <ToastProvider>
                <InstallProvider>
                  <SyncProvider>
                    <App />
                  </SyncProvider>
                </InstallProvider>
              </ToastProvider>
            </ProfileProvider>
          </AuthProvider>
        </KeyboardViewportProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>,
)
