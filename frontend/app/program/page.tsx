"use client";

import {
    Alert,
    Button,
    Container,
    FileInput,
    Group,
    Image as MantineImage,
    Modal,
    Paper,
    Select,
    Stack,
    Table,
    Text,
    TextInput,
    Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
    assignLecturerToCourse,
    Course,
    createCourse,
    createLecturer,
    createProgramOutcome,
    deleteCourse,
    deleteProgramOutcome,
    formatError,
    getCourses,
    getProgramInfo,
    getProgramOutcomes,
    getProgramSettings,
    updateCourse,
    updateProgramSettings,
} from "../lib/apiClient";
import { useAuth } from "../lib/AuthContext";

interface Lecturer {
    id: string;
    name: string;
    username: string;
    role: string;
}

interface ProgramOutcome {
    id: number;
    name: string;
    description?: string;
}

export default function ProgramPage() {
    const { user, loading } = useAuth();
    const router = useRouter();
    const [lecturers, setLecturers] = useState<Lecturer[]>([]);
    const [courses, setCourses] = useState<Course[]>([]);
    const [outcomes, setOutcomes] = useState<ProgramOutcome[]>([]);

    // New lecturer state
    const [newLecturerModalOpen, setNewLecturerModalOpen] = useState(false);
    const [lecturerUsername, setLecturerUsername] = useState("");
    const [lecturerEmail, setLecturerEmail] = useState("");
    const [lecturerName, setLecturerName] = useState("");
    const [lecturerPassword, setLecturerPassword] = useState("");
    const [creatingLecturer, setCreatingLecturer] = useState(false);
    const [lecturerError, setLecturerError] = useState<string | null>(null);

    // Assign lecturer state
    const [assignModalOpen, setAssignModalOpen] = useState(false);
    const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
    const [selectedLecturerId, setSelectedLecturerId] = useState<string | null>(null);
    const [assigningLecturer, setAssigningLecturer] = useState(false);
    const [assignError, setAssignError] = useState<string | null>(null);

    // Edit lecturer state
    const [editLecturerModalOpen, setEditLecturerModalOpen] = useState(false);
    const [editingLecturerId, setEditingLecturerId] = useState<string | null>(null);
    const [editLecturerName, setEditLecturerName] = useState("");
    const [savingLecturer, setSavingLecturer] = useState(false);

    // Course creation/edit state
    const [courseModalOpen, setCourseModalOpen] = useState(false);
    const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
    const [courseCode, setCourseCode] = useState("");
    const [courseName, setCourseName] = useState("");
    const [courseLecturer, setCourseLecturer] = useState<string | null>(null);
    const [creatingCourse, setCreatingCourse] = useState(false);
    const [courseError, setCourseError] = useState<string | null>(null);
    const [deletingCourseId, setDeletingCourseId] = useState<string | null>(null);

    // Program outcome state
    const [outcomeModalOpen, setOutcomeModalOpen] = useState(false);
    const [editingOutcomeId, setEditingOutcomeId] = useState<number | null>(null);
    const [outcomeName, setOutcomeName] = useState("");
    const [creatingOutcome, setCreatingOutcome] = useState(false);
    const [outcomeError, setOutcomeError] = useState<string | null>(null);
    const [deletingOutcomeId, setDeletingOutcomeId] = useState<number | null>(null);

    // Program settings state
    const [programSettingsModalOpen, setProgramSettingsModalOpen] = useState(false);
    const [programUniversity, setProgramUniversity] = useState("");
    const [programDepartment, setProgramDepartment] = useState("");
    const [programLogo, setProgramLogo] = useState("");
    const [savingProgramSettings, setSavingProgramSettings] = useState(false);
    const [programSettingsError, setProgramSettingsError] = useState<string | null>(
        null,
    );

    // Delete confirmation state
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
    const [deleteItemType, setDeleteItemType] = useState<
        "lecturer" | "course" | "outcome" | null
    >(null);
    const [deleteItemId, setDeleteItemId] = useState<string | number | null>(null);
    const [deleteItemName, setDeleteItemName] = useState("");

    const getAuthHeaders = () => {
        const token = localStorage.getItem("token");
        return {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Token ${token}` } : {}),
        };
    };

    const loadData = async () => {
        try {
            // Load program settings separately with fallback
            let programSettings = { university: "", department: "", school_logo: "" };
            try {
                programSettings = await getProgramSettings();
            } catch (error) {
                console.warn("Program settings not found, using defaults:", error);
            }

            const [lecturesData, outcomesData, coursesData] = await Promise.all([
                getProgramInfo(),
                getProgramOutcomes(),
                getCourses(),
            ]);

            // Transform lecturers to match Lecturer interface
            const transformedLecturers = lecturesData.lecturers.map(
                (l: {
                    id: string;
                    username: string;
                    first_name?: string;
                    last_name?: string;
                    role: string;
                }) => ({
                    id: l.id,
                    username: l.username,
                    name:
                        l.first_name && l.last_name
                            ? `${l.first_name} ${l.last_name}`
                            : l.username,
                    role: l.role,
                }),
            );

            setLecturers(transformedLecturers);
            setOutcomes(outcomesData);
            setProgramUniversity(programSettings.university);
            setProgramDepartment(programSettings.department);
            setProgramLogo(programSettings.school_logo || "");
            setCourses(coursesData);
        } catch (error) {
            console.error("Failed to load data:", error);
            notifications.show({
                title: "Error",
                message: `Failed to load data: ${error instanceof Error ? error.message : "Unknown error"}`,
                color: "red",
            });
        }
    };

    useEffect(() => {
        if (!loading) {
            if (!user || user.role !== "head") {
                router.push("/");
                return;
            }
            // eslint-disable-next-line react-hooks/set-state-in-effect
            void loadData();
        }
    }, [user, loading, router]);

    const openEditLecturer = (lecturer: Lecturer) => {
        setEditingLecturerId(lecturer.id);
        setEditLecturerName(lecturer.name);
        setEditLecturerModalOpen(true);
    };

    const handleUpdateLecturer = async () => {
        if (!editingLecturerId) return;
        try {
            setSavingLecturer(true);
            const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

            const response = await fetch(
                `${API_URL}/api/users/${editingLecturerId}/update/`,
                {
                    method: "PUT",
                    headers: getAuthHeaders(),
                    credentials: "include",
                    body: JSON.stringify({
                        first_name: editLecturerName.split(" ")[0] || editLecturerName,
                        last_name: editLecturerName.split(" ").slice(1).join(" ") || "",
                    }),
                },
            );

            if (!response.ok) {
                throw new Error("Failed to update lecturer");
            }

            setLecturers((prev) =>
                prev.map((l) =>
                    l.id === editingLecturerId ? { ...l, name: editLecturerName } : l,
                ),
            );
            setEditLecturerModalOpen(false);

            notifications.show({
                title: "Success",
                message: "Lecturer updated successfully",
                color: "green",
            });
        } catch (error) {
            notifications.show({
                title: "Error",
                message: `Failed to update lecturer: ${error instanceof Error ? error.message : "Unknown error"}`,
                color: "red",
            });
        } finally {
            setSavingLecturer(false);
        }
    };

    const handleDeleteLecturer = (lecturer: Lecturer) => {
        setDeleteItemType("lecturer");
        setDeleteItemId(lecturer.id);
        setDeleteItemName(lecturer.name);
        setDeleteConfirmOpen(true);
    };

    const handleDeleteCourse = (course: Course) => {
        setDeleteItemType("course");
        setDeleteItemId(course.id);
        setDeleteItemName(course.name);
        setDeleteConfirmOpen(true);
    };

    const handleDeleteOutcome = (outcome: ProgramOutcome) => {
        setDeleteItemType("outcome");
        setDeleteItemId(outcome.id);
        setDeleteItemName(outcome.name);
        setDeleteConfirmOpen(true);
    };

    const handleConfirmDelete = async () => {
        if (!deleteItemType || deleteItemId === null) return;

        try {
            if (deleteItemType === "lecturer") {
                const API_URL =
                    process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
                const response = await fetch(
                    `${API_URL}/api/users/delete_user/${deleteItemId}/`,
                    {
                        method: "DELETE",
                        headers: getAuthHeaders(),
                        credentials: "include",
                    },
                );

                if (!response.ok) {
                    throw new Error("Failed to delete lecturer");
                }
                await loadData();
            } else if (deleteItemType === "course") {
                setDeletingCourseId(deleteItemId as string);
                await deleteCourse(deleteItemId as string);
                setCourses((prev) =>
                    prev.filter((c) => c.id !== (deleteItemId as string)),
                );
            } else if (deleteItemType === "outcome") {
                setDeletingOutcomeId(deleteItemId as number);
                await deleteProgramOutcome(deleteItemId as number);
                await loadData();
            }

            notifications.show({
                title: "Success",
                message: `${deleteItemType.charAt(0).toUpperCase() + deleteItemType.slice(1)} deleted successfully`,
                color: "green",
            });
        } catch (error) {
            notifications.show({
                title: "Error",
                message: `Failed to delete ${deleteItemType}: ${error instanceof Error ? error.message : "Unknown error"}`,
                color: "red",
            });
        } finally {
            setDeleteConfirmOpen(false);
            setDeleteItemType(null);
            setDeleteItemId(null);
            setDeleteItemName("");
            setDeletingCourseId(null);
            setDeletingOutcomeId(null);
        }
    };

    const openEditCourse = (course: Course) => {
        setEditingCourseId(course.id);
        setCourseCode(course.code || "");
        setCourseName(course.name);
        setCourseLecturer(course.lecturer || null);
        setCourseModalOpen(true);
    };

    const handleCreateOrUpdateCourse = async () => {
        setCourseError(null);

        if (!courseCode.trim()) {
            setCourseError("Course code is required");
            return;
        }

        if (courseCode.length > 10) {
            setCourseError("Course code must be 10 characters or less");
            return;
        }

        if (!courseName.trim()) {
            setCourseError("Course name is required");
            return;
        }

        try {
            setCreatingCourse(true);

            if (editingCourseId) {
                const updatedCourse = await updateCourse(editingCourseId, {
                    code: courseCode,
                    name: courseName,
                    lecturer_id: courseLecturer,
                });

                setCourses((prev) =>
                    prev.map((c) => (c.id === editingCourseId ? updatedCourse : c)),
                );

                notifications.show({
                    title: "Success",
                    message: "Course updated successfully",
                    color: "green",
                });
            } else {
                const newCourse = await createCourse({
                    code: courseCode,
                    name: courseName,
                    lecturer_id: courseLecturer || user?.id,
                    university: user?.university || undefined,
                    department: user?.department || undefined,
                });

                setCourses((prev) => [...prev, newCourse]);

                notifications.show({
                    title: "Success",
                    message: "Course created successfully",
                    color: "green",
                });
            }

            setCourseModalOpen(false);
            setCourseCode("");
            setCourseName("");
            setEditingCourseId(null);
        } catch (error) {
            setCourseError(
                error instanceof Error ? error.message : "Failed to save course",
            );
        } finally {
            setCreatingCourse(false);
        }
    };

    const openEditOutcome = (outcome: ProgramOutcome) => {
        setEditingOutcomeId(outcome.id);
        setOutcomeName(outcome.name);
        setOutcomeModalOpen(true);
    };

    const handleCreateOrUpdateOutcome = async () => {
        if (!outcomeName.trim()) {
            setOutcomeError("Outcome name cannot be empty");
            return;
        }

        setCreatingOutcome(true);
        setOutcomeError(null);

        try {
            if (editingOutcomeId) {
                const API_URL =
                    process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
                const response = await fetch(
                    `${API_URL}/api/outcomegraph/update_program_outcome/`,
                    {
                        method: "PUT",
                        headers: getAuthHeaders(),
                        credentials: "include",
                        body: JSON.stringify({
                            id: editingOutcomeId,
                            name: outcomeName,
                        }),
                    },
                );

                if (!response.ok) {
                    const errorData = await response.json();
                    throw new Error(errorData.detail || "Failed to update outcome");
                }

                notifications.show({
                    title: "Success",
                    message: "Program outcome updated successfully",
                    color: "green",
                });
            } else {
                // This creates the program outcome via the API which also creates the graph node
                await createProgramOutcome(outcomeName);

                notifications.show({
                    title: "Success",
                    message: "Program outcome created successfully",
                    color: "green",
                });
            }

            setOutcomeName("");
            setEditingOutcomeId(null);
            setOutcomeModalOpen(false);
            await loadData();
        } catch (error) {
            setOutcomeError(
                error instanceof Error ? error.message : "Failed to save outcome",
            );
        } finally {
            setCreatingOutcome(false);
        }
    };

    const handleCreateLecturer = async () => {
        if (!lecturerUsername.trim() || !lecturerEmail.trim() || !lecturerName.trim()) {
            setLecturerError("All fields are required");
            return;
        }

        setCreatingLecturer(true);
        setLecturerError(null);

        try {
            await createLecturer({
                username: lecturerUsername,
                email: lecturerEmail,
                name: lecturerName,
                password: lecturerPassword,
                university: user?.university || "",
                department: user?.department || "",
            });
            setLecturerUsername("");
            setLecturerEmail("");
            setLecturerName("");
            setLecturerPassword("");
            setNewLecturerModalOpen(false);
            await loadData();

            notifications.show({
                title: "Success",
                message: "Lecturer created successfully",
                color: "green",
            });
        } catch (error) {
            const msg = formatError(error);
            setLecturerError(msg);
        } finally {
            setCreatingLecturer(false);
        }
    };

    const handleAssignLecturer = async () => {
        if (!selectedCourseId || !selectedLecturerId) {
            setAssignError("Please select both course and lecturer");
            return;
        }

        setAssigningLecturer(true);
        setAssignError(null);

        try {
            await assignLecturerToCourse(selectedCourseId, selectedLecturerId);

            const courseNameFound =
                courses.find((c) => c.id === selectedCourseId)?.name || "Course";
            const lecturerNameFound =
                lecturers.find((l) => l.id === selectedLecturerId)?.name || "Lecturer";

            setSelectedCourseId(null);
            setSelectedLecturerId(null);
            setAssignModalOpen(false);
            await loadData();

            notifications.show({
                title: "Lecturer Assigned",
                message: `${lecturerNameFound} has been assigned to ${courseNameFound}`,
                color: "green",
                autoClose: 4000,
            });
        } catch (error) {
            setAssignError(
                error instanceof Error ? error.message : "Failed to assign lecturer",
            );

            notifications.show({
                title: "Assignment Failed",
                message:
                    error instanceof Error
                        ? error.message
                        : "Failed to assign lecturer to course",
                color: "red",
            });
        } finally {
            setAssigningLecturer(false);
        }
    };

    const handleUpdateProgramSettings = async () => {
        if (!programUniversity.trim() || !programDepartment.trim()) {
            setProgramSettingsError("University and department are required");
            return;
        }

        setSavingProgramSettings(true);
        setProgramSettingsError(null);

        try {
            await updateProgramSettings(
                programUniversity,
                programDepartment,
                programLogo,
            );
            setProgramSettingsModalOpen(false);
            await loadData();

            notifications.show({
                title: "Settings Saved",
                message: `Program settings updated successfully.`,
                color: "green",
                autoClose: 4000,
            });
        } catch (error) {
            setProgramSettingsError(
                error instanceof Error
                    ? error.message
                    : "Failed to update program settings",
            );

            notifications.show({
                title: "Save Failed",
                message:
                    error instanceof Error
                        ? error.message
                        : "Failed to update program settings",
                color: "red",
            });
        } finally {
            setSavingProgramSettings(false);
        }
    };

    const handleLogoUpload = (file: File | null) => {
        if (!file) {
            setProgramLogo("");
            return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
            setProgramLogo(reader.result as string);
        };
        reader.readAsDataURL(file);
    };

    return (
        <Container size="md" className="py-10 mt-20 min-w-[40em]">
            <Paper shadow="xs" p="md" withBorder>
                <Title order={2}>Program Management</Title>

                <Group mb="md" mt="md">
                    <Button
                        variant="light"
                        color="grape"
                        onClick={() => setProgramSettingsModalOpen(true)}
                    >
                        Program Settings
                    </Button>
                </Group>

                <Title order={4} mb="md" mt="xl">
                    Courses
                </Title>
                <Group mb="lg">
                    <Button
                        onClick={() => {
                            setEditingCourseId(null);
                            setCourseCode("");
                            setCourseName("");
                            setCourseModalOpen(true);
                        }}
                        variant="light"
                    >
                        Add Course
                    </Button>
                </Group>

                <Table mb="xl">
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Code</Table.Th>
                            <Table.Th>Name</Table.Th>
                            <Table.Th>Lecturer</Table.Th>
                            <Table.Th ta="right">Actions</Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {courses.length === 0 ? (
                            <Table.Tr>
                                <Table.Td colSpan={4} className="text-center">
                                    <Text c="dimmed">No courses created yet</Text>
                                </Table.Td>
                            </Table.Tr>
                        ) : (
                            courses.map((course) => (
                                <Table.Tr key={course.id}>
                                    <Table.Td>{course.code || "-"}</Table.Td>
                                    <Table.Td>
                                        {course.name.length > 50
                                            ? `${course.name.slice(0, 50)}...`
                                            : course.name}
                                    </Table.Td>
                                    <Table.Td>{course.lecturer_name || "-"}</Table.Td>
                                    <Table.Td>
                                        <Group gap="xs" justify="flex-end">
                                            <Button
                                                size="xs"
                                                variant="light"
                                                color="blue"
                                                onClick={() =>
                                                    router.push(
                                                        `/graph?courseId=${course.id}`,
                                                    )
                                                }
                                            >
                                                Graph
                                            </Button>
                                            <Button
                                                size="xs"
                                                variant="light"
                                                onClick={() => openEditCourse(course)}
                                            >
                                                Edit
                                            </Button>
                                            <Button
                                                size="xs"
                                                variant="light"
                                                color="red"
                                                onClick={() =>
                                                    handleDeleteCourse(course)
                                                }
                                                loading={deletingCourseId === course.id}
                                            >
                                                Delete
                                            </Button>
                                        </Group>
                                    </Table.Td>
                                </Table.Tr>
                            ))
                        )}
                    </Table.Tbody>
                </Table>

                <Title order={4} mb="md" mt="xl">
                    Lecturers
                </Title>
                <Group mb="lg">
                    <Button
                        onClick={() => setNewLecturerModalOpen(true)}
                        variant="light"
                    >
                        Add Lecturer
                    </Button>
                </Group>

                <Table mb="xl">
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Name</Table.Th>
                            <Table.Th>Username</Table.Th>
                            <Table.Th ta="right">Actions</Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {lecturers.map((lecturer) => (
                            <Table.Tr key={lecturer.id}>
                                <Table.Td>{lecturer.name}</Table.Td>
                                <Table.Td>{lecturer.username}</Table.Td>
                                <Table.Td>
                                    <Group gap="xs" justify="flex-end">
                                        <Button
                                            size="xs"
                                            variant="light"
                                            onClick={() => openEditLecturer(lecturer)}
                                        >
                                            Edit
                                        </Button>
                                        {lecturer.role !== "department_head" && (
                                            <Button
                                                size="xs"
                                                variant="light"
                                                color="red"
                                                onClick={() =>
                                                    handleDeleteLecturer(lecturer)
                                                }
                                            >
                                                Delete
                                            </Button>
                                        )}
                                    </Group>
                                </Table.Td>
                            </Table.Tr>
                        ))}
                    </Table.Tbody>
                </Table>

                <Title order={4} mb="md" mt="xl">
                    Program Outcomes
                </Title>
                <Group mb="lg">
                    <Button
                        onClick={() => {
                            setEditingOutcomeId(null);
                            setOutcomeName("");
                            setOutcomeModalOpen(true);
                        }}
                        variant="light"
                    >
                        Add Outcome
                    </Button>
                </Group>

                <Table mb="xl">
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Name</Table.Th>
                            <Table.Th ta="right">Actions</Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {outcomes.length === 0 ? (
                            <Table.Tr>
                                <Table.Td colSpan={2} className="text-center">
                                    <Text c="dimmed">
                                        No program outcomes created yet
                                    </Text>
                                </Table.Td>
                            </Table.Tr>
                        ) : (
                            outcomes.map((outcome) => (
                                <Table.Tr key={outcome.id}>
                                    <Table.Td>{outcome.name}</Table.Td>
                                    <Table.Td>
                                        <Group gap="xs" justify="flex-end">
                                            <Button
                                                size="xs"
                                                variant="light"
                                                onClick={() => openEditOutcome(outcome)}
                                            >
                                                Edit
                                            </Button>
                                            <Button
                                                size="xs"
                                                variant="light"
                                                color="red"
                                                onClick={() =>
                                                    handleDeleteOutcome(outcome)
                                                }
                                                loading={
                                                    deletingOutcomeId === outcome.id
                                                }
                                            >
                                                Delete
                                            </Button>
                                        </Group>
                                    </Table.Td>
                                </Table.Tr>
                            ))
                        )}
                    </Table.Tbody>
                </Table>
            </Paper>

            {/* Edit Lecturer Modal */}
            <Modal
                opened={editLecturerModalOpen}
                onClose={() => setEditLecturerModalOpen(false)}
                title="Edit Lecturer"
                centered
            >
                <TextInput
                    label="Name"
                    value={editLecturerName}
                    onChange={(e) => setEditLecturerName(e.currentTarget.value)}
                    mb="md"
                />
                <Group justify="flex-end">
                    <Button
                        variant="default"
                        onClick={() => setEditLecturerModalOpen(false)}
                    >
                        Cancel
                    </Button>
                    <Button onClick={handleUpdateLecturer} loading={savingLecturer}>
                        Save
                    </Button>
                </Group>
            </Modal>

            {/* Create/Edit Course Modal */}
            <Modal
                opened={courseModalOpen}
                onClose={() => setCourseModalOpen(false)}
                title={editingCourseId ? "Edit Course" : "Create New Course"}
                centered
            >
                {courseError && (
                    <Text c="red" size="sm" mb="md">
                        {courseError}
                    </Text>
                )}
                <TextInput
                    label="Course Code (max 10 chars)"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.currentTarget.value)}
                    mb="md"
                    placeholder="e.g. CSE101"
                    maxLength={10}
                    rightSection={
                        <Text size="xs" c="dimmed">{`${courseCode.length}/10`}</Text>
                    }
                />
                <TextInput
                    label="Course Name (max 100 chars)"
                    value={courseName}
                    onChange={(e) => setCourseName(e.currentTarget.value)}
                    mb="md"
                    placeholder="Enter course name"
                    maxLength={100}
                    rightSection={
                        <Text size="xs" c="dimmed">{`${courseName.length}/100`}</Text>
                    }
                />
                <Select
                    label="Assigned Lecturer"
                    placeholder="Select a lecturer"
                    data={lecturers.map((l) => ({
                        value: l.id,
                        label: l.name,
                    }))}
                    value={courseLecturer}
                    onChange={setCourseLecturer}
                    clearable
                    searchable
                    mb="md"
                />
                <Group justify="flex-end">
                    <Button
                        variant="default"
                        onClick={() => setCourseModalOpen(false)}
                        disabled={creatingCourse}
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={handleCreateOrUpdateCourse}
                        loading={creatingCourse}
                    >
                        {editingCourseId ? "Update" : "Create"}
                    </Button>
                </Group>
            </Modal>

            {/* Create/Edit Outcome Modal */}
            <Modal
                opened={outcomeModalOpen}
                onClose={() => setOutcomeModalOpen(false)}
                title={
                    editingOutcomeId ? "Edit Program Outcome" : "Create Program Outcome"
                }
                centered
            >
                {outcomeError && (
                    <Text c="red" size="sm" mb="md">
                        {outcomeError}
                    </Text>
                )}
                <TextInput
                    label="Outcome Name"
                    value={outcomeName}
                    onChange={(e) => setOutcomeName(e.currentTarget.value)}
                    mb="md"
                    placeholder="Enter outcome name"
                    autoFocus
                />
                <Group justify="flex-end">
                    <Button
                        variant="default"
                        onClick={() => setOutcomeModalOpen(false)}
                        disabled={creatingOutcome}
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={handleCreateOrUpdateOutcome}
                        loading={creatingOutcome}
                    >
                        {editingOutcomeId ? "Update" : "Create"}
                    </Button>
                </Group>
            </Modal>

            {/* Create Lecturer Modal */}
            <Modal
                opened={newLecturerModalOpen}
                onClose={() => setNewLecturerModalOpen(false)}
                title="Create New Lecturer"
                centered
            >
                {lecturerError && (
                    <Alert color="red" mb="md" variant="light">
                        {lecturerError}
                    </Alert>
                )}
                <TextInput
                    label="Username"
                    value={lecturerUsername}
                    onChange={(e) => setLecturerUsername(e.currentTarget.value)}
                    mb="md"
                    placeholder="Enter username"
                    required
                />
                <TextInput
                    label="Email"
                    value={lecturerEmail}
                    onChange={(e) => setLecturerEmail(e.currentTarget.value)}
                    mb="md"
                    placeholder="Enter email"
                    type="email"
                    required
                />
                <TextInput
                    label="Full Name"
                    value={lecturerName}
                    onChange={(e) => setLecturerName(e.currentTarget.value)}
                    mb="md"
                    placeholder="Enter full name"
                    required
                />
                <TextInput
                    label="Password"
                    value={lecturerPassword}
                    onChange={(e) => setLecturerPassword(e.currentTarget.value)}
                    mb="md"
                    placeholder="Enter password (optional)"
                    type="password"
                    description="If left blank, the lecturer must use 'Forgot Password' to set one."
                />
                <Group justify="flex-end">
                    <Button
                        variant="default"
                        onClick={() => setNewLecturerModalOpen(false)}
                        disabled={creatingLecturer}
                    >
                        Cancel
                    </Button>
                    <Button onClick={handleCreateLecturer} loading={creatingLecturer}>
                        Create
                    </Button>
                </Group>
            </Modal>

            {/* Assign Lecturer Modal */}
            <Modal
                opened={assignModalOpen}
                onClose={() => setAssignModalOpen(false)}
                title="Assign Lecturer to Course"
                centered
            >
                {assignError && (
                    <Text c="red" size="sm" mb="md">
                        {assignError}
                    </Text>
                )}
                <Select
                    label="Course"
                    placeholder="Select a course"
                    data={courses.map((c) => ({ value: c.id, label: c.name }))}
                    value={selectedCourseId || ""}
                    onChange={setSelectedCourseId}
                    mb="md"
                />
                <Select
                    label="Lecturer"
                    placeholder="Select a lecturer"
                    data={lecturers.map((l) => ({
                        value: l.id,
                        label: l.name,
                    }))}
                    value={selectedLecturerId || ""}
                    onChange={setSelectedLecturerId}
                    mb="md"
                />
                <Group justify="flex-end">
                    <Button
                        variant="default"
                        onClick={() => setAssignModalOpen(false)}
                        disabled={assigningLecturer}
                    >
                        Cancel
                    </Button>
                    <Button onClick={handleAssignLecturer} loading={assigningLecturer}>
                        Assign
                    </Button>
                </Group>
            </Modal>

            {/* Program Settings Modal */}
            <Modal
                opened={programSettingsModalOpen}
                onClose={() => setProgramSettingsModalOpen(false)}
                title="Program Settings"
                centered
            >
                <Stack>
                    {programSettingsError && (
                        <Text c="red" size="sm">
                            {programSettingsError}
                        </Text>
                    )}
                    <TextInput
                        label="University"
                        value={programUniversity}
                        onChange={(e) => setProgramUniversity(e.currentTarget.value)}
                        placeholder="Enter university name"
                    />
                    <TextInput
                        label="Department"
                        value={programDepartment}
                        onChange={(e) => setProgramDepartment(e.currentTarget.value)}
                        placeholder="Enter department name"
                    />
                    <FileInput
                        label="School Logo"
                        placeholder="Select image"
                        accept="image/*"
                        onChange={handleLogoUpload}
                        clearable
                        description="Note: Logo should be a square for optimal display."
                    />
                    {programLogo && (
                        <Stack gap="xs">
                            <Group justify="space-between" align="center">
                                <Text size="sm" fw={500}>
                                    Logo Preview:
                                </Text>
                                <Button
                                    variant="subtle"
                                    color="red"
                                    size="xs"
                                    onClick={() => setProgramLogo("")}
                                >
                                    Remove Logo
                                </Button>
                            </Group>
                            <MantineImage
                                src={programLogo}
                                alt="School Logo"
                                h={100}
                                w="auto"
                                fit="contain"
                                radius="md"
                            />
                        </Stack>
                    )}
                    <Group justify="flex-end" mt="md">
                        <Button
                            variant="default"
                            onClick={() => setProgramSettingsModalOpen(false)}
                            disabled={savingProgramSettings}
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={handleUpdateProgramSettings}
                            loading={savingProgramSettings}
                        >
                            Save Settings
                        </Button>
                    </Group>
                </Stack>
            </Modal>

            {/* Delete Confirmation Modal */}
            <Modal
                opened={deleteConfirmOpen}
                onClose={() => setDeleteConfirmOpen(false)}
                title={`Delete ${deleteItemType}`}
                centered
            >
                <Text mb="lg">
                    Are you sure you want to delete the {deleteItemType} &quot;
                    {deleteItemName}&quot;? This action cannot be undone.
                </Text>
                <Group justify="flex-end">
                    <Button
                        variant="default"
                        onClick={() => setDeleteConfirmOpen(false)}
                    >
                        Cancel
                    </Button>
                    <Button color="red" onClick={handleConfirmDelete}>
                        Delete
                    </Button>
                </Group>
            </Modal>
        </Container>
    );
}
