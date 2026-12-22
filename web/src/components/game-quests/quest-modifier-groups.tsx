"use client";

import { useState } from "react";
import { ChevronsDown, ChevronsUp, Globe2, Layers, Link2, MapPin, TriangleAlert } from "lucide-react";
import type { Coordinate, QuestApplication } from "@cerebro/core/domain/game-quests";
import { QuestApplicationContext, QuestApplicationDetails } from "./quest-application-details";
import styles from "./quest-modifier-groups.module.css";

const scopeOrder = ["Local", "Link", "Global"];
const scopePriority = (scope: string) => scopeOrder.includes(scope) ? scopeOrder.indexOf(scope) : scopeOrder.length;

function scopeIcon(scope: string) {
  switch (scope) {
    case "Local": return MapPin;
    case "Link": return Link2;
    case "Global": return Globe2;
    case "Trap": return TriangleAlert;
    default: return Layers;
  }
}

function groupApplications(applications: QuestApplication[]) {
  const scopes = new Map<string, Map<string, QuestApplication[]>>();
  for (const application of applications) {
    const groups = scopes.get(application.sourceType) ?? new Map<string, QuestApplication[]>();
    // Only identical source context is shared; identities and definitions remain exact.
    const key = JSON.stringify([application.target, application.amount, application.remainActive, application.sourceCoordinate, application.linkedTargets]);
    const group = groups.get(key) ?? [];
    group.push(application);
    groups.set(key, group);
    scopes.set(application.sourceType, groups);
  }
  return [...scopes].sort(([left], [right]) => scopePriority(left) - scopePriority(right));
}

export function QuestModifierGroups({ applications, questId, sourceHash, shareUrl, selectedApplication, choose, positionLabel, showHeading = true }: {
  applications: QuestApplication[];
  questId: string;
  sourceHash: string;
  shareUrl: string;
  selectedApplication?: string;
  choose: (coordinate: Coordinate, center?: boolean) => void;
  positionLabel: (coordinate: Coordinate) => string;
  showHeading?: boolean;
}) {
  const [expanded, setExpanded] = useState(() => new Set(selectedApplication ? [selectedApplication] : []));
  const allOpen = applications.every(application => expanded.has(application.id));
  const ToggleIcon = allOpen ? ChevronsUp : ChevronsDown;
  const toggleAll = applications.length > 1 && <button type="button" className={styles.toggle}
    onClick={() => setExpanded(new Set(allOpen ? [] : applications.map(application => application.id)))}>
    <ToggleIcon size={15} aria-hidden="true"/>{allOpen ? "Collapse all" : "Expand all"}
  </button>;

  function setOpen(id: string, open: boolean) {
    setExpanded(current => {
      if (current.has(id) === open) return current;
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return <div className={styles.groups}>
    {showHeading && <div className={styles.toolbar}>
      <h3>Node modifiers <span>{applications.length}</span></h3>
      {toggleAll}
    </div>}
    {!applications.length && <p className={styles.empty}>No node modifiers recorded here.</p>}
    {groupApplications(applications).map(([sourceType, groups], index) => {
      const label = sourceType === "Link" ? "Linked" : sourceType || "Other";
      const Icon = scopeIcon(sourceType);
      const count = [...groups.values()].reduce((sum, group) => sum + group.length, 0);
      return <section className={styles.scope} key={sourceType} aria-label={`${label} modifiers`} data-modifier-scope={sourceType}>
        <div className={styles.scopeHeader}>
          <h4><Icon size={15} aria-hidden="true"/>{label} <span>{count}</span></h4>
          {!showHeading && index === 0 && toggleAll}
        </div>
        {[...groups].map(([key, group]) => <div key={key}>
          {group.map(application => <QuestApplicationDetails key={application.id} application={application}
            questId={questId} sourceHash={sourceHash} shareUrl={shareUrl} choose={choose} positionLabel={positionLabel}
            flat showSourceType={false} showContext={group.length === 1} highlighted={application.id === selectedApplication}
            open={expanded.has(application.id)} onExpandedChange={open => setOpen(application.id, open)}/>)}
          {group.length > 1 && <QuestApplicationContext application={group[0]} sharedCount={group.length} choose={choose} positionLabel={positionLabel}/>}
        </div>)}
      </section>;
    })}
  </div>;
}
