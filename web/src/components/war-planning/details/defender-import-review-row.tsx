import Image from "next/image";
import { Check, ChevronDown, Hash, ImageOff, ScanFace, ZoomIn } from "lucide-react";
import { ChampionCombobox, type ChampionComboboxOption } from "@/components/comboboxes/ChampionCombobox";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { WarDefenseImportRow } from "@/lib/war-defense-import";

type Props = {
  row: WarDefenseImportRow;
  node: number;
  defenderId: number | null;
  currentDefenderId: number | null;
  champions: ChampionComboboxOption[];
  destinations: number[];
  selected: boolean;
  selectable: boolean;
  disabled: boolean;
  onView?: (trigger: HTMLButtonElement) => void;
  onEdit: (node: number, defenderId: number | null, selected: boolean) => void;
};

export function DefenderReviewRow({
  row, node, defenderId, currentDefenderId, champions, destinations, selected, selectable, disabled, onView, onEdit,
}: Props) {
  const moved = node !== row.node;
  const edited = defenderId !== row.suggestedDefenderId;
  const onPlan = defenderId !== null && defenderId === currentDefenderId;
  const replacement = currentDefenderId !== null && !onPlan && !row.ambiguousFight;
  const current = champions.find(champion => champion.id === currentDefenderId)?.name ?? "saved defender";
  const pending = !selected && !row.ambiguousFight && !onPlan;
  const checkNode = !selected && !row.ambiguousFight && row.nodeNeedsReview && !moved;
  const checkChampion = pending && !edited && (row.championNeedsReview ?? (row.review && !row.nodeNeedsReview));
  const canMove = row.nodeNeedsReview && !row.ambiguousFight && (moved || destinations.length > 0);
  const fieldId = `war-defender-${row.node}`;
  const evidence = <>
    {row.evidence ? (
      <Image src={row.evidence} alt={`Screenshot portrait on node ${row.node}`} width={48} height={48} unoptimized
        className={cn("ph-no-capture size-11 rounded-lg border object-cover sm:size-12", checkChampion ? "border-amber-400" : "border-slate-600")} />
    ) : (
      <span className="grid size-11 place-items-center rounded-lg border border-dashed border-slate-600 text-slate-400 sm:size-12">
        <ImageOff className="size-4" aria-label="Portrait not visible" />
      </span>
    )}
    {row.badgeEvidence && (
      <Image src={row.badgeEvidence} alt={`Node badge read as ${row.node}`} width={44} height={27} unoptimized
        className={cn("ph-no-capture -mt-1 h-auto w-10 rounded-md border bg-slate-950", checkNode ? "border-sky-400 ring-1 ring-sky-400/40" : "border-slate-700")} />
    )}
    {onView && <ZoomIn aria-hidden="true" className="absolute -right-1 -top-1 size-4 rounded-full bg-slate-950 p-0.5 text-slate-200 group-hover:text-white" />}
  </>;

  return (
    <tr className={cn("focus-within:bg-slate-900/80 hover:bg-slate-900/50", selected && "bg-indigo-400/[.04]")}>
      <td className="py-2.5">
        {onView ? (
          <button type="button" aria-label={`View source screenshot for node ${row.node}`} title={`View screenshot ${row.screenshot}`}
            disabled={disabled} onClick={event => onView(event.currentTarget)}
            className="group relative mx-auto flex cursor-zoom-in flex-col items-center rounded-lg focus-visible:outline-2 focus-visible:outline-indigo-400">
            {evidence}
          </button>
        ) : <div className="mx-auto flex flex-col items-center">{evidence}</div>}
      </td>
      <th scope="row" className="text-center text-base font-semibold tabular-nums">
        {canMove ? (
          <div className="relative mx-auto w-12 sm:w-16">
            <select aria-label={`Correct node ${row.node}`} disabled={disabled} value={node}
              className={cn("h-11 w-full cursor-pointer appearance-none rounded-lg border bg-slate-900 pl-1.5 pr-4 text-center text-sm focus-visible:outline-indigo-400",
                checkNode ? "border-sky-400/60 text-sky-200" : "border-slate-600 text-slate-100")}
              onChange={event => {
                const next = Number(event.target.value);
                const needsMatch = !edited && row.championNeedsReview && !selected;
                onEdit(next, defenderId, next !== row.node && defenderId !== null && !needsMatch);
              }}>
              <option value={row.node}>{row.node}</option>
              {moved && <option value={node}>{node}</option>}
              {destinations.map(number => <option key={number} value={number}>{number}</option>)}
            </select>
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-0.5 top-3.5 size-4 text-slate-400 sm:right-1" />
          </div>
        ) : <span className={checkNode ? "text-sky-300" : "text-slate-200"}>{node}</span>}
      </th>
      <td className="py-2.5 pl-1.5 sm:pl-3">
        <Label htmlFor={fieldId} className="sr-only">Defender on node {node}</Label>
        <ChampionCombobox id={fieldId} champions={champions} value={defenderId?.toString() ?? ""}
          onSelect={value => onEdit(node, value ? Number(value) : null, Boolean(value) && !checkNode)}
          disabled={disabled || row.ambiguousFight} placeholder="Choose defender"
          className={cn("min-h-11 gap-0 rounded-lg border-slate-700 bg-slate-900 p-1",
            "[&>div:first-child>span]:line-clamp-none [&>div:first-child>span]:whitespace-normal [&>div:first-child>span]:[overflow-wrap:anywhere]",
            "[&>div:first-child>span]:text-slate-100 [&>div:first-child>span]:text-[13px] sm:[&>div:first-child>span]:text-sm",
            checkChampion && "border-amber-400/50")} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-4 text-slate-400 [&:not(:empty)]:mt-1.5">
          {checkNode && <span className="flex items-center gap-1 text-sky-300"><Hash aria-hidden="true" className="size-3.5" />Check node number</span>}
          {row.ambiguousFight ? <span>Multiple fights · edit on map</span>
            : onPlan ? <span>Already on plan</span> : <>
              {(checkChampion || defenderId === null) && <span className="flex items-center gap-1 text-amber-300">
                <ScanFace aria-hidden="true" className="size-3.5" />{defenderId === null ? edited ? "No champion selected" : "No match" : "Check champion"}
              </span>}
              {selected && (row.review || edited || moved) && <span className="flex items-center gap-1 text-emerald-300">
                <Check aria-hidden="true" className="size-3.5" />Selected
              </span>}
              {moved && <span>Read as {row.node}</span>}
              {replacement && <span className="text-amber-200">{defenderId === null ? "Current defender" : "Replaces"} {current}</span>}
            </>}
        </div>
      </td>
      <td className="text-center">
        <Checkbox className="relative mx-auto size-6 rounded-md border-slate-500 after:absolute after:-inset-2 data-[state=checked]:border-indigo-400 data-[state=checked]:bg-indigo-500 data-[state=checked]:text-white"
          aria-label={`Save defender on node ${node}`} checked={selected} disabled={disabled || !selectable}
          onCheckedChange={value => onEdit(node, defenderId, value === true)} />
      </td>
    </tr>
  );
}
