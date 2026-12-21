"use client"

import Image from "next/image"
import Link from "next/link"
import { ArrowLeftToLine, ArrowRightFromLine, ArrowUpRight, ChevronDown, ChevronsDown, ChevronsUp, Layers } from "lucide-react"
import { Fragment, type ReactNode } from "react"
import type { ChampionClass } from "@prisma/client"
import { EFFECT_FORM_LABELS, EFFECT_DIRECTION_LABELS, type EffectDirection, type EffectForm } from "@cerebro/core/domain/ability-source"
import type { ChampionKitEffect, ChampionKitAbilityTarget, ChampionKitSourceGroup, ChampionKitPartnerSources } from "@/lib/champion-kit"
import { findInlineSourceReference, groupSynergySourceDisplay } from "@/lib/champion-kit-source-display"
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper"
import { getChampionClassColors } from "@/lib/championClassHelper"
import type { ChampionImages } from "@/types/champion"
import { resistanceLabel, type ResistanceDetail } from "@cerebro/core/domain/champion-resistance"
import type { RecordedResistanceValue } from "@/lib/champion-resistance-values"

const SOURCE_MARKS = {
  BUFF: { icon: ChevronsUp, label: EFFECT_FORM_LABELS.BUFF, color: "border-green-400/25 bg-green-400/10 text-green-300" },
  DEBUFF: { icon: ChevronsDown, label: EFFECT_FORM_LABELS.DEBUFF, color: "border-rose-400/25 bg-rose-400/10 text-rose-300" },
  PASSIVE: { icon: Layers, label: EFFECT_FORM_LABELS.PASSIVE, color: "border-violet-400/30 bg-violet-400/[.13] text-violet-300" },
  GAIN: { icon: ArrowLeftToLine, label: EFFECT_DIRECTION_LABELS.GAIN, color: "border-emerald-300/25 bg-emerald-400/[.12] text-emerald-300" },
  INFLICT: { icon: ArrowRightFromLine, label: EFFECT_DIRECTION_LABELS.INFLICT, color: "border-orange-300/25 bg-orange-400/[.12] text-[#ffab91]" },
}

function sourceMarks(type: ChampionKitEffect["type"], form: EffectForm, direction: EffectDirection) {
  const marks = [form, type === "ABILITY" ? direction : "UNKNOWN"] as const
  return marks.filter(mark => mark !== "UNKNOWN")
}

