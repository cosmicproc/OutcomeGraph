import { Group, Select, Stack, Text } from "@mantine/core";

interface ColumnMappingProps {
    csvHeaders: string[];
    expectedComponents: string[];
    mapping: Record<string, string>;
    onMappingChange: (mapping: Record<string, string>) => void;
}

export function ColumnMapping({
    csvHeaders,
    expectedComponents,
    mapping,
    onMappingChange,
}: ColumnMappingProps) {
    const handleChange = (comp: string, value: string | null) => {
        onMappingChange({ ...mapping, [comp]: value || "" });
    };

    return (
        <Stack gap="md">
            <Text fw={500}>Check unmapped or incorrectly mapped headers:</Text>
            {expectedComponents.map((comp) => (
                <Group key={comp} grow>
                    <Text>{comp === "student_id" ? "Student ID" : comp}</Text>
                    <Select
                        data={csvHeaders.map((h) => ({ value: h, label: h }))}
                        value={mapping[comp] || ""}
                        onChange={(val) => handleChange(comp, val)}
                        placeholder="Select CSV Column"
                        clearable
                    />
                </Group>
            ))}
        </Stack>
    );
}
