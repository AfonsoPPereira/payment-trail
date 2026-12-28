'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/** Asks the server for the page again every second, while someone is looking. */
export function AutoRefresh() {
  const router = useRouter()

  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && router.refresh(), 1000)

    return () => clearInterval(timer)
  }, [router])

  return null
}
