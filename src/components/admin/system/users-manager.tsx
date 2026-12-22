"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { AdminUserRowDTO, RoleDTO } from "@/server/services/admin/dto";
import { errorMessage, useAdminApi, useAdminSession } from "../admin-session";
import { ConfirmDialog, useMutation } from "../client-kit";
import { DateTime, Notice, table } from "../ui";

function OneTimePassword({ value, email, onClose }: { value: string | null; email: string; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog
      open={value !== null}
      onClose={onClose}
      title="One-time password"
      description={`Share this with ${email} through a secure channel. It is shown only once and is not stored in readable form.`}
      footer={<Button variant="primary" onClick={onClose}>I&apos;ve saved it</Button>}
    >
      <div className="flex flex-col gap-3">
        <code className="block select-all break-all rounded-sm border border-line-strong bg-sunken px-3 py-3 font-mono text-lg tracking-wide text-frost">{value}</code>
        <Button
          variant="quiet"
          className="self-start"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value ?? "");
              toast({ tone: "success", title: "Copied to clipboard" });
            } catch {
              toast({ tone: "error", title: "Couldn't copy", description: "Select the password and copy it manually." });
            }
          }}
        >
          Copy password
        </Button>
        <Notice tone="warning">Ask them to sign in and change it right away, then enable two-step verification.</Notice>
      </div>
    </Dialog>
  );
}

