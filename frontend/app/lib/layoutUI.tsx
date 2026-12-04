"use client";

import { Avatar, Button, Group, Menu, Modal, Text } from "@mantine/core";
import {
    IconBulb,
    IconChevronDown,
    IconHomeFilled,
    IconSchoolFilled,
} from "@tabler/icons-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, Suspense, useContext, useEffect, useState } from "react";

import {
    applyScores,
    type Course,
    type FilterSelectionMeta,
    getNodes,
    getStudentReport,
    resetScores,
    updateFilterSettings,
} from "./apiClient";
import { AuthProvider, useAuth } from "./AuthContext";
import GraphOptionsMenu from "./GraphOptionsMenu";
import NewCourseWalkthrough from "./NewCourseWalkthrough";
import ProtectedRoute from "./ProtectedRoute";
import UploadDataModal from "./UploadDataModal";
import UploadSyllabusButton from "./UploadSyllabusButton";

export type ViewMode = "as" | "lo" | "po";

// Context to share analysis panel state
interface AnalysisPanelContextType {
    isOpen: boolean;
    setIsOpen: (open: boolean) => void;
    reportData: Record<string, unknown>[];
    setReportData: (data: Record<string, unknown>[]) => void;
    filterColumn: string | null;
    setFilterColumn: (col: string | null) => void;
    isPickingFilterColumn: boolean;
    setIsPickingFilterColumn: (picking: boolean) => void;
    viewMode: ViewMode;
    setViewMode: (mode: ViewMode) => void;
}

export const AnalysisPanelContext = createContext<AnalysisPanelContextType | undefined>(
    undefined,
);

export const useAnalysisPanel = () => {
    const context = useContext(AnalysisPanelContext);
    if (!context)
        throw new Error("useAnalysisPanel must be used within AnalysisPanelProvider");
    return context;
};

interface UploadDataSelectionMeta {
    fileName: string;
    fileType: string;
    lastModified: number;
}

const UPLOAD_SELECTION_STORAGE_PREFIX = "outcomegraph_upload_data_selection_v1";
const WALKTHROUGH_STORAGE_PREFIX = "outcomegraph_walkthrough_done_v1";

const getUploadSelectionStorageKey = (courseId: string | null): string =>
    `${UPLOAD_SELECTION_STORAGE_PREFIX}:${courseId ?? "__all__"}`;

const readUploadSelectionMeta = (
    courseId: string | null,
): UploadDataSelectionMeta | null => {
    if (typeof localStorage === "undefined") return null;

    const raw = localStorage.getItem(getUploadSelectionStorageKey(courseId));
    if (!raw) return null;

    try {
        const parsed = JSON.parse(raw) as Partial<UploadDataSelectionMeta>;
        if (!parsed.fileName || typeof parsed.fileName !== "string") {
            return null;
        }
        return {
            fileName: parsed.fileName,
            fileType:
                typeof parsed.fileType === "string" && parsed.fileType
                    ? parsed.fileType
                    : "text/csv",
            lastModified:
                typeof parsed.lastModified === "number"
                    ? parsed.lastModified
                    : Date.now(),
        };
    } catch {
        return null;
    }
};

const saveUploadSelectionMeta = (courseId: string | null, file: File): void => {
    if (typeof localStorage === "undefined") return;

    const payload: UploadDataSelectionMeta = {
        fileName: file.name,
        fileType: file.type || "text/csv",
        lastModified: file.lastModified || Date.now(),
    };
    localStorage.setItem(
        getUploadSelectionStorageKey(courseId),
        JSON.stringify(payload),
    );
};

const clearUploadSelectionMeta = (courseId: string | null): void => {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(getUploadSelectionStorageKey(courseId));
};

const getWalkthroughStorageKey = (courseId: string | null): string =>
    `${WALKTHROUGH_STORAGE_PREFIX}:${courseId ?? "__all__"}`;

const readWalkthroughDone = (courseId: string | null): boolean => {
    if (typeof localStorage === "undefined" || !courseId) return false;
    return localStorage.getItem(getWalkthroughStorageKey(courseId)) === "1";
};

const markWalkthroughDone = (courseId: string | null): void => {
    if (typeof localStorage === "undefined" || !courseId) return;
    localStorage.setItem(getWalkthroughStorageKey(courseId), "1");
};

