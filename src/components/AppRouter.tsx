import { HashRouter, BrowserRouter } from 'react-router-dom'
import type { ReactNode } from 'react'

export function isFileProtocol(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'file:'
}

export function AppRouter({ children }: { children: ReactNode }) {
  if (isFileProtocol()) return <HashRouter>{children}</HashRouter>
  return <BrowserRouter>{children}</BrowserRouter>
}
