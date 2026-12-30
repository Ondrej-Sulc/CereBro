import { GlossaryShell } from './glossary-views';
import cards from './glossary-champion-grid.module.css';

export default function LoadingGlossary() {
  return <GlossaryShell>
    <div role="status" className="space-y-4 motion-safe:animate-pulse">
      <p className="text-sm text-slate-400">Loading effect glossary…</p>
      <div className="h-12 w-1/3 rounded bg-slate-800" />
      <div className="h-11 rounded-xl bg-slate-800/50" />
      <div className={cards.grid}>
        {Array.from({ length: 8 }, (_, id) => <div key={id} className="h-48 rounded-xl bg-slate-800/50" />)}
      </div>
    </div>
  </GlossaryShell>;
}
