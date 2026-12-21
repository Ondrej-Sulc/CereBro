import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getAppVersion } from '@/lib/app-version'
import { canCacheCrystalPage, crystalDocumentHeader } from '@/lib/crystal-page-cache'

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (/^\/crystals\/[^/]+\/cached\/?$/.test(pathname)) {
    return new NextResponse(null, { status: 404 })
  }
  const cached = canCacheCrystalPage(request)
  let response = NextResponse.next()
  // Never trust a client-supplied marker. Use a relative Next config rewrite
  // so this stays in-process regardless of the server's bind address.
  if (cached || request.headers.has(crystalDocumentHeader)) {
    const headers = new Headers(request.headers)
    if (cached) headers.set(crystalDocumentHeader, '1')
    else headers.delete(crystalDocumentHeader)
    response = NextResponse.next({ request: { headers } })
  }
  // The public URL also serves signed-in visitors. Cache only inside Next.
  if (cached) response.headers.set('Cache-Control', 'private, no-store')
  
  // Attach the current build version to every response header
  // This allows the client to detect deployment mismatches proactively
  const appVersion = getAppVersion()
  response.headers.set('x-app-version', appVersion)
  
  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api/war-videos/upload (large streaming uploads)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public (public files)
     * - manifest.webmanifest (PWA manifest)
     */
    '/((?!api/war-videos/upload|api/profile/roster/update|_next/static|_next/image|favicon.ico|public|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
