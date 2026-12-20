"""Unit tests for configurable base branch validation, repo target routing, and webhook matching."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from kunl_backend.core.settings import Settings
from kunl_backend.modules.integrations.connectors import webhook
from kunl_backend.modules.integrations.connectors.schemas import (
    RepoBranchUpdate,
    normalize_branch_name,
)
from kunl_backend.modules.intelligence.agents import repo_executor
from kunl_backend.modules.intelligence.agents.repo_executor import (
    RepoExecutorError,
    resolve_repo_target,
)
from kunl_backend.modules.workspace.workspaces.models import (
    Membership,
    Role,
    Workspace,
    WorkspaceKind,
)


def test_normalize_branch_name_accepts_valid_and_rejects_invalid() -> None:
    assert normalize_branch_name("  staging ") == "staging"
    assert normalize_branch_name("release/2026.12") == "release/2026.12"
    assert normalize_branch_name("") is None
    assert normalize_branch_name(None) is None

    for bad in ("-flag", "/leading", "trailing/", "a..b", "a//b", "bad branch", "foo.lock", "a@{b}", "bad~1"):
        with pytest.raises(ValueError):
            normalize_branch_name(bad)

    assert RepoBranchUpdate(default_branch=" staging ").default_branch == "staging"


async def test_resolve_repo_target_uses_requested_branch_and_pins_existing(monkeypatch: pytest.MonkeyPatch) -> None:
    ws_id = uuid.uuid4()
    proj_id = uuid.uuid4()
    thread_id = uuid.uuid4()
    user_id = uuid.uuid4()
    now = datetime.now(UTC)

    ws = Workspace(id=ws_id, slug="p", name="Personal", kind=WorkspaceKind.PERSONAL, created_at=now)
    member = Membership(id=uuid.uuid4(), workspace_id=ws_id, user_id=user_id, role=Role.OWNER, created_at=now)
    member.workspace = ws
    conn_repo = SimpleNamespace(
        workspace_id=ws_id, project_id=proj_id, installation_id=1, full_name="acme/kunl", default_branch="main"
    )
    settings = Settings(jwt_secret="x" * 32, coding_sandbox="local")

    class FakeSession:
        def __init__(self, existing_ws=None):
            self.existing_ws = existing_ws

        async def scalar(self, *_args, **_kwargs):
            return self.existing_ws

        async def scalars(self, *_args, **_kwargs):
            return []

    monkeypatch.setattr(repo_executor.MembershipRepository, "get", AsyncMock(return_value=member))
    monkeypatch.setattr(repo_executor, "connected_repo_for_project", AsyncMock(return_value=conn_repo))

    # New workspace overrides repo.default_branch ("main") with requested_base_branch ("staging")
    existing, target = await resolve_repo_target(
        FakeSession(None),  # type: ignore[arg-type]
        workspace_id=ws_id,
        project_id=proj_id,
        thread_id=thread_id,
        owner_user_id=user_id,
        requested_location="cloud",
        requested_base_branch="staging",
        settings=settings,
        sandbox=None,
        checkout_sha="a" * 40,
    )
    assert existing is None
    assert target.base_branch == "staging"
    assert target.base_sha is None  # different branch than default_branch checkout_sha

    # Existing workspace pinned to "staging" rejects switching to "main"
    pinned_ws = SimpleNamespace(
        repo_full_name="acme/kunl",
        base_branch="staging",
        base_sha="b" * 40,
        location="cloud",
        runner_id=None,
    )
    with pytest.raises(RepoExecutorError, match="already pinned to staging"):
        await resolve_repo_target(
            FakeSession(pinned_ws),  # type: ignore[arg-type]
            workspace_id=ws_id,
            project_id=proj_id,
            thread_id=thread_id,
            owner_user_id=user_id,
            requested_location="cloud",
            requested_base_branch="main",
            settings=settings,
            sandbox=None,
        )


async def test_webhook_push_matches_configured_branch_without_overwriting(monkeypatch: pytest.MonkeyPatch) -> None:
    proj_id = uuid.uuid4()
    ws_id = uuid.uuid4()
    executed_stmts: list[object] = []
    emitted: list[dict] = []

    class FakeResult:
        def all(self):
            return [(proj_id, ws_id)]

    class FakeSession:
        async def execute(self, stmt):
            executed_stmts.append(stmt)
            return FakeResult()

        async def commit(self):
            return None

    async def fake_emit(_session, **kwargs):
        emitted.append(kwargs)

    monkeypatch.setattr(webhook, "emit_event", fake_emit)

    # GitHub says repository.default_branch is "main", but push is to "staging"
    status, projects = await webhook._push(
        FakeSession(),  # type: ignore[arg-type]
        {
            "ref": "refs/heads/staging",
            "after": "1234567890abcdef",
            "repository": {"id": 42, "full_name": "acme/kunl", "default_branch": "main"},
            "head_commit": {"message": "feat: update staging"},
        },
    )
    assert status == "push: 1 connected"
    assert projects == [proj_id]
    assert len(emitted) == 1
    assert emitted[0]["details"]["branch"] == "staging"
    # Ensure SQL UPDATE matches default_branch in WHERE and does NOT overwrite it in SET
    compiled = str(executed_stmts[0])
    set_clause, where_clause = compiled.split(" WHERE ", 1)
    assert "last_push_sha" in set_clause
    assert "default_branch" not in set_clause
    assert "connected_repos.default_branch =" in where_clause
