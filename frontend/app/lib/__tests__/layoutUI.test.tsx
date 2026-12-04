import { MantineProvider } from "@mantine/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as apiClient from "../apiClient";
import { AnalysisPanelContext, HeaderContent, type ViewMode } from "../layoutUI";

// Mock next/navigation
vi.mock("next/navigation", () => ({
    usePathname: () => "/graph",
    useRouter: () => ({
        push: vi.fn(),
    }),
    useSearchParams: () => ({
        get: (key: string) => (key === "courseId" ? "123" : null),
    }),
}));

// Mock AuthContext
vi.mock("../AuthContext", () => ({
    AuthProvider: ({ children }: { children: React.ReactNode }) => children,
    useAuth: () => ({
        user: { role: "lecturer", username: "testuser", first_name: "Test" },
        logout: vi.fn(),
    }),
}));

// Mock GraphOptionsMenu to render simple buttons instead of Mantine Menu dropdown under tests
vi.mock("../GraphOptionsMenu", () => ({
    default: ({
        onOpenSyllabusImport,
        onOpenUpload,
    }: {
        onOpenSyllabusImport: () => void;
        onOpenUpload: () => void;
    }) => (
        <div>
            <button onClick={onOpenSyllabusImport}>Import Syllabus</button>
            <button onClick={onOpenUpload}>Upload Data</button>
        </div>
    ),
}));

// Mock apiClient functions
vi.mock("../apiClient", () => ({
    getNodes: vi.fn(),
    getStudentReport: vi.fn(),
    applyScores: vi.fn().mockResolvedValue({}),
    resetScores: vi.fn().mockResolvedValue({}),
    updateFilterSettings: vi.fn().mockResolvedValue({}),
}));

const MockProviders = ({
    children,
    reportData = [],
}: {
    children: React.ReactNode;
    reportData?: Record<string, unknown>[];
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [viewMode, setViewMode] = useState<ViewMode>("as");
    const [isPickingFilterColumn, setIsPickingFilterColumn] = useState(false);
    const [filterColumn, setFilterColumn] = useState<string | null>(null);
    const [currentReportData, setCurrentReportData] = useState(reportData);

    return (
        <MantineProvider
            theme={{
                components: {
                    Modal: {
                        defaultProps: {
                            transitionProps: { duration: 0 },
                            withinPortal: false,
                        },
                    },
                    Popover: {
                        defaultProps: {
                            withinPortal: false,
                            transitionProps: { duration: 0 },
                        },
                    },
                    Menu: {
                        defaultProps: {
                            withinPortal: false,
                            transitionProps: { duration: 0 },
                        },
                    },
                },
            }}
        >
            <AnalysisPanelContext.Provider
                value={{
                    isOpen,
                    setIsOpen,
                    reportData: currentReportData,
                    setReportData: setCurrentReportData,
                    filterColumn,
                    setFilterColumn,
                    isPickingFilterColumn,
                    setIsPickingFilterColumn,
                    viewMode,
                    setViewMode,
                }}
            >
                {children}
            </AnalysisPanelContext.Provider>
        </MantineProvider>
    );
};

// Mock localStorage
const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
        getItem: (key: string) => store[key] || null,
        setItem: (key: string, value: string) => {
            store[key] = value.toString();
        },
        clear: () => {
            store = {};
        },
        removeItem: (key: string) => {
            delete store[key];
        },
    };
})();

Object.defineProperty(window, "localStorage", {
    value: localStorageMock,
    writable: true,
});

