"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton, buttonClasses } from "@/components/ui/button";
import { Checkbox, Switch } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { Device, GameSourceType, GameStatus } from "@/server/models/types";
import { deleteConfirmPhrase } from "@/server/services/admin/constants";
import type { AuditLogDTO, GameEditDTO, OptionDTO, PackageDTO, SeoInputDTO } from "@/server/services/admin/dto";
import { AdminIcon } from "../admin-icons";
import { errorMessage, useAdminApi, useCan } from "../admin-session";
import { ConfirmDialog, ProgressBar, isoToLocalInput, localInputToIso, slugify, useMutation } from "../client-kit";
import { ImageField } from "../image-field";
import { MarkdownEditor } from "../markdown-editor";
import { SeoFields } from "../seo-fields";
import { SlugField } from "../slug-field";
import { DateTime, GameStatusBadge, KeyValue, Notice, fmtBytes } from "../ui";

interface FormState {
  title: string;
  slug: string;
  slugTouched: boolean;
  shortDescription: string;
  description: string;
  instructions: string;
  controls: { input: string; action: string }[];
  categoryId: string | null;
  tagIds: string[];
  devices: Device[];
  orientation: "any" | "portrait" | "landscape";
  aspectRatio: string;
  minViewport: { width: number; height: number };
  capabilities: { restart: boolean; mute: boolean; save: boolean };
  scoring: GameEditDTO["scoring"];
  achievements: { id: string; name: string; description: string }[];
  source: { type: GameSourceType; url: string | null };
  images: { thumbnail: string | null; banner: string | null; icon: string | null };
  flags: { featured: boolean; trending: boolean; popular: boolean; editorsPick: boolean };
  editorialPriority: number;
  seo: SeoInputDTO;
}

const emptySeo: SeoInputDTO = { title: null, description: null, canonicalUrl: null, ogImage: null, noindex: false };

function initial(g: GameEditDTO | null): FormState {
  if (!g)
    return {
      title: "",
      slug: "",
      slugTouched: false,
      shortDescription: "",
      description: "",
      instructions: "",
      controls: [],
      categoryId: null,
      tagIds: [],
      devices: ["desktop", "mobile", "tablet"],
      orientation: "any",
      aspectRatio: "16:9",
      minViewport: { width: 320, height: 320 },
      capabilities: { restart: true, mute: true, save: false },
      scoring: { enabled: false, maxScore: 1_000_000, maxScorePerSecond: 1000, minDurationMs: 3000, lowerIsBetter: false, replay: "none" },
      achievements: [],
      source: { type: "package", url: null },
      images: { thumbnail: null, banner: null, icon: null },
      flags: { featured: false, trending: false, popular: false, editorsPick: false },
      editorialPriority: 0,
      seo: emptySeo,
    };
  return {
    title: g.title,
    slug: g.slug,
    slugTouched: true,
    shortDescription: g.shortDescription,
    description: g.description,
    instructions: g.instructions,
    controls: g.controls,
    categoryId: g.categoryId,
    tagIds: g.tagIds,
    devices: g.devices,
    orientation: g.orientation,
    aspectRatio: g.aspectRatio,
    minViewport: g.minViewport,
    capabilities: g.capabilities,
    scoring: g.scoring,
    achievements: g.achievements,
    source: { type: g.source.type, url: g.source.url },
    images: g.images,
    flags: g.flags,
    editorialPriority: g.editorialPriority,
    seo: g.seo,
  };
}

function payload(f: FormState) {
  const { slugTouched: _s, ...rest } = f;
  void _s;
  return rest;
}