// Wrapper component to handle courseId extraction for syllabus import
function SyllabusImportWrapper({
    externalOpen,
    onExternalClose,
}: {
    externalOpen: boolean;
    onExternalClose: () => void;
}) {
    const searchParams = useSearchParams();
    const courseId = searchParams.get("courseId");

    const handleImportComplete = () => {
        // Notify graph area to reload data
        window.dispatchEvent(new Event("scoresUpdated"));
    };

    if (!courseId) {
        return null;
    }

    return (
        <UploadSyllabusButton
            courseId={courseId}
            onImportComplete={handleImportComplete}
            externalOpen={externalOpen}
            onExternalClose={onExternalClose}
        />
    );
}

export function HeaderContent() {
    const { user, logout } = useAuth();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const courseId = searchParams.get("courseId");
    const isGraphPage = pathname === "/graph";
    const [courses, setCourses] = useState<Course[]>([]);

    // Panel/Modal states
    const [syllabusModalOpen, setSyllabusModalOpen] = useState(false);
    const [uploadDataModalOpen, setUploadDataModalOpen] = useState(false);
    const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
    const [walkthroughOpen, setWalkthroughOpen] = useState(false);
    const [walkthroughDismissedByCourse, setWalkthroughDismissedByCourse] = useState<
        Record<string, boolean>
    >({});
    const [hasCourseStructure, setHasCourseStructure] = useState(false);
    const [hasConnections, setHasConnections] = useState(false);
    const [nodesCheckedCourseId, setNodesCheckedCourseId] = useState<string | null>(
        null,
    );
    const [syllabusOpenedFromWalkthrough, setSyllabusOpenedFromWalkthrough] =
        useState(false);
    const [waitingForConnections, setWaitingForConnections] = useState(false);
    const {
        setIsOpen: setAnalysisPanelOpen,
        reportData,
        setReportData,
    } = useAnalysisPanel();

    // Upload Data persistent states
    const [csvFile, setCsvFile] = useState<File | null>(null);
    const [csvData, setCsvData] = useState<{
        headers: string[];
        rows: Record<string, string>[];
    } | null>(null);

    // Consolidated filter state
    const [filterState, setFilterState] = useState<FilterSelectionMeta>({
        selectedStudentId: null,
        filterColumn: null,
        filterOperator: "gt",
        filterValue: "",
    });
    const [isFilterLoaded, setIsFilterLoaded] = useState(false);
    const [lastSyncedFilterState, setLastSyncedFilterState] = useState<string>("");

    useEffect(() => {
        if (!isGraphPage || !courseId) return;

        let isActive = true;
        const checkNodes = () => {
            getNodes(courseId)
                .then((data) => {
                    if (!isActive) return;
                    const hasStructure =
                        data.course_contents.length > 0 ||
                        data.course_outcomes.length > 0;
                    const hasAnyConnections =
                        data.course_contents.some(
                            (node) => (node.relations?.length || 0) > 0,
                        ) ||
                        data.course_outcomes.some(
                            (node) => (node.relations?.length || 0) > 0,
                        );
                    setNodesCheckedCourseId(courseId);
                    setHasCourseStructure(hasStructure);
                    setHasConnections(Boolean(hasAnyConnections));
                })
                .catch(() => {
                    if (!isActive) return;
                    setNodesCheckedCourseId(courseId);
                    setHasCourseStructure(false);
                    setHasConnections(false);
                });
        };

        checkNodes();

        window.addEventListener("scoresUpdated", checkNodes);

        return () => {
            isActive = false;
            window.removeEventListener("scoresUpdated", checkNodes);
        };
    }, [courseId, isGraphPage, waitingForConnections]);

    // Hydrate csvFile from localStorage on course change
    useEffect(() => {
        const meta = readUploadSelectionMeta(courseId);
        if (meta) {
            // Reconstruct a "fake" file object from meta to show in UI
            // This won't have actual content but satisfies the UI's need for a name
            const placeholderFile = new File([], meta.fileName, {
                type: meta.fileType,
                lastModified: meta.lastModified,
            });
            Promise.resolve().then(() => {
                setCsvFile(placeholderFile);
            });
        } else {
            Promise.resolve().then(() => {
                setCsvFile(null);
                setCsvData(null);
            });
        }
    }, [courseId]);

    // Load courses for both heads and lecturers
    useEffect(() => {
        if (user && pathname === "/graph") {
            const endpoint = "/api/programs/list_courses/";
            const url = `${
                process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000"
            }${endpoint}`;

            // Get auth token
            const token = localStorage.getItem("token");

            fetch(url, {
                credentials: "include",
                headers: {
                    "Content-Type": "application/json",
                    ...(token ? { Authorization: `Token ${token}` } : {}),
                },
            })
                .then(async (res) => {
                    if (!res.ok) {
                        throw new Error(`HTTP error! status: ${res.status}`);
                    }
                    return res.json();
                })
                .then((data: Course[]) => {
                    // Rely on backend for role-based filtering
                    setCourses(data);

                    // Initialize filter state from current course if available
                    if (courseId) {
                        const currentCourse = data.find((c) => c.id === courseId);
                        if (currentCourse?.filter_settings) {
                            const settings = currentCourse.filter_settings;
                            Promise.resolve().then(() => {
                                setFilterState(settings);
                                setLastSyncedFilterState(JSON.stringify(settings));
                                setIsFilterLoaded(true);
                            });
                        } else {
                            Promise.resolve().then(() => {
                                setFilterState({
                                    selectedStudentId: null,
                                    filterColumn: null,
                                    filterOperator: "gt",
                                    filterValue: "",
                                });
                                setLastSyncedFilterState(
                                    JSON.stringify({
                                        selectedStudentId: null,
                                        filterColumn: null,
                                        filterOperator: "gt",
                                        filterValue: "",
                                    }),
                                );
                                setIsFilterLoaded(true);
                            });
                        }
                    } else {
                        setIsFilterLoaded(true);
                    }
                })
                .catch((error) => {
                    console.error("Failed to load courses:", error);
                    setCourses([]);
                    setIsFilterLoaded(true);
                });
        }
    }, [user, pathname, courseId]);

    // Global filter state saving to backend
    useEffect(() => {
        if (isFilterLoaded && courseId) {
            const currentStateStr = JSON.stringify(filterState);
            if (currentStateStr !== lastSyncedFilterState) {
                updateFilterSettings(courseId, filterState)
                    .then(() => {
                        setLastSyncedFilterState(currentStateStr);
                    })
                    .catch((err) => {
                        console.error("Failed to sync filter settings:", err);
                    });
            }
        }
    }, [courseId, filterState, isFilterLoaded, lastSyncedFilterState]);

    if (!user) return null;

    const nodesChecked = Boolean(courseId && nodesCheckedCourseId === courseId);
    const shouldAutoOpenWalkthrough = Boolean(
        isGraphPage &&
        courseId &&
        nodesChecked &&
        !hasCourseStructure &&
        !readWalkthroughDone(courseId),
    );
    const isWalkthroughDismissed = courseId
        ? walkthroughDismissedByCourse[courseId]
        : false;
    const walkthroughIsOpen =
        walkthroughOpen || (shouldAutoOpenWalkthrough && !isWalkthroughDismissed);

    const handleCloseWalkthrough = () => {
        setWalkthroughOpen(false);
        if (!courseId) return;
        setWalkthroughDismissedByCourse((prev) => ({
            ...prev,
            [courseId]: true,
        }));
    };

    // Use loaded courses for both roles
    const coursesToShow = courses;

    const handleApplyCSVValues = async (
        values: Record<string, number>,
        studentId?: string,
    ) => {
        if (!values || Object.keys(values).length === 0) {
            return;
        }

        // Call backend to persist mapped values on nodes and refresh graph
        try {
            const currentCourseId = courseId ?? undefined;
            await applyScores(values, currentCourseId);

            // Notify graph area to reload data
            window.dispatchEvent(new Event("scoresUpdated"));

            // If a studentId was provided, fetch calculated student results and dispatch event
            const actualId =
                studentId ||
                (filterState.selectedStudentId &&
                filterState.selectedStudentId !== "__all__"
                    ? filterState.selectedStudentId
                    : undefined);
            if (actualId) {
                try {
                    const studentResults = await (
                        await import("./apiClient")
                    ).calculateStudentResults(actualId, currentCourseId);
                    window.dispatchEvent(
                        new CustomEvent("studentResultsUpdated", {
                            detail: studentResults,
                        }),
                    );
                } catch (err) {
                    console.error("Failed to fetch student results:", err);
                }
            }
        } catch (err) {
            console.error("Failed to apply scores to graph:", err);
        }
    };

    const handleResetScores = () => {
        setResetConfirmOpen(true);
    };

    const handleConfirmResetScores = async () => {
        try {
            const currentCourseId = courseId ?? undefined;
            await resetScores(currentCourseId);
            clearUploadSelectionMeta(courseId);
            setCsvFile(null);
            setCsvData(null);
            setReportData([]);
            setAnalysisPanelOpen(false);
            setFilterState({
                selectedStudentId: null,
                filterColumn: null,
                filterOperator: "gt",
                filterValue: "",
            });
            window.dispatchEvent(new Event("scoresUpdated"));
        } catch (err) {
            console.error("Failed to reset scores:", err);
        } finally {
            setResetConfirmOpen(false);
        }
    };

    if (isGraphPage) {
        return (
            <header className="flex justify-center items-start absolute top-0 left-0 w-full z-10 pt-6 pointer-events-none">
                <div className="pointer-events-auto grid grid-cols-[1fr_auto_1fr] items-center gap-2 p-2 px-4 border border-neutral-200 bg-white/50 backdrop-blur-md rounded-full header-shadow transition-all hover:bg-white/70">
                    {/* Left: Logic for Head/Lecturer */}
                    <div className="flex items-center justify-start gap-2">
                        {(user.role === "head" || user.role === "lecturer") && (
                            <>
                                <Suspense fallback={null}>
                                    <GraphOptionsMenu
                                        onOpenSyllabusImport={() =>
                                            setSyllabusModalOpen(true)
                                        }
                                        onClearComplete={() =>
                                            window.dispatchEvent(
                                                new Event("scoresUpdated"),
                                            )
                                        }
                                        onNodeCreated={() =>
                                            window.dispatchEvent(
                                                new Event("scoresUpdated"),
                                            )
                                        }
                                        onOpenUpload={() =>
                                            setUploadDataModalOpen(true)
                                        }
                                        onOpenFilter={() => setAnalysisPanelOpen(true)}
                                        hasDataToFilter={reportData.length > 0}
                                        onResetScores={handleResetScores}
                                    />
                                </Suspense>

                                {waitingForConnections && (
                                    <Button
                                        variant="filled"
                                        radius="lg"
                                        color="blue"
                                        leftSection={<IconBulb size={16} />}
                                        onClick={() => {
                                            setWaitingForConnections(false);
                                            setWalkthroughOpen(true);
                                        }}
                                        id="resume-walkthrough-btn"
                                    >
                                        Resume Setup
                                    </Button>
                                )}

                                {(user.role === "head" || user.role === "lecturer") && (
                                    <Suspense
                                        fallback={
                                            <Button
                                                size="compact-sm"
                                                variant="subtle"
                                                loading
                                            >
                                                ...
                                            </Button>
                                        }
                                    >
                                        <Menu shadow="md" width={200}>
                                            <Menu.Target>
                                                <Button
                                                    variant="subtle"
                                                    radius="lg"
                                                    color="gray"
                                                    rightSection={
                                                        <IconChevronDown size={14} />
                                                    }
                                                >
                                                    Courses
                                                </Button>
                                            </Menu.Target>
                                            <Menu.Dropdown
                                                style={{
                                                    maxHeight: "300px",
                                                    overflowY: "auto",
                                                }}
                                            >
                                                <Menu.Item
                                                    onClick={() =>
                                                        router.push("/graph")
                                                    }
                                                >
                                                    Program View
                                                </Menu.Item>
                                                {coursesToShow.length > 0 && (
                                                    <Menu.Divider />
                                                )}
                                                {coursesToShow.length === 0 ? (
                                                    <Menu.Item disabled>
                                                        No courses available
                                                    </Menu.Item>
                                                ) : (
                                                    coursesToShow.map((course) => (
                                                        <Menu.Item
                                                            key={course.id}
                                                            onClick={() =>
                                                                router.push(
                                                                    `/graph?courseId=${course.id}`,
                                                                )
                                                            }
                                                        >
                                                            {course.code ||
                                                                (course.name.length > 50
                                                                    ? `${course.name.slice(0, 50)}...`
                                                                    : course.name)}
                                                        </Menu.Item>
                                                    ))
                                                )}
                                            </Menu.Dropdown>
                                        </Menu>
                                    </Suspense>
                                )}

                                <Suspense fallback={null}>
                                    <UploadDataModal
                                        opened={uploadDataModalOpen}
                                        onClose={() => setUploadDataModalOpen(false)}
                                        onApplyMappedValues={handleApplyCSVValues}
                                        onSaveReportData={(file, data, report) => {
                                            saveUploadSelectionMeta(courseId, file);
                                            setCsvFile(file);
                                            setCsvData(data);
                                            setReportData(report);
                                        }}
                                        csvFile={csvFile}
                                        setCsvFile={setCsvFile}
                                        csvData={csvData}
                                        setCsvData={setCsvData}
                                    />
                                </Suspense>
                                {/* Syllabus import modal - controlled from GraphOptionsMenu */}
                                <SyllabusImportWrapper
                                    externalOpen={syllabusModalOpen}
                                    onExternalClose={() => {
                                        setSyllabusModalOpen(false);
                                        if (syllabusOpenedFromWalkthrough) {
                                            setSyllabusOpenedFromWalkthrough(false);
                                            setWalkthroughOpen(true);
                                        }
                                    }}
                                />
                                {courseId && (
                                    <NewCourseWalkthrough
                                        opened={walkthroughIsOpen}
                                        onClose={handleCloseWalkthrough}
                                        onCloseAndConnect={() => {
                                            handleCloseWalkthrough();
                                            setWaitingForConnections(true);
                                        }}
                                        onOpenSyllabusImport={() => {
                                            setSyllabusOpenedFromWalkthrough(true);
                                            setSyllabusModalOpen(true);
                                        }}
                                        onOpenUploadData={() =>
                                            setUploadDataModalOpen(true)
                                        }
                                        onMarkComplete={() =>
                                            markWalkthroughDone(courseId)
                                        }
                                        hasCourseStructure={hasCourseStructure}
                                        hasConnections={hasConnections}
                                        hasUploadedData={reportData.length > 0}
                                    />
                                )}
                            </>
                        )}
                    </div>

                    {/* Title */}
                    <div className="px-3 py-1 justify-self-center mx-10 select-none">
                        <Text fw={900} size="xl" className="tracking-tight">
                            {process.env.NEXT_PUBLIC_APP_NAME || "OutcomeGraph"}
                        </Text>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                        <Link href="/">
                            <Button
                                variant="subtle"
                                radius="lg"
                                color="gray"
                                leftSection={<IconHomeFilled size={16} />}
                            >
                                Home
                            </Button>
                        </Link>

                        <Menu shadow="md" width={200} position="bottom-end">
                            <Menu.Target>
                                <Group
                                    gap={6}
                                    className="cursor-pointer hover:bg-black/5 p-1.5 rounded-2xl transition-colors px-3"
                                >
                                    <Avatar color="blue" radius="xl" size="sm">
                                        {user.first_name?.charAt(0) ||
                                            user.username.charAt(0)}
                                    </Avatar>
                                    <Text
                                        size="sm"
                                        fw={500}
                                        className="text-slate-700 hidden sm:block"
                                    >
                                        {(user.first_name || "").trim() ||
                                        (user.last_name || "").trim()
                                            ? `${user.first_name || ""} ${user.last_name || ""}`.trim()
                                            : user.username}
                                    </Text>
                                </Group>
                            </Menu.Target>
                            <Menu.Dropdown>
                                <Menu.Item onClick={() => router.push("/user")}>
                                    User Settings
                                </Menu.Item>
                                <Menu.Item color="red" onClick={logout}>
                                    Logout
                                </Menu.Item>
                            </Menu.Dropdown>
                        </Menu>
                    </div>
                </div>

                {/* Reset Scores Confirmation Modal */}
                <Modal
                    opened={resetConfirmOpen}
                    onClose={() => setResetConfirmOpen(false)}
                    title="Reset Graph Scores"
                    centered
                >
                    <Text mb="lg">
                        Are you sure you want to reset all scores and uploaded data for
                        this graph? This action cannot be undone.
                    </Text>
                    <Group justify="flex-end">
                        <Button
                            variant="default"
                            onClick={() => setResetConfirmOpen(false)}
                        >
                            Cancel
                        </Button>
                        <Button color="red" onClick={handleConfirmResetScores}>
                            Reset Scores
                        </Button>
                    </Group>
                </Modal>
            </header>
        );
    }

    return (
        <header className="absolute top-0 left-0 w-full z-10 py-4 pointer-events-none">
            <div
                className="flex justify-between items-center w-full pointer-events-none"
                style={{
                    paddingLeft: "2em",
                    paddingRight: "2em",
                }}
            >
                {/* Left: Action buttons - Show for both head and lecturer */}
                <div className="pointer-events-auto gap-4 flex items-center">
                    <Link href="/" className="flex items-center gap-2">
                        <Image
                            src="/outcomegraph.png"
                            alt="Logo"
                            width={40}
                            height={40}
                        />
                        <Text
                            fw={900}
                            size="xl"
                            className="tracking-tight text-slate-800"
                        >
                            {process.env.NEXT_PUBLIC_APP_NAME || "OutcomeGraph"}
                        </Text>
                    </Link>
                </div>

                {/* Right: User Profile - Always visible */}
                <div className="pointer-events-auto flex items-center gap-4 ml-auto">
                    {user.role === "head" && (
                        <Link href="/program">
                            <Button
                                variant="subtle"
                                color="grape"
                                leftSection={<IconSchoolFilled size={18} />}
                            >
                                Program Management
                            </Button>
                        </Link>
                    )}
                    <Link href="/">
                        <Button
                            variant="subtle"
                            leftSection={<IconHomeFilled size={16} />}
                        >
                            Home
                        </Button>
                    </Link>
                    <Menu shadow="md" width={200}>
                        <Menu.Target>
                            <Group
                                gap="xs"
                                className="cursor-pointer bg-white/80 p-2 rounded-lg shadow-sm"
                            >
                                <Avatar color="blue" radius="xl">
                                    {user.first_name?.charAt(0) ||
                                        user.username.charAt(0)}
                                </Avatar>
                                <div className="flex flex-col">
                                    <Text size="sm" fw={500}>
                                        {(user.first_name || "").trim() ||
                                        (user.last_name || "").trim()
                                            ? `${user.first_name || ""} ${user.last_name || ""}`.trim()
                                            : user.username}
                                    </Text>
                                    <Text size="xs" c="dimmed">
                                        {user.role}
                                    </Text>
                                </div>
                            </Group>
                        </Menu.Target>
                        <Menu.Dropdown>
                            <Menu.Item onClick={() => router.push("/user")}>
                                User Settings
                            </Menu.Item>
                            <Menu.Item color="red" onClick={logout}>
                                Logout
                            </Menu.Item>
                        </Menu.Dropdown>
                    </Menu>
                </div>
            </div>
        </header>
    );
}

