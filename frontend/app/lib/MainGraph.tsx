"use client";

import "@xyflow/react/dist/style.css";

import {
    ActionIcon,
    Button,
    Group,
    Modal,
    NumberInput,
    Text,
    Textarea,
    Tooltip,
} from "@mantine/core";
import { IconChevronDown, IconChevronUp, IconExternalLink } from "@tabler/icons-react";
import {
    addEdge,
    Background,
    Connection,
    Controls,
    Edge,
    Handle,
    Node,
    NodeProps,
    Position,
    ReactFlow,
    useEdgesState,
    useNodesState,
    useReactFlow,
} from "@xyflow/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
    calculateStudentResults,
    createRelation,
    deleteNode as apiDeleteNode,
    deleteRelation,
    getNodes,
    GetNodesResponse,
    NodeData,
    updateNode as apiUpdateNode,
    updateRelation,
} from "./apiClient";
import { useAuth } from "./AuthContext";
import GraphNode from "./GraphNode";
import { useAnalysisPanel } from "./layoutUI";

interface StudentResultItem {
    id: number;
    student_grade?: number;
    calculated_score?: number;
}
interface StudentResults {
    course_contents?: StudentResultItem[];
    learning_outcomes?: StudentResultItem[];
    program_outcomes?: StudentResultItem[];
}

type AppNode = Node<{
    label: string;
    apiId: number;
    score?: number;
    nodeType: "cc" | "co" | "po";
    course_code?: string;
    course_name?: string;
}>;

const DISTINCT_COLORS = [
    "#1976d2",
    "#388e3c",
    "#d32f2f",
    "#7b1fa2",
    "#0288d1",
    "#fbc02d",
    "#e64a19",
    "#5d4037",
    "#455a64",
    "#0097a7",
    "#c2185b",
    "#512da8",
    "#303f9f",
    "#00796b",
    "#689f38",
    "#afb42b",
    "#f57c00",
    "#795548",
    "#607d8b",
];

// Constants for layout
const VERTICAL_GAP = 50; // vertical gap between nodes in same layer
const LAYER_GAP = 225; // horizontal gap between layers (increased for clarity)
const COURSE_GROUP_PADDING = 40;
const COURSE_GAP = 40;
const SUMMARY_NODE_WIDTH = 250;
const SUMMARY_NODE_HEIGHT = 80;
const MINI_GRAPH_WIDTH = 60;
const MINI_GRAPH_HEIGHT = 44;
const NODE_MIN_WIDTH = 180; // 10em assuming 1em = 16px
const NODE_MAX_WIDTH = 350;
const CHAR_WIDTH = 8; // approximate character width for normal font
const NODE_BASE_HEIGHT = 50; // base height for node
const NODE_PADDING = 20; // padding inside node

// Calculate node width based on text length
const calculateNodeWidth = (label: string): number => {
    const textWidth = label.length * CHAR_WIDTH + NODE_PADDING * 2;
    return Math.max(NODE_MIN_WIDTH, Math.min(NODE_MAX_WIDTH, textWidth));
};

// Calculate node height (can expand for multi-line text)
// If isTruncatedPO is true, use a smaller base height to avoid extra space
const calculateNodeHeight = (
    label: string,
    width: number,
    isTruncatedPO?: boolean,
): number => {
    const baseHeight = isTruncatedPO ? 40 : NODE_BASE_HEIGHT;
    const lineHeight = 20;
    const charsPerLine = Math.floor((width - NODE_PADDING * 2) / CHAR_WIDTH);
    const lines = Math.ceil(label.length / charsPerLine);
    return baseHeight + Math.max(0, lines - 1) * lineHeight;
};

const CourseGroupNode = ({ data }: NodeProps) => (
    <div
        style={{
            padding: "10px",
            borderRadius: "12px",
            background: "rgba(241, 245, 249, 0.7)",
            borderStyle: "dashed",
            borderWidth: "2px",
            borderColor: "#cbd5e1",
            height: "100%",
            position: "relative",
            pointerEvents: "none",
        }}
    >
        <div
            style={{
                fontWeight: "bold",
                color: "#64748b",
                fontSize: "14px",
                marginBottom: "10px",
                textAlign: "center",
                paddingRight: "60px",
                paddingLeft: "20px",
                pointerEvents: "auto",
            }}
        >
            {data.label as string}
        </div>
        <Group
            gap={5}
            style={{
                position: "absolute",
                top: "8px",
                right: "8px",
                zIndex: 1000,
                pointerEvents: "auto",
            }}
        >
            <Tooltip label="Go to course view" withArrow withinPortal>
                <ActionIcon
                    size="sm"
                    variant="subtle"
                    color="blue"
                    onClick={(e) => {
                        e.stopPropagation();
                        (data.onNavigate as () => void)();
                    }}
                >
                    <IconExternalLink size={16} />
                </ActionIcon>
            </Tooltip>
            <Tooltip label="Collapse course" withArrow withinPortal>
                <ActionIcon
                    size="sm"
                    variant="subtle"
                    color="gray"
                    onClick={(e) => {
                        e.stopPropagation();
                        (data.onToggle as () => void)();
                    }}
                >
                    <IconChevronUp size={16} />
                </ActionIcon>
            </Tooltip>
        </Group>
    </div>
);

const CourseSummaryNode = ({ data }: NodeProps) => {
    const mini = data.miniGraph as
        { ccCount: number; coCount: number; edges: [number, number][] } | undefined;

    return (
        <div
            style={{
                padding: "10px 12px",
                borderRadius: "12px",
                background: "white",
                borderStyle: "solid",
                borderWidth: "2px",
                borderColor: "#cbd5e1",
                width: `${SUMMARY_NODE_WIDTH}px`,
                height: `${SUMMARY_NODE_HEIGHT}px`,
                display: "flex",
                alignItems: "center",
                gap: "10px",
                boxShadow: "0 2px 4px rgba(0,0,0,0.05)",
                cursor: "pointer",
                position: "relative",
            }}
            onClick={(e) => {
                e.stopPropagation();
                (data.onToggle as () => void)();
            }}
        >
            {/* Miniature Graph Visualization */}
            <div
                style={{
                    width: `${MINI_GRAPH_WIDTH}px`,
                    height: `${MINI_GRAPH_HEIGHT}px`,
                    background: "#f8fafc",
                    borderRadius: "6px",
                    borderStyle: "solid",
                    borderWidth: "1px",
                    borderColor: "#e2e8f0",
                    flexShrink: 0,
                    position: "relative",
                    overflow: "hidden",
                }}
            >
                {mini && (
                    <svg
                        width={MINI_GRAPH_WIDTH}
                        height={MINI_GRAPH_HEIGHT}
                        viewBox={`0 0 ${MINI_GRAPH_WIDTH} ${MINI_GRAPH_HEIGHT}`}
                    >
                        {/* Edges */}
                        {mini.edges.map(([srcIdx, tgtIdx], i) => {
                            const x1 = 8;
                            const y1 =
                                (MINI_GRAPH_HEIGHT / (mini.ccCount + 1)) * (srcIdx + 1);
                            const x2 = MINI_GRAPH_WIDTH - 8;
                            const y2 =
                                (MINI_GRAPH_HEIGHT / (mini.coCount + 1)) * (tgtIdx + 1);
                            return (
                                <line
                                    key={i}
                                    x1={x1}
                                    y1={y1}
                                    x2={x2}
                                    y2={y2}
                                    stroke="#cbd5e1"
                                    strokeWidth="1"
                                    opacity="0.6"
                                />
                            );
                        })}
                        {/* CC Nodes */}
                        {Array.from({ length: mini.ccCount }).map((_, i) => (
                            <circle
                                key={`cc-${i}`}
                                cx="8"
                                cy={(MINI_GRAPH_HEIGHT / (mini.ccCount + 1)) * (i + 1)}
                                r="2.5"
                                fill="#1976d2"
                            />
                        ))}
                        {/* CO Nodes */}
                        {Array.from({ length: mini.coCount }).map((_, i) => (
                            <circle
                                key={`co-${i}`}
                                cx={MINI_GRAPH_WIDTH - 8}
                                cy={(MINI_GRAPH_HEIGHT / (mini.coCount + 1)) * (i + 1)}
                                r="2.5"
                                fill="#7b1fa2"
                            />
                        ))}
                    </svg>
                )}
            </div>

            <div
                style={{
                    fontWeight: 600,
                    color: "#475569",
                    fontSize: "13px",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    flex: 1,
                }}
            >
                {data.label as string}
            </div>

            <Group gap={4} wrap="nowrap" style={{ zIndex: 1000 }}>
                <Tooltip label="Go to course view" withArrow withinPortal>
                    <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="blue"
                        onClick={(e) => {
                            e.stopPropagation();
                            (data.onNavigate as () => void)();
                        }}
                    >
                        <IconExternalLink size={16} />
                    </ActionIcon>
                </Tooltip>
                <Tooltip label="Expand course" withArrow withinPortal>
                    <ActionIcon
                        size="sm"
                        variant="light"
                        color="blue"
                        onClick={(e) => {
                            e.stopPropagation();
                            (data.onToggle as () => void)();
                        }}
                    >
                        <IconChevronDown size={16} />
                    </ActionIcon>
                </Tooltip>
            </Group>

            <Handle
                type="source"
                position={Position.Right}
                style={{ background: "#1976d2", width: "8px", height: "8px" }}
            />
        </div>
    );
};

