"use client";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { accountStore, changePassword, recover, removeAccount, signIn, signOut, signUp } from "@/lib/client/account";
import { ApiClientError, rateLimitMessage } from "@/lib/client/api";
import { useHydrated, useStore } from "@/lib/client/hooks";
import { NAME_MAX, PASS_MAX, nameProblem, passProblem, tidyCode } from "@/lib/player-rules";
import { Ico } from "./icons";
import { useNotice } from "./notice";

type Game = { slug: string; title: string };
type Mode = "in" | "up" | "lost";
type Faults = Record<string, string>;

/** Turns whatever went wrong into words next to the field it belongs to; "_" is for the whole form. */
function faultsOf(err: unknown): Faults {
  if (!(err instanceof ApiClientError)) return { _: "That didn’t work. Please try again." };
  if (err.isRateLimited) return { _: rateLimitMessage(err) };
  return Object.keys(err.fields).length ? err.fields : { _: err.message };
}

/** A fault goes as soon as its field is being corrected. */
const cure = (set: (f: (old: Faults) => Faults) => void) => (e: FormEvent<HTMLFormElement>) => {
  const { name } = e.target as HTMLInputElement;
  set((old) => (name in old || "_" in old ? Object.fromEntries(Object.entries(old).filter(([k]) => k !== name && k !== "_")) : old));
};

/** Sign in, make an account, or look after the one you have. */
export function AccountDesk({ games }: { games: Game[] }) {
  const ready = useHydrated(), { who } = useStore(accountStore), slugs = useMemo(() => games.map((g) => g.slug), [games]);
  const [code, setCode] = useState<string | null>(null);
  const [from, setFrom] = useState<Game | null>(null);
  useEffect(() => {
    // "/account?game=sixer-smash" offers the way back; only games of this site count
    const slug = new URLSearchParams(window.location.search).get("game");
    const t = window.setTimeout(() => setFrom(games.find((g) => g.slug === slug) ?? null));
    return () => window.clearTimeout(t);
  }, [games]);
  if (!ready) return <div className="mine-wait" role="status"><span className="vh">Loading your account</span></div>;
  const back = from ? <Link href={`/games/${from.slug}`} className="btn"><Ico name="play" /> Back to {from.title}</Link> : <Link href="/games" className="btn"><Ico name="play" /> Pick a game</Link>;
  if (code) return <CodeCard code={code} done={() => setCode(null)} />;
  return who ? <Home name={who.name} since={who.since} slugs={slugs} back={back} /> : <Gate slugs={slugs} showCode={setCode} />;
}

function Field({ label, hint, fault, children }: { label: string; hint?: string; fault?: string; children: (p: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined }) => ReactNode }) {
  const id = useId(), note = fault ?? hint;
  return (
    <div className="line-in" data-bad={Boolean(fault)}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-invalid": Boolean(fault), "aria-describedby": note ? `${id}-n` : undefined })}
      {note ? <small id={`${id}-n`} role={fault ? "alert" : undefined}>{note}</small> : null}
    </div>
  );
}

/** A password you can look at while typing: on a phone, that beats typing it twice. */
function Secret({ label, name, hint, fault, fresh = false }: { label: string; name: string; hint?: string; fault?: string; fresh?: boolean }) {
  const [seen, setSeen] = useState(false);
  return (
    <Field label={label} hint={hint} fault={fault}>
      {(p) => (
        <span className="secret">
          <input {...p} name={name} type={seen ? "text" : "password"} autoComplete={fresh ? "new-password" : "current-password"} maxLength={PASS_MAX} autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
          <button type="button" aria-pressed={seen} aria-label={`Show ${label.toLowerCase()}`} onClick={() => setSeen(!seen)}>{seen ? "Hide" : "Show"}</button>
        </span>
      )}
    </Field>
  );
}

