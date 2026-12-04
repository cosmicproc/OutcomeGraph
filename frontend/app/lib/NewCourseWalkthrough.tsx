"use client";

import {
    Alert,
    Badge,
    Box,
    Button,
    Group,
    List,
    Modal,
    Paper,
    Progress,
    Stack,
    Text,
    ThemeIcon,
    Timeline,
    Title,
} from "@mantine/core";
import {
    IconArrowRight,
    IconBulb,
    IconCircleCheck,
    IconFileUpload,
    IconLink,
    IconUpload,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";

interface NewCourseWalkthroughProps {
    opened: boolean;
    onClose: () => void;
    onCloseAndConnect: () => void;
    onOpenSyllabusImport: () => void;
    onOpenUploadData: () => void;
    onMarkComplete: () => void;
    hasCourseStructure: boolean;
    hasConnections: boolean;
    hasUploadedData: boolean;
}

const STEPS = ["Upload Syllabus", "Connect Nodes", "Upload Data"] as const;

function StepBadge({ done, label }: { done: boolean; label: string }) {
    return (
        <Badge
            color={done ? "teal" : "gray"}
            variant={done ? "filled" : "outline"}
            leftSection={done ? <IconCircleCheck size={12} /> : undefined}
            size="sm"
        >
            {done ? "Done" : label}
        </Badge>
    );
}

function SyllabusStep({
    hasCourseStructure,
    onOpen,
    onNext,
}: {
    hasCourseStructure: boolean;
    onOpen: () => void;
    onNext: () => void;
}) {
    return (
        <Stack gap="md">
            <Paper withBorder p="md" radius="md" bg="blue.0">
                <Group gap="xs" mb="xs">
                    <ThemeIcon color="blue" variant="light" size="lg" radius="md">
                        <IconFileUpload size={20} />
                    </ThemeIcon>
                    <Box>
                        <Text fw={600} size="sm">
                            Auto-import from your PDF
                        </Text>
                        <Text size="xs" c="dimmed">
                            AI extracts assessment components &amp; learning outcomes
                        </Text>
                    </Box>
                    <StepBadge done={hasCourseStructure} label="Not started" />
                </Group>
            </Paper>

            <Alert
                icon={<IconBulb size={16} />}
                color="blue"
                variant="light"
                title="What happens here?"
            >
                Upload your course PDF and our AI will parse it into{" "}
                <strong>Assessment Components</strong> (e.g., Midterm, Project) and{" "}
                <strong>Learning Outcomes</strong>. You can review and edit each item
                before confirming.
            </Alert>

            <List
                size="sm"
                spacing={4}
                withPadding
                icon={<IconCircleCheck size={14} color="teal" />}
            >
                <List.Item>Accepts standard PDF syllabi</List.Item>
                <List.Item>Edit or remove extracted items before importing</List.Item>
                <List.Item>You can also add nodes manually afterwards</List.Item>
            </List>

            <Group justify="space-between" mt="xs">
                <Button
                    leftSection={<IconFileUpload size={16} />}
                    onClick={onOpen}
                    id="walkthrough-open-syllabus"
                >
                    Open Syllabus Import
                </Button>
                <Button
                    variant="subtle"
                    rightSection={<IconArrowRight size={16} />}
                    onClick={onNext}
                    id="walkthrough-skip-syllabus"
                >
                    {hasCourseStructure ? "Next" : "Skip for now"}
                </Button>
            </Group>
        </Stack>
    );
}

function ConnectStep({
    hasConnections,
    onBack,
    onNext,
    onCloseAndConnect,
}: {
    hasConnections: boolean;
    onBack: () => void;
    onNext: () => void;
    onCloseAndConnect: () => void;
}) {
    return (
        <Stack gap="md">
            <Paper withBorder p="md" radius="md" bg="violet.0">
                <Group gap="xs" mb="xs">
                    <ThemeIcon color="violet" variant="light" size="lg" radius="md">
                        <IconLink size={20} />
                    </ThemeIcon>
                    <Box>
                        <Text fw={600} size="sm">
                            Draw edges on the graph
                        </Text>
                        <Text size="xs" c="dimmed">
                            Link each assessment to the outcomes it covers
                        </Text>
                    </Box>
                    <StepBadge done={hasConnections} label="Not started" />
                </Group>
            </Paper>

            <Alert
                icon={<IconBulb size={16} />}
                color="violet"
                variant="light"
                title="How to connect nodes"
            >
                Hover over a <strong>blue AS node</strong> on the left — a small{" "}
                <strong>handle</strong> appears on its right edge. Drag from that handle
                to a <strong>purple LO node</strong> to create an edge, then pick a
                weight (1–5).
            </Alert>

            <Timeline active={-1} bulletSize={22} lineWidth={2} color="violet">
                <Timeline.Item
                    bullet={
                        <Text size="xs" fw={700}>
                            1
                        </Text>
                    }
                    title="Hover an AS node"
                >
                    <Text size="xs" c="dimmed" mt={2}>
                        Blue nodes on the left represent assessment components.
                    </Text>
                </Timeline.Item>
                <Timeline.Item
                    bullet={
                        <Text size="xs" fw={700}>
                            2
                        </Text>
                    }
                    title="Drag the edge handle"
                >
                    <Text size="xs" c="dimmed" mt={2}>
                        A small dot appears on the right edge — drag it to an LO node.
                    </Text>
                </Timeline.Item>
                <Timeline.Item
                    bullet={
                        <Text size="xs" fw={700}>
                            3
                        </Text>
                    }
                    title="Set a weight (1–5)"
                >
                    <Text size="xs" c="dimmed" mt={2}>
                        Higher weight = stronger contribution to that outcome.
                    </Text>
                </Timeline.Item>
            </Timeline>

            <Group justify="space-between" mt="xs">
                <Button
                    variant="default"
                    onClick={onBack}
                    id="walkthrough-back-connect"
                >
                    Back
                </Button>
                <Button
                    variant="filled"
                    color="violet"
                    onClick={onCloseAndConnect}
                    id="walkthrough-close-and-connect"
                >
                    Close &amp; Connect Nodes
                </Button>
                <Button
                    variant="subtle"
                    rightSection={<IconArrowRight size={16} />}
                    onClick={onNext}
                    id="walkthrough-next-connect"
                >
                    {hasConnections ? "Next" : "Skip for now"}
                </Button>
            </Group>
        </Stack>
    );
}

function UploadDataStep({
    hasUploadedData,
    onOpen,
    onBack,
}: {
    hasUploadedData: boolean;
    onOpen: () => void;
    onBack: () => void;
}) {
    return (
        <Stack gap="md">
            <Paper withBorder p="md" radius="md" bg="teal.0">
                <Group gap="xs" mb="xs">
                    <ThemeIcon color="teal" variant="light" size="lg" radius="md">
                        <IconUpload size={20} />
                    </ThemeIcon>
                    <Box>
                        <Text fw={600} size="sm">
                            Upload student grades
                        </Text>
                        <Text size="xs" c="dimmed">
                            CSV or Excel with one column per assessment
                        </Text>
                    </Box>
                    <StepBadge done={hasUploadedData} label="Not started" />
                </Group>
            </Paper>

            <Alert
                icon={<IconBulb size={16} />}
                color="teal"
                variant="light"
                title="What to prepare"
            >
                Export grades from your LMS as a <strong>CSV</strong>. Each column
                should match an assessment name (e.g., &quot;Midterm&quot;,
                &quot;Project&quot;). Include a <strong>Student ID</strong> column so
                individual results can be tracked.
            </Alert>

            <List
                size="sm"
                spacing={4}
                withPadding
                icon={<IconCircleCheck size={14} color="teal" />}
            >
                <List.Item>Map CSV columns to your graph nodes after upload</List.Item>
                <List.Item>Scores propagate automatically through the graph</List.Item>
                <List.Item>Filter by student or group in the analysis panel</List.Item>
            </List>

            <Group justify="space-between" mt="xs">
                <Button variant="default" onClick={onBack} id="walkthrough-back-upload">
                    Back
                </Button>
                <Button
                    leftSection={<IconUpload size={16} />}
                    color="teal"
                    onClick={onOpen}
                    id="walkthrough-open-upload"
                >
                    Open Upload Data
                </Button>
            </Group>
        </Stack>
    );
}

function CompletedView({ onClose }: { onClose: () => void }) {
    return (
        <Stack gap="lg" align="center" py="md">
            <ThemeIcon color="teal" size={64} radius="xl" variant="light">
                <IconCircleCheck size={36} />
            </ThemeIcon>
            <Title order={3} ta="center">
                Course setup complete
            </Title>
            <Text c="dimmed" ta="center" size="sm" maw={360}>
                Your course graph is ready. Upload new data any time from the{" "}
                <strong>Manage</strong> menu.
            </Text>
            <Button onClick={onClose} size="md" id="walkthrough-done">
                Let&apos;s go!
            </Button>
        </Stack>
    );
}

export default function NewCourseWalkthrough({
    opened,
    onClose,
    onCloseAndConnect,
    onOpenSyllabusImport,
    onOpenUploadData,
    onMarkComplete,
    hasCourseStructure,
    hasConnections,
    hasUploadedData,
}: NewCourseWalkthroughProps) {
    // Cap at step 2 so the footer (with Mark Complete) is always reachable.
    // The completed view (step 3) is only reached by clicking Mark Complete.
    const initialStep =
        hasUploadedData || hasConnections ? 2 : hasCourseStructure ? 1 : 0;

    const [activeStep, setActiveStep] = useState(initialStep);

    useEffect(() => {
        if (opened) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setActiveStep(initialStep);
        }
    }, [opened, initialStep]);

    const completedCount = [hasCourseStructure, hasConnections, hasUploadedData].filter(
        Boolean,
    ).length;
    const progressValue = Math.round((completedCount / STEPS.length) * 100);

    const handleFinish = () => {
        onMarkComplete();
        onClose();
    };

    const openSyllabusImport = () => {
        onClose();
        onOpenSyllabusImport();
    };

    const openUploadData = () => {
        onClose();
        onOpenUploadData();
    };

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            centered
            size="lg"
            padding="xl"
            closeButtonProps={{ "aria-label": "Close" }}
            title={
                <Group gap="xs">
                    <Text fw={700} size="lg">
                        New Course Setup
                    </Text>
                    <Badge color="blue" variant="light" size="sm">
                        {completedCount}/{STEPS.length} steps done
                    </Badge>
                </Group>
            }
        >
            <Stack gap="lg">
                {/* Overall progress bar */}
                <Box>
                    <Group justify="space-between" mb={4}>
                        <Text size="xs" c="dimmed">
                            Overall progress
                        </Text>
                        <Text
                            size="xs"
                            fw={600}
                            c={progressValue === 100 ? "teal" : "blue"}
                        >
                            {progressValue}%
                        </Text>
                    </Group>
                    <Progress
                        value={progressValue}
                        color={progressValue === 100 ? "teal" : "blue"}
                        radius="xl"
                        size="sm"
                        animated={progressValue > 0 && progressValue < 100}
                    />
                </Box>

                {/* Step tabs */}
                <Group gap="xs">
                    {STEPS.map((label, i) => {
                        const stepDone = [
                            hasCourseStructure,
                            hasConnections,
                            hasUploadedData,
                        ][i];
                        const isActive = activeStep === i;
                        return (
                            <Button
                                key={label}
                                size="compact-sm"
                                variant={
                                    isActive ? "filled" : stepDone ? "light" : "default"
                                }
                                color={isActive ? "blue" : stepDone ? "teal" : "gray"}
                                onClick={() => setActiveStep(i)}
                                radius="xl"
                                leftSection={
                                    stepDone ? <IconCircleCheck size={12} /> : undefined
                                }
                                id={`walkthrough-tab-${i}`}
                            >
                                {label}
                            </Button>
                        );
                    })}
                </Group>

                {/* Step content */}
                {activeStep === 0 && (
                    <SyllabusStep
                        hasCourseStructure={hasCourseStructure}
                        onOpen={openSyllabusImport}
                        onNext={() => setActiveStep(1)}
                    />
                )}
                {activeStep === 1 && (
                    <ConnectStep
                        hasConnections={hasConnections}
                        onBack={() => setActiveStep(0)}
                        onNext={() => setActiveStep(2)}
                        onCloseAndConnect={onCloseAndConnect}
                    />
                )}
                {activeStep === 2 && (
                    <UploadDataStep
                        hasUploadedData={hasUploadedData}
                        onOpen={openUploadData}
                        onBack={() => setActiveStep(1)}
                    />
                )}
                {activeStep === 3 && <CompletedView onClose={handleFinish} />}

                {/* Footer */}
                {activeStep < 3 && completedCount === STEPS.length && (
                    <Group justify="center" pt="xs">
                        <Button
                            leftSection={<IconCircleCheck size={16} />}
                            color="teal"
                            onClick={() => setActiveStep(3)}
                            id="walkthrough-finish"
                        >
                            Mark Complete
                        </Button>
                    </Group>
                )}
            </Stack>
        </Modal>
    );
}