const createNodeTypes = (
    onEdit: (apiId: number, currentName: string, nodeType: "cc" | "co" | "po") => void,
    onDelete: (apiId: number, currentName: string) => void,
    canDeletePO: boolean,
    canEditPO: boolean,
) => ({
    graphnode: (props: NodeProps<AppNode>) => (
        <GraphNode
            {...props}
            onEdit={onEdit}
            onDelete={onDelete}
            canDeletePO={canDeletePO}
            canEditPO={canEditPO}
        />
    ),
    courseGroup: CourseGroupNode,
    courseSummary: CourseSummaryNode,
});

const convertToNodes = (
    data: GetNodesResponse,
    studentResults?: StudentResults,
    isGlobal: boolean = false,
    expandedCourses: Set<string> = new Set(),
    onToggleCourse?: (courseId: string) => void,
    onNavigateCourse?: (courseId: string) => void,
): Node[] => {
    // 1. Calculate scores for all nodes first
    const calculatedScores = new Map<string, number>();
    let hasAnyNonZeroScore = false;

    // Helper to process score
    const regScore = (key: string, score: number | undefined | null) => {
        if (score !== undefined && score !== null) {
            const val = typeof score === "string" ? parseFloat(score) : score;
            calculatedScores.set(key, val);
            if (val > 0) hasAnyNonZeroScore = true;
        }
    };

    data.course_contents.forEach((node) => {
        let score: number | undefined;
        if (studentResults && studentResults.course_contents) {
            const match = studentResults.course_contents.find(
                (c: StudentResultItem) => c.id === node.id,
            );
            if (match) score = match.student_grade;
        } else if (node.score !== undefined && node.score !== null) {
            score = node.score;
        }
        regScore(`cc-${node.id}`, score);
    });

    data.course_outcomes.forEach((node) => {
        let score: number | undefined;
        if (studentResults && studentResults.learning_outcomes) {
            const match = studentResults.learning_outcomes.find(
                (c: StudentResultItem) => c.id === node.id,
            );
            if (match) score = match.calculated_score;
        }
        regScore(`co-${node.id}`, score);
    });

    data.program_outcomes.forEach((node) => {
        let score: number | undefined;
        if (studentResults && studentResults.program_outcomes) {
            const match = studentResults.program_outcomes.find(
                (c: StudentResultItem) => c.id === node.id,
            );
            if (match) score = match.calculated_score;
        }
        regScore(`po-${node.id}`, score);
    });

    const nodes: Node[] = [];

    if (!isGlobal) {
        // Single-course layout
        const sortedCC = [...data.course_contents];
        const sortedCO = [...data.course_outcomes];
        const sortedPO = [...data.program_outcomes];

        const ccDimensions = sortedCC.map((node) => {
            const width = calculateNodeWidth(node.name);
            const height = calculateNodeHeight(node.name, width);
            return { width, height };
        });

        const coDimensions = sortedCO.map((node) => {
            const width = calculateNodeWidth(node.name);
            const isTruncated = node.name.length > 85;
            const displayLabel = isTruncated ? node.name.slice(0, 85) + "…" : node.name;
            const height = calculateNodeHeight(displayLabel, width, isTruncated);
            return { width, height };
        });

        const poDimensions = sortedPO.map((node) => {
            const width = calculateNodeWidth(node.name);
            const isTruncated = node.name.length > 85;
            const displayLabel = isTruncated ? node.name.slice(0, 85) + "…" : node.name;
            const height = calculateNodeHeight(displayLabel, width, isTruncated);
            return { width, height };
        });

        const ccMaxWidth =
            ccDimensions.length > 0
                ? Math.max(...ccDimensions.map((d) => d.width))
                : NODE_MIN_WIDTH;
        const coMaxWidth =
            coDimensions.length > 0
                ? Math.max(...coDimensions.map((d) => d.width))
                : NODE_MIN_WIDTH;

        const ccTotalHeight = ccDimensions.reduce(
            (sum, d) => sum + d.height + VERTICAL_GAP,
            -VERTICAL_GAP,
        );
        const coTotalHeight = coDimensions.reduce(
            (sum, d) => sum + d.height + VERTICAL_GAP,
            -VERTICAL_GAP,
        );
        const poTotalHeight = poDimensions.reduce(
            (sum, d) => sum + d.height + VERTICAL_GAP,
            -VERTICAL_GAP,
        );
        const maxTotalHeight = Math.max(ccTotalHeight, coTotalHeight, poTotalHeight, 0);

        const layer1X = 50;
        const layer2X = layer1X + ccMaxWidth + LAYER_GAP;
        const layer3X = layer2X + coMaxWidth + LAYER_GAP;

        const ccStartY = (maxTotalHeight - ccTotalHeight) / 2 + 50;
        let ccCurrentY = ccStartY;
        sortedCC.forEach((node, index) => {
            let score = calculatedScores.get(`cc-${node.id}`);
            if (!hasAnyNonZeroScore) score = undefined;
            const { width, height } = ccDimensions[index];
            const xPos = layer1X + (ccMaxWidth - width);
            nodes.push({
                id: `cc-${node.id}`,
                type: "graphnode",
                position: { x: xPos, y: ccCurrentY },
                draggable: false,
                sourcePosition: Position.Right,
                data: {
                    label: node.name,
                    apiId: node.id,
                    score,
                    nodeType: "cc",
                    course_name: node.course_name,
                    course_code: node.course_code,
                },
                style: {
                    background: "#e3f2fd",
                    borderStyle: "solid",
                    borderWidth: "2px",
                    borderColor: "#1976d2",
                    borderRadius: "8px",
                    width: `${width}px`,
                    minHeight: `${height}px`,
                },
            });
            ccCurrentY += height + VERTICAL_GAP;
        });

        const coStartY = (maxTotalHeight - coTotalHeight) / 2 + 50;
        let coCurrentY = coStartY;
        sortedCO.forEach((node, index) => {
            let score = calculatedScores.get(`co-${node.id}`);
            if (!hasAnyNonZeroScore) score = undefined;
            const { width, height } = coDimensions[index];
            const xPos = layer2X + (coMaxWidth - width) / 2;
            nodes.push({
                id: `co-${node.id}`,
                type: "graphnode",
                position: { x: xPos, y: coCurrentY },
                draggable: false,
                targetPosition: Position.Left,
                sourcePosition: Position.Right,
                data: {
                    label: node.name,
                    apiId: node.id,
                    score,
                    nodeType: "co",
                    course_name: node.course_name,
                    course_code: node.course_code,
                },
                style: {
                    background: "#f3e5f5",
                    borderStyle: "solid",
                    borderWidth: "2px",
                    borderColor: "#7b1fa2",
                    borderRadius: "8px",
                    width: `${width}px`,
                    minHeight: `${height}px`,
                },
            });
            coCurrentY += height + VERTICAL_GAP;
        });

        const poStartY = (maxTotalHeight - poTotalHeight) / 2 + 50;
        let poCurrentY = poStartY;
        sortedPO.forEach((node, index) => {
            let score = calculatedScores.get(`po-${node.id}`);
            if (!hasAnyNonZeroScore) score = undefined;
            const { width, height } = poDimensions[index];
            nodes.push({
                id: `po-${node.id}`,
                type: "graphnode",
                position: { x: layer3X, y: poCurrentY },
                draggable: false,
                targetPosition: Position.Left,
                data: {
                    label: node.name,
                    apiId: node.id,
                    score,
                    nodeType: "po",
                    course_code: node.course_code,
                    course_name: node.course_name,
                },
                style: {
                    background: "#fff3e0",
                    borderStyle: "solid",
                    borderWidth: "2px",
                    borderColor: "#f57c00",
                    borderRadius: "8px",
                    width: `${width}px`,
                    minHeight: `${height}px`,
                },
            });
            poCurrentY += height + VERTICAL_GAP;
        });
    } else {
        // Program-wide layout
        const courses = new Map<
            string,
            { id: string; name: string; code?: string; nodes: NodeData[] }
        >();
        [...data.course_contents, ...data.course_outcomes].forEach((n) => {
            if (n.course_id) {
                if (!courses.has(n.course_id)) {
                    courses.set(n.course_id, {
                        id: n.course_id,
                        name: n.course_name || "Unknown",
                        code: n.course_code,
                        nodes: [],
                    });
                }
                courses.get(n.course_id)!.nodes.push(n);
            }
        });

        const sortedPO = [...data.program_outcomes];
        const poDimensions = sortedPO.map((node) => {
            const width = calculateNodeWidth(node.name);
            const isTruncated = node.name.length > 85;
            const displayLabel = isTruncated ? node.name.slice(0, 85) + "…" : node.name;
            const height = calculateNodeHeight(displayLabel, width, isTruncated);
            return { width, height };
        });
        const poTotalHeight = poDimensions.reduce(
            (sum, d) => sum + d.height + VERTICAL_GAP,
            -VERTICAL_GAP,
        );

        let currentCourseY = 0;
        const layer1X = COURSE_GROUP_PADDING; // CC layer within group
        const layer2X = layer1X + NODE_MAX_WIDTH + LAYER_GAP; // CO layer within group
        const groupWidth = layer2X + NODE_MAX_WIDTH + COURSE_GROUP_PADDING;

        courses.forEach((course) => {
            const isExpanded = expandedCourses.has(course.id);

            const ccNodes = course.nodes.filter((n) =>
                data.course_contents.some((cc) => cc.id === n.id),
            );
            const coNodes = course.nodes.filter((n) =>
                data.course_outcomes.some((co) => co.id === n.id),
            );

            if (isExpanded) {
                const ccDims = ccNodes.map((n) => {
                    const w = calculateNodeWidth(n.name);
                    return { w, h: calculateNodeHeight(n.name, w) };
                });
                const coDims = coNodes.map((n) => {
                    const w = calculateNodeWidth(n.name);
                    return { w, h: calculateNodeHeight(n.name, w) };
                });

                const ccHeight = ccDims.reduce(
                    (s, d) => s + d.h + VERTICAL_GAP,
                    -VERTICAL_GAP,
                );
                const coHeight = coDims.reduce(
                    (s, d) => s + d.h + VERTICAL_GAP,
                    -VERTICAL_GAP,
                );
                const courseHeight =
                    Math.max(ccHeight, coHeight, 0) + COURSE_GROUP_PADDING * 2;

                const truncatedName =
                    course.name.length > 50
                        ? `${course.name.slice(0, 50)}...`
                        : course.name;

                nodes.push({
                    id: `group-${course.id}`,
                    type: "courseGroup",
                    position: { x: 50, y: currentCourseY },
                    data: {
                        label: course.code
                            ? `${course.code}: ${truncatedName}`
                            : truncatedName,
                        onToggle: () => onToggleCourse?.(course.id),
                        onNavigate: () => onNavigateCourse?.(course.id),
                    },
                    style: {
                        width: `${groupWidth}px`,
                        height: `${courseHeight}px`,
                        pointerEvents: "none",
                    },
                    draggable: false,
                });

                let ccY = COURSE_GROUP_PADDING;
                ccNodes.forEach((n, i) => {
                    nodes.push({
                        id: `cc-${n.id}`,
                        parentId: `group-${course.id}`,
                        type: "graphnode",
                        position: { x: COURSE_GROUP_PADDING, y: ccY },
                        data: {
                            label: n.name,
                            apiId: n.id,
                            score: calculatedScores.get(`cc-${n.id}`),
                            nodeType: "cc",
                            course_code: n.course_code,
                            course_name: course.name,
                        },
                        extent: "parent",
                        draggable: false,
                        sourcePosition: Position.Right,
                        style: {
                            background: "#e3f2fd",
                            borderStyle: "solid",
                            borderWidth: "2px",
                            borderColor: "#1976d2",
                            borderRadius: "8px",
                            width: `${ccDims[i].w}px`,
                            minHeight: `${ccDims[i].h}px`,
                            pointerEvents: "auto",
                        },
                    });
                    ccY += ccDims[i].h + VERTICAL_GAP;
                });

                let coY = COURSE_GROUP_PADDING;
                coNodes.forEach((n, i) => {
                    nodes.push({
                        id: `co-${n.id}`,
                        parentId: `group-${course.id}`,
                        type: "graphnode",
                        position: { x: layer2X, y: coY },
                        data: {
                            label: n.name,
                            apiId: n.id,
                            score: calculatedScores.get(`co-${n.id}`),
                            nodeType: "co",
                            course_code: n.course_code,
                            course_name: course.name,
                        },
                        extent: "parent",
                        draggable: false,
                        targetPosition: Position.Left,
                        sourcePosition: Position.Right,
                        style: {
                            background: "#f3e5f5",
                            borderStyle: "solid",
                            borderWidth: "2px",
                            borderColor: "#7b1fa2",
                            borderRadius: "8px",
                            width: `${coDims[i].w}px`,
                            minHeight: `${coDims[i].h}px`,
                            pointerEvents: "auto",
                        },
                    });
                    coY += coDims[i].h + VERTICAL_GAP;
                });

                currentCourseY += courseHeight + COURSE_GAP;
            } else {
                // Prepare structural data for mini-graph
                const ccIds = ccNodes.map((n) => n.id);
                const coIds = coNodes.map((n) => n.id);
                const internalEdges: [number, number][] = [];
                ccNodes.forEach((cc) => {
                    cc.relations.forEach((rel) => {
                        if (coIds.includes(rel.node2_id)) {
                            internalEdges.push([cc.id, rel.node2_id]);
                        }
                    });
                });

                const truncatedName =
                    course.name.length > 50
                        ? `${course.name.slice(0, 50)}...`
                        : course.name;

                // Collapsed State: Show Summary Node with mini-graph data
                nodes.push({
                    id: `summary-${course.id}`,
                    type: "courseSummary",
                    position: { x: 50, y: currentCourseY },
                    sourcePosition: Position.Right,
                    data: {
                        label: course.code || truncatedName,
                        fullName: course.name,
                        onToggle: () => onToggleCourse?.(course.id),
                        onNavigate: () => onNavigateCourse?.(course.id),
                        miniGraph: {
                            ccCount: ccIds.length,
                            coCount: coIds.length,
                            edges: internalEdges.map(([src, tgt]) => [
                                ccIds.indexOf(src),
                                coIds.indexOf(tgt),
                            ]),
                        },
                    },
                    style: {
                        pointerEvents: "auto",
                    },
                    draggable: false,
                });
                currentCourseY += SUMMARY_NODE_HEIGHT + COURSE_GAP;
            }
        });

        const poX = 50 + groupWidth + LAYER_GAP;
        const totalCoursesHeight = currentCourseY - COURSE_GAP;
        const poStartY = Math.max(0, (totalCoursesHeight - poTotalHeight) / 2);
        let poY = poStartY;
        sortedPO.forEach((n, i) => {
            nodes.push({
                id: `po-${n.id}`,
                type: "graphnode",
                position: { x: poX, y: poY },
                data: {
                    label: n.name,
                    apiId: n.id,
                    score: calculatedScores.get(`po-${n.id}`),
                    nodeType: "po",
                    course_code: n.course_code,
                    course_name: n.course_name,
                },
                draggable: false,
                targetPosition: Position.Left,
                style: {
                    background: "#fff3e0",
                    borderStyle: "solid",
                    borderWidth: "2px",
                    borderColor: "#f57c00",
                    borderRadius: "8px",
                    width: `${poDimensions[i].width}px`,
                    minHeight: `${poDimensions[i].height}px`,
                    pointerEvents: "auto",
                },
            });
            poY += poDimensions[i].height + VERTICAL_GAP;
        });
    }

    return nodes;
};

