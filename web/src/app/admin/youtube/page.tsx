import { AdminHeader } from "../components/admin-header"
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { ensureAdmin } from "../actions";

export const metadata: Metadata = {
  title: "YouTube Authentication - CereBro",
  description:
    "Connect and manage the YouTube account authorization used by CereBro.",
};

export default async function YouTubeAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { isBotAdmin } = await ensureAdmin("MANAGE_SYSTEM");

  const currentToken = await prisma.systemConfig.findUnique({
      where: { key: "YOUTUBE_REFRESH_TOKEN" }, select: { key: true }
  });

  const { success, error } = await searchParams;

  return (
    <div className="space-y-6">
      <AdminHeader id="youtube" />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="text-white">Channel authorization</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center justify-between p-4 rounded-lg bg-slate-950 border border-slate-800">
            <div className="space-y-1">
              <p className="text-sm font-medium text-slate-200">Status</p>
              <p className="text-xs text-slate-400">
                {currentToken ? "Refresh token stored" : "No refresh token stored"}
              </p>
            </div>
            {currentToken ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-500" />
            ) : (
                <AlertCircle className="h-6 w-6 text-amber-500" />
            )}
          </div>

          {success && (
            <Alert className="bg-emerald-900/20 border-emerald-900/50 text-emerald-200">
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>Success</AlertTitle>
              <AlertDescription>
                YouTube refresh token has been updated successfully.
              </AlertDescription>
            </Alert>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Error</AlertTitle>
              <AlertDescription>
                {error === 'no_refresh_token' 
                    ? 'No refresh token returned. You might need to revoke access in Google Account settings to force a new consent prompt.' 
                    : 'Failed to update token.'}
              </AlertDescription>
            </Alert>
          )}

          {isBotAdmin ? <div className="flex flex-col gap-4">
             <p className="text-sm text-slate-400">
                Clicking below will redirect you to Google to authorize the CereBro app. 
                Ensure you are logging in with the account that owns the YouTube channel.
             </p>
             <Button asChild className="w-full">
               <a href="/api/admin/youtube/auth">
                 {currentToken ? "Reconnect YouTube account" : "Connect YouTube account"}
               </a>
             </Button>
          </div> : <p className="text-sm text-muted-foreground">Only full bot admins can authorize a YouTube account.</p>}
        </CardContent>
      </Card>
    </div>
  );
}