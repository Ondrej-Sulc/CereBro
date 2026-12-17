import Image from "next/image";
import { ArrowRight } from "lucide-react";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";

function Face({ name, imageUrl }: { name:string; imageUrl?:string|null }) {
  const words = name.replace(/^EX\.\s*/i, "").match(/[\p{L}\p{N}]+/gu) ?? [];
  const initials = words.slice(0,2).map(word => word[0]).join("").toUpperCase();
  return <span className={s.portrait} title={name}>
    {imageUrl ? <Image src={imageUrl} width={42} height={42} alt="" unoptimized/> : initials}
  </span>;
}

export function ObjectivePreview({ option, planner }: {
  option:PlanGuide; planner:Pick<Planner,"previewRoute"|"champions">;
}) {
  if (option.imageUrl) return <Image className={s.objectiveCover} src={option.imageUrl}
    width={330} height={138} alt="" unoptimized/>;

  const team = option.requiredTeam;
  if (team?.members.length) {
    return <span className={s.preview} data-preview="team">
      <span className={s.previewLabel}>Required team <span>{team.stars}★ each</span></span>
      <span className={s.previewFaces} role="img" aria-label={team.members.map(member => member.name).join(", ")}>
        {team.members.map(member => <Face key={member.gameId} name={member.name}
          imageUrl={planner.champions.find(champion => champion.gameId === member.gameId)?.imageUrl}/>)}
      </span>
    </span>;
  }

  // This is the exact draft the picker would open, including edits to inactive objectives.
  // Never extrapolate a universal route length or a required path from recorded examples.
  const fights = planner.previewRoute(option).encounters;
  if (!fights.length) return <span className={s.preview} data-preview="empty">No recorded fights on this route</span>;
  const last = fights.length > 1 ? fights.at(-1) : null;
  const opening = fights.slice(0,last ? Math.min(3,fights.length-1) : 1);
  const label = (last ? "Opening defenders " : "") + opening.map(fight => fight.name).join(", ") +
    (last ? ". Last defender " + last.name : "");
  return <span className={s.preview} data-preview="defenders">
    <span className={s.previewLabel}>Defenders <span>{fights.length} {fights.length === 1 ? "fight" : "fights"} on this route</span></span>
    <span className={s.previewFaces} role="img" aria-label={label}>
      {opening.map(fight => <Face key={fight.id} name={fight.name} imageUrl={fight.imageUrl}/>)}
      {last && <>
        <span className={s.previewArrow}><ArrowRight size={17}/></span>
        <Face name={last.name} imageUrl={last.imageUrl}/>
      </>}
    </span>
  </span>;
}
