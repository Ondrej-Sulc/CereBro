import React, { memo, useMemo } from 'react';
import { Group, Rect, Circle, Text, Image as KonvaImage } from 'react-konva';
import useImage from 'use-image';
import { WarTactic, ChampionClass } from '@prisma/client';
import { WarNodePosition } from "@cerebro/core/data/war-planning/nodes-data";
import { WarPlacement } from "@cerebro/core/data/war-planning/types";
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';
import { ChampionImages } from '@/types/champion';
import { HistoricalFightStat } from '@/app/planning/history-actions';
import { Swords, Shield } from 'lucide-react'; // Import Lucide icons
import { svgToDataUrl } from '@/lib/svgHelper'; // Import the SVG helper
import { usePlayerColor } from '../player-color-context';

const CLASS_HEX_COLORS: Record<ChampionClass, string> = {
  SCIENCE: '#4ade80',
  SKILL: '#ef4444',
  MUTANT: '#facc15',
  COSMIC: '#22d3ee',
  TECH: '#3b82f6',
  MYSTIC: '#a855f7',
  SUPERIOR: '#d946ef',
};

// Custom hook to load Lucide icons as Konva Images
const useIconImage = (IconComponent: React.ElementType, size: number, color: string) => {
    const imageUrl = useMemo(() => {
        if (typeof window === 'undefined') return ''; 
        return svgToDataUrl(IconComponent, {}, size, color);
    }, [IconComponent, size, color]);

    const [image] = useImage(imageUrl || '', 'anonymous');

    return image;
};

// TacticBadge Component
interface TacticBadgeProps {
    type: "attacker" | "defender";
    nodeRadius: number; // Passed as prop
}

const TacticBadge = memo(function TacticBadge({ type, nodeRadius }: TacticBadgeProps) {
    const iconSize = 10; // Smaller icon
    const circleRadius = 8;
    
    const isAttacker = type === "attacker";
    
    const bgColor = isAttacker ? "#022c22" : "#450a0a"; // emerald-950 : red-950
    const strokeColor = isAttacker ? "#10b981" : "#ef4444"; // emerald-500 : red-500
    const iconColor = isAttacker ? "#34d399" : "#f87171"; // emerald-400 : red-400

    const IconComponent = isAttacker ? Swords : Shield;
    const iconImage = useIconImage(IconComponent, iconSize, iconColor);
    
    const offset = Math.floor(nodeRadius * 0.7); // approx 45 deg coordinate
    
    const xPos = isAttacker ? -offset - 6 : offset + 6; 
    const yPos = -offset - 6;

    return (
        <Group x={xPos} y={yPos}>
            {/* Fake Shadow (Performance friendly) */}
            <Circle radius={circleRadius} fill="rgba(0,0,0,0.6)" x={1} y={1} />
            
            {/* Badge Background & Border */}
            <Circle 
                radius={circleRadius} 
                fill={bgColor} 
                stroke={strokeColor} 
                strokeWidth={1} 
            />
            
            {/* Icon */}
            {iconImage && (
                <KonvaImage
                    image={iconImage}
                    x={-iconSize / 2}
                    y={-iconSize / 2}
                    width={iconSize}
                    height={iconSize}
                />
            )}
        </Group>
    );
});


// CircularImage Component
interface CircularImageProps {
    src: string;
    x: number;
    y: number;
    radius: number;
    border?: number;
    borderColor?: string;
    opacity?: number;
    glowColor?: string;
}

const CircularImage = ({ src, x, y, radius, border, borderColor, opacity = 1, glowColor }: CircularImageProps) => {
    const [image] = useImage(src, 'anonymous');
    
    return (
        <Group x={x} y={y} opacity={opacity}>
            {/* Class Color Background (Glow/Tint) */}
            {glowColor && (
                <Circle
                    radius={radius}
                    fill={glowColor}
                    opacity={0.4} // Subtle tint behind the transparent PNG
                    listening={false}
                />
            )}

            <Group
                clipFunc={(ctx) => {
                    // Clip to circle
                    ctx.arc(0, 0, radius - (border ? border : 0), 0, Math.PI * 2, false);
                }}
            >
                <KonvaImage
                    image={image}
                    // Center the image. 
                    x={-radius}
                    y={-radius}
                    width={radius * 2}
                    height={radius * 2}
                />
                {/* Fallback background if image is loading */}
                {!image && (
                    <Rect 
                        x={-radius} y={-radius} 
                        width={radius*2} height={radius*2} 
                        fill="#0f172a" 
                    />
                )}
            </Group>
            
            {/* Border Ring */}
            {border && (
                <Circle
                    radius={radius}
                    stroke={borderColor || 'white'}
                    strokeWidth={border}
                    listening={false}
                />
            )}
        </Group>
    );
};

