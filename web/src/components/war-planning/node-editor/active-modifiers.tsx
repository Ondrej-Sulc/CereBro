import { NodeModifierIcon } from "@/components/nodes/NodeModifierIcon";
import { badgeVariants } from "@/components/ui/badge";
import { Info } from "lucide-react";
import { PickerPanel } from "@/components/comboboxes/picker-panel";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { NodeModifier } from "@prisma/client";

interface ActiveModifiersProps {
  modifiers: NodeModifier[];
}

export function ActiveModifiers({ modifiers }: ActiveModifiersProps) {
  if (modifiers.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {modifiers.map((mod) => (
        <Popover key={mod.id}>
          <PopoverTrigger className={badgeVariants({ variant: "outline", className: "gap-1.5 cursor-pointer border-slate-700 bg-slate-900/50 text-slate-300 hover:bg-slate-800 transition-colors focus:ring-1 focus:ring-sky-500/50" })}>
              <NodeModifierIcon iconKey={mod.iconKey} size={14} />{mod.name}
          </PopoverTrigger>
          <PickerPanel title={mod.name} icon={mod.iconKey
            ? <NodeModifierIcon iconKey={mod.iconKey} size={18} />
            : <Info size={17}/>}>
            <div className="whitespace-pre-wrap break-words px-4 py-3.5 text-sm leading-relaxed text-slate-200">
              {mod.description}
            </div>
          </PickerPanel>
        </Popover>
      ))}
    </div>
  );
}
