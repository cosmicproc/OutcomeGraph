"use client";

import {
    Anchor,
    Badge,
    Button,
    Card,
    Container,
    Grid,
    Group,
    Paper,
    Skeleton,
    Stack,
    Text,
    Title,
} from "@mantine/core";
import { IconBook, IconListCheck, IconTarget } from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
    type Course,
    getCourses,
    getProgramInfo,
    getProgramSettings,
} from "../lib/apiClient";
import { useAuth } from "../lib/AuthContext";

export default function CoursesPage() {
    const { user, loading: authLoading } = useAuth();
    const router = useRouter();
    const [courses, setCourses] = useState<Course[]>([]);
    const [loadingCourses, setLoadingCourses] = useState(true);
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
            } catch (error) {
                console.error("Failed to load lecturers:", error);
            }
        };

        const loadSettings = async () => {
            try {
                await getProgramSettings();
            } catch (error) {
                console.error("Failed to load program settings:", error);
            }
        };

        if (user) {
            void loadCourses();
            void loadLecturers();
            void loadSettings();
        }
    }, [user]);

    const isHead = user?.role === "head";

    const userCourses = useMemo(() => {
        if (!user) return [];
        const filtered = isHead
            ? courses
            : courses.filter((course) => {
                  const courseIdStr = String(course.id);
                  const courseIdNum = parseInt(course.id);
                  return (
                      user.courseIds?.includes(courseIdStr) ||
                      user.courses?.includes(courseIdNum)
                  );
              });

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
                px={{ base: "8%", md: "12%", lg: "15%", xl: "20%" }}
                py="xl"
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

    return (
        <Container
            fluid
            px={{ base: "8%", md: "12%", lg: "15%", xl: "20%" }}
            py="xl"
            className="mt-20"
        >
            <Paper shadow="xs" p="lg" withBorder>
                <Title order={1} mb="xl">
                    All Your Courses
                </Title>
                {loadingCourses ? (
                    <Grid>
                        {[1, 2, 3, 4, 5, 6].map((i) => (
                            <Grid.Col key={i} span={{ base: 12, sm: 6, md: 4 }}>
                                <Skeleton height={150} radius="md" />
                            </Grid.Col>
                        ))}
                    </Grid>
                ) : userCourses.length === 0 ? (
                    <Text c="dimmed" ta="center" py="lg">
                        {isHead ? (
                            "No courses created yet."
                        ) : (
                            <>
                                You have no courses assigned yet.{" "}
                                <Anchor
                                    href={headEmail ? `mailto:${headEmail}` : undefined}
                                >
                                    Contact your department head.
                                </Anchor>
                            </>
                        )}
                    </Text>
                ) : (
                    <Grid>
                        {userCourses.map((course) => (
                            <Grid.Col key={course.id} span={{ base: 12, sm: 6, md: 4 }}>
                                <Card
                                    shadow="sm"
                                    padding="lg"
                                    withBorder
                                    className="cursor-pointer hover:shadow-md transition-shadow h-full flex flex-col"
                                    onClick={() =>
                                        router.push(`/graph?courseId=${course.id}`)
                                    }
                                >
                                    <Group justify="space-between" mb="xs">
                                        <Badge color="blue" variant="light">
                                            {course.department || "General"}
                                        </Badge>
                                        <IconBook
                                            size={20}
                                            color="var(--mantine-color-blue-6)"
                                        />
                                    </Group>

                                    <Text fw={700} size="lg" mb="xs" lineClamp={2}>
                                        {course.code ? `${course.code}: ` : ""}
                                        {course.name}
                                    </Text>

                                    <Stack gap="xs" mb="lg" mt="md">
                                        <Group gap="xs">
                                            <IconTarget
                                                size={16}
                                                color="var(--mantine-color-grape-6)"
                                            />
                                            <Text size="sm" c="dimmed">
                                                {course.course_outcome_count || 0}{" "}
                                                Learning Outcomes
                                            </Text>
                                        </Group>
                                        <Group gap="xs">
                                            <IconListCheck
                                                size={16}
                                                color="var(--mantine-color-blue-6)"
                                            />
                                            <Text size="sm" c="dimmed">
                                                {course.course_content_count || 0}{" "}
                                                Assessment Components
                                            </Text>
                                        </Group>
                                    </Stack>

                                    <Button
                                        variant="light"
                                        fullWidth
                                        mt="auto"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            router.push(`/graph?courseId=${course.id}`);
                                        }}
                                    >
                                        Open Graph
                                    </Button>
                                </Card>
                            </Grid.Col>
                        ))}
                    </Grid>
                )}
            </Paper>
        </Container>
    );
}
