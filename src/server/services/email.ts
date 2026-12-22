import "server-only";
import { env } from "@/config/env";
import { logger } from "@/server/logger";
import { egressFetch } from "@/server/security/egress";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Transactional email.
 *  - none:    drops messages (logged without content)
 *  - console: development only — prints the message (incl. reset links) to stdout
 *  - resend:  https://resend.com HTTP API, via egressFetch (api.resend.com is on the derived allowlist)
 */
export async function sendEmail(msg: EmailMessage): Promise<{ sent: boolean }> {
  const e = env();
  if (e.EMAIL_PROVIDER === "none") {
    logger.info("email_dropped", { provider: "none", subject: msg.subject });
    return { sent: false };
  }
  if (e.EMAIL_PROVIDER === "console") {
    if (e.NODE_ENV === "production") {
      // Never print links/tokens to production logs.
      logger.warn("email_console_suppressed_in_production", { subject: msg.subject });
      return { sent: false };
    }
    console.log(`\n--- email (console provider, dev only) ---\nTo: ${msg.to}\nSubject: ${msg.subject}\n\n${msg.text}\n--- end email ---\n`);
    return { sent: true };
  }
  if (!e.RESEND_API_KEY || !e.EMAIL_FROM) throw new Error("Resend is not configured");
  try {
    const res = await egressFetch(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: e.EMAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.text }),
      },
      { purpose: "email.resend", timeoutMs: 10_000, maxBytes: 64 * 1024, maxRedirects: 0 },
    );
    if (!res.ok) {
      logger.error("email_send_failed", { provider: "resend", status: res.status });
      return { sent: false };
    }
    return { sent: true };
  } catch (err) {
    logger.error("email_send_failed", { provider: "resend", error: err instanceof Error ? err.message : "unknown" });
    return { sent: false };
  }
}