export function EffectSourceMarks({ type, form, direction = "UNKNOWN", className = "" }: {
  type: ChampionKitEffect["type"]
  form: EffectForm
  direction?: EffectDirection
  className?: string
}) {
  const known = sourceMarks(type, form, direction)
  if (!known.length) return null
  return <span className={`inline-flex max-w-full flex-wrap gap-1 ${className}`}>
    {known.map(mark => {
      const { icon: Icon, label, color } = SOURCE_MARKS[mark]
      return <span key={mark} data-effect-mark={mark} className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-semibold leading-4 ${color}`}>
        <Icon size={15} strokeWidth={2.6} aria-hidden="true" />{label}
      </span>
    })}
  </span>
}

function SourceHeader({ type, group, children }: { type: ChampionKitEffect["type"]; group: ChampionKitSourceGroup; children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm empty:hidden">
    {children}
    <EffectSourceMarks className="ms-auto" type={type} form={group.effectForm} direction={group.effectDirection} />
  </div>
}

function SourceCondition({ children }: { children: ReactNode }) {
  return <p className="break-words text-sm leading-6 text-slate-300">{children}</p>
}

function sourceGroupLabel(effect: ChampionKitEffect, group: ChampionKitSourceGroup) {
  const labels = sourceMarks(effect.type, group.effectForm, group.effectDirection).map(mark => SOURCE_MARKS[mark].label)
  return `${labels.join(" ") || effect.name} sources`
}

export function EffectSources({ effect, groups, onViewAbility, onViewSynergies, abilityHref, synergiesHref }: {
  effect: ChampionKitEffect
  groups: ChampionKitSourceGroup[]
  onViewAbility?: (recordId: string) => void
  onViewSynergies?: (synergyId?: string) => void
  abilityHref?: (target: ChampionKitAbilityTarget) => string
  synergiesHref?: string
}) {
  if (!groups.length) return null
  return <div data-effect-sources className="divide-y divide-white/[.07] border-t border-white/[.06] px-5">
    {groups.map(group => <section key={group.key} aria-label={sourceGroupLabel(effect, group)} className="py-3.5">
      <div className="space-y-3">
        {group.nativeSources.map(source => {
          const reference = abilityReference(effect.name, source.label, source.target, onViewAbility, abilityHref)
          const match = reference && findInlineSourceReference(source.condition, reference.label)
          return <div key={source.key} className="min-w-0 space-y-1.5">
            {source.resistance && <ResistanceBadge detail={source.resistance} />}
            <SourceHeader type={effect.type} group={group}>
              {!match && reference && <SourceReference {...reference} />}
            </SourceHeader>
            {source.condition && <SourceCondition>
              {match && reference ? <>{match.before}<SourceReference {...reference} label={match.text} />{match.after}</> : source.condition}
            </SourceCondition>}
            <RecordedValues values={source.values} />
          </div>
        })}
      </div>
      {group.synergies.length > 0 && <div className={`space-y-4 ${group.nativeSources.length ? "mt-3 border-t border-white/[.05] pt-3" : ""}`}>
        {groupSynergySourceDisplay(group.synergies).map(source => {
          const compactReferences = new Map<string, (typeof source.references)[number]>()
          for (const reference of source.references) {
            const key = reference.level ?? reference.label
            const existing = compactReferences.get(key)
            if (!existing) compactReferences.set(key, { ...reference })
            // Star-only alternatives share one link to the full synergy view.
            else if (existing.synergyId !== reference.synergyId) existing.synergyId = undefined
          }
          const visibleReferences = [...compactReferences.values()]
          const variants = visibleReferences.length > 1
          const bonus = source.bonus
          return <div key={source.key} className="space-y-1.5">
            <SynergySourceBadge champions={source.champions} anyOne={!!bonus && source.champions.length > 1} />
            {source.resistance && <ResistanceBadge detail={source.resistance} />}
            <SourceHeader type={effect.type} group={group}>
              {variants && <span className="font-medium text-indigo-200">{source.family}</span>}
              {visibleReferences.map(reference => <SourceReference key={reference.key}
                label={variants && reference.level ? `Lv. ${reference.level}` : reference.label}
                ariaLabel={`View ${effect.name} synergy: ${reference.label}`}
                onSelect={onViewSynergies ? () => onViewSynergies(reference.synergyId) : undefined}
                href={!onViewSynergies && synergiesHref ? reference.synergyId ? `${synergiesHref.split("#")[0]}#champion-synergy-${encodeURIComponent(reference.synergyId)}` : synergiesHref : undefined}
              />)}
            </SourceHeader>
            {bonus ? <>
              <SourceCondition>{bonus.text}{bonus.nonStacking && " Does not stack."}</SourceCondition>
              <p className="text-xs leading-5 text-slate-400">Applies to {bonus.sources.map((application, index) => {
                const reference = abilityReference(effect.name, application.label, application.target, onViewAbility, abilityHref)
                return <Fragment key={application.target.recordId}>{index > 0 && (index === bonus.sources.length - 1 ? " and " : ", ")}{reference ? <SourceReference {...reference} /> : application.label}</Fragment>
              })}.</p>
              <details className="group/source-details">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded text-xs text-slate-400 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 sm:min-h-8"><ChevronDown aria-hidden="true" className="h-3 w-3 transition-transform group-open/source-details:rotate-180" />Source details <span className="text-slate-500">({source.conditions.length})</span></summary>
                <div className="space-y-3 pb-1 pt-1">{source.conditions.map(condition => <SourceCondition key={condition}>{condition}</SourceCondition>)}</div>
              </details>
            </> : source.conditions.map(condition => <SourceCondition key={condition}>{condition}</SourceCondition>)}
            <RecordedValues values={source.values} />
          </div>
        })}
      </div>}
    </section>)}
  </div>
}

