import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Activity, ActivityDefaults } from '@/types'
import { ActivityDetail } from '@/components/plan/ActivityDetail'
import { ActivityEditor } from '@/components/plan/ActivityEditor'
import { useOverlayBack } from '@/hooks/useOverlayBack'
import { clearFocusOrigin, getFocusOrigin } from '@/lib/focusOrigin'

interface EditorState {
  activity?: Activity
  defaults?: ActivityDefaults
}

interface ActivityViewsValue {
  openDetail: (activityId: string) => void
  openCreate: (defaults?: ActivityDefaults) => void
  openEdit: (activity: Activity) => void
}

const ActivityViewsContext = createContext<ActivityViewsValue | null>(null)

export function ActivityViewsProvider({ children }: { children: ReactNode }) {
  const [detailId, setDetailId] = useState<string | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const focusOriginRef = useRef<HTMLElement | null>(null)

  const rememberOrigin = useCallback(() => {
    if (!focusOriginRef.current) focusOriginRef.current = getFocusOrigin()
  }, [])

  const forgetOrigin = useCallback(() => {
    focusOriginRef.current = null
    clearFocusOrigin()
  }, [])

  const openDetail = useCallback(
    (activityId: string) => {
      rememberOrigin()
      setEditor(null)
      setDetailId(activityId)
    },
    [rememberOrigin],
  )

  const openCreate = useCallback(
    (defaults?: ActivityDefaults) => {
      rememberOrigin()
      setDetailId(null)
      setEditor({ defaults })
    },
    [rememberOrigin],
  )

  const openEdit = useCallback(
    (activity: Activity) => {
      rememberOrigin()
      setDetailId(null)
      setEditor({ activity })
    },
    [rememberOrigin],
  )

  const overlayOpen = Boolean(detailId || editor)

  useOverlayBack(overlayOpen, () => {
    const origin = focusOriginRef.current
    setDetailId(null)
    setEditor(null)
    forgetOrigin()
    if (origin?.isConnected) {
      window.requestAnimationFrame(() => origin.focus({ preventScroll: true }))
    }
  })

  const value = useMemo<ActivityViewsValue>(
    () => ({ openDetail, openCreate, openEdit }),
    [openDetail, openCreate, openEdit],
  )

  return (
    <ActivityViewsContext.Provider value={value}>
      {children}

      {detailId ? (
        <ActivityDetail
          activityId={detailId}
          returnFocusTo={focusOriginRef.current}
          onClose={() => {
            setDetailId(null)
            forgetOrigin()
          }}
          onEdit={(activity) => {
            setDetailId(null)
            setEditor({ activity })
          }}
        />
      ) : null}

      {editor ? (
        <ActivityEditor
          key={editor.activity?.id ?? 'new-plan'}
          activity={editor.activity}
          defaults={editor.defaults}
          returnFocusTo={focusOriginRef.current}
          onClose={() => {
            setEditor(null)
            forgetOrigin()
          }}
        />
      ) : null}
    </ActivityViewsContext.Provider>
  )
}

export function useActivityViews(): ActivityViewsValue {
  const context = useContext(ActivityViewsContext)
  if (!context) throw new Error('useActivityViews must be used within ActivityViewsProvider')
  return context
}
