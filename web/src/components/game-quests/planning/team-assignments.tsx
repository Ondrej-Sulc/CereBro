"use client";

import { ChevronRight, Users, X } from "lucide-react";
import type { RouteEncounter } from "@/lib/explorer-planning/route-types";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import type { FightRole, TeamSlot } from "./pick-candidates";
import { championLabel, PlanDialog, Portrait } from "./plan-ui";
import s from "./plan.module.css";

export type TeamMember = TeamSlot & { key:string; champion?:RunChampion; title:string };
export type ShowAssignment = (fight:RouteEncounter,role:FightRole)=>void;

export function TeamAssignments({ members, byCopy, show, close, canEdit, removeSynergy }: {
  members:TeamMember[]; byCopy:boolean; show:ShowAssignment; close:()=>void;
  canEdit:boolean; removeSynergy?:(id:number)=>void;
}) {
  return <PlanDialog title="Team assignments" close={close}>
    <div className={s.dialogBody}>
      {members.map(({key,champion,title,pick,assignments,synergy}) => {
        const count = assignments.length + Number(!!synergy);
        return <section key={key} className={s.assignments} aria-label={title}>
          <h3>
            <Portrait entry={champion} size={40}/>
            <strong>{championLabel(champion)}{byCopy && ` · ${pick.stars ?? "?"}★`}</strong>
            <small>{count} {count === 1 ? "use" : "uses"}</small>
          </h3>
          {assignments.map(({fight,index,role,pick}) => {
            const position = fight.kind === "floor" ? `Floor ${fight.floorNumber}` : `Fight ${index+1}`;
            const label = position + " · " + (role === "counter" ? "Counter" : "Pre-fight");
            const stars = `${pick.stars ?? "?"}★`;
            return <button key={fight.id+":"+role} type="button" className={s.assignment}
              aria-label={`${label} · ${stars} · ${fight.name}`}
              onClick={() => { close(); show(fight,role); }}>
              <Portrait entry={fight} size={32}/>
              <span><small>{label} · <b>{stars}</b></small><strong>{fight.name}</strong></span>
              <ChevronRight size={17} aria-hidden="true"/>
            </button>;
          })}
          {synergy && <div className={s.assignment}>
            <Users size={18} aria-hidden="true"/>
            <span>Synergy · <b>{synergy.stars ?? "?"}★</b></span>
            {removeSynergy && <button className={s.smallAction} type="button" disabled={!canEdit}
              aria-label={`Remove ${title} from synergies`} onClick={() => removeSynergy(pick.championId)}>
              <X size={14} aria-hidden="true"/>Remove
            </button>}
          </div>}
        </section>;
      })}
    </div>
  </PlanDialog>;
}
