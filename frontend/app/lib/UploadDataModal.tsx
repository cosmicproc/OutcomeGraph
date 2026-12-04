import {
    Button,
    Checkbox,
    Divider,
    FileInput,
    Group,
    Modal,
    Stack,
    Text,
} from "@mantine/core";
import { IconUpload } from "@tabler/icons-react";
import { useEffect, useState } from "react";

import {
    deleteNode as apiDeleteNode,
    generateStudentReport,
    getNodes,
    NodeData,
} from "./apiClient";
import { ColumnMapping } from "./ColumnMapping";

export interface CSVData {
    headers: string[];
    rows: Record<string, string>[];
}

interface UploadDataModalProps {
    opened: boolean;
    onClose: () => void;
    onApplyMappedValues: (values: Record<string, number>, studentId?: string) => void;
    onSaveReportData: (
        file: File,
        data: CSVData,
        reportData: Record<string, unknown>[],
    ) => void;
    csvFile: File | null;
    setCsvFile: (file: File | null) => void;
    csvData: CSVData | null;
    setCsvData: (data: CSVData | null) => void;
}

const normalizeHeader = (header: string): string =>
    header
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");

const calculateInitialMapping = (
    headers: string[],
    expectedComponents: string[],
): Record<string, string> => {
    const initialMapping: Record<string, string> = {};
    expectedComponents.forEach((comp) => {
        // Special case for student_id synonyms
        if (comp === "student_id") {
            const match = headers.find((h) => {
                const norm = normalizeHeader(h);
                return (
                    norm === "student_id" ||
                    norm === "studentid" ||
                    norm === "id" ||
                    norm === "matric" ||
                    norm === "matric_number"
                );
            });
            if (match) {
                initialMapping[comp] = match;
                return;
            }
        }

        const match = headers.find((h) => h.toLowerCase() === comp.toLowerCase());
        const partialMatch =
            match || headers.find((h) => h.toLowerCase().includes(comp.toLowerCase()));

        if (partialMatch) initialMapping[comp] = partialMatch;
    });
    return initialMapping;
};

