import { AdminHeader } from "../components/admin-header"
import { TableFilters } from "../components/table-filters"
import { isCleanupCandidate } from "./guilds"
import type { Metadata } from "next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDiscordGuilds } from "@/app/actions/discord";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Users, Server, Shield } from "lucide-react";
import { CleanupButton, LeaveButton } from "./discord-client";
import { cn } from "@/lib/utils";
import { ensureAdmin } from "../actions";

export const metadata: Metadata = {
  title: "Discord Servers - CereBro",
  description:
    "Monitor and manage the Discord servers connected to CereBro.",
};

export default async function AdminDiscordPage({ searchParams }: { searchParams: Promise<{query?: string; scope?: string}> }) {
    await ensureAdmin("MANAGE_SYSTEM");
    const guilds = await getDiscordGuilds();
    const { query, scope } = await searchParams;
    const search = String(query ?? "").trim().toLowerCase();
    const eligible = guilds.filter(isCleanupCandidate);
    const shown = guilds.filter(guild => {
      if (scope === "small" && !isCleanupCandidate(guild)) return false;
      if (scope === "unknown" && guild.approximate_member_count !== undefined) return false;
      if (scope === "unlinked" && guild.alliances?.length) return false;
      return [guild.id, guild.name, ...(guild.alliances ?? []).flatMap(a => [a.name, a.id])]
        .some(value => value.toLowerCase().includes(search));
    });

    return (
        <div className="space-y-6">
            <AdminHeader id="discord">
              <Badge variant="outline">{shown.length} of {guilds.length} servers</Badge>
              <CleanupButton smallGuildCount={eligible.length} />
            </AdminHeader>
            <TableFilters placeholder="Server, alliance or ID" filters={[{
              name: "scope", label: "Server group", pluralLabel: "servers", options: [
                { label: "Eligible for cleanup", value: "small" },
                { label: "Member count unknown", value: "unknown" },
                { label: "No linked alliance", value: "unlinked" },
              ],
            }]} />
            <Card>
                <CardHeader>
                    <CardTitle>Connected servers</CardTitle>
                    <p className="text-xs text-muted-foreground">Discord counts are approximate and cached for up to 15 minutes.</p>
                </CardHeader>
                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Server</TableHead>
                                <TableHead>Alliance / Players</TableHead>
                                <TableHead>Discord Members</TableHead>
                                <TableHead>Features</TableHead>
                                <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {shown.map((guild) => {
                                const guildAlliances = guild.alliances || [];
                                const isGlobal = guildAlliances.some(a => a.id === 'GLOBAL');

                                return (
                                    <TableRow key={guild.id} className={isGlobal ? "bg-primary/5" : ""}>
                                        <TableCell>
                                            <div className="flex items-center space-x-2">
                                                <Avatar className="h-8 w-8">
                                                    <AvatarImage src={guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png` : ""} />
                                                    <AvatarFallback><Server className="h-4 w-4" /></AvatarFallback>
                                                </Avatar>
                                                <div className="flex flex-col">
                                                    <span className="font-medium">{guild.name}</span>
                                                    <span className="text-[10px] text-muted-foreground font-mono">{guild.id}</span>
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-2">
                                                {guildAlliances.length > 0 ? (
                                                    guildAlliances.map(alliance => (
                                                        <div key={alliance.id} className="flex flex-col bg-muted/30 p-1.5 rounded border border-border/50">
                                                            <div className="flex items-center justify-between gap-4">
                                                                <span className="text-sm font-semibold truncate max-w-[150px]">{alliance.name}</span>
                                                                <div className="flex items-center gap-1 text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full font-bold">
                                                                    <Shield className="h-2.5 w-2.5" />
                                                                    {alliance.playerCount}
                                                                </div>
                                                            </div>
                                                            <code className="text-[10px] text-muted-foreground truncate">{alliance.id}</code>
                                                        </div>
                                                    ))
                                                ) : (
                                                    <span className="text-xs text-muted-foreground italic">No Alliance records</span>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-1.5">
                                                <Users className="h-3.5 w-3.5 text-muted-foreground" />
                                                <span className={cn(
                                                    "text-sm font-medium",
                                                    isCleanupCandidate(guild) ? "text-amber-300" : ""
                                                )}>
                                                    {guild.approximate_member_count?.toLocaleString() ?? "Unknown"}
                                                </span>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-wrap gap-1 max-w-[200px]">
                                                {isGlobal && (
                                                    <Badge className="bg-amber-500 hover:bg-amber-600 text-[10px] h-4 px-1">GLOBAL</Badge>
                                                )}
                                                {guild.features.slice(0, 3).map(f => (
                                                    <Badge key={f} variant="outline" className="text-[9px] h-4 px-1 whitespace-nowrap">{f.toLowerCase().replace(/_/g, ' ')}</Badge>
                                                ))}
                                                {guild.features.length > 3 && (
                                                    <span className="text-[10px] text-muted-foreground">+{guild.features.length - 3}</span>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            {!isGlobal && (
                                                <LeaveButton guildId={guild.id} guildName={guild.name} />
                                            )}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                            {!shown.length && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">No matching servers.</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>
        </div>
    );
}
