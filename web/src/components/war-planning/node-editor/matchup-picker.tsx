import type { ReactNode } from "react";
import Image from "next/image";
import { ChevronDown, Shield, Swords, X } from "lucide-react";
import { ChampionCombobox, type ChampionComboboxOption } from "@/components/comboboxes/ChampionCombobox";
import { getChampionImageUrl } from "@/lib/championHelper";
import { getChampionClassColors } from "@/lib/championClassHelper";
import styles from "./node-editor.module.css";

type Props = {
  role: "Attacker" | "Defender";
  options: ChampionComboboxOption[];
  selected?: ChampionComboboxOption | null;
  value?: number;
  disabled: boolean;
  playerName?: string;
  onSelect: (id: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
};

// Keep the roster details in search results, but give the name and rank separate lines on the map.
export function MatchupPicker({ role, selected, options, value, disabled, playerName, onSelect, open, onOpenChange, children }: Props) {
  const attacking = role === "Attacker";
  const color = getChampionClassColors(selected?.class).color;
  const name = selected?.name ?? (value ? "Unavailable" : disabled ? "Unassigned" : "Choose " + role.toLowerCase());
  return (
    <div className={attacking ? styles.attacker : styles.defender}>
      <ChampionCombobox
        panel={attacking
          ? { title: "Choose attacker", icon: <Swords size={17}/>, detail: playerName }
          : { title: "Choose defender", icon: <Shield size={17}/>, tone: "rose", align: "end" }}
        champions={options} value={value ? String(value) : ""} onSelect={onSelect}
        open={open} onOpenChange={onOpenChange} disabled={disabled}
        trigger={
          <button type="button" className={styles.champion} aria-label={role + ", " + name}>
            <span className={styles.role}>{role}</span>
            {selected ? (
              <Image width={52} height={52} src={getChampionImageUrl(selected.images, "64")} unoptimized alt=""
                className={styles.portrait} style={{ borderColor: color }} />
            ) : (
              <span className={styles.emptyPortrait}>{attacking ? <Swords size={22} /> : <Shield size={22} />}</span>
            )}
            <span className={styles.champName} style={selected ? { color: `color-mix(in srgb, ${color} 54%, white)` } : undefined}>
              {name}{!disabled && <ChevronDown size={14} />}
            </span>
            {children}
          </button>
        }
      />
      {value && !disabled && <button type="button" className={styles.clear} aria-label={"Clear " + role.toLowerCase()}
        onClick={() => onSelect("")}><X size={15}/></button>}
    </div>
  );
}