interface CanvasNodeProps {
    node: WarNodePosition;
    fight: WarPlacement | undefined;
    isSelected: boolean;
    onNodeClick: (nodeId: number, fight?: WarPlacement) => void;
    showHistory: boolean;
    history: HistoricalFightStat[] | undefined | null;
    activeTactic: WarTactic | null | undefined;
    activeTag?: { name: string } | null; // Added activeTag prop
    highlightedPlayerId: string | null;
    accentColor?: string;
}

// Helper to mute color (Hex -> RGBA)
const hexToRgba = (hex: string, alpha: number) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

// The same label needs to stay legible on both bright and dark player palettes.
function labelColor(fill: string) {
    const [r, g, b] = [1, 3, 5].map(offset => {
        const c = parseInt(fill.slice(offset, offset + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#02050b" : "#ffffff";
}

export const CanvasNode = memo(function CanvasNode({
    node,
    fight,
    isSelected,
    onNodeClick,
    showHistory,
    history,
    activeTactic,
    activeTag, // Destructure activeTag
    highlightedPlayerId,
    accentColor
}: CanvasNodeProps) {
    const { getPlayerColor } = usePlayerColor();
    const numericId = typeof node.id === 'number' ? node.id : parseInt(node.id as string);

    // --- PORTAL RENDERING ---
    if (node.isPortal) {
        const portalFill = accentColor || "#10B981"; // Emerald default
        // We can't easily darken hex without helper, so we use the fill for stroke too or a static dark if no accent
        // For simplicity, let's use the fill color for stroke but with a border width
        
        return (
            <Group 
                x={node.x} 
                y={node.y} 
                onClick={() => {}}
            >
                {/* Glow */}
                <Circle radius={8} fill={portalFill} opacity={0.3} />
                <Circle radius={5} fill={portalFill} stroke="white" strokeWidth={0.5} opacity={0.9} />
                <Circle radius={2} fill="white" />
            </Group>
        );
    }

    const defender = fight?.defender;
    const attacker = fight?.attacker;
    const player = fight?.player;
    
    const defenderImgUrl = defender ? getChampionImageUrlOrPlaceholder(defender.images as unknown as ChampionImages, '128') : null;
    const attackerImgUrl = attacker ? getChampionImageUrlOrPlaceholder(attacker.images as unknown as ChampionImages, '128') : null;
    
    // Type guard for fight
    const prefightChampions = fight?.type === 'attack' ? fight.prefightChampions : undefined; 
    const hasPrefight = prefightChampions && prefightChampions.length > 0;

    // Tactic Logic
    interface WarTacticWithTags extends WarTactic {
        defenseTag?: { name: string } | null;
        attackTag?: { name: string } | null;
    }
    const activeTacticWithTags: WarTacticWithTags | null | undefined = activeTactic;
    
    // Ensure tags are correctly typed
    interface ChampionWithTagsForTactic { id: number; name: string; images: ChampionImages; class: ChampionClass; tags?: { name: string }[] }

    const attackerChampionForTactic = attacker as ChampionWithTagsForTactic | undefined;
    const defenderChampionForTactic = defender as ChampionWithTagsForTactic | undefined;

    const isAttackerTactic = activeTacticWithTags?.attackTag && attackerChampionForTactic?.tags?.some((t: { name: string }) => t.name === activeTacticWithTags.attackTag!.name);
    
    // Updated Logic for Defender Tactic: Check either WarTactic.defenseTag OR activeTag (generic)
    const isDefenderTactic = (
        (activeTacticWithTags?.defenseTag && defenderChampionForTactic?.tags?.some((t: { name: string }) => t.name === activeTacticWithTags.defenseTag!.name)) ||
        (activeTag && defenderChampionForTactic?.tags?.some((t: { name: string }) => t.name === activeTag.name))
    );
    
    // Player Logic
    const isPlayerHighlighted = player?.id && player.id === highlightedPlayerId;
    const isPrefightHighlighted = highlightedPlayerId && fight?.type === 'attack' && fight.prefightChampions?.some((pf: { player?: { id: string | null } | null }) => pf.player?.id === highlightedPlayerId);
    const playerColor = player ? getPlayerColor(player.id) : null;

    // Dimensions
    const nodeRadius = 24; 
    const showAttacker = !!(attacker && attackerImgUrl);
    const pillWidth = showAttacker ? nodeRadius * 3.8 : nodeRadius * 2.2;
    const pillHeight = nodeRadius * 2;
    
    // Colors
    // Selection: White (#ffffff)
    // Prefight Highlight: Cyan (#22d3ee)
    const prefightHighlightColor = "#22d3ee";

    let borderColor = "#475569"; // Default Slate-600
    let borderWidth = 1.5;
    let shadowColor = undefined;
    let shadowBlur = 0;
    
    if (isSelected) {
        borderColor = "#ffffff";
        borderWidth = 3;
        shadowColor = "#ffffff";
        shadowBlur = 10;
    } else if (isPlayerHighlighted && playerColor) {
        borderColor = playerColor;
        borderWidth = 5;
        shadowColor = playerColor;
        shadowBlur = 15;
    } else if (isPrefightHighlighted) {
        borderColor = prefightHighlightColor;
        borderWidth = 3;
        shadowColor = prefightHighlightColor;
        shadowBlur = 15;
    } else if (playerColor) {
        borderColor = playerColor;
        borderWidth = 3;
    }

    const defaultPillFill = "rgba(15, 23, 42, 0.95)";
    
    // Calculate fill opacity based on state
    let fillOpacity = 0.25;
    if (isPlayerHighlighted) fillOpacity = 0.6;
    
    const currentPillFill = playerColor ? hexToRgba(playerColor, fillOpacity) : defaultPillFill;
    
    const nodeTagFill = isSelected ? "#e3f6ff" : (playerColor || "#142540");
    const nodeTagStroke = playerColor || (isSelected ? "#a3e6ff" : "#59728c");
    const nodeTagTextFill = isSelected || playerColor ? labelColor(nodeTagFill) : isPrefightHighlighted ? prefightHighlightColor : "#e4f0ff";

    return (
        <Group 
            x={node.x} 
            y={node.y}
            onClick={() => onNodeClick(numericId, fight)}
            onTap={() => onNodeClick(numericId, fight)} // Touch support
            onMouseEnter={(e) => {
                const container = e.target.getStage()?.container();
                if (container) container.style.cursor = 'pointer';
            }}
            onMouseLeave={(e) => {
                const container = e.target.getStage()?.container();
                if (container) container.style.cursor = 'default';
            }}
        >
            {/* Node Tag (Top) */}
            <Group y={-nodeRadius - 14}>
                <Rect
                    x={-19}
                    y={-12}
                    width={38}
                    height={24}
                    cornerRadius={6}
                    fill={nodeTagFill}
                    stroke={nodeTagStroke}
                    strokeWidth={borderWidth}
                />
                <Text
                    text={String(node.id)}
                    fontSize={17}
                    fontFamily="system-ui, sans-serif"
                    fontStyle="bold"
                    fill={nodeTagTextFill}
                    align="center"
                    width={38}
                    height={24}
                    verticalAlign="middle"
                    y={-12}
                    x={-19}
                />
            </Group>

            {/* Main Pill */}
            <Rect
                x={-pillWidth / 2}
                y={-pillHeight / 2}
                width={pillWidth}
                height={pillHeight}
                cornerRadius={nodeRadius}
                fill={currentPillFill}
                stroke={borderColor}
                strokeWidth={borderWidth}
                shadowColor={shadowColor}
                shadowBlur={shadowBlur}
                shadowOpacity={0.6}
            />

            {/* Attacker Image */}
            {showAttacker && attackerImgUrl && (
                <Group x={-nodeRadius * 0.9}>
                    <CircularImage 
                        src={attackerImgUrl} 
                        x={0} y={0} 
                        radius={nodeRadius - 4} 
                        border={1.5}
                        borderColor={attacker?.class ? CLASS_HEX_COLORS[attacker.class] : CLASS_HEX_COLORS.TECH}
                        glowColor={attacker?.class ? CLASS_HEX_COLORS[attacker.class] : undefined}
                    />
                    {isAttackerTactic && (
                        <TacticBadge type="attacker" nodeRadius={nodeRadius} />
                    )}
                </Group>
            )}

            {/* Defender Image */}
            <Group x={showAttacker ? nodeRadius * 0.9 : 0}>
                {defender && defenderImgUrl ? (
                    <>
                        <CircularImage 
                            src={defenderImgUrl} 
                            x={0} y={0} 
                            radius={nodeRadius - 4} 
                            border={1.5}
                            borderColor={defender?.class ? CLASS_HEX_COLORS[defender.class] : CLASS_HEX_COLORS.SKILL}
                            glowColor={defender?.class ? CLASS_HEX_COLORS[defender.class] : undefined}
                        />
                        {isDefenderTactic && (
                            <TacticBadge type="defender" nodeRadius={nodeRadius} />
                        )}
                    </>
                ) : (
                    <Circle 
                        radius={nodeRadius - 6} 
                        stroke="#334155" 
                        strokeWidth={1} 
                        dash={[3, 3]} 
                    />
                )}
            </Group>

            {/* Prefights */}
            {hasPrefight && prefightChampions && (
                <Group y={nodeRadius + 12} x={-(prefightChampions.length * 13) + 13}>
                    {prefightChampions.map((champ, i: number) => {
                        const isPlacedByHighlight = champ.player?.id === highlightedPlayerId;
                        const pfPlayerColor = getPlayerColor(champ.player?.id);
                        
                        return (
                        <CircularImage
                            key={`pf-${i}`}
                            src={getChampionImageUrlOrPlaceholder(champ.images as unknown as ChampionImages, '64')}
                            x={i * 26}
                            y={0}
                            radius={12}
                            border={isPlacedByHighlight ? 3 : 2}
                            borderColor={pfPlayerColor || (isPlacedByHighlight ? prefightHighlightColor : "#94a3b8")}
                        />
                    )})}
                </Group>
            )}

            {/* History Bubbles (Right Side, Vertical Stack) */}
            {showHistory && history && history.length > 0 && (
                <Group 
                    x={(pillWidth / 2) + 14} 
                    y={-((Math.min(history.length, 3) * 24) / 2) + 10} // Vertically center the stack
                >
                    {history.slice(0, 3).map((stat: HistoricalFightStat, i: number) => {
                        const hasSolos = stat.solos > 0;
                        const hasDeaths = stat.deaths > 0;
                        const isSplit = hasSolos && hasDeaths;
                        
                        return (
                        <Group 
                            key={stat.attackerId} 
                            x={0} 
                            y={i * 26} // Vertical spacing
                            onClick={(e) => {
                                e.cancelBubble = true; // Prevent node select
                                if (stat.sampleVideoInternalId) {
                                    window.open(`/war-videos/${stat.sampleVideoInternalId}`, '_blank');
                                } else if (stat.sampleVideoUrl) {
                                    window.open(stat.sampleVideoUrl, '_blank');
                                }
                            }}
                            onMouseEnter={(e) => {
                                const container = e.target.getStage()?.container();
                                if (container) container.style.cursor = 'pointer';
                            }}
                            onMouseLeave={(e) => {
                                const container = e.target.getStage()?.container();
                                if (container) container.style.cursor = 'default';
                            }}
                        >
                            <CircularImage
                                src={getChampionImageUrlOrPlaceholder(stat.attackerImages as unknown as ChampionImages, '64')}
                                x={0} y={0}
                                radius={11}
                                border={1.5}
                                borderColor={stat.sampleVideoUrl || stat.sampleVideoInternalId ? '#fbbf24' : '#64748b'}
                            />
                            
                            {/* Solo/Death Badge */}
                            <Group x={8} y={-8}>
                                {isSplit ? (
                                    <>
                                        {/* Split Badge */}
                                        <Rect x={0} y={0} width={12} height={10} fill="#10b981" cornerRadius={[3, 0, 0, 3]} />
                                        <Rect x={12} y={0} width={12} height={10} fill="#ef4444" cornerRadius={[0, 3, 3, 0]} />
                                        <Text text={String(stat.solos)} x={0} y={1} width={12} align="center" fontSize={8} fill="white" fontStyle="bold" />
                                        <Text text={String(stat.deaths)} x={12} y={1} width={12} align="center" fontSize={8} fill="white" fontStyle="bold" />
                                    </>
                                ) : (
                                    <>
                                        {/* Single Badge */}
                                        <Rect 
                                            x={0} y={0} 
                                            width={14} height={10} 
                                            cornerRadius={3} 
                                            fill={hasSolos ? "#10b981" : "#ef4444"} 
                                        />
                                        <Text 
                                            text={String(hasSolos ? stat.solos : stat.deaths)}
                                            x={0} y={1} width={14} align="center"
                                            fontSize={8} fill="white" fontStyle="bold"
                                        />
                                    </>
                                )}
                            </Group>
                        </Group>
                    )})}
                </Group>
            )}
        </Group>
    );
});
