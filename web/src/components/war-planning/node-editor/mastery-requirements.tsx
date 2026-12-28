"use client";

import { useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Network, Plus, Trash2 } from "lucide-react";
import { PickerPanel } from "@/components/comboboxes/picker-panel";
import tokens from "@/components/masteries/mastery-token.module.css";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { MASTERIES, type Mastery } from "@/lib/masteries/catalog";
import type { MasteryRequirement } from "@/lib/masteries/war";
import editor from "./node-editor.module.css";
import styles from "./mastery-requirements.module.css";

type Props = {
  value: MasteryRequirement[];
  onChange: (rules: MasteryRequirement[]) => void;
  disabled: boolean;
};

const byId = new Map(MASTERIES.map(node => [node.id, node]));
const trees = ["Offense", "Defense", "Proficiencies"];
const modes = { required: "Required", recommended: "Recommended", disabled: "Must be off" } as const;

function Token({ node }: { node: Mastery }) {
  return <span className={tokens.token + " " + styles.token} data-frame={node.frame} aria-hidden="true">
    <span style={{ maskImage: "url(/masteries/" + node.id + ".svg)" }} />
  </span>;
}

function RuleEditor({ node, initial, apply, back }: {
  node: Mastery;
  initial?: MasteryRequirement;
  apply: (rule: MasteryRequirement) => void;
  back?: () => void;
}) {
  const [mode, setMode] = useState(initial?.mode ?? "required");
  const [rank, setRank] = useState(initial?.rank || 1);
  return <div className={styles.form}>
    <div className={styles.mode} role="group" aria-label="Mastery condition">
      {(["required", "recommended", "disabled"] as const).map(key =>
        <button type="button" key={key} autoFocus={key === mode} aria-pressed={key === mode}
          onClick={() => setMode(key)}>{modes[key]}</button>)}
    </div>
    {mode === "disabled" ? <p>This mastery must have zero points.</p> :
      <label className={styles.rank}>
        Minimum rank
        <span>
          <select value={rank} onChange={event => setRank(Number(event.target.value))}>
            {Array.from({ length: node.maxRank }, (_, i) =>
              <option key={i} value={i + 1}>{i + 1} / {node.maxRank}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </span>
      </label>}
    <div className={styles.actions}>
      {back && <button type="button" onClick={back}><ArrowLeft size={15} />Back</button>}
      <button type="button" className={styles.apply}
        onClick={() => apply({ id: node.id, mode, rank: mode === "disabled" ? 0 : rank })}>
        {initial ? "Apply changes" : "Add mastery"}
      </button>
    </div>
  </div>;
}

function AddMastery({ available, add }: { available: Mastery[]; add: (rule: MasteryRequirement) => void }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Mastery>();
  const node = available.find(item => item.id === selected?.id);
  return <Popover open={open} onOpenChange={next => { setOpen(next); setSelected(undefined); }}>
    <PopoverTrigger asChild>
      <button type="button" aria-label="Add mastery requirement"><Plus size={16} />Add</button>
    </PopoverTrigger>
    <PickerPanel title={node?.name ?? "Add mastery"} tone="violet" align="end"
      icon={node ? <Token node={node} /> : <Network size={17} />}>
      {node ? <RuleEditor node={node} back={() => setSelected(undefined)}
        apply={rule => { add(rule); setOpen(false); }} /> :
        <Command className={styles.search} label="Find a mastery"
          filter={(name, query, keywords) => [name, ...(keywords ?? [])].some(term =>
            term.toLowerCase().includes(query.trim().toLowerCase())) ? 1 : 0}>
          <CommandInput autoFocus placeholder="Search masteries" />
          <CommandList>
            <CommandEmpty>No matching masteries</CommandEmpty>
            {trees.map(tree => <CommandGroup key={tree} heading={tree}>
              {available.filter(item => item.tree === tree).map(item =>
                <CommandItem key={item.id} value={item.name} keywords={[tree]} onSelect={() => setSelected(item)}>
                  <Token node={item} />{item.name}
                  <ChevronRight size={16} aria-hidden="true" />
                </CommandItem>)}
            </CommandGroup>)}
          </CommandList>
        </Command>}
    </PickerPanel>
  </Popover>;
}

function RuleRow({ rule, disabled, update, remove }: {
  rule: MasteryRequirement;
  disabled: boolean;
  update: (rule: MasteryRequirement) => void;
  remove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const node = byId.get(rule.id);
  if (!node) return null;
  const summary = <><Token node={node} />
    <span><strong>{node.name}</strong>
      <small data-mode={rule.mode}>{modes[rule.mode]}
        {rule.mode !== "disabled" && <> · Rank {rule.rank}{rule.rank < node.maxRank && "+"}</>}
      </small>
    </span>
  </>;
  return <li className={styles.row}>
    {disabled ? <div>{summary}</div> : <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={"Edit " + node.name + " requirement"}>
            {summary}<ChevronDown size={16} />
          </button>
        </PopoverTrigger>
        <PickerPanel title={node.name} icon={<Token node={node} />} tone="violet">
          <RuleEditor node={node} initial={rule}
            apply={next => { update(next); setOpen(false); }} />
        </PickerPanel>
      </Popover>
      <button type="button" className={styles.remove} aria-label={"Remove " + node.name + " requirement"}
        onClick={remove}><Trash2 size={15} /></button>
    </>}
  </li>;
}

export function MasteryRequirements({ value, onChange, disabled }: Props) {
  if (disabled && !value.length) return null;
  const available = MASTERIES.filter(node => !value.some(rule => rule.id === node.id));
  return <section aria-label="Mastery requirements" className={styles.masteries}>
    <div className={editor.prefightHeading}>
      <h4><Network size={16} />Masteries</h4>
      {!disabled && available.length > 0 && <AddMastery available={available}
        add={rule => onChange([...value, rule])} />}
    </div>
    {value.length > 0 && <ul>
      {value.map(rule => <RuleRow key={rule.id} rule={rule} disabled={disabled}
        remove={() => onChange(value.filter(item => item.id !== rule.id))}
        update={next => onChange(value.map(item => item.id === rule.id ? next : item))} />)}
    </ul>}
  </section>;
}
