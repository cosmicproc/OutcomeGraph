import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import NewCourseWalkthrough from "../NewCourseWalkthrough";

const renderWalkthrough = (
    overrides?: Partial<React.ComponentProps<typeof NewCourseWalkthrough>>,
) => {
    const props: React.ComponentProps<typeof NewCourseWalkthrough> = {
        opened: true,
        onClose: vi.fn(),
        onCloseAndConnect: vi.fn(),
        onOpenSyllabusImport: vi.fn(),
        onOpenUploadData: vi.fn(),
        onMarkComplete: vi.fn(),
        hasCourseStructure: false,
        hasConnections: false,
        hasUploadedData: false,
        ...overrides,
    };

    return {
        props,
        ...render(
            <MantineProvider>
                <NewCourseWalkthrough {...props} />
            </MantineProvider>,
        ),
    };
};

describe("NewCourseWalkthrough", () => {
    it("renders the modal title", () => {
        renderWalkthrough();
        expect(screen.getByText("New Course Setup")).toBeInTheDocument();
    });

    it("shows 0/3 steps done on a fresh course", () => {
        renderWalkthrough();
        // Mantine Badge renders text nodes separately; regex handles the whitespace
        expect(screen.getByText(/0\s*\/\s*3\s*steps done/)).toBeInTheDocument();
    });

    it("shows 1/3 steps done when course structure exists", () => {
        renderWalkthrough({ hasCourseStructure: true });
        expect(screen.getByText(/1\s*\/\s*3\s*steps done/)).toBeInTheDocument();
    });

    it("shows 3/3 steps done when all steps are complete", () => {
        renderWalkthrough({
            hasCourseStructure: true,
            hasConnections: true,
            hasUploadedData: true,
        });
        expect(screen.getByText(/3\s*\/\s*3\s*steps done/)).toBeInTheDocument();
    });

    it("starts on the syllabus step by default", () => {
        renderWalkthrough();
        expect(
            screen.getByRole("button", { name: /Open Syllabus Import/i }),
        ).toBeInTheDocument();
    });

    it("calls onOpenSyllabusImport and onClose when syllabus button is clicked", async () => {
        const user = userEvent.setup();
        const { props } = renderWalkthrough();

        await user.click(screen.getByRole("button", { name: /Open Syllabus Import/i }));
        expect(props.onOpenSyllabusImport).toHaveBeenCalledTimes(1);
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it("navigates to the connect step via the tab", async () => {
        const user = userEvent.setup();
        renderWalkthrough();

        await user.click(screen.getByRole("button", { name: /Connect Nodes/i }));
        expect(screen.getByText("Draw edges on the graph")).toBeInTheDocument();
    });

    it("navigates to upload data step via the tab", async () => {
        const user = userEvent.setup();
        renderWalkthrough();

        await user.click(screen.getByRole("button", { name: /Upload Data/i }));
        expect(screen.getByText("Upload student grades")).toBeInTheDocument();
    });

    it("calls onOpenUploadData and onClose when upload data button is clicked", async () => {
        const user = userEvent.setup();
        const { props } = renderWalkthrough();

        await user.click(screen.getByRole("button", { name: /Upload Data/i }));
        await user.click(screen.getByRole("button", { name: /Open Upload Data/i }));
        expect(props.onOpenUploadData).toHaveBeenCalledTimes(1);
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it("calls onClose when the Close button is clicked", async () => {
        const user = userEvent.setup();
        const { props } = renderWalkthrough();

        await user.click(screen.getByRole("button", { name: /Close/i }));
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it("shows Mark Complete button when all steps are done", () => {
        renderWalkthrough({
            hasCourseStructure: true,
            hasConnections: true,
            hasUploadedData: true,
        });
        // Opens at step 2 (Upload Data); footer with Mark Complete is visible
        expect(document.getElementById("walkthrough-finish")).toBeInTheDocument();
    });

    it("transitions to completed view when Mark Complete is clicked", async () => {
        const user = userEvent.setup();
        renderWalkthrough({
            hasCourseStructure: true,
            hasConnections: true,
            hasUploadedData: true,
        });

        await user.click(document.getElementById("walkthrough-finish")!);
        expect(screen.getByText(/Course setup complete/i)).toBeInTheDocument();
    });

    it("calls onMarkComplete and onClose when Let's go is clicked", async () => {
        const user = userEvent.setup();
        const { props } = renderWalkthrough({
            hasCourseStructure: true,
            hasConnections: true,
            hasUploadedData: true,
        });

        await user.click(document.getElementById("walkthrough-finish")!);
        await user.click(document.getElementById("walkthrough-done")!);

        expect(props.onMarkComplete).toHaveBeenCalledTimes(1);
        expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it("starts on Connect Nodes step when structure exists but no connections", () => {
        renderWalkthrough({ hasCourseStructure: true });
        expect(screen.getByText("Draw edges on the graph")).toBeInTheDocument();
    });

    it("starts on Upload Data step when connections exist", () => {
        renderWalkthrough({ hasCourseStructure: true, hasConnections: true });
        expect(screen.getByText("Upload student grades")).toBeInTheDocument();
    });

    it("starts on Upload Data step when data is already uploaded", () => {
        renderWalkthrough({ hasUploadedData: true });
        expect(screen.getByText("Upload student grades")).toBeInTheDocument();
    });

    it("calls onCloseAndConnect when Close & Connect Nodes button is clicked", async () => {
        const user = userEvent.setup();
        const { props } = renderWalkthrough({ hasCourseStructure: true }); // Starts on Connect Nodes step
        await user.click(
            screen.getByRole("button", { name: /Close & Connect Nodes/i }),
        );
        expect(props.onCloseAndConnect).toHaveBeenCalledTimes(1);
    });
});