function Gate({ slugs, showCode }: { slugs: string[]; showCode: (c: string) => void }) {
  const say = useNotice(), form = useRef<HTMLFormElement>(null);
  const [mode, setMode] = useState<Mode>("in");
  const [bad, setBad] = useState<Faults>({});
  const [busy, setBusy] = useState(false);
  const go = (m: Mode) => { setMode(m); setBad({}); };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const d = new FormData(e.currentTarget), v = (k: string) => { const x = d.get(k); return typeof x === "string" ? x : ""; };
    const faults: Faults = {}, name = v("name");
    if (mode === "up") {
      const n = nameProblem(name), p = passProblem(v("password"), name);
      if (n) faults.name = n;
      if (p) faults.password = p;
    }
    if (mode === "lost") {
      const p = passProblem(v("next"), name);
      if (tidyCode(v("code")).length !== 20) faults.code = "The code has 20 letters and numbers, in four groups of five.";
      if (p) faults.next = p;
    }
    setBad(faults);
    if (Object.keys(faults).length) { focusFault(form.current); return; }
    setBusy(true);
    try {
      if (mode === "in") { const a = await signIn(name, v("password"), slugs); say({ icon: "check", title: `Welcome back, ${a.name}`, text: "Your saved games are here." }); }
      else showCode(mode === "up" ? await signUp(name, v("password"), slugs) : await recover(name, v("code"), v("next"), slugs));
    } catch (err) {
      setBad(faultsOf(err));
      focusFault(form.current);
    } finally { setBusy(false); }
  }

  const title = mode === "in" ? "Sign in" : mode === "up" ? "Create an account" : "Set a new password";
  return (
    <section className="acct" aria-labelledby="acct-h">
      {mode === "lost" ? null : (
        <div className="grades light" role="radiogroup" aria-label="Sign in or create an account">
          <button type="button" role="radio" aria-checked={mode === "in"} onClick={() => go("in")}>I have an account</button>
          <button type="button" role="radio" aria-checked={mode === "up"} onClick={() => go("up")}>I am new here</button>
        </div>
      )}
      <form ref={form} key={mode} onSubmit={(e) => void submit(e)} onInput={cure(setBad)} noValidate>
        <h2 id="acct-h">{title}</h2>
        {mode === "lost" ? <p>When you made the account you got a recovery code to write down. With it you can choose a new password.</p> : null}
        <Field label="Player name" hint={mode === "up" ? "3 to 20 letters or numbers. Better not your full real name." : undefined} fault={bad.name}>
          {(p) => <input {...p} name="name" type="text" autoComplete="username" maxLength={NAME_MAX * 2} autoCapitalize="none" autoCorrect="off" spellCheck={false} required />}
        </Field>
        {mode === "lost" ? <Field label="Recovery code" fault={bad.code}>{(p) => <input {...p} name="code" type="text" className="code-in" autoComplete="off" maxLength={40} autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" required />}</Field> : null}
        {mode === "lost" ? <Secret label="New password" name="next" hint="At least 8 characters." fault={bad.next} fresh /> : <Secret label="Password" name="password" hint={mode === "up" ? "At least 8 characters." : undefined} fault={bad.password} fresh={mode === "up"} />}
        {bad._ ? <p className="acct-bad" role="alert">{bad._}</p> : null}
        <button type="submit" className="btn" disabled={busy}>{busy ? "One moment…" : title}</button>
        {mode === "in" ? <button type="button" className="link plain" onClick={() => go("lost")}>I forgot my password</button> : null}
        {mode === "lost" ? <button type="button" className="link plain" onClick={() => go("in")}>Back to sign in</button> : null}
      </form>
      {mode === "up" ? <p className="acct-note">What you have already played in this browser moves into the account. What we store is on the <Link className="link" href="/privacy-policy">privacy page</Link>.</p> : null}
    </section>
  );
}

const focusFault = (f: HTMLElement | null) => window.setTimeout(() => f?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

function CodeCard({ code, done }: { code: string; done: () => void }) {
  const [copied, setCopied] = useState(false), head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  return (
    <section className="acct" aria-labelledby="code-h">
      <h2 id="code-h" ref={head} tabIndex={-1}>Keep this recovery code</h2>
      <p>If you ever forget your password, this code lets you choose a new one. We have no email address for you, so nothing else can. You see it only now: write it down or take a picture of it.</p>
      <output className="code">{code.split("-").map((c) => <span key={c}>{c}</span>)}</output>
      <div className="acct-row">
        <button type="button" className="btn" onClick={done}><Ico name="check" /> I have it</button>
        <button type="button" className="btn snow" onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true)).catch(() => undefined)}>{copied ? "Copied" : "Copy the code"}</button>
      </div>
    </section>
  );
}

