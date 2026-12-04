"use client";

import { ActionIcon } from "@mantine/core";
import { IconBackspace, IconEdit } from "@tabler/icons-react";
import { Handle, Position } from "@xyflow/react";

// Maps a score to the text and background colors of a node.
function getScoreColor(score: number | null | undefined): {
    textColor: string;
    bgColor: string;
} {
    if (score === null || score === undefined || isNaN(score)) {
        return { textColor: "text-gray-600", bgColor: "bg-gray-300" };
    }

    if (score < 40) {
        return { textColor: "text-red-600", bgColor: "bg-red-200" };
    } else if (score < 70) {
        return { textColor: "text-orange-600", bgColor: "bg-orange-200" };
    } else {
        return { textColor: "text-green-600", bgColor: "bg-green-200" };
    }
}

export default function GraphNode(props: {
    data: {
        label: string;
        apiId: number;
        score?: number;
        nodeType?: "cc" | "co" | "po";
        course_code?: string;
        course_name?: string;
    };
    sourcePosition?: Position;
    targetPosition?: Position;
    onEdit?: (apiId: number, currentName: string, nodeType: "cc" | "co" | "po") => void;
    onDelete?: (apiId: number, currentName: string) => void;
    canDeletePO?: boolean;
    canEditPO?: boolean;
}) {
    const isPO = props.data.nodeType === "po";
    const showDelete = !isPO || props.canDeletePO !== false;
    const showEdit = !isPO || props.canEditPO !== false;

    // Primary label: Use the node's label
    const primaryLabel = props.data.label;

    // Tooltip: Show full label if truncated.
    const isOutcome = props.data.nodeType === "co" || props.data.nodeType === "po";
    const shouldTruncate = isOutcome && primaryLabel.length > 85;
    const displayLabel = shouldTruncate
        ? primaryLabel.slice(0, 85) + "…"
        : primaryLabel;

    let suffix = "";
    if (props.data.nodeType === "cc") suffix = "AS";
    else if (props.data.nodeType === "co") suffix = "LO";
    else if (props.data.nodeType === "po") suffix = "PO";

    const tooltipText = shouldTruncate
        ? `${primaryLabel} (${suffix})`
        : `${props.data.label} (${suffix})`;

    return (
        <div
            className="flex flex-col h-full relative py-2"
            style={{ pointerEvents: "auto" }}
        >
            {props.targetPosition && (
                <Handle
                    type="target"
                    position={props.targetPosition}
                    className="h-2! w-2!"
                />
            )}

            <div
                className="font-medium mb-1 text-center"
                style={{
                    wordBreak: "break-word",
                    overflowWrap: "break-word",
                    hyphens: "auto",
                }}
                title={tooltipText}
            >
                {displayLabel}
            </div>

            <div className="flex items-center justify-center gap-1 mb-2">
                <ActionIcon
                    variant="subtle"
                    aria-label="Edit"
                    size="sm"
                    style={{ display: showEdit ? undefined : "none" }}
                    onClick={(e) => {
                        e.stopPropagation();
                        props.onEdit?.(
                            props.data.apiId,
                            props.data.label,
                            props.data.nodeType || "cc",
                        );
                    }}
                >
                    <IconEdit size={16} />
                </ActionIcon>

                {props.data.score !== undefined && props.data.score !== null && (
                    <>
                        {(() => {
                            const scoreColors = getScoreColor(props.data.score);
                            return (
                                <span
                                    className={`inline-block ${scoreColors.bgColor} ${scoreColors.textColor} text-xs font-bold rounded-full px-2 py-0.5 border`}
                                >
                                    {Math.round(props.data.score!)}%
                                </span>
                            );
                        })()}
                    </>
                )}

                <ActionIcon
                    variant="subtle"
                    aria-label="Delete"
                    size="sm"
                    color="red"
                    style={{ display: showDelete ? undefined : "none" }}
                    onClick={(e) => {
                        e.stopPropagation();
                        props.onDelete?.(props.data.apiId, props.data.label);
                    }}
                >
                    <IconBackspace size={16} />
                </ActionIcon>
            </div>

            <div className="flex gap-1 justify-center mt-auto flex-1"></div>
            {props.sourcePosition && (
                <Handle
                    type="source"
                    position={props.sourcePosition}
                    className="h-2! w-2!"
                />
            )}
        </div>
    );
}
