HEAD_ROLES = ("department_head", "head", "admin")


def is_head(user) -> bool:
    """True for users who manage the whole program (department heads and admins)."""
    return bool(user and user.is_authenticated and user.role in HEAD_ROLES)
