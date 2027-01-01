"use client"

import Image from "next/image"
import Link from "next/link"
import { ArrowLeftToLine, ArrowRightFromLine, ArrowUpRight, BookOpen, ChevronDown, ChevronsDown, ChevronsUp, Layers, Link as Chain } from "lucide-react"
import { Fragment, useId, type ReactNode } from "react"
import type { ChampionClass } from "@prisma/client"
import { EFFECT_FORM_LABELS, EFFECT_DIRECTION_LABELS, type EffectDirection, type EffectForm } from "@cerebro/core/domain/ability-source"
import type { ChampionKitEffect, ChampionKitAbilityTarget, ChampionKitSourceGroup } from "@/lib/champion-kit"
import { findInlineSourceReference, formatSynergyStars, groupSynergySourceDisplay, synergySourcePresentation, type synergyPartners, type SynergySourceDisplay } from "@/lib/champion-kit-source-display"
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper"
import { getChampionClassColors } from "@/lib/championClassHelper"
import type { ChampionImages } from "@/types/champion"
import { resistanceLabel, type ResistanceDetail } from "@cerebro/core/domain/champion-resistance"
import type { RecordedResistanceValue } from "@/lib/champion-resistance-values"
import type { EffectFact } from "@cerebro/core/domain/champion-effect-facts"
import { effectActivation } from "@/lib/effect-detail-copy"
import { EffectExplanation, EffectFacts, ReviewedSummary } from "./effect-facts"
import styles from "./effect-sources.module.css"

