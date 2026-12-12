"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { updateBotUserPermissions } from "../actions"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Settings } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { AVAILABLE_PERMISSIONS } from "@/lib/permissions"

interface EditPermissionsDialogProps {
  canGrantAdmin: boolean;
  botUserId: string;
  initialPermissions: string[];
  userName: string;
  isBotAdmin: boolean;
}

export function EditPermissionsDialog({ canGrantAdmin, botUserId, initialPermissions, userName, isBotAdmin: initialIsBotAdmin }: EditPermissionsDialogProps) {
  const router = useRouter()
  const [baseline, setBaseline] = useState({ permissions: initialPermissions, isBotAdmin: initialIsBotAdmin })
  const stale = baseline.isBotAdmin !== initialIsBotAdmin || JSON.stringify(baseline.permissions) !== JSON.stringify(initialPermissions)
  const [open, setOpen] = useState(false)
  const [permissions, setPermissions] = useState<string[]>(initialPermissions)
  const [isBotAdmin, setIsBotAdmin] = useState(initialIsBotAdmin)
  const [isPending, setIsPending] = useState(false)
  const { toast } = useToast()

  function changeOpen(next: boolean) {
    if (isPending) return
    setBaseline({ permissions: initialPermissions, isBotAdmin: initialIsBotAdmin })
    setPermissions(initialPermissions)
    setIsBotAdmin(initialIsBotAdmin)
    setOpen(next)
  }

  const handleToggle = (permId: string, checked: boolean) => {
    if (checked) {
      setPermissions([...permissions, permId])
    } else {
      setPermissions(permissions.filter(id => id !== permId))
    }
  }

  const handleSave = async () => {
    if (stale || isPending) return
    setIsPending(true)
    try {
      const result = await updateBotUserPermissions(botUserId, { permissions, isBotAdmin }, baseline)
      if (result.success) {
        toast({ title: "Permissions updated successfully" })
        setOpen(false)
      } else {
        if ("stale" in result && result.stale) {
          setOpen(false)
          router.refresh()
        }
        toast({ title: "Error", description: result.error, variant: "destructive" })
      }
    } catch (error: unknown) {
      const description = error instanceof Error ? error.message : "An unexpected error occurred"
      toast({ title: "Error", description, variant: "destructive" })
    } finally {
      setIsPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 px-2 text-xs font-medium border">
          <Settings className="w-3 h-3 mr-1" />
          {initialIsBotAdmin ? "Full Admin" : `${initialPermissions.length} permissions`}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Permissions</DialogTitle>
          <DialogDescription>
            Manage specific admin access for {userName}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="flex flex-row items-start space-x-3 space-y-0 p-3 bg-violet-500/10 rounded-lg border border-violet-400/30">
                <Checkbox 
                    id="isBotAdmin" 
                    disabled={!canGrantAdmin || isPending}
                    checked={isBotAdmin} 
                    onCheckedChange={(c) => setIsBotAdmin(c === true)}
                />
                <div className="space-y-1 leading-none">
                    <label
                        htmlFor="isBotAdmin"
                        className="text-sm font-bold text-violet-200 leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                    >
                        Full Bot Admin
                    </label>
                    <p className="text-sm text-violet-300">
                        {canGrantAdmin ? "Grants unrestricted access to all admin tools." : "Only full admins can change this setting."}
                    </p>
                </div>
          </div>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-background px-2 text-muted-foreground">Granular Permissions</span>
            </div>
          </div>

          <div className="grid gap-3 opacity-100 transition-opacity duration-200" style={{ opacity: isBotAdmin ? 0.5 : 1 }}>
            {AVAILABLE_PERMISSIONS.map((perm) => (
                <div key={perm.id} className="flex flex-row items-start space-x-3 space-y-0">
                    <Checkbox 
                        id={perm.id} 
                        checked={isBotAdmin || permissions.includes(perm.id)} 
                        disabled={isBotAdmin || isPending}
                        onCheckedChange={(c) => handleToggle(perm.id, c === true)}
                    />
                    <div className="space-y-1 leading-none">
                        <label
                            htmlFor={perm.id}
                            className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                        >
                            {perm.label}
                        </label>
                        <p className="text-sm text-muted-foreground">
                            {perm.description}
                        </p>
                    </div>
                </div>
            ))}
          </div>
        </div>
        {stale && <div role="alert" className="text-sm text-amber-300">
          Access changed while this dialog was open.
          <Button variant="link" disabled={isPending} onClick={() => changeOpen(true)}>Load current permissions</Button>
        </div>}
        <DialogFooter>
          <Button variant="outline" disabled={isPending} onClick={() => changeOpen(false)}>Cancel</Button>
          <Button disabled={stale || isPending || (isBotAdmin === initialIsBotAdmin && permissions.length === initialPermissions.length && permissions.every(p => initialPermissions.includes(p)))} onClick={handleSave}>
            {isPending ? "Saving..." : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
