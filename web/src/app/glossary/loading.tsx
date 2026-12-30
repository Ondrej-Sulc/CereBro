import { GlossaryShell } from './glossary-views';
import cards from './glossary-champion-grid.module.css';

export default function LoadingGlossary() {
  return <GlossaryShell>
    <div role="status" className="space-y-4 motion-safe:animate-pulse">
      <p className="text-sm text-slate-400">Loading effect glossary…</p>
      <div className="h-12 w-1/3 rounded bg-slate-800" />
      <div className="h-11 rounded-xl bg-slate-800/50" />
      <div className={cards.results}>
        <div className={cards.lanes}>
          {['kit', 'team'].map(group => <div key={group} className={cards.lane}>
            <div className="my-4 h-5 w-32 rounded bg-slate-800" />
            <div className={cards.grid}>
              {Array.from({ length: 4 }, (_, id) => <div key={id} className="h-28 rounded-xl bg-slate-800/50" />)}
            </div>
          </div>)}
        </div>
      </div>
    </div>
  </GlossaryShell>;
}