const SOURCE_MARKS = {
  BUFF: { icon: ChevronsUp, label: EFFECT_FORM_LABELS.BUFF, color: "text-green-300" },
  DEBUFF: { icon: ChevronsDown, label: EFFECT_FORM_LABELS.DEBUFF, color: "text-rose-300" },
  PASSIVE: { icon: Layers, label: EFFECT_FORM_LABELS.PASSIVE, color: "text-violet-300" },
  GAIN: { icon: ArrowLeftToLine, label: EFFECT_DIRECTION_LABELS.GAIN, color: "text-emerald-300" },
  INFLICT: { icon: ArrowRightFromLine, label: EFFECT_DIRECTION_LABELS.INFLICT, color: "text-[#ffab91]" },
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
  return <span className={`inline-flex max-w-full flex-wrap gap-x-3 gap-y-1 ${className}`}>
    {known.map(mark => {
      const { icon: Icon, label, color } = SOURCE_MARKS[mark]
      return <span key={mark} data-effect-mark={mark} className={`inline-flex items-center gap-1 text-xs font-semibold leading-5 ${color}`}>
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
  return <p className={styles.condition}>{children}</p>
}

function sourceGroupLabel(effect: ChampionKitEffect, group: ChampionKitSourceGroup) {
  const labels = sourceMarks(effect.type, group.effectForm, group.effectDirection).map(mark => SOURCE_MARKS[mark].label)
  return `${labels.join(" ") || effect.name} sources`
}

export function EffectSources({ effect, groups, onViewAbility, onViewSynergies, abilityHref, synergiesHref, compact = false }: {
  compact?: boolean
  effect: ChampionKitEffect
  groups: ChampionKitSourceGroup[]
  onViewAbility?: (recordId: string) => void
  onViewSynergies?: (synergyId?: string) => void
  abilityHref?: (target: ChampionKitAbilityTarget) => string
  synergiesHref?: string
}) {
  if (!groups.length) return null
  const single = compact && groups.length === 1 && groups[0].nativeSources.length === 1 && !groups[0].synergies.length
    ? groups[0].nativeSources[0] : null
  const credit = single && abilityReference(effect.name, single.label, single.target, onViewAbility, abilityHref)
  return <div data-effect-sources data-compact={compact || undefined} className={styles.sources}>
    {groups.map(group => <section key={group.key} aria-label={sourceGroupLabel(effect, group)} className={styles.group}>
      <div className="space-y-3">
        {group.nativeSources.map(source => {
          const copy = compact ? effectActivation(source.condition, source.facts) : undefined
          const reference = !single && abilityReference(effect.name, source.label, source.target, onViewAbility, abilityHref)
          const match = !copy && reference && findInlineSourceReference(source.condition, reference.label)
          return <div key={source.key} className={styles.native}>
            {source.resistance && <ResistanceBadge detail={source.resistance} />}
            {!single && <SourceHeader type={effect.type} group={group}>
              {!match && reference && <SourceReference {...reference} />}
            </SourceHeader>}
            {copy && <h4 className={styles.trigger}>{copy.trigger}</h4>}
            <EffectExplanation facts={source.facts}>
              {source.condition && <SourceCondition>
                {copy ? <ReviewedSummary text={copy.detail} />
                  : match && reference ? <>{match.before}<SourceReference {...reference} label={match.text} />{match.after}</>
                  : source.condition}
              </SourceCondition>}
            </EffectExplanation>
            <RecordedValues values={source.values} />
          </div>
        })}
      </div>
      {group.synergies.length > 0 && <div className={`space-y-4 ${group.nativeSources.length ? "mt-3 border-t border-white/[.05] pt-3" : ""}`}>
        {groupSynergySourceDisplay(group.synergies).map(source =>
          <SynergyDetails key={source.key} source={source} presentation={synergySourcePresentation(source, group, effect)}
            effectName={effect.name} type={effect.type} form={group.effectForm} direction={group.effectDirection}
            onViewAbility={onViewAbility} onViewSynergies={onViewSynergies} abilityHref={abilityHref} synergiesHref={synergiesHref} />
        )}
      </div>}
    </section>)}
    {compact && (credit || effect.abilityId) && <footer className={styles.credits}>
      {credit && <span><BookOpen size={15} aria-hidden /><SourceReference {...credit} /></span>}
      {effect.abilityId && <Link prefetch={false} href={`/glossary/${effect.abilityId}?group=${effect.type}`}
        aria-label={`View ${effect.name} in the glossary`}><BookOpen size={14} aria-hidden />Glossary<ArrowUpRight size={14} aria-hidden /></Link>}
    </footer>}
  </div>
}

/** Both the kit reader and lazy glossary disclosure use the same level links and partner rules. */
export function SynergyDetails({ source, presentation, effectName, type, form, direction, onViewAbility, onViewSynergies, abilityHref, synergiesHref, trigger, owner }: {
  trigger?: string
  owner?: string
  source: SynergySourceDisplay
  presentation: ReturnType<typeof synergySourcePresentation>
  effectName: string
  type: ChampionKitEffect["type"]
  form: EffectForm
  direction: EffectDirection
  onViewAbility?: (recordId: string) => void
  onViewSynergies?: (synergyId?: string) => void
  abilityHref?: (target: ChampionKitAbilityTarget) => string
  synergiesHref?: string
}) {
  const bonus = source.bonus
  const firstFact = source.references[0].fact
  const sharedFact = firstFact && source.references.every(row =>
    row.fact?.label === firstFact.label && row.fact.value === firstFact.value) ? firstFact : undefined
  const copy = trigger && sharedFact && presentation.nonStacking && source.conditions.length === 1
    ? effectActivation(source.conditions[0]) : undefined
  const body = copy && copy.trigger === trigger ? [copy.detail] : presentation.conditions
  const references = synergyReferences(source, effectName, !!sharedFact, onViewSynergies, synergiesHref)
  const ranks = source.references[0].rarities
  const ownerLabel = owner && ranks?.length && source.references.every(row => formatSynergyStars(row.rarities) === formatSynergyStars(ranks))
    ? owner + " " + formatSynergyStars(ranks) : undefined
  return <SynergySource ownerLabel={ownerLabel} summarized={!!trigger} fact={sharedFact} activation={presentation} heading={references.heading}
    type={type} form={form} direction={direction}
    nonStacking={presentation.nonStacking} variants={references.variants} resistance={source.resistance}
    conditions={bonus ? [bonus.text] : body} effectName={effectName}>
    {bonus && <>
      <p className="text-xs leading-5 text-slate-400">Applies to {bonus.sources.map((application, index) => {
        const reference = abilityReference(effectName, application.label, application.target, onViewAbility, abilityHref)
        return <Fragment key={application.target.recordId}>{index > 0 && (index === bonus.sources.length - 1 ? " and " : ", ")}{reference ? <SourceReference {...reference} /> : application.label}</Fragment>
      })}.</p>
      <details className="group/source-details">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded text-xs text-slate-400 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 sm:min-h-8"><ChevronDown aria-hidden="true" className="h-3 w-3 transition-transform group-open/source-details:rotate-180" />Source details <span className="text-slate-500">({source.conditions.length})</span></summary>
        <div className="space-y-3 pb-1 pt-1">{source.conditions.map(condition => <SourceCondition key={condition}>{condition}</SourceCondition>)}</div>
      </details>
    </>}
    <RecordedValues values={source.values} />
  </SynergySource>
}

function synergyReferences(source: SynergySourceDisplay, effect: string, sharedFact: boolean, onView?: (synergyId?: string) => void, href?: string) {
  function reference(label: string, fullName: string, id?: string): SourceReferenceProps {
    return { label, ariaLabel: `View ${effect} synergy: ${fullName}`,
      onSelect: onView ? () => onView(id) : undefined,
      href: !onView && href && id ? `${href.split("#")[0]}#champion-synergy-${encodeURIComponent(id)}` : href }
  }
  const [first] = source.references
  const family = source.family ?? first.label
  const levelsVary = new Set(source.references.map(row => row.level)).size > 1
  const ownersVary = new Set(source.references.map(row => formatSynergyStars(row.rarities))).size > 1
  const partnersVary = new Set(source.references.map(row => row.partnerRequirement)).size > 1
  // Only a single matching card can be linked directly from the title.
  const heading = source.references.length === 1 ? reference(first.label, first.label, first.synergyId) : reference(family, family)
  const hasValues = !sharedFact && source.references.some(row => row.fact)
  if (!sharedFact && levelsVary && ownersVary && !partnersVary && source.references.every(row => row.fact?.label === "Chance" && row.rarities?.length)) {
    const variants = <div className={styles.chances}>
      <span>Activation chance by champion rarity</span>
      <div>{source.references.map(row =>
        <div key={row.key}>
          <strong>{row.fact!.value}</strong>
          <SourceReference {...reference(formatSynergyStars(row.rarities), row.label, row.synergyId)} />
        </div>
      )}</div>
    </div>
    return { heading, variants }
  }
  if (!hasValues && !levelsVary && !ownersVary && !(partnersVary && source.champions.length > 1)) return { heading }
  const variants = <div className={styles.variants}>{source.references.map(row => {
    const owner = ownersVary ? `Champion ${formatSynergyStars(row.rarities)}` : ""
    const partner = partnersVary ? row.partnerRarities?.length
      ? `${source.champions[0].name} ${formatSynergyStars(row.partnerRarities)}` : row.partnerRequirement : ""
    const label = levelsVary ? `Lv. ${row.level}` : owner || partner
    return <div key={row.key}>
      {hasValues && row.fact && <strong>{row.fact.value} <small>{row.fact.label}</small></strong>}
      {label && <SourceReference {...reference(label, row.label, row.synergyId)} />}
      {owner && owner !== label && <span>{owner}</span>}
      {partner && partner !== label && <span>{partner}</span>}
    </div>
  })}</div>
  return { heading, variants }
}

const REQUIREMENT_LABEL = {
  SINGLE: "Synergy with", OR: "Synergy with any one of", AND: "Synergy with all of", UNKNOWN: "Synergy partners",
}

export function SynergySource({ activation, type, form, direction, heading, variants, fact, conditions, effectName, ownerLabel, summarized, nonStacking, resistance, children }: {
  activation: ReturnType<typeof synergyPartners>
  type: ChampionKitEffect["type"]
  form: EffectForm
  direction: EffectDirection
  heading: SourceReferenceProps
  variants?: ReactNode
  fact?: EffectFact
  ownerLabel?: string
  summarized?: boolean
  conditions: string[]
  effectName: string
  nonStacking: boolean
  resistance?: ResistanceDetail
  children?: ReactNode
}) {
  const title = useId()
  const requirement = useId()
  const { mode, partners, fallbackRequirement } = activation
  return <div className={styles.container}>
    <section className={styles.synergy} data-synergy-source aria-labelledby={title}>
      <div className={styles.heading}>
        <h4 id={title}><SourceReference {...heading} /></h4>
        {!summarized && <EffectSourceMarks className="ms-auto" type={type} form={form} direction={direction} />}
      </div>
      {ownerLabel && <div className={styles.owner}>{ownerLabel}</div>}
      {fact && <EffectFacts facts={[fact]} />}
      {(partners.length > 0 || fallbackRequirement) && <div id={requirement} className={styles.requirement}>
        <Chain size={14} aria-hidden="true" />{REQUIREMENT_LABEL[mode]}
      </div>}
      {partners.length > 0 && <ul aria-labelledby={requirement} className={styles.partners}>{partners.map(partner => {
        const color = partner.class ? getChampionClassColors(partner.class as ChampionClass)?.color : undefined
        const content = <>
          <Image src={getChampionImageUrlOrPlaceholder(partner.images as ChampionImages, "64")} alt="" width={34} height={34}
            style={color ? { filter: `drop-shadow(0 0 4px ${color}55)` } : undefined} />
          <span>{partner.shortName ?? partner.name}{partner.stars && <small>{partner.stars}</small>}</span>
        </>
        return <li key={partner.slug ?? partner.name}>
          {partner.slug ? <Link prefetch={false} href={`/champions/${partner.slug}`} title={partner.name}
            aria-label={partner.stars ? `${partner.name}, ${partner.stars}` : partner.name}>{content}</Link>
            : <span title={partner.name}>{content}</span>}
        </li>
      })}</ul>}
      {fallbackRequirement && <p className="text-xs text-slate-300">{fallbackRequirement}</p>}
      {variants}
      <div className={styles.benefit}>
        {resistance && <ResistanceBadge detail={resistance} />}
        {conditions.map(condition => <SynergyBenefit key={condition} text={condition} effect={effectName} />)}
        {children}
      </div>
      {nonStacking && <footer className={styles.nonStacking}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 3 18 18M8 5l4-2 10 5-6 3M12 13 2 8l2-1M2 12l10 5 2-1M19 13.5l3-1.5M2 16l10 5 5-2.5" />
        </svg>Doesn’t stack
      </footer>}
    </section>
  </div>
}

function SynergyBenefit({ text, effect }: { text: string; effect: string }) {
  const name = effect.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const value = new RegExp(`([+−-]?\\b\\d+(?:\\.\\d+)?(?:%(?: ${name}\\b)?|s\\b| seconds?\\b| stacks?\\b))`, "gi")
  return <p>{text.split(value).map((part, index) => index % 2 ? <strong key={index}>{part}</strong> : part)}</p>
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
