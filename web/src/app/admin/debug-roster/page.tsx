import { AdminHeader } from "../components/admin-header"
import type { Metadata } from "next";
import { DebugRosterForm } from "@/components/DebugRosterForm";
import { ensureAdmin } from "../actions";
import { listDiagnostics } from "@/lib/roster-diagnostic-storage";

export const metadata: Metadata = {
  title: "Debug Roster Processing - CereBro",
  description:
    "Upload roster screenshots to inspect OCR output, bounding boxes, and detected text.",
};

export default async function DebugRosterPage() {
    const { isBotAdmin } = await ensureAdmin("MANAGE_SYSTEM");
    
    return (
        <div className="space-y-6">
            <AdminHeader id="debug-roster" />
            {isBotAdmin ? <DebugRosterForm shared={await listDiagnostics(null)} /> : <p>Only full bot admins can process debug screenshots.</p>}
        </div>
    );
}
