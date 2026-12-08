import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { Trip } from '@/types'
import { updateTripLegs } from '@/lib/repo'
import {
  completeLegDrafts,
  legDraftsFromTrip,
  validateLegDrafts,
  type TripLegDraft,
} from '@/lib/tripLegs'
import { formatDay } from '@/lib/dates'
import { tripDestinations } from '@/lib/tripDestinations'
import { getErrorMessage } from '@/lib/utils'
import { useToast } from '@/context/ToastContext'
import { Sheet } from '@/components/ui/Sheet'
import { TripLegsEditor } from './TripLegsEditor'

interface TripLegsSheetProps {
  trip: Trip
  onClose: () => void
}

export function TripLegsSheet({ trip, onClose }: TripLegsSheetProps) {
  const { toast } = useToast()
  const destinations = tripDestinations(trip)
  const [drafts, setDrafts] = useState<TripLegDraft[]>(() => legDraftsFromTrip(trip))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    const validation = validateLegDrafts(drafts, destinations, trip.startDate, trip.endDate)
    if (validation) {
      setError(validation)
      return
    }

    setBusy(true)
    setError(null)
    try {
      await updateTripLegs(trip.id, completeLegDrafts(drafts))
      toast('City dates updated.', 'success')
      onClose()
    } catch (cause) {
      setError(getErrorMessage(cause))
      setBusy(false)
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Where you'll be"
      description="Rough dates are fine — this isn't a booking. Everyone on the trip can edit these dates."
      footer={
        <div className="flex gap-2.5">
          <button type="button" className="btn btn-secondary px-6" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary flex-1" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {busy ? 'Saving…' : 'Save dates'}
          </button>
        </div>
      }
    >
      <div className="space-y-4 pb-1">
        {error ? (
          <p
            className="rounded-xl border border-punch/20 bg-punch/10 px-3 py-2.5 text-xs font-bold leading-relaxed text-punch"
            role="alert"
          >
            {error}
          </p>
        ) : null}

        <p className="rounded-2xl border border-fg/[0.08] bg-fg/[0.025] px-3.5 py-3 text-[11px] font-medium leading-relaxed text-muted">
          The trip runs {formatDay(trip.startDate, 'MMM d')} to{' '}
          {formatDay(trip.endDate, 'MMM d')}. A day shared by two cities is treated as a travel day.
        </p>

        <TripLegsEditor
          idPrefix={`trip-legs-${trip.id}`}
          destinations={destinations}
          tripStart={trip.startDate}
          tripEnd={trip.endDate}
          drafts={drafts}
          onChange={setDrafts}
        />
      </div>
    </Sheet>
  )
}
