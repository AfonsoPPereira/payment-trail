import type { Metadata, Viewport } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: 'Payment Trail',
  description: 'Payments that are never lost and never booked twice, even when services crash.',
  icons: '/favicon.svg',
}
export const viewport: Viewport = { colorScheme: 'light dark' }

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <Link href="/" className="brand">
            Payment Trail
          </Link>
        </header>
        <main>{children}</main>
        <footer>A demonstration with invented people and money.</footer>
      </body>
    </html>
  )
}
