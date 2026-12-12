"use client"

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { updateMonthlyCostAction } from "./actions"

export function TargetForm({ target }: { target: number | null }) {
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState("")
  return (
    <form onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      startTransition(async () => {
        try {
          await updateMonthlyCostAction(data)
          setMessage("Monthly target saved.")
        } catch {
          setMessage("Couldn’t save the target. Check the amount and try again.")
        }
      })
    }}>
      <div className="flex max-w-sm items-end gap-3">
        <label className="min-w-0 flex-1 space-y-1.5 text-sm font-medium">
          Monthly cost (EUR)
          <Input name="monthly_cost_eur" type="number" min="0.01" max="10000" step="0.01"
            required disabled={pending} defaultValue={target ?? ""} placeholder="120.00" onChange={() => setMessage("")} />
        </label>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      </div>
      <p role="status" className="mt-2 text-sm text-muted-foreground">{message}</p>
    </form>
  )
}
