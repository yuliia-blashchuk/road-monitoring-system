// Заявки для карти й головної сторінки з бекенду (GET /reports) замість демо-даних.
import { useEffect, useState } from 'react'

import type { RoadEvent } from '../data/mapEvents'
import { getMapReports, toRoadEvent } from './roadmapApi'

// KAN-85 (UI-D7): повторний запуск ефекту в React StrictMode
// використовує вже розпочатий запит. Після завершення кеш очищується,
// щоб при наступному відкритті сторінки завантажувалися актуальні дані.
let pendingRequest: Promise<RoadEvent[]> | null = null

function loadRoadEvents(): Promise<RoadEvent[]> {
  if (!pendingRequest) {
    pendingRequest = getMapReports({ limit: 1000 })
      .then((reports) => reports.map(toRoadEvent))
      .finally(() => {
        pendingRequest = null
      })
  }

  return pendingRequest
}

export function useRoadEvents(): {
  events: RoadEvent[]
  loading: boolean
  error: string
} {
  const [events, setEvents] = useState<RoadEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    loadRoadEvents()
      .then((reports) => {
        if (!cancelled) setEvents(reports)
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return { events, loading, error }
}
