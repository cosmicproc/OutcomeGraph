"use client";

import "mantine-datatable/styles.css";

import {
    Box,
    Button,
    Card,
    Checkbox,
    CloseButton,
    Group as MantineGroup,
    NumberInput,
    SegmentedControl,
    Select,
    Stack,
    Text,
    TextInput,
    Title,
} from "@mantine/core";
import { IconFilter, IconSearch } from "@tabler/icons-react";
import { DataTable, type DataTableSortStatus } from "mantine-datatable";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
    applyScores,
    downloadCourseReportCard,
    downloadProgramReportCard,
    downloadStudentReportCard,
} from "./apiClient";
import { useAnalysisPanel, type ViewMode } from "./layoutUI";

const COURSE_COLORS = [
    "#e7f5ff", // blue.0
    "#ebfbee", // green.0
    "#fff3bf", // orange.0
    "#f3f0ff", // grape.0
    "#fff0f6", // pink.0
    "#e3fafc", // cyan.0
    "#f8f9fa", // gray.0
    "#fff4e6", // red.0
    "#f4fce3", // teal.0
    "#fff9db", // yellow.0
];

export default function AnalysisSidePanel() {
    const {
        isOpen,
        setIsOpen,
        reportData,
        filterColumn,
        setFilterColumn,
        viewMode,
        setViewMode,
    } = useAnalysisPanel();
    // Ensure reportData is always an array to avoid runtime errors
    const safeReportData = useMemo(
        () => (Array.isArray(reportData) ? reportData : []),
        [reportData],
    );

    const searchParams = useSearchParams();
    const courseId = searchParams.get("courseId");

    const [query, setQuery] = useState("");
    const [sortStatus, setSortStatus] = useState<DataTableSortStatus>({
        columnAccessor: "student_id",
        direction: "asc",
    });

    useEffect(() => {
        if (filterColumn) {
            const suffix = viewMode.toUpperCase();
            const regexSuffix = new RegExp(`\\(${suffix}\\)$|\\, ${suffix}\\)$`);
            if (!regexSuffix.test(filterColumn)) {
                setFilterColumn(null);
            }
        }
    }, [viewMode, filterColumn, setFilterColumn]);

    // Local condition states (operator and value stay local, but column is global/shared)
    const [filterOperator, setFilterOperator] = useState<"gt" | "lt" | "eq">("lt");
    const [filterValue, setFilterValue] = useState<number | "">("");
    const [isPercentileMode, setIsPercentileMode] = useState(false);

    // Selection state for individual analysis
    const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
    const [exportingPdf, setExportingPdf] = useState(false);
    const [exportingReportCard, setExportingReportCard] = useState(false);

    const handleDownloadReportCard = async () => {
        setExportingReportCard(true);
        try {
            if (courseId) {
                await downloadCourseReportCard(courseId);
            } else {
                await downloadProgramReportCard();
            }
        } catch (err) {
            console.error("Failed to download report card:", err);
        } finally {
            setExportingReportCard(false);
        }
    };

    const handleExportPdf = async () => {
        if (!selectedStudentId) return;
        setExportingPdf(true);
        try {
            await downloadStudentReportCard(selectedStudentId, courseId ?? undefined);
        } catch (err) {
            console.error("Failed to export report card:", err);
        } finally {
            setExportingPdf(false);
        }
    };

    // Filter students based on rules
    const filteredStudents = useMemo(() => {
        // Use safeReportData which is guaranteed to be an array
        let result = [...safeReportData];

        // Global text search
        if (query) {
            result = result.filter((row) =>
                Object.values(row).some((val) =>
                    String(val).toLowerCase().includes(query.toLowerCase()),
                ),
            );
        }

        // Numeric rule filtering
        if (filterColumn && typeof filterValue === "number") {
            const limit = Number(filterValue);

            if (isPercentileMode) {
                const allValues = safeReportData
                    .map((r) => r[filterColumn])
                    .filter((v): v is number => typeof v === "number")
                    .sort((a, b) => a - b);

                if (allValues.length > 0) {
                    result = result.filter((row) => {
                        const val = row[filterColumn];
                        if (typeof val !== "number") return false;

                        // Percentile rank: (number of values < val) / total * 100
                        const countBelow = allValues.filter((v) => v < val).length;
                        const percentile = (countBelow / allValues.length) * 100;

                        if (filterOperator === "gt") return percentile > limit;
                        if (filterOperator === "lt") return percentile < limit;
                        // For eq in percentile mode, we allow a small range
                        return Math.abs(percentile - limit) < 5;
                    });
                }
            } else {
                result = result.filter((row) => {
                    const val = row[filterColumn];
                    if (typeof val !== "number") return false;
                    if (filterOperator === "gt") return val > limit;
                    if (filterOperator === "lt") return val < limit;
                    return val === limit;
                });
            }
        }

        // Sorting
        const { columnAccessor, direction } = sortStatus;
        result = [...result].sort((a, b) => {
            const aVal = a[columnAccessor];
            const bVal = b[columnAccessor];
            if (typeof aVal === "number" && typeof bVal === "number") {
                return direction === "asc" ? aVal - bVal : bVal - aVal;
            }
            return direction === "asc"
                ? String(aVal).localeCompare(String(bVal))
                : String(bVal).localeCompare(String(aVal));
        });

        return result;
    }, [
        safeReportData,
        query,
        filterColumn,
        filterValue,
        filterOperator,
        sortStatus,
        isPercentileMode,
    ]);

    // Available numeric columns for filtering
    const numericColumns = useMemo(() => {
        const cols = new Set<string>();
        const suffix = viewMode.toUpperCase();
        const regexSuffix = new RegExp(`\\(${suffix}\\)$|\\, ${suffix}\\)$`);

        safeReportData.forEach((row) => {
            Object.keys(row || {}).forEach((key) => {
                if (
                    key !== "student_id" &&
                    key !== "first_name" &&
                    key !== "last_name" &&
                    key !== "email"
                ) {
                    if (regexSuffix.test(key)) {
                        cols.add(key);
                    }
                }
            });
        });
        if (filterColumn && regexSuffix.test(filterColumn)) {
            cols.add(filterColumn);
        }
        return Array.from(cols)
            .sort()
            .map((c) => ({ value: c, label: c }));
    }, [safeReportData, filterColumn, viewMode]);

    const { dynamicTableGroups, dynamicTableColumns } = useMemo(() => {
        if (safeReportData.length === 0) {
            return { dynamicTableGroups: [], dynamicTableColumns: [] };
        }

        const suffix = viewMode.toUpperCase();
        const regexSuffix = new RegExp(`\\(${suffix}\\)$|\\, ${suffix}\\)$`);

        const allTargetKeys = new Set<string>();
        const courseSet = new Set<string>();

        safeReportData.forEach((row) => {
            Object.keys(row || {}).forEach((k) => {
                if (regexSuffix.test(k)) {
                    allTargetKeys.add(k);
                    const match = k.match(/\(([^,]+),\s*[^)]+\)$/);
                    if (match && match[1]) {
                        courseSet.add(match[1].trim());
                    }
                }
            });
        });

        const allCoursesArr = Array.from(courseSet).sort();

        const courseColorsMap: Record<string, string> = {};
        allCoursesArr.forEach((c, idx) => {
            courseColorsMap[c] = COURSE_COLORS[idx % COURSE_COLORS.length];
        });

        const infoColumns = [
            {
                accessor: "student_id",
                title: "ID",
                sortable: true,
                width: 110,
            },
            {
                accessor: "first_name",
                title: "Name",
                sortable: true,
                width: 120,
                render: (r: Record<string, unknown>) =>
                    `${String(r.first_name || "")} ${String(r.last_name || "")}`,
            },
        ];

        // Should we use grouping? (Only in program view and NOT for PO)
        const isProgramView = !courseId;
        const isPOView = viewMode === "po";
        const useGrouping = isProgramView && !isPOView;

        if (useGrouping) {
            // 1. Info Group (ID and Name)
            const infoGroup = {
                id: "info",
                title: "Student",
                columns: infoColumns,
            };

            // 2. Course Groups
            const courseGroups = allCoursesArr.map((courseCode) => {
                const bgColor = courseColorsMap[courseCode];

                const courseColumns = Array.from(allTargetKeys)
                    .filter((k) => {
                        const match = k.match(/\(([^,]+),\s*[^)]+\)$/);
                        return match && match[1].trim() === courseCode;
                    })
                    .sort()
                    .map((k) => {
                        const columnTitle = k.replace(/\s*\([^)]*\)\s*$/, "").trim();
                        return {
                            accessor: k,
                            title: columnTitle,
                            sortable: true,
                            textAlign: "left" as const,
                            width: 100,
                            ellipsis: true,
                            titleStyle: { backgroundColor: bgColor },
                            cellsStyle: () => ({ backgroundColor: bgColor }),
                            render: (r: Record<string, unknown>) => {
                                const val = r[k];
                                if (val === null || val === undefined) return "-";
                                return parseFloat(String(val)).toFixed(0);
                            },
                        };
                    });

                return {
                    id: courseCode,
                    title: courseCode,
                    textAlign: "center" as const,
                    style: { backgroundColor: bgColor, fontWeight: 700 },
                    columns: courseColumns,
                };
            });

            return {
                dynamicTableGroups: [infoGroup, ...courseGroups],
                dynamicTableColumns: undefined,
            };
        } else {
            // Flat headers for individual course or PO view
            const targetKeys = Array.from(allTargetKeys).sort((a, b) => {
                const matchA = a.match(/\(([^,]+),\s*[^)]+\)$/);
                const courseA = matchA && matchA[1] ? matchA[1].trim() : "";
                const matchB = b.match(/\(([^,]+),\s*[^)]+\)$/);
                const courseB = matchB && matchB[1] ? matchB[1].trim() : "";

                if (courseA !== courseB) {
                    return courseA.localeCompare(courseB);
                }
                return a.localeCompare(b);
            });

            const columns = [
                ...infoColumns,
                ...targetKeys.map((k) => {
                    const match = k.match(/\(([^,]+),\s*[^)]+\)$/);
                    const courseCode = match && match[1] ? match[1].trim() : null;
                    const bgColor =
                        isProgramView && courseCode
                            ? courseColorsMap[courseCode]
                            : undefined;

                    const columnTitle = k.replace(/\s*\([^)]*\)\s*$/, "").trim();

                    return {
                        accessor: k,
                        title: columnTitle,
                        sortable: true,
                        textAlign: "left" as const,
                        width: 100,
                        ellipsis: true,
                        titleStyle: bgColor ? { backgroundColor: bgColor } : undefined,
                        cellsStyle: bgColor
                            ? () => ({ backgroundColor: bgColor })
                            : undefined,
                        render: (r: Record<string, unknown>) => {
                            const val = r[k];
                            if (val === null || val === undefined) return "-";
                            return parseFloat(String(val)).toFixed(0);
                        },
                    };
                }),
            ];

            return {
                dynamicTableGroups: undefined,
                dynamicTableColumns: columns,
            };
        }
    }, [safeReportData, courseId, viewMode]);

    const selectedStudent = useMemo(() => {
        if (!selectedStudentId) return null;
        return safeReportData.find((s) => String(s.student_id) === selectedStudentId);
    }, [safeReportData, selectedStudentId]);

    // Function to apply selected scope (filtered average or specific student) to the graph
    const applyToGraph = async (mode: "filtered" | "selected") => {
        let dataToAverage = filteredStudents;
        let targetId: string | undefined = undefined;

        if (mode === "selected" && selectedStudent) {
            dataToAverage = [selectedStudent];
            targetId = String(selectedStudent.student_id);
        }

        if (dataToAverage.length === 0) return;

        const sums: Record<string, number> = {};
        const counts: Record<string, number> = {};

        dataToAverage.forEach((row) => {
            Object.keys(row).forEach((key) => {
                if (!key.endsWith(", AS)") && !key.endsWith("(AS)")) return;
                const val = row[key];
                const cleanKey = key.split(" (")[0];
                if (typeof val === "number") {
                    sums[cleanKey] = (sums[cleanKey] || 0) + val;
                    counts[cleanKey] = (counts[cleanKey] || 0) + 1;
                }
            });
        });

        const averages: Record<string, number> = {};
        Object.keys(sums).forEach((key) => {
            averages[key] = sums[key] / counts[key];
        });

        if (Object.keys(averages).length === 0) return;

        try {
            await applyScores(averages, courseId ?? undefined);
            window.dispatchEvent(new Event("scoresUpdated"));

            if (targetId) {
                const { calculateStudentResults } = await import("./apiClient");
                const studentResults = await calculateStudentResults(
                    targetId,
                    courseId ?? undefined,
                );
                window.dispatchEvent(
                    new CustomEvent("studentResultsUpdated", {
                        detail: studentResults,
                    }),
                );
            }
        } catch (err) {
            console.error("Failed to apply scores:", err);
        }
    };

    if (!isOpen) return null;

    return (
        <Stack
            h="100%"
            gap={0}
            bg="white"
            className="pt-2 shadow-lg z-20"
            style={{ borderLeft: "1px solid #e9ecef" }}
        >
            <Card p="md" pb="xs">
                <MantineGroup justify="space-between" mb="xs">
                    <Title order={2}>Analysis & Filtering</Title>
                    <CloseButton onClick={() => setIsOpen(false)} />
                </MantineGroup>
                <Text size="small" c="dimmed">
                    Define rules to filter students or select individually to update the
                    graph.
                </Text>
            </Card>

            <Stack p="md" gap="lg" style={{ flex: 1, minHeight: 0 }}>
                <Button
                    variant="light"
                    color="teal"
                    size="xs"
                    fullWidth
                    loading={exportingReportCard}
                    onClick={handleDownloadReportCard}
                >
                    {courseId
                        ? "Download Course Report Card"
                        : "Download Program Report Card"}
                </Button>

                {/* Section 1: Filtering Rules */}
                <Card withBorder radius="md">
                    <Stack gap="xs">
                        <MantineGroup justify="space-between">
                            <MantineGroup gap="xs">
                                <IconFilter size={16} />
                                <Text fw={600} size="sm">
                                    Filter Rules
                                </Text>
                            </MantineGroup>
                        </MantineGroup>

                        <MantineGroup gap="xs" align="flex-end">
                            <Select
                                label="Column"
                                placeholder="Click a node in the graph"
                                data={numericColumns}
                                value={filterColumn}
                                onChange={setFilterColumn}
                                size="xs"
                                searchable
                                className="flex-1"
                            />
                        </MantineGroup>

                        <MantineGroup grow gap="xs">
                            <Select
                                label="Condition"
                                data={[
                                    { value: "lt", label: "Less than (<)" },
                                    {
                                        value: "gt",
                                        label: "Greater than (>)",
                                    },
                                    { value: "eq", label: "Equal to (=)" },
                                ]}
                                value={filterOperator}
                                onChange={(v) =>
                                    setFilterOperator(v as "gt" | "lt" | "eq")
                                }
                                size="xs"
                            />
                            <NumberInput
                                label={
                                    isPercentileMode ? "Percentile (0-100)" : "Value"
                                }
                                placeholder={isPercentileMode ? "80" : "0-100"}
                                value={filterValue}
                                onChange={(v) =>
                                    setFilterValue(v === "" ? "" : Number(v))
                                }
                                size="xs"
                            />
                        </MantineGroup>
                        <Checkbox
                            label="Percentile Mode"
                            checked={isPercentileMode}
                            onChange={(event) =>
                                setIsPercentileMode(event.currentTarget.checked)
                            }
                            size="xs"
                        />
                        <MantineGroup grow gap="xs">
                            <Button
                                variant="light"
                                color="blue"
                                size="xs"
                                onClick={() => applyToGraph("filtered")}
                                disabled={filteredStudents.length === 0}
                            >
                                Apply Filtered Avg ({filteredStudents.length})
                            </Button>
                            <Button
                                variant="subtle"
                                color="gray"
                                size="xs"
                                disabled={!filterColumn && filterValue === ""}
                                onClick={() => {
                                    setFilterColumn(null);
                                    setFilterValue("");
                                    setIsPercentileMode(false);
                                }}
                            >
                                Clear Rules
                            </Button>
                        </MantineGroup>
                    </Stack>
                </Card>

                {/* Section 2: Student Grid */}
                <Stack gap="xs" style={{ flex: 1, minHeight: 0 }}>
                    <MantineGroup justify="space-between">
                        <Title order={5}>Students Table</Title>
                        <TextInput
                            placeholder="Search..."
                            size="xs"
                            value={query}
                            onChange={(e) => setQuery(e.currentTarget.value)}
                            leftSection={<IconSearch size={14} />}
                            w={200}
                        />
                    </MantineGroup>

                    <SegmentedControl
                        value={viewMode}
                        onChange={(v) => setViewMode(v as ViewMode)}
                        data={[
                            {
                                label: "Assessment Components",
                                value: "as",
                            },
                            {
                                label: "Learning Outcomes",
                                value: "lo",
                            },
                            {
                                label: "Program Outcomes",
                                value: "po",
                            },
                        ]}
                        size="xs"
                    />

                    <Box style={{ flex: 1, minHeight: 0 }}>
                        <DataTable
                            storeColumnsKey={`analysis-table-${viewMode}${courseId ? `-${courseId}` : ""}`}
                            withTableBorder
                            withColumnBorders
                            highlightOnHover
                            borderRadius="md"
                            verticalSpacing="xs"
                            idAccessor="student_id"
                            {...(dynamicTableGroups && dynamicTableGroups.length > 0
                                ? { groups: dynamicTableGroups }
                                : { columns: dynamicTableColumns || [] })}
                            records={filteredStudents}
                            sortStatus={sortStatus}
                            onSortStatusChange={setSortStatus}
                            onRowClick={({ record }) => {
                                const sid = String(record.student_id);
                                setSelectedStudentId(
                                    sid === selectedStudentId ? null : sid,
                                );
                            }}
                            rowStyle={({ student_id }) =>
                                String(student_id) === selectedStudentId
                                    ? {
                                          backgroundColor: "#d0ebff",
                                          outline: "2px solid #228be6",
                                          outlineOffset: "-2px",
                                          zIndex: 1,
                                          position: "relative",
                                      }
                                    : undefined
                            }
                            noRecordsText="No students match criteria"
                            height="100%"
                        />
                    </Box>
                </Stack>

                {/* Section 3: Individual Details */}
                {selectedStudent && (
                    <Card withBorder radius="md" bg="blue.0" className="mt-auto">
                        <Stack gap="xs">
                            <MantineGroup justify="space-between">
                                <Box>
                                    <Text fw={700} size="sm">
                                        {selectedStudent.first_name ||
                                        selectedStudent.last_name
                                            ? `${selectedStudent.first_name || ""} ${selectedStudent.last_name || ""}`.trim()
                                            : `Student ID: ${selectedStudent.student_id}`}
                                    </Text>
                                    <Text size="xs" c="dimmed">
                                        {String(
                                            selectedStudent.email ||
                                                "No email available",
                                        )}
                                    </Text>
                                </Box>
                                <MantineGroup gap="xs">
                                    <Button
                                        size="xs"
                                        onClick={() => applyToGraph("selected")}
                                    >
                                        View in Graph
                                    </Button>
                                    <Button
                                        size="xs"
                                        variant="outline"
                                        color="red"
                                        loading={exportingPdf}
                                        onClick={handleExportPdf}
                                    >
                                        Export PDF
                                    </Button>
                                </MantineGroup>
                            </MantineGroup>
                        </Stack>
                    </Card>
                )}
            </Stack>
        </Stack>
    );
}
