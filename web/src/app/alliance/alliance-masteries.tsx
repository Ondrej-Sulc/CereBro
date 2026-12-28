"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronRight, Clock3, Shield, Sparkles, Swords } from "lucide-react";
import type { Player } from "@prisma/client";
import { MASTERIES } from "@/lib/masteries/catalog";
import { MasteryColumns, MasteryIcon, readColumns, treeNames } from "./mastery-columns";
import styles from "./alliance-masteries.module.css";

type Member = Pick<Player, "id" | "ingameName" | "battlegroup">;
type Setup = { playerId: string; updatedAt: string; ranks: Record<string, number> };
type Props = {
    allianceId: string;
    viewerId: string;
    members: Member[];
    groupColors: ReadonlyMap<number | null, string>;
    searching: boolean;
};

const trees = treeNames.map(name => ({
    name, Icon: { Offense: Swords, Defense: Shield, Proficiencies: Sparkles }[name],
    nodes: MASTERIES.filter(node => node.tree === name),
}));
const day = 86400000;
const reviewDays = 30;

function summarize(member: Member, setup: Setup | undefined, now: number) {
    const values: Record<string, number> = { ...setup?.ranks };
    for (const { name, nodes } of trees) {
        const recorded = nodes.filter(node => values[node.id] != null);
        if (recorded.length) values[name] = recorded.reduce((total, node) => total + values[node.id], 0);
    }
    const age = setup && Math.max(0, Math.floor((now - Date.parse(setup.updatedAt)) / day));
    return { member, values, age, updatedAt: setup?.updatedAt, older: age != null && age >= reviewDays };
}

export function AllianceMasteries({ allianceId, viewerId, members, groupColors, searching }: Props) {
    const [data, setData] = useState<{ setups: Map<string, Setup>; now: number }>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [columns, setColumns] = useState(readColumns);
    const [sort, setSort] = useState({ id: "member", descending: false });

    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            const response = await fetch("/api/alliance/masteries", { signal: controller.signal, cache: "no-store" });
            if (!response.ok) throw new Error("Cannot load alliance masteries");
            const result: { allianceId: string; setups: Setup[] } = await response.json();
            if (result.allianceId !== allianceId) throw new Error("Alliance changed");
            if (!controller.signal.aborted) {
                setData({ setups: new Map(result.setups.map(setup => [setup.playerId, setup])), now: Date.now() });
            }
        }
        load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [allianceId, attempt]);

    if (!members.length) return searching ? null : <p className={styles.message}>No members in this group.</p>;
    if (failed) return <p role="alert" className={styles.message}>
        Couldn’t load defense setups. <button className="text-indigo-200 underline" onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
        }}>Try again</button>
    </p>;
    if (!data) return <p role="status" className={styles.message}>Loading defense setups…</p>;

    const rows = members.map(member => summarize(member, data.setups.get(member.id), data.now));
    const direction = sort.descending ? -1 : 1;
    rows.sort((a, b) => {
        const names = a.member.ingameName.localeCompare(b.member.ingameName, undefined, { sensitivity: "base" });
        if (sort.id === "member") return direction * names;
        const left = a.values[sort.id], right = b.values[sort.id];
        if (left == null || right == null) return Number(left == null) - Number(right == null) || names;
        return direction * (left - right) || names;
    });
    const recorded = rows.filter(row => row.updatedAt).length;
    const older = rows.filter(row => row.older).length;
    const nodes = columns.map(id => MASTERIES.find(node => node.id === id)!);
    const Arrow = sort.descending ? ArrowDown : ArrowUp;

    function heading(id: string, label: string, icon?: React.ReactNode, className?: string) {
        const active = sort.id === id;
        return <th key={id} scope="col" className={className}
            aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined}>
            <button onClick={() => setSort({ id, descending: active ? !sort.descending : id !== "member" })}>
                {icon}<span>{label}</span>{active && <Arrow size={13} aria-hidden="true" />}
            </button>
        </th>;
    }

    return <section className={styles.overview} aria-label="Alliance masteries">
        <div className={styles.summary}>
            <div>
                <strong>{recorded} of {rows.length}</strong> with AW defense set
                {!!older && <span><Clock3 size={13} aria-hidden="true" /> {older} saved {reviewDays}+ days ago</span>}
            </div>
            <MasteryColumns columns={columns} onChange={ids => {
                if (columns.includes(sort.id) && !ids.includes(sort.id)) setSort({ id: "member", descending: false });
                setColumns(ids);
            }} />
        </div>
        {!recorded && <p className={styles.note}>
            Select “Use for defense” in <Link href="/profile/masteries">My Masteries</Link> and save the setup to show it here.
        </p>}
        <div className={styles.scroll} role="region" aria-label="Defense rank comparison" tabIndex={0}>
            <table>
                <caption className="sr-only">Saved AW defense masteries. Select a member to view their setups.</caption>
                <thead><tr>
                    {heading("member", "Member")}
                    {trees.map(({ name, Icon }) => heading(name, name, <Icon size={16} data-tree={name} aria-hidden="true" />, styles.total))}
                    {nodes.map(node => heading(node.id, node.name, <MasteryIcon node={node} />))}
                </tr></thead>
                <tbody>
                    {rows.map(({ member, values, age, older, updatedAt }) => {
                        const group = member.battlegroup;
                        return <tr key={member.id}>
                            <th scope="row">
                                <Link prefetch={false} title={member.ingameName} href={member.id === viewerId ? "/profile/masteries" : "/player/" + encodeURIComponent(member.id) + "/masteries"}
                                    aria-label={"View masteries for " + member.ingameName}>
                                    <span className={styles.member}>
                                        <b>{member.ingameName}</b>
                                        <ChevronRight size={14} aria-hidden="true" />
                                    </span>
                                    <span className={styles.meta}>
                                        <i style={{ backgroundColor: groupColors.get(group) }} />
                                        {group ? "BG " + group : "Unassigned"} ·{" "}
                                        {!updatedAt ? <span className={styles.missing}>No AW setup</span> :
                                            <time dateTime={updatedAt} title={new Date(updatedAt).toLocaleDateString()} data-older={older}>
                                                {age ? age + "d ago" : "Today"}
                                            </time>}
                                    </span>
                                    {updatedAt && <span className={styles.split}>
                                        {trees.map(({ name, Icon }) => <span key={name} data-tree={name}>
                                            <Icon size={12} aria-hidden="true" /><span className="sr-only">{name} </span>{values[name] ?? "—"}
                                        </span>)}
                                    </span>}
                                </Link>
                            </th>
                            {trees.map(({ name }) => <td key={name} className={styles.total} data-tree={name}>{values[name] ?? "—"}</td>)}
                            {nodes.map(node => {
                                const rank = values[node.id];
                                return <td key={node.id}>
                                    {rank == null ? <span aria-label="Unrecorded">—</span> :
                                        <span className={styles.rank} data-max={rank === node.maxRank} data-zero={rank === 0}>
                                            {rank}<small>/{node.maxRank}</small>
                                        </span>}
                                </td>;
                            })}
                        </tr>;
                    })}
                </tbody>
            </table>
        </div>
        {!!recorded && <p className={styles.note}>Tree totals count recorded points. A dash means the rank wasn’t recorded.</p>}
    </section>;
}
