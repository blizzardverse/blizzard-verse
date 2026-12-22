"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { PERMISSIONS, type Permission } from "@/server/models/types";
import { PERMISSION_INFO } from "@/server/services/admin/constants";
import type { RoleDTO } from "@/server/services/admin/dto";
import { useAdminApi, useAdminSession } from "../admin-session";
import { ConfirmDialog, useMutation } from "../client-kit";
import { Notice } from "../ui";

const GROUPS = [...new Set(PERMISSIONS.map((p) => PERMISSION_INFO[p].group))];

interface Draft {
  id: string | null;
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
  system: boolean;
}

export function RolesManager({ roles, viewerRoleKey }: { roles: RoleDTO[]; viewerRoleKey: string | null }) {
  const api = useAdminApi();
  const { viewer } = useAdminSession();
  const router = useRouter();
  const m = useMutation();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<RoleDTO | null>(null);
  // Role editors may grant only permissions they hold right now (standing, or privileged while elevated).
  const has = (p: Permission) => viewer.effective.includes(p);
  const elevatable = (p: Permission) => !has(p) && viewer.permissions.includes(p);
  const readOnly = Boolean(draft && (draft.system || (!viewer.isOwner && draft.key === viewerRoleKey)));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || readOnly) return;
    const body = { key: draft.key, name: draft.name, description: draft.description, permissions: draft.permissions };
    const r = await m.run(() => (draft.id ? api.put(`/api/admin/roles/${draft.id}`, body) : api.post("/api/admin/roles", body)), { success: draft.id ? "Role saved" : "Role created" });
    if (r) {
      setDraft(null);
      router.refresh();
    }
  }

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button variant="primary" onClick={() => { m.setErrors({}); setDraft({ id: null, key: "", name: "", description: "", permissions: [], system: false }); }}>New role</Button>
      </div>
      <ul className="grid gap-4 lg:grid-cols-2">
        {roles.map((r) => (
          <li key={r.id} className="flex flex-col rounded-md border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[0.9375rem] font-semibold text-fg">{r.name}</h2>
              <code className="text-xs text-faint">{r.key}</code>
              {r.system ? <Badge>System</Badge> : null}
              <span className="ml-auto text-xs text-muted">{r.userCount} user{r.userCount === 1 ? "" : "s"}</span>
            </div>
            {r.description ? <p className="mt-1 text-sm text-muted">{r.description}</p> : null}
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Permissions of ${r.name}`}>
              {r.permissions.length === 0 ? <li className="text-xs text-faint">No permissions</li> : null}
              {r.permissions.map((p) => (
                <li key={p}><Badge tone={PERMISSION_INFO[p].privileged ? "warning" : "frost"}>{PERMISSION_INFO[p].label}{PERMISSION_INFO[p].privileged ? " · JIT" : ""}</Badge></li>
              ))}
            </ul>
            <div className="mt-4 flex gap-1">
              <Button size="sm" variant="quiet" onClick={() => { m.setErrors({}); setDraft({ id: r.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions, system: r.system }); }}>
                {r.system ? "View" : "Edit"}
              </Button>
              {!r.system ? <Button size="sm" variant="ghost" onClick={() => setDeleting(r)}>Delete</Button> : null}
            </div>
          </li>
        ))}
      </ul>

      <Dialog
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? (readOnly ? `Role: ${draft.name}` : "Edit role") : "New role"}
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)}>{readOnly ? "Close" : "Cancel"}</Button>
            {!readOnly ? <Button variant="primary" type="submit" form="role-form" loading={m.busy}>Save role</Button> : null}
          </>
        }
      >
        {draft ? (
          <form id="role-form" onSubmit={save} className="flex flex-col gap-4" noValidate>
            {draft.system ? <Notice>System roles are read-only.</Notice> : readOnly ? <Notice>You can&apos;t edit the role you are assigned to.</Notice> : null}
            {m.formError && !Object.keys(m.errors).length ? <p role="alert" className="text-sm text-danger">{m.formError}</p> : null}
            <fieldset disabled={readOnly} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="r-name" label="Name" required error={m.err("name")}>
                  <Input value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </FormField>
                <FormField id="r-key" label="Key" required hint={draft.id ? "Keys can't change." : "Lowercase, e.g. moderator"} error={m.err("key")}>
                  <Input value={draft.key} maxLength={40} disabled={Boolean(draft.id)} spellCheck={false} onChange={(e) => setDraft({ ...draft, key: e.target.value.toLowerCase() })} />
                </FormField>
              </div>
              <FormField id="r-desc" label="Description" optional error={m.err("description")}>
                <Textarea rows={2} maxLength={300} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </FormField>
              <div className="flex flex-col gap-3">
                <p className="text-sm font-medium text-fg">Permissions</p>
                <p className="text-xs text-muted">
                  You can only grant permissions you hold right now; others are locked. Permissions marked JIT are never standing: holders must request a short, audited elevation to use them.
                </p>
                {GROUPS.map((g) => (
                  <fieldset key={g} className="rounded-sm border border-line px-3 py-2.5">
                    <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-faint">{g}</legend>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {PERMISSIONS.filter((p) => PERMISSION_INFO[p].group === g).map((p) => (
                        <Checkbox
                          key={p}
                          id={`perm-${p}`}
                          label={PERMISSION_INFO[p].label}
                          description={`${PERMISSION_INFO[p].privileged ? "[JIT] " : ""}${PERMISSION_INFO[p].description}${has(p) ? "" : elevatable(p) ? " (elevate to grant this)" : " (you don't have this)"}`}
                          checked={draft.permissions.includes(p)}
                          disabled={!has(p)}
                          onChange={(e) => setDraft({ ...draft, permissions: e.target.checked ? [...draft.permissions, p] : draft.permissions.filter((x) => x !== p) })}
                        />
                      ))}
                    </div>
                  </fieldset>
                ))}
                {m.err("permissions") ? <p className="text-xs font-medium text-danger">{m.err("permissions")}</p> : null}
              </div>
            </fieldset>
          </form>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete role “${deleting?.name ?? ""}”?`}
        description={deleting && deleting.userCount > 0 ? `It's assigned to ${deleting.userCount} user(s); reassign them first.` : "This can't be undone."}
        confirmLabel="Delete role"
        disabled={Boolean(deleting && deleting.userCount > 0)}
        onConfirm={async () => {
          if (!deleting) return;
          const r = await m.run(() => api.del(`/api/admin/roles/${deleting.id}`), { success: "Role deleted", failure: "Couldn't delete" });
          if (!r) return false;
          router.refresh();
        }}
      />
    </>
  );
}
