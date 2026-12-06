import { useEffect, useState } from 'react'

/** True for precise pointers (mouse/trackpad), false for touch-first devices. */
export function useFinePointer(): boolean {
  const [fine, setFine] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(pointer: fine)').matches,
  )

  useEffect(() => {
    const query = window.matchMedia('(pointer: fine)')
    const update = () => setFine(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  return fine
}
