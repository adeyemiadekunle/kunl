import type { Scope } from "@/lib/issues";
import { useConnectedRepository, useProjectBranches } from "@/lib/repository";
import { Popover, PopoverPopup, PopoverTrigger } from "@kunl/ui/components/chat/ui/popover";
import { useMemo, useState } from "react";

import { Ic } from "../../core/icons";

export function BranchPicker({
  scope,
  value,
  fallbackBranch,
  onChange,
  disabled = false,
  locked = false,
  compact = false,
  label = "Base branch",
}: {
  scope: Scope | undefined;
  value?: string | null;
  fallbackBranch?: string | null;
  onChange: (branch: string) => void | Promise<void>;
  disabled?: boolean;
  locked?: boolean;
  compact?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);

  const repo = useConnectedRepository(scope, Boolean(scope) && !fallbackBranch && !value);
  const branchesQuery = useProjectBranches(scope, Boolean(scope) && open && !locked);

  const defaultBranch = branchesQuery.data?.default_branch ?? repo.data?.default_branch ?? fallbackBranch ?? null;
  const activeBranch = value || defaultBranch || "";

  const branches = useMemo(() => {
    const raw = branchesQuery.data?.branches ?? [];
    const list = activeBranch && !raw.includes(activeBranch) ? [activeBranch, ...raw] : raw;
    const q = query.trim().toLowerCase();
    return q ? list.filter((b) => b.toLowerCase().includes(q)) : list;
  }, [activeBranch, branchesQuery.data?.branches, query]);

  const trimmedQuery = query.trim();
  const canUseCustom = Boolean(trimmedQuery && !branches.some((b) => b === trimmedQuery));

  if (!activeBranch && !scope) return null;

  if (locked) {
    if (!activeBranch) return null;
    return (
      <span
        className="cmp-status-badge cmp-branch-badge"
        aria-label={`${label}: ${activeBranch} (pinned)`}
        title={`${label}: ${activeBranch} (start a new chat to change branch)`}
      >
        <Ic n="git-branch" s={12} />
        <span className="trunc">{activeBranch}</span>
      </span>
    );
  }

  const pick = async (branch: string) => {
    const next = branch.trim();
    if (!next || saving) return;
    if (next === activeBranch) {
      setOpen(false);
      setQuery("");
      return;
    }
    setSaving(true);
    try {
      await onChange(next);
      setOpen(false);
      setQuery("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (disabled || saving) return;
        setOpen(nextOpen);
        if (!nextOpen) setQuery("");
      }}
    >
      <PopoverTrigger
        disabled={disabled || saving}
        aria-label={activeBranch ? `${label}: ${activeBranch}` : label}
        title={activeBranch ? `${label}: ${activeBranch}` : label}
        className={compact ? "cmp-approval-trigger cmp-branch-trigger" : "btn btn-secondary btn-sm branch-picker-trigger"}
      >
        <Ic n={saving ? "spinner-gap" : "git-branch"} s={12} cls={saving ? "animate-spin" : undefined} />
        <span className="trunc">{activeBranch || "Branch"}</span>
        <Ic n="chevron-down" s={11} />
      </PopoverTrigger>
      <PopoverPopup align="start" sideOffset={6} className="branch-picker-pop" aria-label={label}>
        <div className="branch-picker-search">
          <Ic n="search" s={12} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && trimmedQuery) {
                e.preventDefault();
                if (branches.length === 1) void pick(branches[0]!);
                else if (canUseCustom) void pick(trimmedQuery);
              }
            }}
            placeholder="Filter or enter branch…"
            aria-label="Filter or enter branch"
            autoFocus
          />
        </div>
        <div className="branch-picker-list" role="listbox" aria-label={label}>
          {branchesQuery.isPending ? (
            <div className="branch-picker-empty">
              <Ic n="spinner-gap" s={12} cls="animate-spin" />
              <span>Loading branches…</span>
            </div>
          ) : branchesQuery.isError ? (
            <div className="branch-picker-empty">
              <span>Couldn’t load branches.</span>
              <button type="button" className="link" onClick={() => void branchesQuery.refetch()}>
                Retry
              </button>
            </div>
          ) : (
            <>
              {branches.map((branch) => {
                const selected = branch === activeBranch;
                return (
                  <button
                    key={branch}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`branch-picker-item${selected ? " is-selected" : ""}`}
                    onClick={() => void pick(branch)}
                  >
                    <Ic n="git-branch" s={12} />
                    <span className="mono trunc">{branch}</span>
                    {branch === defaultBranch && <span className="branch-picker-tag">default</span>}
                    {selected && <Ic n="check" s={12} cls="branch-picker-check" />}
                  </button>
                );
              })}
              {canUseCustom && (
                <button type="button" role="option" aria-selected={false} className="branch-picker-item is-custom" onClick={() => void pick(trimmedQuery)}>
                  <Ic n="git-branch" s={12} />
                  <span className="trunc">
                    Use <code className="mono">{trimmedQuery}</code>
                  </span>
                </button>
              )}
              {!branches.length && !canUseCustom && <div className="branch-picker-empty">No matching branches</div>}
            </>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
