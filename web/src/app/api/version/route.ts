import { NextResponse } from 'next/server';
import { withRouteContext } from "@/lib/with-request-context";
import { getAppVersion } from "@/lib/app-version";

export const dynamic = 'force-dynamic';

// Visible tabs poll this public build ID every two minutes.
export const GET = withRouteContext(
  async () => NextResponse.json({ version: getAppVersion() }),
  { enrichSession: false },
);