export default function RootUILayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    const [isOpen, setIsOpen] = useState(false);
    const [reportData, setReportData] = useState<Record<string, unknown>[]>([]);
    const [filterColumn, setFilterColumn] = useState<string | null>(null);
    const [isPickingFilterColumn, setIsPickingFilterColumn] = useState(false);
    const [viewMode, setViewMode] = useState<ViewMode>("as");

    const pathname = usePathname();
    const searchParams = useSearchParams();
    const courseId = searchParams.get("courseId");

    // Pre-fetch report data globally so we know if there is data to filter
    useEffect(() => {
        const fetchReport = () => {
            if (pathname === "/graph") {
                getStudentReport(courseId ?? undefined)
                    .then((data) => setReportData(data || []))
                    .catch(() => setReportData([]));
            }
        };

        fetchReport();

        // Listen for recalculation events to keep the table in sync
        window.addEventListener("scoresUpdated", fetchReport);
        return () => window.removeEventListener("scoresUpdated", fetchReport);
    }, [pathname, courseId]);

    return (
        <AuthProvider>
            <AnalysisPanelContext.Provider
                value={{
                    isOpen,
                    setIsOpen,
                    reportData,
                    setReportData,
                    filterColumn,
                    setFilterColumn,
                    isPickingFilterColumn,
                    setIsPickingFilterColumn,
                    viewMode,
                    setViewMode,
                }}
            >
                <ProtectedRoute>
                    <div className="flex flex-col grow h-screen relative">
                        {pathname !== "/graph" && <HeaderContent />}
                        {children}
                    </div>
                </ProtectedRoute>
            </AnalysisPanelContext.Provider>
        </AuthProvider>
    );
}
