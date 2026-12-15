import type { ReactNode } from "react";
import { X } from "lucide-react";
import { DialogClose, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WarRouteArt } from "./my-war/summary";
import styles from "./planner-dialog.module.css";

export function WarDialogHeader({ title, children }: { title: string; children: ReactNode }) {
  return (
    <DialogHeader className={styles.header}>
      <WarRouteArt />
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{children}</DialogDescription>
      <DialogClose aria-label="Close dialog"><X size={18}/></DialogClose>
    </DialogHeader>
  );
}