// Helper function to convert API relations to React Flow edges
const convertToEdges = (
    data: GetNodesResponse,
    expandedCourses: Set<string> = new Set(),
    isGlobal: boolean = false,
): Edge[] => {
    const edges: Edge[] = [];
    const processedRelations = new Set<number>();
    const summaryEdges = new Set<string>(); // "summary-courseId-po-poId"

    let colorIndex = 0;

    const allNodes = [
        ...data.course_contents,
        ...data.course_outcomes,
        ...data.program_outcomes,
    ];

    allNodes.forEach((node) => {
        node.relations.forEach((rel) => {
            if (processedRelations.has(rel.relation_id)) return;
            processedRelations.add(rel.relation_id);

            const n1Data = findNode(rel.node1_id, data);
            const n2Data = findNode(rel.node2_id, data);

            if (!n1Data || !n2Data) return;

            const rawCourseId = n1Data.course_id || n2Data.course_id;
            const courseId = rawCourseId ? String(rawCourseId) : null;

            // Only consider it "not expanded" if we are in global view and the course is not in the expanded set
            const isExpanded =
                isGlobal && courseId ? expandedCourses.has(courseId) : true;

            if (!isExpanded && courseId) {
                // Course is collapsed - Reroute (CO|CC) -> PO edges to Summary -> PO
                const courseNode =
                    n1Data.layer === "co" || n1Data.layer === "cc"
                        ? n1Data
                        : n2Data.layer === "co" || n2Data.layer === "cc"
                          ? n2Data
                          : null;
                const poNode =
                    n1Data.layer === "po"
                        ? n1Data
                        : n2Data.layer === "po"
                          ? n2Data
                          : null;

                if (courseNode && poNode) {
                    const edgeKey = `summary-${courseId}-po-${poNode.id}`;
                    if (summaryEdges.has(edgeKey)) return;
                    summaryEdges.add(edgeKey);

                    const color = DISTINCT_COLORS[colorIndex % DISTINCT_COLORS.length];
                    colorIndex++;

                    edges.push({
                        id: `e-summary-${courseId}-${poNode.id}`,
                        source: `summary-${courseId}`,
                        target: `po-${poNode.id}`,
                        animated: true,
                        style: { stroke: color, strokeWidth: 2 },
                    });
                }
                return;
            }

            // Normal Edge logic for expanded or single course view
            const sourcePrefix = getLayerPrefix(rel.node1_id, data);
            const targetPrefix = getLayerPrefix(rel.node2_id, data);
            if (sourcePrefix && targetPrefix) {
                const srcId = `${sourcePrefix}-${rel.node1_id}`;
                const tgtId = `${targetPrefix}-${rel.node2_id}`;
                const color = DISTINCT_COLORS[colorIndex % DISTINCT_COLORS.length];
                colorIndex++;

                const minStroke = 1.5;
                const maxStroke = 4;
                const minWeight = 1;
                const maxWeight = 5;
                const weight = Math.max(minWeight, Math.min(maxWeight, rel.weight));
                const strokeWidth =
                    minStroke +
                    ((weight - minWeight) / (maxWeight - minWeight)) *
                        (maxStroke - minStroke);

                edges.push({
                    id: `e-${rel.relation_id}`,
                    source: srcId,
                    target: tgtId,
                    label: `${rel.weight}`,
                    data: {
                        relationId: rel.relation_id,
                        weight: rel.weight,
                        color,
                    },
                    animated: true,
                    style: {
                        stroke: color,
                        strokeWidth,
                    },
                    labelStyle: {
                        fill: color,
                        fontWeight: 700,
                        fontSize: 14,
                    },
                    labelBgStyle: {
                        fill: "white",
                        fillOpacity: 0.9,
                    },
                });
            }
        });
    });

    return edges;
};