function Home({ name, since, slugs, back }: { name: string; since: string; slugs: string[]; back: ReactNode }) {
  const say = useNotice(), form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState<"" | "pass" | "gone">("");
  const [bad, setBad] = useState<Faults>({});
  const [busy, setBusy] = useState(false);
  const [stuck, setStuck] = useState(false);
  const show = (o: typeof open) => { setOpen(o); setBad({}); };

  async function leave(anyway: boolean) {
    setBusy(true);
    try {
      await signOut(slugs, anyway);
      say({ icon: "check", title: "Signed out", text: "Your saved games are in your account and have left this device." });
    } catch { setStuck(true); } finally { setBusy(false); }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const d = new FormData(e.currentTarget), v = (k: string) => { const x = d.get(k); return typeof x === "string" ? x : ""; };
    const p = open === "pass" ? passProblem(v("next"), name) : null;
    if (p) { setBad({ next: p }); focusFault(form.current); return; }
    setBusy(true);
    try {
      if (open === "pass") { await changePassword(v("current"), v("next")); show(""); say({ icon: "check", title: "Password changed", text: "Your other devices have to sign in again." }); }
      else { await removeAccount(v("password")); say({ icon: "trash", title: "Your account is deleted" }); }
    } catch (err) { setBad(faultsOf(err)); focusFault(form.current); } finally { setBusy(false); }
  }
  const day = new Date(since).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return (
    <section className="acct" aria-labelledby="acct-h">
      <h2 id="acct-h">Hello, {name}</h2>
      <p>Your saved games are kept in your account since {day}. Sign in with the same name on another device and carry on there.</p>
      <div className="acct-row">{back}<Link href="/my" className="btn snow">My shelf</Link></div>
      <div className="settings">
        <div className="wipe"><div><b>Password</b><small>Changing it signs out your other devices.</small></div><button type="button" className="btn small snow" aria-expanded={open === "pass"} onClick={() => show(open === "pass" ? "" : "pass")}>Change…</button></div>
        {open === "pass" ? (
          <form ref={form} onSubmit={(e) => void submit(e)} onInput={cure(setBad)} noValidate>
            <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
            <Secret label="Current password" name="current" fault={bad.current} />
            <Secret label="New password" name="next" hint="At least 8 characters." fault={bad.next} fresh />
            {bad._ ? <p className="acct-bad" role="alert">{bad._}</p> : null}
            <button type="submit" className="btn small" disabled={busy}>Change password</button>
          </form>
        ) : null}
        <div className="wipe">
          <div><b>Sign out</b><small>{stuck ? "The last changes haven’t reached your account, because the server can’t be reached. Signing out now loses them." : "Your games leave this device and stay in your account."}</small></div>
          <button type="button" className={`btn small ${stuck ? "bad" : "snow"}`} disabled={busy} onClick={() => void leave(stuck)}>{stuck ? "Sign out anyway" : "Sign out"}</button>
        </div>
        <div className="wipe"><div><b>Delete the account</b><small>With every saved game in it. This can’t be undone.</small></div><button type="button" className="btn small snow" aria-expanded={open === "gone"} onClick={() => show(open === "gone" ? "" : "gone")}><Ico name="trash" /> Delete…</button></div>
        {open === "gone" ? (
          <form ref={form} onSubmit={(e) => void submit(e)} onInput={cure(setBad)} noValidate>
            <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
            <Secret label="Your password" name="password" fault={bad.password} />
            {bad._ ? <p className="acct-bad" role="alert">{bad._}</p> : null}
            <div className="acct-row"><button type="button" className="btn small snow" onClick={() => show("")}>Keep it</button><button type="submit" className="btn small bad" disabled={busy}>Delete my account</button></div>
          </form>
        ) : null}
      </div>
    </section>
  );
}

/** In the header: "Sign in", or the player's name. */
export function AccountLink() {
  const { who } = useStore(accountStore);
  return <Link href="/account" className="who" aria-label={who ? `Your account, ${who.name}` : undefined}><Ico name="person" /><span>{who ? who.name : "Sign in"}</span></Link>;
}

/** Under a game: where its progress is kept, or how to take it along. */
export function SaveLine({ slug }: { slug: string }) {
  const ready = useHydrated(), { who } = useStore(accountStore);
  if (!ready) return <p className="save-line" aria-hidden="true">&nbsp;</p>;
  return who
    ? <p className="save-line"><Ico name="check" /> Your progress is saved in your account</p>
    : <p className="save-line"><Ico name="person" /> <span><Link className="link" href={`/account?game=${slug}`}>Sign in</Link> to carry on with this game on any device</span></p>;
}
