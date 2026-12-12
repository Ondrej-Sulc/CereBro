export function SectionLinks({ sections }: { sections: Record<string, string> }) {
  return (
    <nav aria-label="On this page" className="flex flex-wrap gap-2">
      {Object.entries(sections).map(([id, label]) => (
        <a key={id} href={`#${id}`} className="rounded-md border bg-card px-3 py-2 text-xs font-medium text-slate-300 hover:border-cyan-300/50 hover:text-cyan-200">
          {label}
        </a>
      ))}
    </nav>
  )
}