const findNode = (id: number, data: GetNodesResponse) => {
    let n = data.course_contents.find((x) => x.id === id);
    if (n) return { ...n, layer: "cc" };
    n = data.course_outcomes.find((x) => x.id === id);
    if (n) return { ...n, layer: "co" };
    n = data.program_outcomes.find((x) => x.id === id);
    if (n) return { ...n, layer: "po" };
    return null;
};

// Helper to get layer prefix from node ID
const getLayerPrefix = (nodeId: number, data: GetNodesResponse): string => {
    if (data.course_contents.find((n) => n.id === nodeId)) return "cc";
    if (data.course_outcomes.find((n) => n.id === nodeId)) return "co";
    if (data.program_outcomes.find((n) => n.id === nodeId)) return "po";
    return "";
};

// Helper function to determine node layer
const getNodeLayer = (
    nodeId: string,
): "course_content" | "course_outcome" | "program_outcome" | null => {
    if (nodeId.startsWith("cc-")) return "course_content";
    if (nodeId.startsWith("co-")) return "course_outcome";
    if (nodeId.startsWith("po-")) return "program_outcome";
    return null;
};

// Validate connection to maintain bipartite structure
const isValidConnection = (connection: Connection): boolean => {
    const sourceLayer = getNodeLayer(connection.source);
    const targetLayer = getNodeLayer(connection.target);

    if (!sourceLayer || !targetLayer) return false;

    // Only allow cc -> co or co -> po connections
    if (sourceLayer === "course_content" && targetLayer === "course_outcome")
        return true;
    if (sourceLayer === "course_outcome" && targetLayer === "program_outcome")
        return true;

    return false;
};