export function UsersManager({ users, roles }: { users: AdminUserRowDTO[]; roles: RoleDTO[] }) {
  const api = useAdminApi();
  const { viewer } = useAdminSession();
  const router = useRouter();
  const toast = useToast();
  const m = useMutation();
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", roleId: "", isOwner: false, passwordMode: "generate" as "generate" | "set", password: "" });
  const [otp, setOtp] = useState<{ value: string; email: string } | null>(null);
  const [roleFor, setRoleFor] = useState<AdminUserRowDTO | null>(null);
  const [newRole, setNewRole] = useState("");
  const [confirm, setConfirm] = useState<{ user: AdminUserRowDTO; action: "disable" | "enable" | "reset_password" | "owner_on" | "owner_off" } | null>(null);

  const viewerPerms = new Set(viewer.permissions);
  const grantable = (r: RoleDTO) => viewer.isOwner || r.permissions.every((p) => viewerPerms.has(p));
  const canTouch = (u: AdminUserRowDTO) => !u.isSelf && (viewer.isOwner || !u.isOwner);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const r = await m.run(
      () =>
        api.post<{ user: AdminUserRowDTO; oneTimePassword: string | null }>("/api/admin/users", {
          name: form.name,
          email: form.email,
          roleId: form.roleId,
          isOwner: form.isOwner,
          passwordMode: form.passwordMode,
          ...(form.passwordMode === "set" ? { password: form.password } : {}),
        }),
      { success: "Admin created" },
    );
    if (r) {
      setCreating(false);
      if (r.oneTimePassword) setOtp({ value: r.oneTimePassword, email: r.user.email });
      router.refresh();
    }
  }

  async function changeRole() {
    if (!roleFor) return false;
    try {
      await api.patch(`/api/admin/users/${roleFor.id}`, { action: "role", roleId: newRole });
      toast({ tone: "success", title: "Role changed", description: `${roleFor.email} was signed out everywhere.` });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Couldn't change role", description: errorMessage(err) });
      return false;
    }
  }

  async function runConfirm() {
    if (!confirm) return false;
    const { user, action } = confirm;
    const body = action === "owner_on" ? { action: "owner", value: true } : action === "owner_off" ? { action: "owner", value: false } : { action };
    try {
      const r = await api.patch<{ user: AdminUserRowDTO; oneTimePassword: string | null }>(`/api/admin/users/${user.id}`, body);
      toast({ tone: "success", title: { disable: "Account disabled", enable: "Account enabled", reset_password: "Password reset", owner_on: "Owner access granted", owner_off: "Owner access removed" }[action] });
      if (r.oneTimePassword) setOtp({ value: r.oneTimePassword, email: user.email });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Action failed", description: errorMessage(err) });
      return false;
    }
  }

  const confirmCopy = confirm
    ? {
        disable: { title: `Disable ${confirm.user.name}?`, desc: "They are signed out immediately and can't sign in until re-enabled.", label: "Disable account" },
        enable: { title: `Enable ${confirm.user.name}?`, desc: "They can sign in again with their existing password.", label: "Enable account" },
        reset_password: { title: `Reset password for ${confirm.user.name}?`, desc: "A new one-time password is generated and shown once. All their sessions are signed out.", label: "Reset password" },
        owner_on: { title: `Make ${confirm.user.name} an owner?`, desc: "Owners have every permission, including managing other owners.", label: "Grant owner access" },
        owner_off: { title: `Remove owner access from ${confirm.user.name}?`, desc: "They keep their role's permissions and are signed out everywhere.", label: "Remove owner access" },
      }[confirm.action]
    : null;

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button
          variant="primary"
          onClick={() => {
            m.setErrors({});
            setForm({ name: "", email: "", roleId: roles.find((r) => !r.system && grantable(r))?.id ?? roles.find(grantable)?.id ?? "", isOwner: false, passwordMode: "generate", password: "" });
            setCreating(true);
          }}
        >
          Add admin
        </Button>
      </div>
      <div className={table.wrap}>
        <table className={table.table}>
          <caption className={table.caption}>Admin users</caption>
          <thead>
            <tr>
              <th scope="col" className={table.th}>User</th>
              <th scope="col" className={table.th}>Role</th>
              <th scope="col" className={table.th}>Status</th>
              <th scope="col" className={table.th}>MFA</th>
              <th scope="col" className={table.th}>Last sign-in</th>
              <th scope="col" className={`${table.th} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={table.tr}>
                <th scope="row" className={`${table.td} font-normal`}>
                  <span className="font-medium">{u.name}</span> {u.isSelf ? <span className="text-xs text-faint">(you)</span> : null}
                  <span className="block text-xs text-muted">{u.email}</span>
                </th>
                <td className={table.td}>
                  {u.isOwner ? <Badge tone="frost">Owner</Badge> : null} <span className="text-muted">{u.role?.name ?? "(no role)"}</span>
                </td>
                <td className={table.td}>{u.status === "active" ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Disabled</Badge>}</td>
                <td className={table.td}>{u.mfaEnabled ? <Badge tone="success">On</Badge> : <Badge tone="warning">Off</Badge>}</td>
                <td className={`${table.td} whitespace-nowrap text-xs text-muted`}><DateTime iso={u.lastLoginAt} /></td>
                <td className={`${table.td} text-right`}>
                  {canTouch(u) ? (
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button size="sm" variant="quiet" onClick={() => { setNewRole(u.role?.id ?? ""); setRoleFor(u); }}>Role</Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirm({ user: u, action: "reset_password" })}>Reset password</Button>
                      {u.status === "active" ? (
                        <Button size="sm" variant="ghost" onClick={() => setConfirm({ user: u, action: "disable" })}>Disable</Button>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => setConfirm({ user: u, action: "enable" })}>Enable</Button>
                      )}
                      {viewer.isOwner ? (
                        <Button size="sm" variant="ghost" onClick={() => setConfirm({ user: u, action: u.isOwner ? "owner_off" : "owner_on" })}>{u.isOwner ? "Remove owner" : "Make owner"}</Button>
                      ) : null}
                    </div>
                  ) : (
                    <span className="text-xs text-faint">{u.isSelf ? "Manage in Settings" : "Owners only"}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="Add admin"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="user-form" loading={m.busy}>Create admin</Button>
          </>
        }
      >
        <form id="user-form" onSubmit={create} className="flex flex-col gap-4" noValidate>
          {m.formError && !Object.keys(m.errors).length ? <p role="alert" className="text-sm text-danger">{m.formError}</p> : null}
          <FormField id="u-name" label="Name" required error={m.err("name")}>
            <Input value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="off" />
          </FormField>
          <FormField id="u-email" label="Email" required error={m.err("email")}>
            <Input type="email" value={form.email} maxLength={254} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="off" />
          </FormField>
          <FormField id="u-role" label="Role" required hint="You can only assign roles whose permissions you have." error={m.err("roleId")}>
            <Select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
              <option value="">Choose a role…</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id} disabled={!grantable(r)}>{r.name}{grantable(r) ? "" : " (not allowed)"}</option>
              ))}
            </Select>
          </FormField>
          {viewer.isOwner ? <Checkbox id="u-owner" label="Owner" description="Full access, including managing owners." checked={form.isOwner} onChange={(e) => setForm({ ...form, isOwner: e.target.checked })} /> : null}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium text-fg">Password</legend>
            <label className="flex items-center gap-2 text-sm text-fg">
              <input type="radio" name="pwmode" className="accent-[var(--color-frost)]" checked={form.passwordMode === "generate"} onChange={() => setForm({ ...form, passwordMode: "generate" })} />
              Generate a one-time password (recommended)
            </label>
            <label className="flex items-center gap-2 text-sm text-fg">
              <input type="radio" name="pwmode" className="accent-[var(--color-frost)]" checked={form.passwordMode === "set"} onChange={() => setForm({ ...form, passwordMode: "set" })} />
              Set a password now
            </label>
          </fieldset>
          {form.passwordMode === "set" ? (
            <FormField id="u-pw" label="Password" required hint="At least 12 characters with upper and lower case letters and a number." error={m.err("password")}>
              <Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </FormField>
          ) : null}
        </form>
      </Dialog>

      <ConfirmDialog
        open={roleFor !== null}
        onClose={() => setRoleFor(null)}
        tone="primary"
        title={`Change role for ${roleFor?.name ?? ""}`}
        description="They will be signed out of every session."
        confirmLabel="Change role"
        disabled={!newRole || newRole === roleFor?.role?.id}
        onConfirm={changeRole}
      >
        <FormField id="u-newrole" label="New role">
          <Select value={newRole} onChange={(e) => setNewRole(e.target.value)}>
            {roles.map((r) => (
              <option key={r.id} value={r.id} disabled={!grantable(r)}>{r.name}{grantable(r) ? "" : " (not allowed)"}</option>
            ))}
          </Select>
        </FormField>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        tone={confirm?.action === "enable" || confirm?.action === "owner_on" ? "primary" : "danger"}
        title={confirmCopy?.title ?? ""}
        description={confirmCopy?.desc}
        confirmLabel={confirmCopy?.label ?? "Confirm"}
        onConfirm={runConfirm}
      />

      <OneTimePassword value={otp?.value ?? null} email={otp?.email ?? ""} onClose={() => setOtp(null)} />
    </>
  );
}
