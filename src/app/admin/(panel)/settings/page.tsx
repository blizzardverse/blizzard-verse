import type { Metadata } from "next";
import { safeLoad } from "@/components/admin/load";
import { AccountSecurity } from "@/components/admin/system/account-security";
import { SettingsForm } from "@/components/admin/system/settings-form";
import { LoadError, PageHeader } from "@/components/admin/ui";
import { isProduction } from "@/config/env";
import { requireAdminPage } from "@/server/security/admin-page";
import { mfaRequired } from "@/server/security/session";
import { remainingRecoveryCodes } from "@/server/services/auth";
import { getSiteSettings } from "@/server/services/settings";
import { readSettingsAdmin } from "@/server/services/admin/settings";
import { ownSessionCount } from "@/server/services/admin/users";

export const metadata: Metadata = { title: "Settings" };

/**
 * Site settings are visible with the settings.write role grant; saving needs an
 * active settings.write elevation (the API answers 403 {elevation} and the
 * elevation dialog opens). The account-security section is for every admin.
 */
export default async function SettingsPage() {
  const ctx = await requireAdminPage();
  const canSite = ctx.grants.has("settings.write");
  const mfaIsRequired = mfaRequired(await getSiteSettings());
  const [settings, sessions] = await Promise.all([canSite ? safeLoad("settings", () => readSettingsAdmin(ctx)) : Promise.resolve(undefined), safeLoad("sessions", () => ownSessionCount(ctx))]);
  return (
    <>
      <PageHeader crumbs={[{ label: "System" }, { label: "Settings" }]} title="Settings" description={canSite ? "Site-wide configuration and your own account security." : "Your account security."} />
      {canSite ? (
        <section aria-labelledby="site-h" className="mb-10">
          <h2 id="site-h" className="mb-3 text-lg font-semibold text-fg">Site</h2>
          {settings ? <SettingsForm initial={settings} elevated={ctx.permissions.has("settings.write")} productionMfa={isProduction()} /> : <LoadError what="site settings" />}
        </section>
      ) : null}
      <section id="account" aria-labelledby="account-h" className="scroll-mt-20">
        <h2 id="account-h" className="mb-3 text-lg font-semibold text-fg">Account security</h2>
        <AccountSecurity sessionCount={sessions} recoveryRemaining={ctx.user.mfa?.enabled ? remainingRecoveryCodes(ctx.user) : null} mfaRequired={mfaIsRequired} />
      </section>
    </>
  );
}
