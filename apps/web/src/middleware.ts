import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import type { NextFetchEvent, NextRequest } from 'next/server';

const clerkHandler = clerkMiddleware({
  frontendApiProxy: {
    enabled: true,
  },
});

export default function middleware(request: NextRequest, event: NextFetchEvent) {
  if (
    process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_AUTH_PROVIDER === 'test'
  ) {
    return NextResponse.next();
  }

  return clerkHandler(request, event);
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
    // Always run for Clerk Frontend API proxy routes (including JS/asset paths)
    '/__clerk/(.*)',
  ],
};
