'use client'

import { useEffect, useRef } from 'react'

/** Scrolls the page to the top and focuses the form status region when `isActive` becomes true. */
export function useScrollToFormBanner(isActive: boolean) {
  const bannerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isActive) return

    window.scrollTo({ top: 0, behavior: 'smooth' })

    const node = bannerRef.current
    if (!node) return

    node.focus({ preventScroll: true })
  }, [isActive])

  return bannerRef
}