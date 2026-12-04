"use client";

import {
    Button,
    Divider,
    Group,
    Modal,
    NumberInput,
    Select,
    Text,
} from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import { useEffect, useRef } from "react";

interface FilterDataModalProps {
    opened: boolean;
    onClose: () => void;
    reportData: Record<string, unknown>[];
    selectedStudentId: string | null;
    setSelectedStudentId: (id: string | null) => void;
    onApplyFilteredAverages: (averages: Record<string, number>) => void;
    filterColumn: string | null;
    setFilterColumn: (col: string | null) => void;
    filterOperator: "gt" | "lt";
    setFilterOperator: (op: "gt" | "lt") => void;
    filterValue: number | "";
    setFilterValue: (val: number | "") => void;
}

export default function FilterDataModal({
    opened,
    onClose,
    reportData,
    selectedStudentId,
    setSelectedStudentId,
    onApplyFilteredAverages,
    filterColumn,
    setFilterColumn,
    filterOperator,
    setFilterOperator,
    filterValue,
    setFilterValue,
}: FilterDataModalProps) {
    const isFirstRender = useRef(true);

    const studentIds = [
        { value: "__all__", label: "All Students (Average)" },
        ...reportData
            .map((row) => String(row.student_id))
            .filter((id, index, self) => id && self.indexOf(id) === index)
            .map((id) => ({ value: id, label: id })),
    ];

    const filteredReportData = (() => {
        let pool = reportData;

        // If a specific student is selected in Scope, the pool is initially just that student
        if (selectedStudentId && selectedStudentId !== "__all__") {
            pool = reportData.filter((r) => String(r.student_id) === selectedStudentId);
        }

        if (!filterColumn || filterValue === "" || pool.length === 0) {
            return pool;
        }

        const limit = Number(filterValue);
        return pool.filter((row) => {
            const val = row[filterColumn];
            if (typeof val !== "number") return false;
            return filterOperator === "gt" ? val > limit : val < limit;
        });
    })();

    const filterColumns = (() => {
        const cols = new Set<string>();
        reportData.forEach((row) => {
            Object.keys(row || {}).forEach((key) => {
                if (key !== "student_id" && typeof row[key] === "number") {
                    cols.add(key);
                }
            });
        });
        return Array.from(cols)
            .sort((a, b) => a.localeCompare(b))
            .map((col) => ({ value: col, label: col }));
    })();

    // Apply filtered averages immediately when filter state changes
    useEffect(() => {
        if (reportData.length === 0) return;

        // We only want to auto-apply if there's actually a filter or student selected
        // Otherwise on reload we might overwrite correctly stored database scores with fresh "all" averages
        const hasActiveFilter =
            (selectedStudentId && selectedStudentId !== "__all__") ||
            (filterColumn && filterValue !== "");

        if (isFirstRender.current) {
            isFirstRender.current = false;
            // On mount, only apply if there's an active persistent filter
            if (!hasActiveFilter) return;
        }

        const dataToAverage = filteredReportData;

        // Calculate averages for inputs (CC) based on currently filtered data
        const sums: Record<string, number> = {};
        const counts: Record<string, number> = {};

        dataToAverage.forEach((row) => {
            Object.keys(row).forEach((key) => {
                // We only care about Course Content inputs for the graph scores
                // Backend now sends keys formatted as "Name (CC)"
                if (!key.endsWith(" (CC)")) return;

                const val = row[key];
                const cleanKey = key.replace(" (CC)", ""); // Remove "(CC)" suffix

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

        onApplyFilteredAverages(averages);
    }, [
        filteredReportData,
        onApplyFilteredAverages,
        reportData,
        selectedStudentId,
        filterColumn,
        filterValue,
    ]);

    const handleExportFilteredCSV = () => {
        const dataToExport = filteredReportData;

        if (dataToExport.length === 0) return;

        // Collect all keys
        const keys = Object.keys(dataToExport[0]);
        const csvRows = [keys.join(",")];

        dataToExport.forEach((row) => {
            const values = keys.map((k) => {
                const val = row[k];
                return val === undefined || val === null ? "" : val;
            });
            csvRows.push(values.join(","));
        });

        const blob = new Blob([csvRows.join("\n")], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download =
            selectedStudentId && selectedStudentId !== "__all__"
                ? `student_${selectedStudentId}_outcomes_report.csv`
                : "student_outcomes_report.csv";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    };

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            title="Filter Data & Export"
            size="lg"
            centered
        >
            {reportData.length === 0 ? (
                <Text c="dimmed">
                    Please upload data first using &quot;Manage &gt; Upload Data&quot;.
                </Text>
            ) : (
                <div className="flex flex-col gap-4">
                    <section>
                        <Text fw={500} mb="xs">
                            1. Scope
                        </Text>
                        <Select
                            label="Analyze specific student or class average?"
                            placeholder="Select ID"
                            data={studentIds}
                            value={selectedStudentId || "__all__"}
                            onChange={(value) => setSelectedStudentId(value)}
                            searchable
                        />
                    </section>

                    <Divider />

                    <section>
                        <Text fw={500} mb="xs">
                            2. Filter Rules
                        </Text>
                        <Group className="items-end">
                            <Select
                                label="Column"
                                placeholder="Select column"
                                className="flex-1"
                                data={filterColumns}
                                value={filterColumn}
                                onChange={setFilterColumn}
                                searchable
                            />
                            <Select
                                label="Operator"
                                data={[
                                    { value: "gt", label: "Greater Than (>)" },
                                    { value: "lt", label: "Less Than (<)" },
                                ]}
                                value={filterOperator}
                                onChange={(v) => setFilterOperator(v as "gt" | "lt")}
                                w={150}
                            />
                            <NumberInput
                                label="Value"
                                placeholder="Threshold"
                                value={filterValue}
                                onChange={(val) =>
                                    setFilterValue(val === "" ? "" : Number(val))
                                }
                                w={150}
                            />
                        </Group>
                    </section>

                    <Divider />

                    <Group justify="space-between">
                        <div>
                            <Text size="sm" c="dimmed" mb={5}>
                                Showing {filteredReportData.length} of{" "}
                                {reportData.length} students
                            </Text>
                            <Text size="xs" c="cyan">
                                Graph updates automatically as you change filters
                            </Text>
                        </div>
                        <Group>
                            <Button
                                variant="subtle"
                                color="gray"
                                onClick={() => {
                                    setFilterColumn(null);
                                    setFilterOperator("gt");
                                    setFilterValue("");
                                }}
                                disabled={!filterColumn && filterValue === ""}
                            >
                                Clear Filter
                            </Button>
                            <Button
                                leftSection={<IconDownload size={16} />}
                                variant="default"
                                onClick={handleExportFilteredCSV}
                                disabled={filteredReportData.length === 0}
                            >
                                Export CSV
                            </Button>
                        </Group>
                    </Group>
                </div>
            )}
        </Modal>
    );
}
