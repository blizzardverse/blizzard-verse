import "server-only";
import { cookies } from "next/headers";
import { elevatablePermissions } from "@/server/security/jit/rules";
import { sessionCookieName, type AdminContext } from "@/server/security/session";
import { remainingRecoveryCodes } from "./mfa";

export { login, loginBodySchema, revokeSessionToken, normalizeEmail, emailHash, GENERIC_LOGIN_ERROR, MAX_FAILED_LOGINS, LOCKOUT_MS } from "./login";
export {
  verifyLoginMfa,
  verifyStepUp,
  setupMfa,
  enableMfa,
  disableMfa,
  regenerateRecoveryCodes,
  remainingRecoveryCodes,
  mfaCodeSchema,
  mfaLoginSchema,
  mfaDisableSchema,
  stepUpSchema,
} from "./mfa";
export { requestPasswordReset, confirmPasswordReset, resetRequestSchema, resetConfirmSchema, RESET_PATH } from "./reset";
export { changePassword, passwordChangeSchema, assertNewPasswordAllowed } from "./password";

export interface ElevationInfoDTO {
  grantId: string;
  permissions: string[];
  until: string;
}

export interface SessionInfoDTO {
  user: {
    id: string;
    name: string;
    email: string;
    isOwner: boolean;
    /** Effective permissions right now (standing + elevated). */
    permissions: string[];
    /** Privileged permissions the admin may request through JIT elevation. */
    elevatable: string[];
    mfaEnabled: boolean;
    mfaEnrollmentRequired: boolean;
    recoveryCodesRemaining: number;
  };
  elevation: ElevationInfoDTO | null;
  csrfToken: string;
}

export function elevationInfo(ctx: AdminContext): ElevationInfoDTO | null {
  const e = ctx.session.elevation;
  if (!e || ctx.elevated.size === 0) return null;
  return { grantId: e.grantId.toHexString(), permissions: [...ctx.elevated].sort(), until: e.until.toISOString() };
}

export function sessionInfo(ctx: AdminContext, csrfToken?: string): SessionInfoDTO {
  return {
    user: {
      id: ctx.user._id.toHexString(),
      name: ctx.user.name,
      email: ctx.user.email,
      isOwner: ctx.user.isOwner,
      permissions: [...ctx.permissions].sort(),
      elevatable: elevatablePermissions(ctx.grants),
      mfaEnabled: ctx.user.mfa?.enabled === true,
      mfaEnrollmentRequired: ctx.mfaEnrollmentRequired,
      recoveryCodesRemaining: remainingRecoveryCodes(ctx.user),
    },
    elevation: elevationInfo(ctx),
    csrfToken: csrfToken ?? ctx.session.csrfToken,
  };
}

/** Raw admin session token from the cookie (route handlers only). */
export async function currentSessionToken(): Promise<string | null> {
  return (await cookies()).get(sessionCookieName())?.value ?? null;
}
