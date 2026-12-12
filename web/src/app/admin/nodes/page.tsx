import { curatedNodeModifierSelect } from "@cerebro/core/domain/node-modifiers/native-icons";
import { AdminHeader } from "../components/admin-header"
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import AdminNodeManagerClient from "@/components/admin/admin-node-manager-client";
import { ensureAdmin } from "../actions";

export const metadata: Metadata = {
  title: "War Node Manager - CereBro",
  description:
    "Manage war node modifiers, tier ranges, and map allocations for alliance war planning.",
};

export default async function AdminNodeManagerPage() {
  await ensureAdmin("MANAGE_WAR_CONFIG");

  const warNodes = await prisma.warNode.findMany({
    orderBy: { nodeNumber: 'asc' },
    include: {
        allocations: {
            include: {
                nodeModifier: { select: curatedNodeModifierSelect }
            }
        }
    }
  });

  // Fetch a list of modifiers for the combobox (maybe limit to first 100 or implement search)
  // For initial load, we might not need all 3600. The client component will handle search via server action.
  
  return (
    <div className="space-y-5">
      <AdminHeader id="nodes" />
      <AdminNodeManagerClient initialNodes={warNodes} />
    </div>
  );
}
