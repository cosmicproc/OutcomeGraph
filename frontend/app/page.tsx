"use client";

import {
    Anchor,
    Badge,
    Box,
    Button,
    Card,
    Container,
    Grid,
    Group,
    Image as MantineImage,
    Paper,
    Progress,
    Skeleton,
    Stack,
    Text,
    Title,
} from "@mantine/core";
import { IconBook, IconChartBar, IconListCheck, IconTarget } from "@tabler/icons-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
    calculateStudentResults,
    type Course,
    getCourses,
    getProgramInfo,
    getProgramOutcomes,
    getProgramSettings,
    type User,
} from "./lib/apiClient";
import { useAuth } from "./lib/AuthContext";

interface ProgramOutcomeScore {
    id: number;
    name: string;
    calculated_score: number | null;
}

export default function Home() {
    const { user, loading: authLoading } = useAuth();
    const router = useRouter();
    const [courses, setCourses] = useState<Course[]>([]);
    const [loadingCourses, setLoadingCourses] = useState(true);
    const [lecturers, setLecturers] = useState<User[]>([]);
    const [schoolLogo, setSchoolLogo] = useState("");
    const [totalProgramOutcomes, setTotalProgramOutcomes] = useState(0);
    const [programOutcomeScores, setProgramOutcomeScores] = useState<
        ProgramOutcomeScore[]
    >([]);
    const [loadingScores, setLoadingScores] = useState(true);
    const [headEmail, setHeadEmail] = useState("");

    useEffect(() => {
        const loadCourses = async () => {
            try {
                const data = await getCourses();
                setCourses(data);
            } catch (error) {
                console.error("Failed to load courses:", error);
            } finally {
                setLoadingCourses(false);
            }
        };

        const loadLecturers = async () => {
            try {
                const data = await getProgramInfo();
                const head = data.lecturers.find((l) => l.role === "head");
                if (head) setHeadEmail(head.email || "");
                setLecturers(data.lecturers.filter((l) => l.role === "lecturer"));
            } catch (error) {
                console.error("Failed to load lecturers:", error);
            }
        };

        const loadSettings = async () => {
            try {
                const settings = await getProgramSettings();
                setSchoolLogo(settings.school_logo || "");
            } catch (error) {
                console.error("Failed to load program settings:", error);
            }
        };

        const loadOutcomes = async () => {
            try {
                const outcomes = await getProgramOutcomes();
                setTotalProgramOutcomes(outcomes.length);

                // Also fetch global scores
                const results = await calculateStudentResults("__all__");
                setProgramOutcomeScores(results.program_outcomes);
            } catch (error) {
                console.error("Failed to load outcomes/scores:", error);
            } finally {
                setLoadingScores(false);
            }
        };

        if (user) {
            void loadCourses();
            void loadLecturers();
            void loadSettings();
            void loadOutcomes();
        }
    }, [user]);

    const isHead = user?.role === "head";

    // Filter courses for lecturers based on their assigned course IDs
    const userCourses = useMemo(() => {
        if (!user) return [];
        const filtered = isHead
            ? courses
            : courses.filter((course) => {
                  // Check if course.id matches any of user's courseIds or courses
                  const courseIdStr = String(course.id);
                  const courseIdNum = parseInt(course.id);
                  return (
                      user.courseIds?.includes(courseIdStr) ||
                      user.courses?.includes(courseIdNum)
                  );
              });

        // Sort by recently accessed
        if (typeof localStorage === "undefined") return filtered;
        const recentRaw = localStorage.getItem("recentlyAccessedCourses");
        if (!recentRaw) return filtered;

        try {
            const recentIds: string[] = JSON.parse(recentRaw);
            return [...filtered].sort((a, b) => {
                const idxA = recentIds.indexOf(String(a.id));
                const idxB = recentIds.indexOf(String(b.id));

                if (idxA !== -1 && idxB !== -1) return idxA - idxB;
                if (idxA !== -1) return -1;
                if (idxB !== -1) return 1;
                return 0;
            });
        } catch (e) {
            console.error("Failed to parse recently accessed courses", e);
            return filtered;
        }
    }, [courses, isHead, user]);

    if (authLoading || !user) {
        return (
            <Container
                fluid
                py="xl"
                px={{ base: "8%", md: "14%", lg: "18%", xl: "22%" }}
                className="mt-20"
            >
                <Skeleton height={200} mb="xl" />
                <Grid>
                    {[1, 2, 3, 4].map((i) => (
                        <Grid.Col key={i} span={{ base: 12, sm: 6, md: 3 }}>
                            <Skeleton height={120} />
                        </Grid.Col>
                    ))}
                </Grid>
            </Container>
        );
    }

    const displayedCourses = userCourses.slice(0, 3);

    return (
        <Container
            fluid
            py="xl"
            px={{ base: "8%", md: "14%", lg: "18%", xl: "22%" }}
            className="mt-20"
        >
            {/* Hero Section */}
            <Paper shadow="xs" p="xl" mb="xl" withBorder className="bg-slate-50">
                <Grid align="center">
                    <Grid.Col span={{ base: 12, md: 8 }}>
                        <Group gap="xs" mb="xs">
                            {user.role === "head" ? (
                                <Badge color="grape" variant="light">
                                    Department Head
                                </Badge>
                            ) : (
                                <Badge color="blue" variant="light">
                                    Lecturer
                                </Badge>
                            )}
                        </Group>
                        <Title order={1} mb="sm">
                            {(user.first_name || "").trim() ||
                            (user.last_name || "").trim()
                                ? `Hello, ${user.first_name || ""} ${user.last_name || ""}`.trim()
                                : `Hello, ${user.username}`}
                        </Title>
                        <Text c="dimmed" size="lg" mb="xl">
                            {isHead
                                ? "Manage your department's academic mapping and outcomes."
                                : "Manage your courses and track student performance against outcomes."}
                        </Text>
                        <Group>
                            {isHead && (
                                <Button
                                    variant="outline"
                                    color="grape"
                                    onClick={() => router.push("/program")}
                                >
                                    Manage Program
                                </Button>
                            )}
                            <Button
                                variant="filled"
                                color="blue"
                                onClick={() => router.push("/graph")}
                            >
                                View Program Graph
                            </Button>
                        </Group>
                    </Grid.Col>
                    <Grid.Col
                        span={{ base: 12, md: 4 }}
                        className="flex justify-center"
                    >
                        {schoolLogo ? (
                            <div
                                style={{
                                    width: "100%",
                                    maxWidth: 170,
                                    borderRadius: 100,
                                    backgroundColor: "var(--mantine-color-gray-2)",
                                    padding: 20,
                                    aspectRatio: "1/1",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    overflow: "hidden",
                                }}
                            >
                                <MantineImage
                                    src={schoolLogo}
                                    alt="School Logo"
                                    fit="contain"
                                    className="opacity-90 w-full h-full"
                                />
                            </div>
                        ) : (
                            <Image
                                src="/outcomegraph.png"
                                alt="Dashboard Illustration"
                                width={200}
                                height={200}
                                className="opacity-80"
                            />
                        )}
                    </Grid.Col>
                </Grid>
            </Paper>

            <Grid mb="xl">
                {/* Courses Section */}
                <Grid.Col span={{ base: 12, md: 6 }}>
                    <Paper shadow="xs" p="lg" withBorder h="100%">
                        <Group justify="space-between" mb="md">
                            <Title order={2}>Recent Courses</Title>
                            {userCourses.length > 3 && (
                                <Button
                                    variant="subtle"
                                    size="xs"
                                    onClick={() => router.push("/courses")}
                                >
                                    View All
                                </Button>
                            )}
                        </Group>
                        {loadingCourses ? (
                            <Stack gap="md">
                                {[1, 2, 3].map((i) => (
                                    <Skeleton key={i} height={100} radius="md" />
                                ))}
                            </Stack>
                        ) : userCourses.length === 0 ? (
                            <Text c="dimmed" ta="center" py="lg">
                                {isHead ? (
                                    "No courses created yet. Go to Program Management to add courses."
                                ) : (
                                    <>
                                        You have no courses assigned yet.{" "}
                                        <Anchor
                                            href={
                                                headEmail
                                                    ? `mailto:${headEmail}`
                                                    : undefined
                                            }
                                        >
                                            Contact your department head.
                                        </Anchor>
                                    </>
                                )}
                            </Text>
                        ) : (
                            <Stack gap="md">
                                {displayedCourses.map((course) => (
                                    <Card
                                        key={course.id}
                                        shadow="sm"
                                        padding="md"
                                        withBorder
                                        className="cursor-pointer hover:shadow-md transition-shadow"
                                        onClick={() =>
                                            router.push(`/graph?courseId=${course.id}`)
                                        }
                                    >
                                        <Group justify="space-between" mb="xs">
                                            <Text fw={500} lineClamp={1}>
                                                {course.code ? `${course.code}: ` : ""}
                                                {course.name.length > 50
                                                    ? `${course.name.slice(0, 50)}...`
                                                    : course.name}
                                            </Text>
                                            <IconBook
                                                size={18}
                                                color="var(--mantine-color-blue-6)"
                                            />
                                        </Group>
                                        {course.department && (
                                            <Text size="xs" c="dimmed" mb="xs">
                                                {course.department}
                                            </Text>
                                        )}

                                        <Group gap="lg" mt="xs" mb="sm">
                                            <Group gap={4}>
                                                <IconTarget
                                                    size={14}
                                                    color="var(--mantine-color-grape-6)"
                                                />
                                                <Text size="xs" c="dimmed">
                                                    {course.course_outcome_count || 0}{" "}
                                                    Outcomes
                                                </Text>
                                            </Group>
                                            <Group gap={4}>
                                                <IconListCheck
                                                    size={14}
                                                    color="var(--mantine-color-blue-6)"
                                                />
                                                <Text size="xs" c="dimmed">
                                                    {course.course_content_count || 0}{" "}
                                                    Components
                                                </Text>
                                            </Group>
                                        </Group>
                                        <Button
                                            variant="light"
                                            size="xs"
                                            fullWidth
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                router.push(
                                                    `/graph?courseId=${course.id}`,
                                                );
                                            }}
                                        >
                                            View Graph
                                        </Button>
                                    </Card>
                                ))}
                            </Stack>
                        )}
                    </Paper>
                </Grid.Col>

                {/* Program Performance Section */}
                <Grid.Col span={{ base: 12, md: 6 }}>
                    <Paper shadow="xs" p="lg" withBorder h="100%">
                        <Group justify="space-between" mb="md">
                            <Title order={2}>Program Performance</Title>
                            <IconChartBar
                                size={24}
                                color="var(--mantine-color-blue-6)"
                            />
                        </Group>
                        <Text size="sm" c="dimmed" mb="md">
                            Overall performance of students against program outcomes,
                            calculated from all your courses.
                        </Text>

                        {loadingScores ? (
                            <Stack gap="sm">
                                {[1, 2, 3, 4].map((i) => (
                                    <Skeleton key={i} height={40} radius="md" />
                                ))}
                            </Stack>
                        ) : programOutcomeScores.length === 0 ? (
                            <Text c="dimmed" ta="center" py="lg">
                                No program outcomes or scores available yet.
                            </Text>
                        ) : (
                            <Stack gap="md">
                                {programOutcomeScores.map((po) => {
                                    const score = po.calculated_score;
                                    const color =
                                        score === null
                                            ? "gray"
                                            : score < 40
                                              ? "red"
                                              : score < 70
                                                ? "orange"
                                                : "green";

                                    return (
                                        <Box key={po.id}>
                                            <Group justify="space-between" mb={4}>
                                                <Text size="sm" fw={500} lineClamp={1}>
                                                    {po.name}
                                                </Text>
                                                <Text size="xs" fw={700} c={color}>
                                                    {score !== null
                                                        ? `${Math.round(score)}%`
                                                        : "-"}
                                                </Text>
                                            </Group>
                                            <Progress
                                                value={score || 0}
                                                color={color}
                                                size="sm"
                                                radius="xl"
                                                striped={score === null}
                                            />
                                        </Box>
                                    );
                                })}
                                <Button
                                    variant="light"
                                    color="blue"
                                    fullWidth
                                    mt="sm"
                                    onClick={() => router.push("/graph")}
                                >
                                    View Full Analysis
                                </Button>
                            </Stack>
                        )}
                    </Paper>
                </Grid.Col>
            </Grid>

            {/* Department Information */}
            <Paper shadow="xs" p="lg" withBorder>
                <Title order={3} mb="md">
                    Department Information
                </Title>
                <Grid>
                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                        <Text size="sm" c="dimmed" mb="xs">
                            University
                        </Text>
                        <Text fw={500}>{user.university || "Not specified"}</Text>
                    </Grid.Col>
                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                        <Text size="sm" c="dimmed" mb="xs">
                            Total Courses
                        </Text>
                        <Text fw={500}>{courses.length}</Text>
                    </Grid.Col>
                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                        <Text size="sm" c="dimmed" mb="xs">
                            Total Lecturers
                        </Text>
                        <Text fw={500}>{lecturers.length}</Text>
                    </Grid.Col>
                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                        <Text size="sm" c="dimmed" mb="xs">
                            Department
                        </Text>
                        <Text fw={500}>{user.department || "Not specified"}</Text>
                    </Grid.Col>
                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                        <Text size="sm" c="dimmed" mb="xs">
                            Total Program Outcomes
                        </Text>
                        <Text fw={500}>{totalProgramOutcomes}</Text>
                    </Grid.Col>
                </Grid>
                {isHead && (
                    <Group mt="md">
                        <Button
                            variant="light"
                            color="grape"
                            onClick={() => router.push("/program")}
                        >
                            Manage Program
                        </Button>
                    </Group>
                )}
            </Paper>
        </Container>
    );
}