export default function MainGraph() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const courseId = searchParams.get("courseId");
    const isGlobal = !courseId;
    const { fitView } = useReactFlow();

    const [nodes, setNodes, onNodesChange] = useNodesState([] as Node[]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([] as Edge[]);
    const [loading, setLoading] = useState(true);
    const [showDelayedLoading, setShowDelayedLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [courseCode, setCourseCode] = useState<string>("");

    // Global view state: which courses are expanded
    const [expandedCourses, setExpandedCourses] = useState<Set<string>>(new Set());

    // Use ref to avoid closure issues in loadGraph
    const expandedCoursesRef = useRef(expandedCourses);
    useEffect(() => {
        expandedCoursesRef.current = expandedCourses;
    }, [expandedCourses]);

    const toggleCourseExpansion = useCallback((cId: string) => {
        setExpandedCourses((prev) => {
            const next = new Set(prev);
            if (next.has(cId)) next.delete(cId);
            else next.add(cId);
            return next;
        });
    }, []);

    const navigateToCourse = useCallback(
        (cId: string) => {
            router.push(`/graph?courseId=${cId}`);
        },
        [router],
    );

    const {
        isOpen,
        filterColumn,
        setFilterColumn,
        isPickingFilterColumn,
        setIsPickingFilterColumn,
        setViewMode,
    } = useAnalysisPanel();

    // Only show loading message if it takes longer than 2 seconds
    useEffect(() => {
        if (!loading) return;

        const timer = setTimeout(() => {
            setShowDelayedLoading(true);
        }, 2000);

        return () => {
            clearTimeout(timer);
            setShowDelayedLoading(false);
        };
    }, [loading]);

    // Keep last loaded API data so UI can re-render with student results
    const lastLoadedDataRef = useRef<GetNodesResponse | null>(null);
    const lastStudentResultsRef = useRef<StudentResults | undefined>(undefined);

    // Re-render nodes and edges when expansion state changes
    useEffect(() => {
        if (lastLoadedDataRef.current) {
            const currentNodes = convertToNodes(
                lastLoadedDataRef.current,
                lastStudentResultsRef.current,
                isGlobal,
                expandedCourses,
                toggleCourseExpansion,
                navigateToCourse,
            );
            const currentEdges = convertToEdges(
                lastLoadedDataRef.current,
                expandedCourses,
                isGlobal,
            );
            setNodes(currentNodes);
            setEdges(currentEdges);
        }
    }, [
        expandedCourses,
        isGlobal,
        toggleCourseExpansion,
        setNodes,
        setEdges,
        navigateToCourse,
    ]);

    // Weight modal state
    const [weightModalOpen, setWeightModalOpen] = useState(false);
    const [weightValue, setWeightValue] = useState<number | "">(3);
    const [modalMode, setModalMode] = useState<"create" | "edit">("create");
    const [pendingConnection, setPendingConnection] = useState<Connection | null>(null);
    const [editingEdge, setEditingEdge] = useState<Edge | null>(null);
    const [saving, setSaving] = useState(false);
    const [modalError, setModalError] = useState<string | null>(null);

    // Node edit modal state
    const [nodeEditModalOpen, setNodeEditModalOpen] = useState(false);
    const [editingNodeId, setEditingNodeId] = useState<number | null>(null);
    const [editingNodeName, setEditingNodeName] = useState("");
    const [editingNodeType, setEditingNodeType] = useState<"cc" | "co" | "po">("cc");
    const [newNodeName, setNewNodeName] = useState("");

    // Different max lengths: 60 for CC, 300 for CO/PO
    const NAME_MAX = editingNodeType === "cc" ? 60 : 300;

    // Node delete modal state
    const [nodeDeleteModalOpen, setNodeDeleteModalOpen] = useState(false);

    // Highlight state - tracks which nodes should be highlighted
    const [highlightedNodes, setHighlightedNodes] = useState<Set<string>>(new Set());
    const [highlightedEdges, setHighlightedEdges] = useState<Set<string>>(new Set());

    // Call fitView when data finishes loading, side panel is toggled, or on initial load
    useEffect(() => {
        if (!loading && nodes.length > 0) {
            const timer = setTimeout(() => {
                fitView({ padding: 0.2, duration: 400 });
            }, 150); // Slightly longer delay to ensure React Flow has processed node dimensions
            return () => clearTimeout(timer);
        }
    }, [loading, isOpen, fitView, nodes.length]);

    // Load graph data whenever courseId changes
    useEffect(() => {
        const loadGraph = async () => {
            setLoading(true);
            setError(null);
            // Clear current view while loading new course
            setNodes([]);
            setEdges([]);

            // Track recently accessed course
            if (courseId) {
                try {
                    const recentRaw = localStorage.getItem("recentlyAccessedCourses");
                    let recent: string[] = recentRaw ? JSON.parse(recentRaw) : [];
                    // Remove if already exists to move to top
                    recent = recent.filter((id) => id !== courseId);
                    // Add to top
                    recent.unshift(courseId);
                    // Keep only top 10
                    recent = recent.slice(0, 10);
                    localStorage.setItem(
                        "recentlyAccessedCourses",
                        JSON.stringify(recent),
                    );
                } catch (e) {
                    console.error("Failed to update recently accessed courses", e);
                }

                // Fetch course name
                try {
                    const { getCourses } = await import("./apiClient");
                    const courses = await getCourses();
                    const course = courses.find((c) => String(c.id) === courseId);
                    if (course && course.code) {
                        setCourseCode(course.code);
                    }
                } catch (e) {
                    console.error("Failed to fetch course code", e);
                }
            } else {
                setCourseCode("");
            }

            try {
                const data = await getNodes(courseId || undefined);
                // Keep last loaded data for future re-render if needed
                lastLoadedDataRef.current = data;

                try {
                    // Fetch propagated scores based on current Node.scores using "__all__"
                    const sr = await calculateStudentResults(
                        "__all__",
                        courseId || undefined,
                    );
                    lastStudentResultsRef.current = sr;
                    // Rebuild nodes with calculated results applied
                    const nodesWithCalculated = convertToNodes(
                        data,
                        sr,
                        isGlobal,
                        expandedCoursesRef.current,
                        toggleCourseExpansion,
                        navigateToCourse,
                    );
                    setNodes(nodesWithCalculated);
                    setEdges(
                        convertToEdges(data, expandedCoursesRef.current, isGlobal),
                    );
                } catch (err) {
                    console.error("Failed to fetch calculated results:", err);
                    // Fallback to basic nodes
                    setNodes(
                        convertToNodes(
                            data,
                            undefined,
                            isGlobal,
                            expandedCoursesRef.current,
                            toggleCourseExpansion,
                            navigateToCourse,
                        ),
                    );
                    setEdges(
                        convertToEdges(data, expandedCoursesRef.current, isGlobal),
                    );
                }
            } catch (err) {
                setError("Failed to load graph data");
                console.error("Error loading graph:", err);
            } finally {
                setLoading(false);
            }
        };

        loadGraph();

        // Listen for external events and reload
        const onScoresUpdated = () => loadGraph();
        const onStudentResultsUpdated = (e: Event) => {
            const detail = (e as CustomEvent).detail as StudentResults;
            lastStudentResultsRef.current = detail;
            if (lastLoadedDataRef.current) {
                const nodesWithCalculated = convertToNodes(
                    lastLoadedDataRef.current,
                    detail,
                    isGlobal,
                    expandedCoursesRef.current,
                    toggleCourseExpansion,
                    navigateToCourse,
                );
                setNodes(nodesWithCalculated);
            }
        };

        window.addEventListener("scoresUpdated", onScoresUpdated);
        window.addEventListener("studentResultsUpdated", onStudentResultsUpdated);

        return () => {
            window.removeEventListener("scoresUpdated", onScoresUpdated);
            window.removeEventListener(
                "studentResultsUpdated",
                onStudentResultsUpdated,
            );
        };
    }, [
        courseId,
        isGlobal,
        toggleCourseExpansion,
        setNodes,
        setEdges,
        navigateToCourse,
    ]); // Removed expandedCourses to avoid infinite loop, relying on its own useEffect

    // Close weight modal
    const closeWeightModal = () => {
        setWeightModalOpen(false);
        setPendingConnection(null);
        setEditingEdge(null);
        setSaving(false);
        setModalError(null);
    };

    // Handle new connection - open modal instead of prompt
    const onConnect = useCallback(
        (connection: Connection) => {
            if (!isValidConnection(connection)) {
                setModalError(
                    "Only assessment component → learning outcome or learning outcome → program outcome connections are allowed.",
                );
                return;
            }

            // Check for duplicate
            if (
                edges.some(
                    (e) =>
                        e.source === connection.source &&
                        e.target === connection.target,
                )
            ) {
                return;
            }

            setModalMode("create");
            setPendingConnection(connection);
            setWeightValue(3);
            setModalError(null);
            setWeightModalOpen(true);
        },
        [edges],
    );

    // Handle edge click - open modal to edit
    const onEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
        // Prevent editing weights for summary edges
        if (edge.id.startsWith("e-summary-")) {
            return;
        }

        setModalMode("edit");
        setEditingEdge(edge);
        const currentWeight = (edge.data as { weight?: number })?.weight;
        setWeightValue(typeof currentWeight === "number" ? currentWeight : 3);
        setModalError(null);
        setWeightModalOpen(true);
    }, []);

    // Clear highlights when clicking on the pane background
    const onPaneClick = useCallback(() => {
        setHighlightedNodes(new Set());
        setHighlightedEdges(new Set());
    }, []);

    // Handle node click for highlighting connected nodes
    const onNodeClick = useCallback(
        (_event: React.MouseEvent, node: Node) => {
            // Clear highlights and ignore clicks on course wrappers (groups/summaries)
            if (node.type === "courseGroup" || node.type === "courseSummary") {
                setHighlightedNodes(new Set());
                setHighlightedEdges(new Set());
                return;
            }

            // Handle click when the analysis panel is open
            if (isOpen) {
                if (node.type === "courseGroup" || node.type === "courseSummary") {
                    return;
                }

                const data = node.data as {
                    label: string;
                    nodeType: "cc" | "co" | "po";
                    course_code?: string;
                };

                // Automatically switch the correct table view for that node type
                if (data.nodeType === "cc") setViewMode("as");
                else if (data.nodeType === "co") setViewMode("lo");
                else if (data.nodeType === "po") setViewMode("po");

                let suffix = data.nodeType.toUpperCase();
                if (suffix === "CC") suffix = "AS";
                if (suffix === "CO") suffix = "LO";

                const colKey = data.course_code
                    ? `${data.label} (${data.course_code}, ${suffix})`
                    : `${data.label} (${suffix})`;

                setFilterColumn(colKey);
                return;
            }

            // Handle legacy filter column picking mode logic in case the button was not removed
            if (isPickingFilterColumn) {
                if (node.type === "courseGroup" || node.type === "courseSummary") {
                    return;
                }

                const data = node.data as {
                    label: string;
                    nodeType: "cc" | "co" | "po";
                    course_code?: string;
                };
                let suffix = data.nodeType.toUpperCase();
                if (suffix === "CC") suffix = "AS";
                if (suffix === "CO") suffix = "LO";

                const colKey = data.course_code
                    ? `${data.label} (${data.course_code}, ${suffix})`
                    : `${data.label} (${suffix})`;

                setFilterColumn(colKey);
                setIsPickingFilterColumn(false);
                return;
            }

            // If clicking the same node, clear highlight
            if (highlightedNodes.has(node.id) && highlightedNodes.size > 0) {
                setHighlightedNodes(new Set());
                setHighlightedEdges(new Set());
                return;
            }

            const connectedNodes = new Set<string>([node.id]);
            const connectedEdges = new Set<string>();

            // Include parents of highlighted nodes to prevent them from fading (which would fade children)
            const addNodeAndParent = (nodeId: string) => {
                connectedNodes.add(nodeId);
                const n = nodes.find((nx) => nx.id === nodeId);
                if (n?.parentId) {
                    connectedNodes.add(n.parentId);
                }
            };

            // Initialize with clicked node and its parent
            addNodeAndParent(node.id);

            // Build adjacency maps
            const leftNeighbors = new Map<
                string,
                { nodeId: string; edgeId: string }[]
            >(); // target -> sources
            const rightNeighbors = new Map<
                string,
                { nodeId: string; edgeId: string }[]
            >(); // source -> targets

            edges.forEach((edge) => {
                // Left neighbors: who points TO this node (sources)
                if (!leftNeighbors.has(edge.target)) {
                    leftNeighbors.set(edge.target, []);
                }
                leftNeighbors
                    .get(edge.target)!
                    .push({ nodeId: edge.source, edgeId: edge.id });

                // Right neighbors: who this node points TO (targets)
                if (!rightNeighbors.has(edge.source)) {
                    rightNeighbors.set(edge.source, []);
                }
                rightNeighbors
                    .get(edge.source)!
                    .push({ nodeId: edge.target, edgeId: edge.id });
            });

            // Traverse left (sources) - recursive
            const traverseLeft = (nodeId: string) => {
                const neighbors = leftNeighbors.get(nodeId) || [];
                for (const { nodeId: neighborId, edgeId } of neighbors) {
                    if (!connectedNodes.has(neighborId)) {
                        addNodeAndParent(neighborId);
                        connectedEdges.add(edgeId);
                        traverseLeft(neighborId); // Continue leftward
                    } else {
                        connectedEdges.add(edgeId); // Still highlight the edge
                    }
                }
            };

            // Traverse right (targets) - recursive
            const traverseRight = (nodeId: string) => {
                const neighbors = rightNeighbors.get(nodeId) || [];
                for (const { nodeId: neighborId, edgeId } of neighbors) {
                    if (!connectedNodes.has(neighborId)) {
                        addNodeAndParent(neighborId);
                        connectedEdges.add(edgeId);
                        traverseRight(neighborId); // Continue rightward
                    } else {
                        connectedEdges.add(edgeId); // Still highlight the edge
                    }
                }
            };

            // Start traversal from clicked node
            traverseLeft(node.id);
            traverseRight(node.id);

            setHighlightedNodes(connectedNodes);
            setHighlightedEdges(connectedEdges);
        },
        [
            edges,
            nodes,
            highlightedNodes,
            isPickingFilterColumn,
            setFilterColumn,
            setIsPickingFilterColumn,
            isOpen,
            setViewMode,
        ],
    );

    // Submit weight (create or edit)
    const submitWeight = async () => {
        setModalError(null);
        if (weightValue === "" || weightValue < 1 || weightValue > 5) {
            setModalError("Weight must be between 1 and 5");
            return;
        }

        setSaving(true);
        try {
            if (modalMode === "create" && pendingConnection) {
                const sourceId = parseInt(pendingConnection.source.split("-")[1]);
                const targetId = parseInt(pendingConnection.target.split("-")[1]);

                const response = await createRelation(sourceId, targetId, weightValue);

                // Use same thickness logic as convertToEdges
                const minStroke = 1.5;
                const maxStroke = 4;
                const minWeight = 1;
                const maxWeight = 5;
                const weight = Math.max(minWeight, Math.min(maxWeight, weightValue));
                const strokeWidth =
                    minStroke +
                    ((weight - minWeight) / (maxWeight - minWeight)) *
                        (maxStroke - minStroke);
                const sourceLayer = getNodeLayer(pendingConnection.source);
                const edgeColor =
                    sourceLayer === "course_content" ? "#1976d2" : "#388e3c";
                const newEdge: Edge = {
                    id: `e-${response.relation_id}`,
                    source: pendingConnection.source,
                    target: pendingConnection.target,
                    label: `${weightValue}`,
                    data: {
                        relationId: response.relation_id,
                        weight: weightValue,
                    },
                    animated: true,
                    style: {
                        stroke: edgeColor,
                        strokeWidth,
                    },
                    labelStyle: {
                        fill: edgeColor,
                        fontWeight: 700,
                        fontSize: 14,
                    },
                    labelBgStyle: {
                        fill: "white",
                        fillOpacity: 0.9,
                    },
                };
                setEdges((eds) => addEdge(newEdge, eds));
                // Reload graph data (including recalculated values) after topology changes.
                window.dispatchEvent(new Event("scoresUpdated"));
                closeWeightModal();
            } else if (modalMode === "edit" && editingEdge) {
                const relationId = (editingEdge.data as { relationId?: number })
                    ?.relationId;
                if (!relationId) {
                    setModalError("Missing relation ID");
                    return;
                }

                await updateRelation(relationId, weightValue);

                // Use same thickness logic as convertToEdges
                const minStroke = 1.5;
                const maxStroke = 4;
                const minWeight = 1;
                const maxWeight = 5;
                const weight = Math.max(minWeight, Math.min(maxWeight, weightValue));
                const strokeWidth =
                    minStroke +
                    ((weight - minWeight) / (maxWeight - minWeight)) *
                        (maxStroke - minStroke);
                setEdges((prev) =>
                    prev.map((e) =>
                        e.id === editingEdge.id
                            ? {
                                  ...e,
                                  label: `${weightValue}`,
                                  data: { ...e.data, weight: weightValue },
                                  style: {
                                      ...(e.style || {}),
                                      strokeWidth,
                                  },
                              }
                            : e,
                    ),
                );
                // Reload graph data (including recalculated values) after topology changes.
                window.dispatchEvent(new Event("scoresUpdated"));
                closeWeightModal();
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Unknown error";
            setModalError(`Failed: ${msg}`);
        } finally {
            setSaving(false);
        }
    };

    // Delete current edge
    const deleteCurrentEdge = async () => {
        if (!editingEdge) return;

        const relationId = (editingEdge.data as { relationId?: number })?.relationId;
        if (!relationId) {
            setEdges((prev) => prev.filter((e) => e.id !== editingEdge.id));
            closeWeightModal();
            return;
        }

        setSaving(true);
        try {
            await deleteRelation(relationId);
            setEdges((prev) => prev.filter((e) => e.id !== editingEdge.id));
            // Reload graph data (including recalculated values) after topology changes.
            window.dispatchEvent(new Event("scoresUpdated"));
            closeWeightModal();
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Unknown error";
            setModalError(`Failed to delete: ${msg}`);
        } finally {
            setSaving(false);
        }
    };

    // Handle node edit - open modal
    const handleEditNode = useCallback(
        (apiId: number, currentName: string, nodeType: "cc" | "co" | "po") => {
            setEditingNodeId(apiId);
            setEditingNodeName(currentName);
            setEditingNodeType(nodeType);
            setNewNodeName(currentName);
            setModalError(null);
            setNodeEditModalOpen(true);
        },
        [],
    );

    // Submit node rename
    const submitNodeRename = async () => {
        if (!editingNodeId) return;
        setModalError(null);

        const trimmed = newNodeName.trim();
        if (!trimmed) {
            setModalError("Description cannot be empty");
            return;
        }
        if (trimmed.length > NAME_MAX) {
            setModalError(`Description must be at most ${NAME_MAX} characters`);
            return;
        }

        setSaving(true);
        try {
            await apiUpdateNode(editingNodeId, trimmed);
            setNodeEditModalOpen(false);
            // Reload graph to update layout
            window.dispatchEvent(new Event("scoresUpdated"));
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Unknown error";
            setModalError(`Failed to rename: ${msg}`);
        } finally {
            setSaving(false);
        }
    };

    // Helper to get edge info for color indicator
    const getEdgeInfo = () => {
        if (!editingEdge) return null;

        const sourceNode = nodes.find((n) => n.id === editingEdge.source);
        const targetNode = nodes.find((n) => n.id === editingEdge.target);
        const color =
            (editingEdge.data as { color?: string })?.color ||
            (editingEdge.style?.stroke as string) ||
            "#000";

        return {
            source: String(sourceNode?.data.label || "Unknown"),
            target: String(targetNode?.data.label || "Unknown"),
            color,
        };
    };

    const { user } = useAuth();
    const canDeletePO = user?.role === "head" || user?.role === "admin";

    // Handle keyboard-triggered node deletion — syncs immediately with backend
    const handleNodesDelete = useCallback(
        async (deletedNodes: Node[]) => {
            await Promise.all(
                (deletedNodes as AppNode[]).map(async (node) => {
                    const apiId = node.data.apiId;
                    if (!apiId) return;
                    if (node.data.nodeType === "po" && !canDeletePO) return;
                    try {
                        await apiDeleteNode(apiId);
                        setEdges((eds) =>
                            eds.filter(
                                (e) =>
                                    !e.source.includes(`-${apiId}`) &&
                                    !e.target.includes(`-${apiId}`),
                            ),
                        );
                    } catch (err) {
                        console.error("Failed to delete node:", apiId, err);
                    }
                }),
            );
            window.dispatchEvent(new Event("scoresUpdated"));
        },
        [setEdges, canDeletePO],
    );

    // Handle node delete - open modal
    const handleDeleteNode = useCallback((apiId: number, currentName: string) => {
        setEditingNodeId(apiId);
        setEditingNodeName(currentName);
        setModalError(null);
        setNodeDeleteModalOpen(true);
    }, []);

    // Submit node delete
    const submitNodeDelete = async () => {
        if (!editingNodeId) return;
        setModalError(null);

        setSaving(true);
        try {
            await apiDeleteNode(editingNodeId);
            setNodes((nds) => nds.filter((n) => n.data.apiId !== editingNodeId));
            setEdges((eds) =>
                eds.filter(
                    (e) =>
                        !e.source.includes(`-${editingNodeId}`) &&
                        !e.target.includes(`-${editingNodeId}`),
                ),
            );
            // Reload graph data (and recalculated values) after node deletion.
            window.dispatchEvent(new Event("scoresUpdated"));
            setNodeDeleteModalOpen(false);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Unknown error";
            setModalError(`Failed to delete: ${msg}`);
        } finally {
            setSaving(false);
        }
    };

    const nodeTypes = useMemo(
        () =>
            createNodeTypes(handleEditNode, handleDeleteNode, canDeletePO, canDeletePO),
        [handleEditNode, handleDeleteNode, canDeletePO],
    );

    // Apply highlighting styles to nodes
    const styledNodes = useMemo(() => {
        // Disable styling completely in open panel situations to not highlight connections or fade
        if (isOpen) {
            return nodes.map((n) => {
                if (n.type !== "graphnode") return n;
                return {
                    ...n,
                    style: {
                        ...n.style,
                        cursor: "pointer",
                        borderStyle: "solid",
                        borderWidth:
                            filterColumn ===
                                `${(n.data as { label: string }).label} (${n.data.nodeType === "cc" ? "AS" : n.data.nodeType === "co" ? "LO" : "PO"})` ||
                            filterColumn ===
                                `${(n.data as { label: string }).label} (${(n.data as { course_code?: string }).course_code}, ${n.data.nodeType === "cc" ? "AS" : n.data.nodeType === "co" ? "LO" : "PO"})`
                                ? "3px"
                                : n.style?.borderWidth,
                        borderColor:
                            filterColumn ===
                                `${(n.data as { label: string }).label} (${n.data.nodeType === "cc" ? "AS" : n.data.nodeType === "co" ? "LO" : "PO"})` ||
                            filterColumn ===
                                `${(n.data as { label: string }).label} (${(n.data as { course_code?: string }).course_code}, ${n.data.nodeType === "cc" ? "AS" : n.data.nodeType === "co" ? "LO" : "PO"})`
                                ? "#1976d2"
                                : n.style?.borderColor,
                    },
                };
            });
        }

        // Force picking color if picking
        if (isPickingFilterColumn) {
            return nodes.map((n) => {
                if (n.type !== "graphnode") return n;
                return {
                    ...n,
                    style: {
                        ...n.style,
                        cursor: "pointer",
                        borderStyle: "solid",
                        borderWidth: "3px",
                        borderColor: "#1976d2",
                        boxShadow: "0 0 10px rgba(25, 118, 210, 0.5)",
                    },
                };
            });
        }

        if (highlightedNodes.size === 0) return nodes;

        return nodes.map((node) => ({
            ...node,
            style: {
                ...node.style,
                opacity: highlightedNodes.has(node.id) ? 1 : 0.2,
                transition: "opacity 0.2s ease-in-out",
            },
        }));
    }, [nodes, highlightedNodes, isPickingFilterColumn, isOpen, filterColumn]);

    // Apply highlighting styles to edges
    const styledEdges = useMemo(() => {
        if (isOpen) return edges;

        if (isPickingFilterColumn) {
            return edges.map((e) => ({
                ...e,
                style: { ...e.style, opacity: 0.1 },
            }));
        }

        if (highlightedEdges.size === 0) return edges;

        return edges.map((edge) => ({
            ...edge,
            style: {
                ...edge.style,
                opacity: highlightedEdges.has(edge.id) ? 1 : 0.1,
                transition: "opacity 0.2s ease-in-out",
            },
            labelStyle: {
                ...edge.labelStyle,
                opacity: highlightedEdges.has(edge.id) ? 1 : 0.1,
            },
        }));
    }, [edges, highlightedEdges, isPickingFilterColumn, isOpen]);

    // Determine context label for top-left
    const contextText = useMemo(() => {
        if (isGlobal) return "Program View";
        const code =
            courseCode ||
            (
                nodes.find((n) => (n.data as { course_code?: string }).course_code)
                    ?.data as { course_code?: string }
            )?.course_code ||
            "";

        return code.length > 50 ? `${code.slice(0, 50)}...` : code;
    }, [isGlobal, courseCode, nodes]);

    if (loading && showDelayedLoading) {
        return (
            <div className="flex items-center justify-center h-full">
                <p>Loading graph...</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="flex items-center justify-center h-full">
                <p className="text-red-500">{error}</p>
            </div>
        );
    }

    return (
        <>
            {contextText && (
                <div className="bg-white bg-opacity-80 backdrop-blur-sm px-3 py-1 rounded-md border border-gray-300 absolute top-4 left-4 z-10 pointer-events-none">
                    <Text size="xs" c="dimmed" fw={700} style={{ opacity: 0.9 }}>
                        VIEWING: {contextText.toUpperCase()}
                    </Text>
                </div>
            )}

            <ReactFlow
                nodes={styledNodes}
                edges={styledEdges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onEdgeClick={onEdgeClick}
                onNodeClick={onNodeClick}
                onPaneClick={onPaneClick}
                onNodesDelete={handleNodesDelete}
                nodeTypes={nodeTypes}
                proOptions={{ hideAttribution: true }}
                fitView
                fitViewOptions={{ padding: 0.2 }}
            >
                <Background />
                <Controls />
            </ReactFlow>

            {/* Weight Modal */}
            <Modal
                opened={weightModalOpen}
                onClose={closeWeightModal}
                title={
                    modalMode === "create"
                        ? "Set Relationship Weight"
                        : "Edit Relationship Weight"
                }
                centered
            >
                <div className="space-y-4">
                    {/* Color indicator for edit mode */}
                    {modalMode === "edit" &&
                        editingEdge &&
                        (() => {
                            const info = getEdgeInfo();
                            if (!info) return null;
                            return (
                                <div
                                    className="p-3 border rounded-md flex items-center gap-3"
                                    style={{
                                        borderLeft: `4px solid ${info.color}`,
                                    }}
                                >
                                    <div
                                        className="w-4 h-4 rounded-full shrink-0"
                                        style={{ backgroundColor: info.color }}
                                    />
                                    <div className="text-sm">
                                        <span className="font-medium">
                                            {info.source}
                                        </span>
                                        <span className="text-gray-400 mx-2">→</span>
                                        <span className="font-medium">
                                            {info.target}
                                        </span>
                                    </div>
                                </div>
                            );
                        })()}

                    <Text size="sm" c="dimmed">
                        Choose a weight from 1 (weak) to 5 (strong).
                    </Text>
                    {modalError && (
                        <Text c="red" size="sm">
                            {modalError}
                        </Text>
                    )}
                    <NumberInput
                        label="Weight"
                        min={1}
                        max={5}
                        clampBehavior="strict"
                        value={weightValue}
                        onChange={(val) => {
                            if (val === "" || typeof val === "number") {
                                setWeightValue(val);
                            }
                        }}
                        data-autofocus
                    />
                    <Group justify="flex-end" mt="md">
                        <Button
                            variant="default"
                            onClick={closeWeightModal}
                            disabled={saving}
                        >
                            Cancel
                        </Button>
                        {modalMode === "edit" && (
                            <Button
                                color="red"
                                variant="light"
                                onClick={deleteCurrentEdge}
                                disabled={saving}
                            >
                                Delete
                            </Button>
                        )}
                        <Button onClick={submitWeight}>
                            {modalMode === "create" ? "Create" : "Save"}
                        </Button>
                    </Group>
                </div>
            </Modal>

            {/* Node Edit Modal */}
            <Modal
                opened={nodeEditModalOpen}
                onClose={() => setNodeEditModalOpen(false)}
                title="Edit Node"
                centered
            >
                <div className="space-y-4">
                    <Text size="sm" c="dimmed">
                        Editing: {editingNodeName}
                    </Text>
                    {modalError && (
                        <Text c="red" size="sm" mb="md">
                            {modalError}
                        </Text>
                    )}
                    <Textarea
                        label={`Description (max ${NAME_MAX} chars)`}
                        value={newNodeName}
                        onChange={(e) => setNewNodeName(e.currentTarget.value)}
                        maxLength={NAME_MAX}
                        placeholder="New description"
                        autoFocus
                        autosize
                        minRows={2}
                        maxRows={4}
                        rightSection={
                            <Text size="xs" c="dimmed">
                                {newNodeName.length}/{NAME_MAX}
                            </Text>
                        }
                    />
                    <Group justify="flex-end" mt="md">
                        <Button
                            variant="default"
                            onClick={() => setNodeEditModalOpen(false)}
                            disabled={saving}
                        >
                            Cancel
                        </Button>
                        <Button onClick={submitNodeRename} loading={saving}>
                            Save
                        </Button>
                    </Group>
                </div>
            </Modal>

            {/* Node Delete Modal */}
            <Modal
                opened={nodeDeleteModalOpen}
                onClose={() => setNodeDeleteModalOpen(false)}
                title="Delete Node"
                centered
            >
                <div className="space-y-4">
                    {modalError && (
                        <Text c="red" size="sm">
                            {modalError}
                        </Text>
                    )}
                    <Text>
                        Are you sure you want to delete &quot;{editingNodeName}
                        &quot;? This will remove all related connections.
                    </Text>
                    <Group justify="flex-end" mt="md">
                        <Button
                            variant="default"
                            onClick={() => setNodeDeleteModalOpen(false)}
                            disabled={saving}
                        >
                            Cancel
                        </Button>
                        <Button color="red" onClick={submitNodeDelete}>
                            Delete
                        </Button>
                    </Group>
                </div>
            </Modal>
        </>
    );
}
