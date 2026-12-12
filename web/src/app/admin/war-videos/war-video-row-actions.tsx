"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, ExternalLink, Pencil, Trash } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

interface WarVideoRowActionsProps {
  uploader: string;
  videoId: string;
  status: string;
}

type VideoActionResponse = {
  message?: string;
  approvedCount?: number;
  trustedUploader?: {
    id: string;
    ingameName: string;
  };
};

async function postVideoAction(path: string, videoId: string): Promise<VideoActionResponse> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoId }),
  });

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(body?.error || "Request failed");
  }

  return body || {};
}

export function WarVideoRowActions({ videoId, status, uploader }: WarVideoRowActionsProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [isApproving, setIsApproving] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const canReview = status === "UPLOADED";

  const approve = async () => {
    setIsApproving(true);
    try {
      const result = await postVideoAction("/api/admin/war-videos/approve", videoId);
      const approvedCount = result.approvedCount ?? 1;
      toast({
        title: "Video approved",
        description: result.trustedUploader
          ? `${result.trustedUploader.ingameName} is now trusted. ${approvedCount} pending ${approvedCount === 1 ? "video was" : "videos were"} published.`
          : undefined,
      });
      router.refresh();
    } catch (error) {
      const description = error instanceof Error ? error.message : "Request failed";
      toast({ title: "Approval failed", description, variant: "destructive" });
    } finally {
      setIsApproving(false);
    }
  };

  const reject = async () => {
    setIsRejecting(true);
    try {
      await postVideoAction("/api/admin/war-videos/reject", videoId);
      toast({ title: "Video rejected" });
      router.refresh();
    } catch (error) {
      const description = error instanceof Error ? error.message : "Request failed";
      toast({ title: "Rejection failed", description, variant: "destructive" });
    } finally {
      setIsRejecting(false);
    }
  };

  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button asChild variant="outline" size="sm" className="h-8">
        <Link href={`/war-videos/${videoId}`}>
          <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
          Review
        </Link>
      </Button>
      <Button asChild variant="outline" size="sm" className="h-8">
        <Link href={`/war-videos/${videoId}/edit`}>
          <Pencil className="mr-1.5 h-3.5 w-3.5" />
          Edit
        </Link>
      </Button>
      {canReview && (
        <>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" className="h-8 bg-emerald-700 text-white hover:bg-emerald-600" disabled={isApproving || isRejecting}>
                <Check className="size-3.5" />{isApproving ? "Approving" : "Approve"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Trust {uploader} and publish all pending videos?</AlertDialogTitle>
                <AlertDialogDescription>
                  This marks {uploader} as a trusted uploader and publishes every pending video from this player, including videos outside the current filters.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={approve}>Trust and publish all</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" size="sm" className="h-8" disabled={isApproving || isRejecting}>
                <Trash className="mr-1.5 h-3.5 w-3.5" />
                Reject
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reject this war video?</AlertDialogTitle>
                <AlertDialogDescription>
                  This marks the submission as rejected. If the video was uploaded through CereBro and the YouTube URL can be parsed, CereBro may also delete the YouTube video.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={reject}>
                  {isRejecting ? "Rejecting" : "Reject video"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}