describe("HeaderContent - Walkthrough Flow", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
        // The course list never loads in these tests; a pending request avoids late logs.
        vi.stubGlobal(
            "fetch",
            vi.fn(() => new Promise(() => undefined)),
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("auto-opens walkthrough when there is no course structure, and reopens it after closing syllabus import", async () => {
        // Mock getNodes to return no structure initially
        vi.mocked(apiClient.getNodes).mockResolvedValue({
            course_contents: [],
            course_outcomes: [],
            program_outcomes: [],
        });
        vi.mocked(apiClient.getStudentReport).mockResolvedValue([]);

        render(
            <MockProviders>
                <HeaderContent />
            </MockProviders>,
        );

        // Walkthrough should open automatically
        await waitFor(() => {
            expect(screen.getByText("New Course Setup")).toBeInTheDocument();
        });

        // Click "Open Syllabus Import"
        const user = userEvent.setup();
        const openSyllabusBtn = screen.getByRole("button", {
            name: /Open Syllabus Import/i,
        });
        await user.click(openSyllabusBtn);

        // Walkthrough should close and Syllabus import modal should open
        await waitFor(() => {
            expect(screen.queryByText("New Course Setup")).not.toBeInTheDocument();
            expect(
                screen.getByText("Auto Import from Syllabus (AI)"),
            ).toBeInTheDocument();
        });

        // Close the syllabus import modal
        const closeSyllabusBtn = screen.getByRole("button", { name: /Cancel/i });
        await user.click(closeSyllabusBtn);

        // Walkthrough should reopen
        await waitFor(() => {
            expect(screen.getByText("New Course Setup")).toBeInTheDocument();
        });
    });

    it("does not reopen walkthrough if syllabus import was opened directly from the Manage menu", async () => {
        // Mock getNodes to return structure so walkthrough does not auto-open
        vi.mocked(apiClient.getNodes).mockResolvedValue({
            course_contents: [
                { id: 1, name: "Node 1", relations: [], course_id: "123" },
            ],
            course_outcomes: [],
            program_outcomes: [],
        });
        vi.mocked(apiClient.getStudentReport).mockResolvedValue([]);

        render(
            <MockProviders>
                <HeaderContent />
            </MockProviders>,
        );

        // Walkthrough should not be open
        await waitFor(() => {
            expect(screen.queryByText("New Course Setup")).not.toBeInTheDocument();
        });

        // Open syllabus import directly (via mock GraphOptionsMenu button)
        const user = userEvent.setup();
        const importBtn = screen.getByRole("button", { name: /Import Syllabus/i });
        await user.click(importBtn);

        expect(screen.getByText("Auto Import from Syllabus (AI)")).toBeInTheDocument();

        // Close syllabus import modal
        const closeSyllabusBtn = screen.getByRole("button", { name: /Cancel/i });
        await user.click(closeSyllabusBtn);

        // Walkthrough should still not be open
        expect(screen.queryByText("New Course Setup")).not.toBeInTheDocument();
    });

    it("closes walkthrough on 'Close & Connect Nodes', and reopens walkthrough when a connection is created", async () => {
        // Mock getNodes to return empty initially so walkthrough auto-opens
        let currentNodesResponse: apiClient.GetNodesResponse = {
            course_contents: [],
            course_outcomes: [],
            program_outcomes: [],
        };

        vi.mocked(apiClient.getNodes).mockImplementation(() =>
            Promise.resolve(currentNodesResponse),
        );
        vi.mocked(apiClient.getStudentReport).mockResolvedValue([]);

        render(
            <MockProviders>
                <HeaderContent />
            </MockProviders>,
        );

        // Walkthrough should open automatically on step 0
        await waitFor(() => {
            expect(screen.getByText("New Course Setup")).toBeInTheDocument();
            expect(screen.getByText("Auto-import from your PDF")).toBeInTheDocument();
        });

        // Click "Open Syllabus Import"
        const user = userEvent.setup();
        const openSyllabusBtn = screen.getByRole("button", {
            name: /Open Syllabus Import/i,
        });
        await user.click(openSyllabusBtn);

        // Walkthrough should close and Syllabus import modal should open
        await waitFor(() => {
            expect(screen.queryByText("New Course Setup")).not.toBeInTheDocument();
            expect(
                screen.getByText("Auto Import from Syllabus (AI)"),
            ).toBeInTheDocument();
        });

        // Simulating the backend structure check updates when structure exists
        currentNodesResponse = {
            course_contents: [
                { id: 1, name: "AS Node", relations: [], course_id: "123" },
            ],
            course_outcomes: [
                { id: 2, name: "LO Node", relations: [], course_id: "123" },
            ],
            program_outcomes: [],
        };

        // Dispatch event to trigger checkNodes which sets hasCourseStructure = true
        await act(async () => {
            window.dispatchEvent(new Event("scoresUpdated"));
        });

        // Close syllabus import modal (click Cancel) -> walkthrough should reopen on step 1
        const closeSyllabusBtn = screen.getByRole("button", { name: /Cancel/i });
        await user.click(closeSyllabusBtn);

        // Walkthrough should reopen on step 1 (Connect Nodes)
        await waitFor(() => {
            expect(screen.getByText("New Course Setup")).toBeInTheDocument();
            expect(screen.getByText("Draw edges on the graph")).toBeInTheDocument();
        });

        // Click "Close & Connect Nodes"
        const closeAndConnectBtn = screen.getByRole("button", {
            name: /Close & Connect Nodes/i,
        });
        await user.click(closeAndConnectBtn);

        // Walkthrough should close and Resume Setup button should be visible
        await waitFor(() => {
            expect(screen.queryByText("New Course Setup")).not.toBeInTheDocument();
            expect(
                screen.getByRole("button", { name: /Resume Setup/i }),
            ).toBeInTheDocument();
        });

        // Simulate user creating a connection (mock getNodes to return a connection)
        currentNodesResponse = {
            course_contents: [
                {
                    id: 1,
                    name: "AS Node",
                    course_id: "123",
                    relations: [
                        { relation_id: 42, node1_id: 1, node2_id: 2, weight: 3 },
                    ],
                },
            ],
            course_outcomes: [
                { id: 2, name: "LO Node", relations: [], course_id: "123" },
            ],
            program_outcomes: [],
        };

        // Dispatch scoresUpdated event to trigger checkNodes
        await act(async () => {
            window.dispatchEvent(new Event("scoresUpdated"));
        });

        // Click "Resume Setup" button to reopen walkthrough
        const resumeSetupBtn = screen.getByRole("button", { name: /Resume Setup/i });
        await user.click(resumeSetupBtn);

        // Walkthrough should reopen and be on step 2 (Upload Data)
        await waitFor(() => {
            expect(screen.getByText("New Course Setup")).toBeInTheDocument();
            expect(screen.getByText("Upload student grades")).toBeInTheDocument();
        });
    });
});
