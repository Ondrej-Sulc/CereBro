"use client";

import { useState } from "react";
import { RosterUpdateForm } from "@/components/RosterUpdateForm";
import type { RosterScreenshotQuotaSummary } from "@/components/RosterUpdateForm";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UserCircle, Shield } from "lucide-react";

interface PlayerOption {
    id: string;
    ingameName: string;
}

interface RosterUpdateClientProps {
    currentUser: PlayerOption;
    allProfiles: PlayerOption[];
    allianceMembers: PlayerOption[];
    quota: RosterScreenshotQuotaSummary | null;
}

export function RosterUpdateClient({ currentUser, allProfiles, allianceMembers, quota }: RosterUpdateClientProps) {
    const [targetPlayerId, setTargetPlayerId] = useState<string>(currentUser.id);

    // Make sure the active user is at the top of the "Your profiles" list
    const sortedProfiles = [...allProfiles].sort((a, b) => {
        if (a.id === currentUser.id) return -1;
        if (b.id === currentUser.id) return 1;
        return a.ingameName.localeCompare(b.ingameName);
    });

    const otherAllianceMembers = allianceMembers.filter(m => !allProfiles.some(p => p.id === m.id));

    return (
        <div className="rounded-2xl border border-slate-800 bg-[#0b1425] px-4 py-5 sm:p-6">
            <div className="mb-5 flex items-center gap-3 border-b border-slate-800 pb-4">
                <label htmlFor="roster-owner" className="flex shrink-0 items-center gap-2 text-sm text-slate-300">
                    <UserCircle size={18} className="text-sky-300" aria-hidden /> Profile
                </label>
                <Select value={targetPlayerId} onValueChange={setTargetPlayerId}>
                    <SelectTrigger id="roster-owner" className="h-11 min-w-0 flex-1 gap-1 rounded-lg border-slate-700 bg-slate-950/60 font-semibold [&>span]:truncate [&>svg]:shrink-0">
                        <SelectValue placeholder="Select profile" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-900 border-slate-800 text-slate-200">
                        <SelectGroup>
                            <SelectLabel className="text-sky-400 font-black uppercase tracking-widest text-[10px] flex items-center gap-1.5">
                                <UserCircle className="w-3 h-3" />
                                Your Profiles
                            </SelectLabel>
                            {sortedProfiles.map(p => (
                                <SelectItem key={p.id} value={p.id} className="cursor-pointer focus:bg-slate-800 py-2">
                                    <span className="font-medium">{p.ingameName}</span>
                                    {p.id === currentUser.id && (
                                        <span className="ml-2 text-[10px] bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">Active</span>
                                    )}
                                </SelectItem>
                            ))}
                        </SelectGroup>
                        {otherAllianceMembers.length > 0 && (
                            <SelectGroup>
                                <SelectLabel className="text-amber-400 font-black uppercase tracking-widest text-[10px] mt-2 flex items-center gap-1.5">
                                    <Shield className="w-3 h-3" />
                                    Alliance members
                                </SelectLabel>
                                {otherAllianceMembers.map(m => (
                                    <SelectItem key={m.id} value={m.id} className="cursor-pointer focus:bg-slate-800 py-2">
                                        {m.ingameName}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        )}
                    </SelectContent>
                </Select>
            </div>
            <RosterUpdateForm key={targetPlayerId} targetPlayerId={targetPlayerId === currentUser.id ? undefined : targetPlayerId} quota={quota} />
        </div>
    );
}