export default function UploadDataModal({
    opened,
    onClose,
    onApplyMappedValues,
    onSaveReportData,
    csvFile,
    setCsvFile,
    csvData,
    setCsvData,
}: UploadDataModalProps) {
    const [error, setError] = useState<string | null>(null);
    const [uploading, setUploading] = useState(false);
    const [expectedComponents, setExpectedComponents] = useState<string[]>([]);
    const [originalNodes, setOriginalNodes] = useState<NodeData[]>([]);
    const [mapping, setMapping] = useState<Record<string, string>>({});
    const [deleteUnmatched, setDeleteUnmatched] = useState(false);
    const isHydratedSelection = Boolean(csvFile && !csvData && csvFile.size === 0);

    // Fetch assessment components to match against
    useEffect(() => {
        if (opened) {
            const courseIdMatch = window.location.search.match(/courseId=([^&]+)/);
            const courseId = courseIdMatch
                ? decodeURIComponent(courseIdMatch[1])
                : undefined;

            getNodes(courseId)
                .then((data) => {
                    const nodes = data.course_contents;
                    setOriginalNodes(nodes);
                    const comps = ["student_id", ...nodes.map((cc) => cc.name)];
                    setExpectedComponents(comps);
                    if (csvData) {
                        setMapping(calculateInitialMapping(csvData.headers, comps));
                    }
                })
                .catch((err) => {
                    console.error("Failed to fetch assessment components:", err);
                });
        }
    }, [opened, csvData]);

    // Parse CSV file for preview
    const handleFileUpload = async (file: File | null) => {
        setError(null);
        setCsvFile(file);
        setCsvData(null);

        if (!file) return;

        const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
        const form = new FormData();
        form.append("file", file);
        form.append("mode", "preview");

        try {
            const token =
                typeof localStorage !== "undefined"
                    ? localStorage.getItem("token")
                    : null;
            const res = await fetch(`${API_URL}/api/outcomes/upload_grades/`, {
                method: "POST",
                credentials: "include",
                headers: token ? { Authorization: `Token ${token}` } : {},
                body: form,
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || "Failed to preview file");
            }

            const data = await res.json();

            const studentIdHeader = (data.headers || []).find(
                (h: string) =>
                    normalizeHeader(h) === "student_id" ||
                    normalizeHeader(h) === "studentid",
            );

            const normalizedRows: Record<string, string>[] = (data.rows || []).map(
                (row: Record<string, string>) => {
                    if (row.student_id !== undefined) return row;
                    if (!studentIdHeader) return row;
                    return {
                        ...row,
                        student_id: row[studentIdHeader] ?? "",
                    };
                },
            );

            const headers: string[] = data.headers || [];

            setCsvData({ headers, rows: normalizedRows });
            setMapping(calculateInitialMapping(headers, expectedComponents));
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Failed to parse file");
            console.error(err);
        }
    };

    const handleApply = async () => {
        setError(null);

        if (!csvData || !csvFile) {
            setError("Please upload a new CSV or Excel file first");
            return;
        }

        if (!mapping.student_id) {
            setError("Please map the 'Student ID' column");
            return;
        }

        const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
        const courseIdMatch = window.location.search.match(/courseId=([^&]+)/);
        const courseId = courseIdMatch
            ? decodeURIComponent(courseIdMatch[1])
            : undefined;

        try {
            setUploading(true);
            let mappedValues: Record<string, number> = {};

            if (csvFile) {
                // Send file to backend to actually persist grades
                const form = new FormData();
                form.append("file", csvFile);
                form.append("mode", "average"); // Default to average on upload
                form.append("mapping", JSON.stringify(mapping));
                if (courseId) {
                    form.append("course_id", courseId);
                }

                const token =
                    typeof localStorage !== "undefined"
                        ? localStorage.getItem("token")
                        : null;
                const res = await fetch(`${API_URL}/api/outcomes/upload_grades/`, {
                    method: "POST",
                    credentials: "include",
                    headers: token ? { Authorization: `Token ${token}` } : {},
                    body: form,
                });

                if (!res.ok) {
                    const err = await res.json().catch(() => ({}));
                    throw new Error(err.error || "Failed to upload CSV to server");
                }

                const data = await res.json();
                mappedValues = data.mapped_values || {};
            }

            if (Object.keys(mappedValues).length === 0) {
                setError("No valid numeric data found after processing");
                setUploading(false);
                return;
            }

            // After uploading, fetch the generated report data since it's required for filtering later
            let finalReportData: Record<string, unknown>[] = [];
            if (csvFile) {
                const courseIdMatch = window.location.search.match(/courseId=([^&]+)/);
                const courseId = courseIdMatch
                    ? decodeURIComponent(courseIdMatch[1])
                    : undefined;
                const reportGenData = await generateStudentReport(csvFile, courseId);
                const rows = Array.isArray(reportGenData)
                    ? reportGenData
                    : Array.isArray((reportGenData as Record<string, unknown>)?.results)
                      ? (reportGenData as Record<string, unknown>).results
                      : Array.isArray(
                              (reportGenData as Record<string, unknown>)?.report,
                          )
                        ? (reportGenData as Record<string, unknown>).report
                        : [];
                finalReportData = rows as Record<string, unknown>[];
            }

            // Handle "Delete unmatched nodes" if enabled
            if (deleteUnmatched) {
                const unmatchedNodes = originalNodes.filter(
                    (node) => !mapping[node.name],
                );
                if (unmatchedNodes.length > 0) {
                    await Promise.all(
                        unmatchedNodes.map((node) => apiDeleteNode(node.id)),
                    );
                    // Refresh graph scores after deletion
                    window.dispatchEvent(new Event("scoresUpdated"));
                }
            }

            // Apply baseline average to graph
            onApplyMappedValues(mappedValues);

            // Pass fully loaded data up to layout
            if (csvFile && csvData) {
                onSaveReportData(csvFile, csvData, finalReportData);
            }

            setUploading(false);
            onClose();
        } catch (err: unknown) {
            console.error(err);
            setError(err instanceof Error ? err.message : String(err) || String(err));
            setUploading(false);
        }
    };

    return (
        <Modal opened={opened} onClose={onClose} title="Upload Data" size="lg" centered>
            <Stack gap="md">
                <div>
                    <Text fw={500} mb="xs">
                        Upload CSV or Excel File
                    </Text>
                    <Text size="xs" c="dimmed" mb="xs">
                        CSV is recommended. Excel files may not always parse correctly.
                    </Text>
                    <FileInput
                        placeholder="Select CSV or Excel file"
                        accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                        value={csvFile}
                        onChange={handleFileUpload}
                        leftSection={<IconUpload size={16} />}
                    />
                    {isHydratedSelection && (
                        <Text size="xs" c="blue" mt="xs">
                            Previously uploaded data is selected. Choose another file to
                            replace it.
                        </Text>
                    )}
                    {csvData && (
                        <Text size="xs" c="green" mt="xs">
                            ✓ Loaded {csvData.rows.length} rows with{" "}
                            {csvData.headers.length} columns
                        </Text>
                    )}
                </div>

                {csvData && expectedComponents.length > 0 && (
                    <>
                        <Divider />
                        <div className="py-2">
                            <ColumnMapping
                                csvHeaders={csvData.headers}
                                expectedComponents={expectedComponents}
                                mapping={mapping}
                                onMappingChange={setMapping}
                            />
                        </div>
                        <Divider />
                        <Checkbox
                            label="Delete unmatched nodes"
                            description="Remove assessment components from the graph that weren't matched to any data column."
                            checked={deleteUnmatched}
                            onChange={(e) =>
                                setDeleteUnmatched(e.currentTarget.checked)
                            }
                        />
                    </>
                )}

                {error && (
                    <Text c="red" size="sm">
                        {error}
                    </Text>
                )}

                <Group justify="flex-end" mt="md">
                    <Group>
                        <Button
                            variant="default"
                            onClick={onClose}
                            disabled={uploading}
                        >
                            Cancel
                        </Button>
                        <Button
                            color="teal"
                            c="white"
                            onClick={handleApply}
                            disabled={!csvData || uploading}
                            loading={uploading}
                        >
                            Upload & Apply
                        </Button>
                    </Group>
                </Group>
            </Stack>
        </Modal>
    );
}
