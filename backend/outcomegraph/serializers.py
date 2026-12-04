from rest_framework import serializers

from .models import LayerChoices, Node


# /api/outcomegraph/new_node
class NewNodeSerializer(serializers.Serializer):
    name = serializers.CharField(min_length=1, max_length=255)
    layer = serializers.ChoiceField(choices=[c[0] for c in LayerChoices.choices])
    course_id = serializers.CharField(required=False, allow_null=True, allow_blank=True)

    def validate(self, attrs):
        layer = attrs.get("layer")
        course_id = attrs.get("course_id")
        if (
            layer in (LayerChoices.COURSE_CONTENT, LayerChoices.COURSE_OUTCOME)
            and not course_id
        ):
            raise serializers.ValidationError(
                {"course_id": "course_id is required for course-specific nodes."}
            )
        return attrs


# /api/outcomegraph/update_node
class UpdateNodeSerializer(serializers.Serializer):
    node_id = serializers.IntegerField()
    name = serializers.CharField(min_length=1, max_length=255)


# /api/outcomegraph/new_relation
class NewRelationSerializer(serializers.Serializer):
    node1_id = serializers.IntegerField()
    node2_id = serializers.IntegerField()
    weight = serializers.ChoiceField(choices=[1, 2, 3, 4, 5])

    # just cc→co or co→po allowed
    def validate(self, attrs):
        node1_id = attrs["node1_id"]
        node2_id = attrs["node2_id"]

        try:
            n1 = Node.objects.get(pk=node1_id)
        except Node.DoesNotExist:
            raise serializers.ValidationError({"node1_id": "Node not found"})

        try:
            n2 = Node.objects.get(pk=node2_id)
        except Node.DoesNotExist:
            raise serializers.ValidationError({"node2_id": "Node not found"})

        ok = (
            n1.layer == LayerChoices.COURSE_CONTENT
            and n2.layer == LayerChoices.COURSE_OUTCOME
        ) or (
            n1.layer == LayerChoices.COURSE_OUTCOME
            and n2.layer == LayerChoices.PROGRAM_OUTCOME
        )
        if not ok:
            raise serializers.ValidationError(
                "Invalid connection: allowed only cc→co or co→po."
            )
        return attrs


# /api/outcomegraph/update_relation
class UpdateRelationSerializer(serializers.Serializer):
    relation_id = serializers.IntegerField()
    weight = serializers.ChoiceField(choices=[1, 2, 3, 4, 5])


# /api/outcomegraph/get_nodes
class RelationStubSerializer(serializers.Serializer):
    node1_id = serializers.IntegerField()
    node2_id = serializers.IntegerField()
    relation_id = serializers.IntegerField()
    weight = serializers.IntegerField()


class NodeWithRelationsSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    course_id = serializers.CharField(required=False, allow_null=True)
    course_name = serializers.CharField(required=False, allow_null=True)
    course_code = serializers.CharField(
        required=False, allow_null=True, allow_blank=True
    )
    score = serializers.FloatField(required=False, allow_null=True)
    relations = RelationStubSerializer(many=True)


class GetNodesResponseSerializer(serializers.Serializer):
    course_contents = NodeWithRelationsSerializer(many=True)
    course_outcomes = NodeWithRelationsSerializer(many=True)
    program_outcomes = NodeWithRelationsSerializer(many=True)
