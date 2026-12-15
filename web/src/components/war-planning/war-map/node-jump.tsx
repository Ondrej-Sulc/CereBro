import { useState } from "react";
import { ChevronDown, Hash } from "lucide-react";
import type { WarMapType } from "@prisma/client";
import { getWarMapNodeNumbers } from "@cerebro/core/domain/war-map";
import type { WarPlacement } from "@cerebro/core/data/war-planning/types";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { PickerPanel } from "@/components/comboboxes/picker-panel";
import styles from "./war-map.module.css";

interface Props {
  mapType: WarMapType;
  fightsByNode: Map<number, WarPlacement>;
  selected?: number | null;
  onJump: (number: number) => void;
}

export function NodeJump({ mapType, fightsByNode, selected, onJump }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={styles.jump} aria-label="Go to node" title="Go to node">
          <Hash size={16}/>{selected ? <><span>Node</span>{selected}</> : "Node"}<ChevronDown size={14}/>
        </button>
      </PopoverTrigger>
      <PickerPanel title="Go to node" icon={<Hash size={17}/>}>
        <div className={styles.legend}><i/>Assigned<i/>Needs assignment<i/>Empty</div>
        <div className={styles.numbers}>
          {getWarMapNodeNumbers(mapType).map(number => {
            const row = fightsByNode.get(number);
            const assigned = row?.defenderId && row.playerId && (row.type === "defense" || row.attackerId);
            const state = !row?.defenderId ? "Empty" : assigned ? "Assigned" : "Needs assignment";
            const description = [`Node ${number}`, row?.defender?.name, row?.player?.ingameName, state].filter(Boolean).join(" · ");
            return (
              <button type="button" key={number} data-assignment={state} aria-current={selected === number}
                title={description} aria-label={description}
                onClick={() => { setOpen(false); onJump(number); }}>
                {number}
              </button>
            );
          })}
        </div>
      </PickerPanel>
    </Popover>
  );
}