export function SynergySourceBadge({ champions, anyOne = false }: { champions: ChampionKitPartnerSources["champions"]; anyOne?: boolean }) {
  return <span data-synergy-badge className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-indigo-300/20 bg-indigo-300/[.07] px-2 py-1 text-indigo-200">
    <span className="text-[11px] font-semibold leading-4">Synergy</span>
    {anyOne && <span className="text-xs text-slate-400">Any one of</span>}
    {champions.length > 0 && <span className="inline-flex max-w-full flex-wrap items-center gap-1">{champions.map(champion => {
      const color = champion.class ? getChampionClassColors(champion.class as ChampionClass)?.color : undefined
      const portrait = <Image src={getChampionImageUrlOrPlaceholder(champion.images as ChampionImages, "64")} alt="" width={24} height={24} className="h-6 w-6 rounded object-contain" style={color ? { filter: `drop-shadow(0 0 4px ${color}55)` } : undefined} />
      const className = "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
      return champion.slug ? <Link key={champion.slug} prefetch={false} href={`/champions/${champion.slug}`} aria-label={`View ${champion.name}`} title={champion.name} className={className}>{portrait}</Link>
        : <span key={champion.name} role="img" aria-label={champion.name} title={champion.name} className={className}>{portrait}</span>
    })}</span>}
  </span>
}

type SourceReferenceProps = { label: string; ariaLabel: string; onSelect?: () => void; href?: string }

function abilityReference(effect: string, label: string, target: ChampionKitAbilityTarget | null, onViewAbility?: (recordId: string) => void,
  abilityHref?: (target: ChampionKitAbilityTarget) => string): SourceReferenceProps | undefined {
  if (!target || (!onViewAbility && !abilityHref)) return undefined
  return { label: label || target.title, ariaLabel: `Read ${effect}: ${label || target.title}`,
    onSelect: onViewAbility ? () => onViewAbility(target.recordId) : undefined, href: !onViewAbility ? abilityHref?.(target) : undefined }
}

function SourceReference({ label, ariaLabel, onSelect, href }: SourceReferenceProps) {
  const className = "inline rounded-sm text-left font-medium text-sky-200 underline decoration-sky-300/35 underline-offset-[3px] transition-colors hover:text-white hover:decoration-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
  const content = <><span>{label}</span><ArrowUpRight aria-hidden="true" className="ml-0.5 inline h-3 w-3 align-baseline text-sky-300/70" /></>
  return <>{onSelect ? <button type="button" aria-label={ariaLabel} onClick={onSelect} className={className}>{content}</button>
    : href ? <Link href={href} aria-label={ariaLabel} className={className}>{content}</Link>
      : <span className="font-medium text-slate-300">{label}</span>}</>
}

function ResistanceBadge({ detail }: { detail: ResistanceDetail }) {
  return <p className="text-xs font-semibold text-cyan-200">{resistanceLabel(detail)}<span className="ml-1.5 font-normal text-slate-500">· See source conditions</span></p>
}

function RecordedValues({ values }: { values?: RecordedResistanceValue[] }) {
  if (!values?.length) return null
  return <div data-resistance-values className="space-y-2 border-l-2 border-cyan-300/20 pl-3">{values.map(value => <div key={`${value.label}:${value.text}`}>
    <p className="text-[11px] font-semibold text-cyan-200/80">{value.label}</p>
    <p className="break-words text-sm leading-6 text-slate-300">{value.text}</p>
  </div>)}</div>
}
