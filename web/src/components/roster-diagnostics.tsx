"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { diagnosticConsent, diagnosticFeedback, diagnosticReasons, type DiagnosticOffer, type DiagnosticSummary } from "@/lib/roster-diagnostics";

const endpoint = "/api/profile/roster/diagnostics";
const labels: Record<string, string> = { ...diagnosticReasons, ...diagnosticFeedback };

function LocalPreview({ file }: { file: Blob }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // Use the local file directly. No remote image optimizer or public URL.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} alt="Full screenshot selected for sharing" className="ph-no-capture w-full rounded-lg" />;
}

export function ShareRosterDiagnostic({ candidates, onDismiss }: {
  candidates: { offer: DiagnosticOffer; file: Blob }[]; onDismiss: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState<number[]>([]);
  const { offer, file } = candidates[index];
  const dismiss = useRef(onDismiss);
  useEffect(() => { dismiss.current = onDismiss; }, [onDismiss]);
  useEffect(() => {
    const timer = setTimeout(() => dismiss.current(), 30 * 60_000);
    return () => clearTimeout(timer);
  }, []);

  async function share() {
    if (busy || sent.includes(index)) return;
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST", body: file, headers: {
          "x-roster-offer": JSON.stringify(offer), "x-roster-consent": diagnosticConsent,
          "x-roster-feedback": feedback,
        },
      });
      if (response.ok || response.status === 409) {
        setSent([...sent, index]);
        setMessage(response.ok ? `Image ${offer.imageIndex + 1} shared. You can delete the copy below.` :
          "This image was already submitted. Deleted copies cannot be shared again.");
        router.refresh();
      } else if (response.status === 410) {
        setMessage("The sharing window has closed. Your roster is unchanged.");
      } else if (response.status === 413) {
        setMessage("This screenshot is too large to share. Your roster is unchanged.");
      } else {
        setMessage("Couldn’t share this screenshot. Your roster is unchanged.");
      }
    } catch {
      setMessage("Connection interrupted. Check your shared screenshots before trying again.");
    } finally { setBusy(false); }
  }

  return <div className="ph-no-capture rounded-xl border border-slate-800 bg-slate-900/60 px-4 text-sm text-slate-300">
    <button type="button" className="flex min-h-12 w-full items-center gap-2 text-left font-medium"
      aria-expanded={open} onClick={() => setOpen(!open)}>
      <ShieldCheck className="shrink-0 text-sky-300" size={17} aria-hidden />
      Help improve recognition
      <ChevronDown className="ml-auto shrink-0" size={16} aria-hidden />
    </button>
    {open && <fieldset disabled={busy} className="min-w-0 space-y-3 pb-3">
      <p>Sharing is optional. Only full CereBro admins can open the selected <strong>full screenshot</strong> and rerun recognition to investigate mistakes. Access ends after 7 days and the copy is automatically deleted.</p>
      <p>Only share your own image. Check for private messages and notifications first. Sharing uses no screenshot allowance.</p>
      <select aria-label="Screenshot to share" className="h-11 w-full rounded-lg bg-slate-950 px-2 text-base" value={index}
        onChange={event => { setIndex(Number(event.target.value)); setFeedback(""); setMessage(""); }}>
        {candidates.map(({ offer }, i) => <option key={offer.imageIndex} value={i}>
          Image {offer.imageIndex + 1} · {sent.includes(i) ? "Submitted" : diagnosticReasons[offer.reason]}
        </option>)}
      </select>
      {!sent.includes(index) && <>
        <LocalPreview file={file} />
        <select aria-label="What happened?" value={feedback} onChange={e => setFeedback(e.target.value)}
          className="h-11 w-full rounded-lg bg-slate-950 px-2 text-base">
          <option value="">What happened? (optional)</option>
          {Object.entries(diagnosticFeedback).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <button type="button" onClick={share} className="min-h-12 w-full rounded-lg bg-sky-400 font-semibold text-slate-950">
          {busy ? "Sharing…" : "Share this screenshot"}
        </button>
      </>}
      {message && <p role="status">{message}</p>}
      <button type="button" onClick={onDismiss} className="min-h-11 w-full">{sent.length ? "Done" : "No thanks"}</button>
    </fieldset>}
  </div>;
}

export function SharedRosterDiagnostics({ copies, onLoad }: {
  copies: DiagnosticSummary[]; onLoad?: (file: File) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (!copies.length && !message) return null;
  async function handle(copy: DiagnosticSummary) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`${endpoint}/${copy.id}`, { method: onLoad ? "GET" : "DELETE", cache: "no-store" });
      if (response.status === 404) {
        setMessage("This copy is no longer available.");
      } else if (!response.ok) {
        setMessage("Couldn’t access the shared copy. Refresh and try again.");
      } else if (onLoad) {
        onLoad(new File([await response.blob()], `diagnostic-${copy.id}.webp`, { type: "image/webp" }));
        setMessage("Added to the debug queue. Run processing to inspect the image.");
        return;
      } else {
        setMessage(response.status === 202
          ? "Access removed. Deletion will retry automatically. Your roster is unchanged."
          : "Shared copy deleted. Roster entries are unchanged.");
      }
      router.refresh();
    } catch {
      setMessage("Connection interrupted. Refresh to check the shared copy.");
    } finally { setBusy(false); }
  }

  return <section className="ph-no-capture space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-300">
    <h2 className="font-semibold text-white">{onLoad ? "Player-shared screenshots" : "Your shared screenshots"}</h2>
    <div className="max-h-64 divide-y divide-slate-800 overflow-y-auto">
      {copies.map(copy => <div key={copy.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div>
          <p>Image {copy.imageIndex + 1} · {labels[copy.reason]}</p>
          <p className="text-xs text-slate-400">Expires {copy.expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC</p>
        </div>
        <button type="button" className="min-h-11 font-medium text-sky-300" disabled={busy} onClick={() => handle(copy)}>
          {onLoad ? "Load for debugging" : "Delete copy"}
        </button>
      </div>)}
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