function num(v: string, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 rounded-md border border-line bg-surface">
      <header className="border-b border-line px-4 py-3 sm:px-5">
        <h2 id={`${id}-h`} className="text-[0.9375rem] font-semibold text-fg">{title}</h2>
        {description ? <p className="mt-0.5 text-[0.8125rem] text-muted">{description}</p> : null}
      </header>
      <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

export interface GameEditorProps {
  game: GameEditDTO | null;
  categories: OptionDTO[];
  tags: OptionDTO[];
  packages: PackageDTO[];
  audit: AuditLogDTO[] | null;
  maxZipBytes: number;
  embedAllowlist: string[];
}

export function GameEditor({ game, categories, tags, packages: initialPackages, audit, maxZipBytes, embedAllowlist }: GameEditorProps) {
  const api = useAdminApi();
  const can = useCan();
  const router = useRouter();
  const m = useMutation();
  const uid = useId();
  const [form, setForm] = useState<FormState>(() => initial(game));
  const [saved, setSaved] = useState<string>(() => JSON.stringify(payload(initial(game))));
  const dirty = JSON.stringify(payload(form)) !== saved;
  // Ownership-aware: games.write, or games.write_own on games this admin created (server re-checks).
  const readOnly = game ? !game.canEdit : !(can("games.write") || can("games.write_own"));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = payload(form);
    const res = await m.run(() => (game ? api.put<{ game: GameEditDTO }>(`/api/admin/games/${game.id}`, body) : api.post<{ game: GameEditDTO }>("/api/admin/games", body)), {
      success: game ? "Game saved" : "Game created as a draft",
    });
    if (!res) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
      return;
    }
    setSaved(JSON.stringify(payload(initial(res.game))));
    setForm(initial(res.game));
    if (!game) router.replace(`/admin/games/${res.game.id}/edit`);
    else router.refresh();
  }

  const errorCount = Object.keys(m.errors).length;

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
      <form id="game-form" onSubmit={save} noValidate className="flex min-w-0 flex-col gap-5">
        {errorCount > 0 ? (
          <Notice tone="danger">
            <strong className="font-semibold">{errorCount} field{errorCount === 1 ? "" : "s"} need attention.</strong>{" "}
            {Object.entries(m.errors).slice(0, 4).map(([k, v]) => `${k}: ${v}`).join(" · ")}
          </Notice>
        ) : null}
        {readOnly ? <Notice>You can view this game but your role can&apos;t edit it.</Notice> : null}

        <fieldset disabled={readOnly} className="contents">
          <Section id="basics" title="Basics">
            <FormField id={`${uid}-title`} label="Title" required error={m.err("title")}>
              <Input value={form.title} maxLength={80} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value, slug: f.slugTouched ? f.slug : slugify(e.target.value) }))} />
            </FormField>
            <SlugField id={`${uid}-slug`} type="game" excludeId={game?.id} value={form.slug} prefix="/games/" onChange={(v) => setForm((f) => ({ ...f, slug: v, slugTouched: true }))} error={m.err("slug")} disabled={readOnly} />
            <FormField id={`${uid}-short`} label="Short description" required hint={`${form.shortDescription.length}/160 · Shown on cards and in search results.`} error={m.err("shortDescription")}>
              <Textarea rows={2} maxLength={160} value={form.shortDescription} onChange={(e) => set("shortDescription", e.target.value)} />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id={`${uid}-cat`} label="Category" error={m.err("categoryId")}>
                <Select value={form.categoryId ?? ""} onChange={(e) => set("categoryId", e.target.value || null)}>
                  <option value="">No category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </Select>
              </FormField>
              <FormField id={`${uid}-prio`} label="Editorial priority" hint="Higher numbers appear first in editorial sorts (−1000 to 1000)." error={m.err("editorialPriority")}>
                <Input type="number" min={-1000} max={1000} step={1} value={form.editorialPriority} onChange={(e) => set("editorialPriority", Math.trunc(num(e.target.value)))} />
              </FormField>
            </div>
            <TagSelect options={tags} value={form.tagIds} onChange={(v) => set("tagIds", v)} error={m.err("tagIds")} />
          </Section>

          <Section id="content" title="Content" description="Markdown is rendered safely: no raw HTML, links limited to http(s) and site paths.">
            <MarkdownEditor id={`${uid}-desc`} label="Full description" value={form.description} onChange={(v) => set("description", v)} maxLength={10_000} error={m.err("description")} />
            <MarkdownEditor id={`${uid}-instr`} label="How to play" rows={6} value={form.instructions} onChange={(v) => set("instructions", v)} maxLength={5_000} error={m.err("instructions")} />
            <ControlsEditor value={form.controls} onChange={(v) => set("controls", v)} error={m.err("controls")} />
          </Section>

          <Section id="player" title="Player & devices">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium text-fg">Supported devices</legend>
              <div className="flex flex-wrap gap-5">
                {(["desktop", "mobile", "tablet"] as const).map((d) => (
                  <Checkbox
                    key={d}
                    id={`${uid}-dev-${d}`}
                    label={d[0]?.toUpperCase() + d.slice(1)}
                    checked={form.devices.includes(d)}
                    onChange={(e) => set("devices", e.target.checked ? [...form.devices, d] : form.devices.filter((x) => x !== d))}
                  />
                ))}
              </div>
              {m.err("devices") ? <p className="text-xs font-medium text-danger">{m.err("devices")}</p> : null}
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-4">
              <FormField id={`${uid}-orient`} label="Orientation" error={m.err("orientation")}>
                <Select value={form.orientation} onChange={(e) => set("orientation", e.target.value as FormState["orientation"])}>
                  <option value="any">Any</option>
                  <option value="landscape">Landscape</option>
                  <option value="portrait">Portrait</option>
                </Select>
              </FormField>
              <FormField id={`${uid}-ratio`} label="Aspect ratio" hint="e.g. 16:9, 4:3, 9:16" error={m.err("aspectRatio")}>
                <Input value={form.aspectRatio} maxLength={5} onChange={(e) => set("aspectRatio", e.target.value)} />
              </FormField>
              <FormField id={`${uid}-minw`} label="Min width (px)" error={m.err("minViewport.width")}>
                <Input type="number" min={200} max={4000} value={form.minViewport.width} onChange={(e) => set("minViewport", { ...form.minViewport, width: Math.trunc(num(e.target.value)) })} />
              </FormField>
              <FormField id={`${uid}-minh`} label="Min height (px)" error={m.err("minViewport.height")}>
                <Input type="number" min={200} max={4000} value={form.minViewport.height} onChange={(e) => set("minViewport", { ...form.minViewport, height: Math.trunc(num(e.target.value)) })} />
              </FormField>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium text-fg">SDK capabilities</legend>
              <div className="flex flex-wrap gap-5">
                <Checkbox id={`${uid}-cap-restart`} label="Restart" checked={form.capabilities.restart} onChange={(e) => set("capabilities", { ...form.capabilities, restart: e.target.checked })} />
                <Checkbox id={`${uid}-cap-mute`} label="Mute" checked={form.capabilities.mute} onChange={(e) => set("capabilities", { ...form.capabilities, mute: e.target.checked })} />
                <Checkbox id={`${uid}-cap-save`} label="Save data" checked={form.capabilities.save} onChange={(e) => set("capabilities", { ...form.capabilities, save: e.target.checked })} />
              </div>
            </fieldset>
          </Section>

          <Section id="scoring" title="Scoring & achievements" description="Server-side bounds applied to every submitted score.">
            <Switch id={`${uid}-score-on`} label="Leaderboard scoring enabled" checked={form.scoring.enabled} onChange={(e) => set("scoring", { ...form.scoring, enabled: e.target.checked })} />
            {form.scoring.enabled ? (
              <div className="grid gap-4 sm:grid-cols-3">
                <FormField id={`${uid}-maxscore`} label="Max score" error={m.err("scoring.maxScore")}>
                  <Input type="number" min={1} value={form.scoring.maxScore} onChange={(e) => set("scoring", { ...form.scoring, maxScore: Math.trunc(num(e.target.value)) })} />
                </FormField>
                <FormField id={`${uid}-mps`} label="Max points / second" error={m.err("scoring.maxScorePerSecond")}>
                  <Input type="number" min={0.001} step="any" value={form.scoring.maxScorePerSecond} onChange={(e) => set("scoring", { ...form.scoring, maxScorePerSecond: num(e.target.value) })} />
                </FormField>
                <FormField id={`${uid}-mindur`} label="Min run length (ms)" error={m.err("scoring.minDurationMs")}>
                  <Input type="number" min={0} value={form.scoring.minDurationMs} onChange={(e) => set("scoring", { ...form.scoring, minDurationMs: Math.trunc(num(e.target.value)) })} />
                </FormField>
                <FormField id={`${uid}-replay`} label="Replay verification" error={m.err("scoring.replay")}>
                  <Select value={form.scoring.replay} onChange={(e) => set("scoring", { ...form.scoring, replay: e.target.value === "2048-v1" ? "2048-v1" : "none" })}>
                    <option value="none">None (scores are unverified)</option>
                    <option value="2048-v1">2048 deterministic replay</option>
                  </Select>
                </FormField>
                <div className="flex items-end pb-2 sm:col-span-2">
                  <Checkbox id={`${uid}-lower`} label="Lower scores are better (e.g. time trials)" checked={form.scoring.lowerIsBetter} onChange={(e) => set("scoring", { ...form.scoring, lowerIsBetter: e.target.checked })} />
                </div>
              </div>
            ) : null}
            <AchievementsEditor value={form.achievements} onChange={(v) => set("achievements", v)} err={m.err} />
          </Section>

          <Section id="source" title="Source" description="Packages are uploaded ZIPs served from the isolated game origin. Embeds load an allowlisted https URL.">
            {form.source.type === "built-in" ? (
              <p className="max-w-prose text-sm text-muted">
                This game ships with the site. Its name, texts and pictures come from the code. Here you can take it offline, and set how its scores are checked.
              </p>
            ) : (
              <>
                <fieldset>
                  <legend className="mb-2 text-sm font-medium text-fg">Source type</legend>
                  <div className="flex flex-wrap gap-5">
                    {(["package", "embed", "hosted"] as const).map((t) => (
                      <label key={t} className="flex cursor-pointer items-center gap-2 text-sm text-fg">
                        <input type="radio" name={`${uid}-src`} value={t} checked={form.source.type === t} onChange={() => set("source", { ...form.source, type: t })} className="accent-[var(--color-frost)]" />
                        {t === "package" ? "Uploaded package" : t === "embed" ? "Third-party embed" : "Hosted elsewhere"}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {form.source.type !== "package" ? (
                  <UrlChecker gameId={game?.id ?? "new"} value={form.source.url ?? ""} onChange={(v) => set("source", { ...form.source, url: v || null })} error={m.err("source.url")} allowlist={embedAllowlist} />
                ) : game ? (
                  <p className="text-sm text-muted">Upload and manage package versions in the <a href="#packages" className="text-frost underline-offset-4 hover:underline">Packages</a> panel.</p>
                ) : (
                  <p className="text-sm text-muted">Save the game first, then upload its ZIP package.</p>
                )}
              </>
            )}
          </Section>

          <Section id="media" title="Images">
            <div className="grid gap-5 lg:grid-cols-3">
              <ImageField label="Thumbnail (16:9)" value={form.images.thumbnail} onChange={(v) => set("images", { ...form.images, thumbnail: v })} hint="Required to publish." error={m.err("images.thumbnail")} />
              <ImageField label="Banner" value={form.images.banner} onChange={(v) => set("images", { ...form.images, banner: v })} error={m.err("images.banner")} />
              <ImageField label="Icon (square)" aspect="aspect-square" value={form.images.icon} onChange={(v) => set("images", { ...form.images, icon: v })} error={m.err("images.icon")} />
            </div>
          </Section>

          <Section id="flags" title="Merchandising flags" description="Flags feed automatic homepage sections and badges.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Switch id={`${uid}-f-featured`} label="Featured" checked={form.flags.featured} onChange={(e) => set("flags", { ...form.flags, featured: e.target.checked })} />
              <Switch id={`${uid}-f-trending`} label="Trending" checked={form.flags.trending} onChange={(e) => set("flags", { ...form.flags, trending: e.target.checked })} />
              <Switch id={`${uid}-f-popular`} label="Popular" checked={form.flags.popular} onChange={(e) => set("flags", { ...form.flags, popular: e.target.checked })} />
              <Switch id={`${uid}-f-pick`} label="Editor's pick" checked={form.flags.editorsPick} onChange={(e) => set("flags", { ...form.flags, editorsPick: e.target.checked })} />
            </div>
          </Section>

          <Section id="seo" title="Search engines">
            <SeoFields value={form.seo} onChange={(v) => set("seo", v)} err={m.err} fallbackTitle={form.title} />
          </Section>
        </fieldset>

        {!readOnly ? (
          <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-between gap-3 rounded-md border border-line-strong bg-raised/95 px-4 py-3 backdrop-blur">
            <span className="text-sm text-muted" aria-live="polite">{dirty ? "Unsaved changes" : game ? "All changes saved" : "New game"}</span>
            <div className="flex gap-2">
              {dirty && game ? (
                <Button variant="ghost" onClick={() => { setForm(initial(game)); m.setErrors({}); }}>Discard</Button>
              ) : null}
              <Button type="submit" variant="primary" loading={m.busy} disabled={!dirty && Boolean(game)}>
                {game ? "Save changes" : "Create draft"}
              </Button>
            </div>
          </div>
        ) : null}
      </form>

      {game ? (
        <aside className="flex flex-col gap-5" aria-label="Game status and history">
          <StatusPanel game={game} dirty={dirty} />
          {game.source.type === "built-in" ? null : <PackagesPanel game={game} initial={initialPackages} maxZipBytes={maxZipBytes} />}
          {audit ? <AuditPanel items={audit} gameId={game.id} /> : null}
          {can("games.delete") ? <DangerPanel game={game} onDeleted={() => setSaved(JSON.stringify(payload(form)))} /> : null}
        </aside>
      ) : (
        <aside className="hidden xl:block">
          <Notice>New games are saved as drafts. After saving you can upload a package, preview, and publish.</Notice>
        </aside>
      )}
    </div>
  );

}


function StatusPanel({ game, dirty }: { game: GameEditDTO; dirty: boolean }) {
  const api = useAdminApi();
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const uid = useId();
  const [when, setWhen] = useState(isoToLocalInput(game.publishAt));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function act(action: "publish" | "unpublish" | "schedule" | "archive" | "draft") {
    setError(null);
    const publishAt = action === "schedule" ? localInputToIso(when) : undefined;
    if (action === "schedule" && !publishAt) {
      setError("Choose a date and time.");
      return;
    }
    setBusy(action);
    try {
      await api.post(`/api/admin/games/${game.id}/status`, action === "schedule" ? { action, publishAt } : { action });
      toast({ tone: "success", title: { publish: "Published", unpublish: "Unpublished", schedule: "Scheduled", archive: "Archived", draft: "Moved to drafts" }[action] });
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }
  const s: GameStatus = game.status;
  const canPublish = can("games.publish");
  return (
    <section aria-labelledby="status-h" className="rounded-md border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="status-h" className="text-[0.9375rem] font-semibold text-fg">Status</h2>
        <GameStatusBadge status={s} />
      </div>
      <div className="mt-3">
        <KeyValue
          items={[
            { label: "First published", value: <DateTime iso={game.publishedAt} /> },
            ...(s === "scheduled" ? [{ label: "Goes live", value: <DateTime iso={game.publishAt} /> }] : []),
            { label: "Updated", value: <DateTime iso={game.updatedAt} /> },
            { label: "Plays", value: game.stats.plays.toLocaleString("en") },
            { label: "Rating", value: game.stats.ratingAverage ? `${game.stats.ratingAverage.toFixed(1)} from ${game.stats.ratingCount}` : "No ratings" },
          ]}
        />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={`/admin/games/${game.id}/preview`} className={buttonClasses("quiet", "sm")}>
          <AdminIcon name="eye" size={15} /> Preview
        </Link>
        {s === "published" ? (
          <a href={`/games/${game.slug}`} target="_blank" rel="noopener noreferrer" className={buttonClasses("quiet", "sm")}>
            <AdminIcon name="external" size={15} /> Live page
          </a>
        ) : null}
        {game.canEdit ? (
          <Button
            size="sm"
            variant="quiet"
            onClick={async () => {
              try {
                const r = await api.post<{ game: { id: string } }>(`/api/admin/games/${game.id}/duplicate`);
                toast({ tone: "success", title: "Duplicated as a draft" });
                router.push(`/admin/games/${r.game.id}/edit`);
              } catch (err) {
                toast({ tone: "error", title: "Couldn't duplicate", description: errorMessage(err) });
              }
            }}
          >
            <AdminIcon name="copy" size={15} /> Duplicate
          </Button>
        ) : null}
      </div>
      {canPublish ? (
        <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
          {dirty ? <Notice tone="warning">Save your changes before changing the status.</Notice> : null}
          <div className="flex flex-wrap gap-2">
            {s !== "published" ? (
              <Button size="sm" variant="primary" loading={busy === "publish"} disabled={dirty || busy !== null} onClick={() => act("publish")}>Publish now</Button>
            ) : (
              <Button size="sm" variant="secondary" loading={busy === "unpublish"} disabled={dirty || busy !== null} onClick={() => act("unpublish")}>Unpublish</Button>
            )}
            {s !== "draft" ? <Button size="sm" variant="ghost" loading={busy === "draft"} disabled={dirty || busy !== null} onClick={() => act("draft")}>Move to draft</Button> : null}
            {s !== "archived" ? <Button size="sm" variant="ghost" loading={busy === "archive"} disabled={dirty || busy !== null} onClick={() => act("archive")}>Archive</Button> : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${uid}-when`} className="text-sm font-medium text-fg">Schedule publish</label>
            <div className="flex gap-2">
              <Input id={`${uid}-when`} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
              <Button size="sm" variant="secondary" className="h-10" loading={busy === "schedule"} disabled={dirty || busy !== null} onClick={() => act("schedule")}>
                Schedule
              </Button>
            </div>
            <p className="text-xs text-muted">Your local time. Published by the scheduler job within a few minutes.</p>
          </div>
          {error ? <p role="alert" className="text-sm font-medium text-danger">{error}</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function PackagesPanel({ game, initial: init, maxZipBytes }: { game: GameEditDTO; initial: PackageDTO[]; maxZipBytes: number }) {
  const api = useAdminApi();
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const uid = useId();
  const [items, setItems] = useState(init);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<PackageDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activating, setActivating] = useState<string | null>(null);
  const canUpload = can("uploads.write") && game.canEdit;

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!file) return setError("Choose a .zip file.");
    if (!/\.zip$/i.test(file.name)) return setError("Upload a .zip file.");
    if (file.size > maxZipBytes) return setError(`The file is ${fmtBytes(file.size)}; the limit is ${fmtBytes(maxZipBytes)}.`);
    const fd = new FormData();
    fd.set("file", file);
    setProgress(0);
    try {
      const r = await api.upload<{ package: PackageDTO; activated: boolean }>(`/api/admin/games/${game.id}/package`, fd, setProgress);
      setResult(r.package);
      setFile(null);
      const list = await api.get<{ items: PackageDTO[] }>(`/api/admin/games/${game.id}/package`);
      setItems(list.items);
      if (r.package.status === "ready") {
        toast({ tone: "success", title: r.activated ? "Package uploaded and activated" : "Package uploaded", description: r.activated ? undefined : "Activate it when you're ready." });
        if (r.activated) router.refresh();
      } else toast({ tone: "error", title: "Package rejected", description: `${r.package.errors.length} problem(s) found.` });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProgress(null);
    }
  }

  async function activate(p: PackageDTO) {
    setActivating(p.id);
    try {
      await api.put(`/api/admin/games/${game.id}/package`, { packageId: p.id });
      setItems((all) => all.map((x) => ({ ...x, active: x.id === p.id })));
      toast({ tone: "success", title: `Version ${p.version} is now live for this game` });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Couldn't activate", description: errorMessage(err) });
    } finally {
      setActivating(null);
    }
  }

  return (
    <section id="packages" aria-labelledby="pk-h" className="scroll-mt-20 rounded-md border border-line bg-surface p-4">
      <h2 id="pk-h" className="text-[0.9375rem] font-semibold text-fg">Packages</h2>
      {game.source.type !== "package" ? <p className="mt-1 text-xs text-muted">This game uses an external URL; packages are kept for history.</p> : null}
      {canUpload ? (
        <form onSubmit={upload} className="mt-3 flex flex-col gap-2.5" noValidate>
          <label htmlFor={`${uid}-zip`} className="text-sm text-fg">Upload ZIP (max {fmtBytes(maxZipBytes)})</label>
          <input
            id={`${uid}-zip`}
            type="file"
            accept=".zip,application/zip"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-sm text-muted file:mr-3 file:h-8 file:rounded-sm file:border file:border-line-strong file:bg-raised file:px-3 file:text-fg"
          />
          {progress !== null ? <ProgressBar value={progress} label={progress >= 1 ? "Validating and scanning…" : "Uploading"} /> : null}
          {error ? <p role="alert" className="text-sm font-medium text-danger">{error}</p> : null}
          <Button type="submit" size="sm" variant="secondary" loading={progress !== null} disabled={!file}>
            <AdminIcon name="upload" size={15} /> Upload package
          </Button>
        </form>
      ) : null}
      {result ? <PackageResult p={result} /> : null}
      <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-faint">Version history</h3>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No packages uploaded yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y divide-line rounded-sm border border-line">
          {items.map((p) => (
            <li key={p.id} className="flex flex-col gap-1 px-3 py-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-fg">v{p.version}</span>
                {p.active ? <Badge tone="success">Active</Badge> : p.status === "ready" ? <Badge tone="frost">Ready</Badge> : <Badge tone={p.status === "rejected" ? "danger" : "neutral"}>{p.status}</Badge>}
              </div>
              <span className="text-xs text-muted">
                <DateTime iso={p.createdAt} /> · {p.fileCount} files · {fmtBytes(p.totalBytes)} · scan {p.scan.status}
              </span>
              {p.errors.length ? <span className="text-xs text-danger">{p.errors[0]}{p.errors.length > 1 ? ` (+${p.errors.length - 1} more)` : ""}</span> : null}
              {!p.active && p.status === "ready" && canUpload ? (
                <Button size="sm" variant="ghost" className="self-start" loading={activating === p.id} onClick={() => activate(p)}>Activate this version</Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AuditPanel({ items, gameId }: { items: AuditLogDTO[]; gameId: string }) {
  return (
    <section aria-labelledby="hist-h" className="rounded-md border border-line bg-surface p-4">
      <h2 id="hist-h" className="text-[0.9375rem] font-semibold text-fg">History</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No recorded changes yet.</p>
      ) : (
        <ol className="mt-2 flex flex-col gap-2.5">
          {items.map((a) => (
            <li key={a.id} className="text-sm">
              <span className="font-medium text-fg">{a.action}</span>{" "}
              <span className="text-muted">by {a.actorEmail ?? "system"}</span>
              <span className="block text-xs text-faint"><DateTime iso={a.createdAt} />{typeof a.meta.changed === "string" && a.meta.changed ? ` · ${a.meta.changed}` : ""}</span>
            </li>
          ))}
        </ol>
      )}
      <Link href={`/admin/audit-logs?targetType=game&targetId=${gameId}`} className="mt-3 inline-block text-xs text-frost underline-offset-4 hover:underline">Full audit log</Link>
    </section>
  );
}

function DangerPanel({ game, onDeleted }: { game: GameEditDTO; onDeleted: () => void }) {
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const phrase = deleteConfirmPhrase(game.slug);
  return (
    <section aria-labelledby="danger-h" className="rounded-md border border-danger/30 bg-surface p-4">
      <h2 id="danger-h" className="text-[0.9375rem] font-semibold text-danger">Delete game</h2>
      <p className="mt-1 text-sm text-muted">Permanently removes the game, its packages and files, reviews, reports and scores. Consider archiving instead.</p>
      <Button size="sm" variant="danger" className="mt-3" onClick={() => setOpen(true)}>Delete permanently…</Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Delete “${game.title}”?`}
        description="This can't be undone."
        confirmLabel="Delete game"
        typedConfirmation={phrase}
        onConfirm={async () => {
          try {
            await api.del(`/api/admin/games/${game.id}`, { confirm: phrase });
            toast({ tone: "success", title: "Game deleted" });
            onDeleted();
            router.replace("/admin/games");
            router.refresh();
          } catch (err) {
            toast({ tone: "error", title: "Couldn't delete", description: errorMessage(err) });
            return false;
          }
        }}
      />
    </section>
  );
}

function PackageResult({ p }: { p: PackageDTO }) {
  return (
    <div role="status" className={`mt-3 rounded-sm border px-3 py-2.5 text-sm ${p.status === "ready" ? "border-success/30 bg-success-soft" : "border-danger/30 bg-danger-soft"}`}>
      <p className="font-medium text-fg">{p.status === "ready" ? `Validated v${p.version}` : "Package rejected"}</p>
      <p className="mt-0.5 text-xs text-muted">
        Entry {p.entry} · {p.fileCount} files · {fmtBytes(p.totalBytes)} unzipped · scan: {p.scan.status}
        {p.scan.engine ? ` (${p.scan.engine})` : ""} · {p.active ? "deployed (active)" : p.status === "ready" ? "stored, not active" : "not deployed"}
      </p>
      {p.errors.length ? (
        <ul className="mt-1.5 list-disc pl-5 text-xs text-fg">
          {p.errors.slice(0, 12).map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function TagSelect({ options, value, onChange, error }: { options: OptionDTO[]; value: string[]; onChange: (v: string[]) => void; error: string | null }) {
  const [filter, setFilter] = useState("");
  const id = useId();
  const shown = useMemo(() => options.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase())), [options, filter]);
  const selected = options.filter((o) => value.includes(o.id));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-fg">Tags <span className="font-normal text-muted">({value.length}/20)</span></legend>
      {selected.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected tags">
          {selected.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => onChange(value.filter((v) => v !== t.id))} className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-frost/30 bg-frost-soft px-2 text-xs text-frost hover:bg-frost/20" aria-label={`Remove tag ${t.label}`}>
                {t.label} <AdminIcon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {options.length === 0 ? (
        <p className="text-sm text-muted">No tags exist yet. Create them under Catalog → Tags.</p>
      ) : (
        <>
          <label htmlFor={`${id}-f`} className="sr-only">Filter tags</label>
          <Input id={`${id}-f`} placeholder="Filter tags…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="grid max-h-40 grid-cols-2 gap-x-4 gap-y-1.5 overflow-y-auto rounded-sm border border-line bg-sunken p-2.5 sm:grid-cols-3">
            {shown.map((t) => (
              <Checkbox
                key={t.id}
                id={`${id}-${t.id}`}
                label={t.label}
                checked={value.includes(t.id)}
                disabled={!value.includes(t.id) && value.length >= 20}
                onChange={(e) => onChange(e.target.checked ? [...value, t.id] : value.filter((v) => v !== t.id))}
              />
            ))}
          </div>
        </>
      )}
      {error ? <p className="text-xs font-medium text-danger">{error}</p> : null}
    </fieldset>
  );
}

function ControlsEditor({ value, onChange, error }: { value: { input: string; action: string }[]; onChange: (v: { input: string; action: string }[]) => void; error: string | null }) {
  const id = useId();
  const update = (i: number, k: "input" | "action", v: string) => onChange(value.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-fg">Controls</legend>
      {value.length === 0 ? <p className="text-sm text-muted">No controls listed.</p> : null}
      {value.map((c, i) => (
        <div key={i} className="grid grid-cols-[1fr_2fr_auto] items-center gap-2">
          <label className="sr-only" htmlFor={`${id}-in-${i}`}>Input {i + 1}</label>
          <Input id={`${id}-in-${i}`} placeholder="Arrow keys" maxLength={60} value={c.input} onChange={(e) => update(i, "input", e.target.value)} />
          <label className="sr-only" htmlFor={`${id}-ac-${i}`}>Action {i + 1}</label>
          <Input id={`${id}-ac-${i}`} placeholder="Move" maxLength={120} value={c.action} onChange={(e) => update(i, "action", e.target.value)} />
          <IconButton icon="close" size="sm" label={`Remove control ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      <Button size="sm" variant="ghost" className="self-start" disabled={value.length >= 20} onClick={() => onChange([...value, { input: "", action: "" }])}>
        <AdminIcon name="plus" size={15} /> Add control
      </Button>
      {error ? <p className="text-xs font-medium text-danger">{error}</p> : null}
    </fieldset>
  );
}

function AchievementsEditor({ value, onChange, err }: { value: { id: string; name: string; description: string }[]; onChange: (v: { id: string; name: string; description: string }[]) => void; err: (p: string) => string | null }) {
  const id = useId();
  const update = (i: number, k: "id" | "name" | "description", v: string) => onChange(value.map((a, j) => (j === i ? { ...a, [k]: v } : a)));
  return (
    <fieldset className="flex flex-col gap-2 border-t border-line pt-4">
      <legend className="sr-only">Achievements</legend>
      <p className="text-sm font-medium text-fg">Achievements <span className="font-normal text-muted">({value.length}/50)</span></p>
      <p className="text-xs text-muted">The game unlocks achievements by id through the SDK; unknown ids are rejected by the API.</p>
      {value.map((a, i) => (
        <div key={i} className="grid gap-2 rounded-sm border border-line bg-sunken p-2.5 sm:grid-cols-[10rem_1fr_auto]">
          <FormField id={`${id}-id-${i}`} label="Id" error={err(`achievements.${i}.id`)}>
            <Input value={a.id} maxLength={64} spellCheck={false} onChange={(e) => update(i, "id", e.target.value.toLowerCase())} />
          </FormField>
          <FormField id={`${id}-nm-${i}`} label="Name" error={err(`achievements.${i}.name`)}>
            <Input value={a.name} maxLength={60} onChange={(e) => update(i, "name", e.target.value)} />
          </FormField>
          <div className="flex items-end">
            <IconButton icon="close" size="sm" label={`Remove achievement ${a.name || i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))} />
          </div>
          <FormField id={`${id}-ds-${i}`} label="Description" className="sm:col-span-3" error={err(`achievements.${i}.description`)}>
            <Input value={a.description} maxLength={200} onChange={(e) => update(i, "description", e.target.value)} />
          </FormField>
        </div>
      ))}
      <Button size="sm" variant="ghost" className="self-start" disabled={value.length >= 50} onClick={() => onChange([...value, { id: "", name: "", description: "" }])}>
        <AdminIcon name="plus" size={15} /> Add achievement
      </Button>
      {err("achievements") ? <p className="text-xs font-medium text-danger">{err("achievements")}</p> : null}
    </fieldset>
  );
}

function UrlChecker({ gameId, value, onChange, error, allowlist }: { gameId: string; value: string; onChange: (v: string) => void; error: string | null; allowlist: string[] }) {
  const api = useAdminApi();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string; finalUrl: string | null } | null>(null);
  async function check() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await api.post<{ ok: boolean; message: string; finalUrl: string | null }>(`/api/admin/games/${gameId}/check-url`, { url: value }));
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err), finalUrl: null });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <FormField id={`${id}-url`} label="Game URL" required hint={allowlist.length ? `Allowed hosts: ${allowlist.join(", ")}` : "The embed allowlist is empty. Add hostnames in Settings before using embeds."} error={error}>
        <Input type="url" inputMode="url" placeholder="https://games.example.com/play/…" value={value} onChange={(e) => { onChange(e.target.value); setResult(null); }} />
      </FormField>
      <div className="flex items-center gap-3">
        <Button size="sm" variant="secondary" loading={busy} disabled={!value} onClick={check}>
          <AdminIcon name="link" size={15} /> Check URL
        </Button>
        {result ? (
          <span role="status" className={`text-sm ${result.ok ? "text-success" : "text-danger"}`}>
            {result.message}
          </span>
        ) : null}
      </div>
    </div>
  );
}
