"use client";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { safeOpen } from "@/lib/security/safe-navigation";
import type { HomepageSectionType } from "@/server/models/types";
import { AD_SLOT_INFO, AD_SLOT_KEYS, ADMIN_SECTION_TYPES, SECTION_TYPE_INFO } from "@/server/services/admin/constants";
import type { GameRefDTO, HomepageConfigDTO, HomepageSectionInputDTO, OptionDTO } from "@/server/services/admin/dto";
import { AdminIcon } from "../admin-icons";
import { errorMessage, fieldErrors, useAdminApi } from "../admin-session";
import { ConfirmDialog, isoToLocalInput, localInputToIso } from "../client-kit";
import { GamePicker } from "../game-picker";
import { DateTime, Notice, table } from "../ui";

type Section = HomepageSectionInputDTO;

const GAME_ROW_TYPES: HomepageSectionType[] = ["trending", "most_played", "recently_added", "editors_picks", "recommended", "collection", "custom_games"];

function newSection(type: HomepageSectionType): Section {
  return {
    id: crypto.randomUUID(),
    type,
    title: type === "ad" || type === "banner" ? "" : SECTION_TYPE_INFO[type].label,
    subtitle: null,
    visible: true,
    limit: type === "hero" ? 3 : 12,
    gameIds: [],
    collectionId: null,
    bannerId: null,
    adPlacementKey: null,
    ctaLabel: null,
    ctaHref: null,
    display: "row",
  };
}

/** A sensible starting layout (only used when nothing has been saved yet). */
function starterLayout(): Section[] {
  return (["trending", "popular_categories", "recently_added", "editors_picks", "most_played"] as const).map(newSection);
}

const STATUS_TONE = { draft: "neutral", published: "success", scheduled: "frost", superseded: "neutral" } as const;

export function HomepageBuilder({
  versions,
  gameRefs,
  collections,
  banners,
}: {
  versions: HomepageConfigDTO[];
  gameRefs: GameRefDTO[];
  collections: OptionDTO[];
  banners: OptionDTO[];
}) {
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const uid = useId();
  const draft = versions.find((v) => v.status === "draft") ?? null;
  const published = versions.find((v) => v.status === "published") ?? null;
  const scheduled = versions.find((v) => v.status === "scheduled") ?? null;
  const base = draft ?? published;

  const [sections, setSections] = useState<Section[]>(() => base?.sections ?? []);
  const [note, setNote] = useState(draft?.note ?? "");
  const [refs, setRefs] = useState<Record<string, GameRefDTO>>(() => Object.fromEntries(gameRefs.map((g) => [g.id, g])));
  const [savedJson, setSavedJson] = useState(() => JSON.stringify({ s: draft?.sections ?? null, n: draft?.note ?? "" }));
  const dirty = JSON.stringify({ s: sections, n: note }) !== savedJson;
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [addType, setAddType] = useState<HomepageSectionType>("custom_games");
  const [when, setWhen] = useState(isoToLocalInput(scheduled?.publishAt));
  const [rollback, setRollback] = useState<HomepageConfigDTO | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (i: number, patch: Partial<Section>) => setSections((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) =>
    setSections((all) => {
      const next = [...all];
      const a = next[i];
      const b = next[i + d];
      if (!a || !b) return all;
      next[i] = b;
      next[i + d] = a;
      return next;
    });
  const err = (i: number, f: string) => errors[`sections.${i}.${f}`] ?? null;

  async function saveDraft(): Promise<HomepageConfigDTO | null> {
    setErrors({});
    try {
      const r = await api.put<{ config: HomepageConfigDTO }>("/api/admin/homepage", { sections, note: note || null });
      setSavedJson(JSON.stringify({ s: r.config.sections, n: r.config.note ?? "" }));
      setSections(r.config.sections);
      return r.config;
    } catch (e) {
      setErrors(fieldErrors(e));
      toast({ tone: "error", title: "Couldn't save the draft", description: errorMessage(e) });
      return null;
    }
  }

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  }

  const onSave = () =>
    run("save", async () => {
      const c = await saveDraft();
      if (c) {
        toast({ tone: "success", title: `Draft v${c.version} saved` });
        router.refresh();
      }
    });

  const onPreview = () =>
    run("preview", async () => {
      const c = dirty || !draft ? await saveDraft() : draft;
      if (!c) return;
      safeOpen(`/?preview=${encodeURIComponent(c.id)}`);
      router.refresh();
    });

  const onPublish = () =>
    run("publish", async () => {
      const c = dirty || !draft ? await saveDraft() : draft;
      if (!c) return;
      try {
        await api.post(`/api/admin/homepage/${c.id}`, { action: "publish" });
        toast({ tone: "success", title: `Homepage v${c.version} is live` });
        router.refresh();
      } catch (e) {
        toast({ tone: "error", title: "Couldn't publish", description: errorMessage(e) });
      }
    });

  const onSchedule = () =>
    run("schedule", async () => {
      const publishAt = localInputToIso(when);
      if (!publishAt) {
        toast({ tone: "error", title: "Choose a date and time to schedule" });
        return;
      }
      const c = dirty || !draft ? await saveDraft() : draft;
      if (!c) return;
      try {
        await api.post(`/api/admin/homepage/${c.id}`, { action: "schedule", publishAt });
        toast({ tone: "success", title: `v${c.version} scheduled` });
        router.refresh();
      } catch (e) {
        toast({ tone: "error", title: "Couldn't schedule", description: errorMessage(e) });
      }
    });

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {published ? (
            <span>
              Live: <strong className="text-fg">v{published.version}</strong> since <DateTime iso={published.publishedAt} />
            </span>
          ) : (
            <span>Nothing published yet — the public homepage uses the automatic default layout.</span>
          )}
          {scheduled ? <Badge tone="frost">v{scheduled.version} scheduled for <DateTime iso={scheduled.publishAt} /></Badge> : null}
          <span className="ml-auto" aria-live="polite">{dirty ? "Unsaved changes" : draft ? `Editing draft v${draft.version}` : ""}</span>
        </div>

        {errors._ || Object.keys(errors).length ? <Notice tone="danger">Some sections need attention. Fields with problems are marked below.</Notice> : null}

        {sections.length === 0 ? (
          <div className="rounded-md border border-dashed border-line px-6 py-10 text-center">
            <p className="text-sm text-muted">No sections yet.</p>
            <Button className="mt-3" variant="secondary" onClick={() => setSections(starterLayout())}>Start from the default layout</Button>
          </div>
        ) : (
          <ol className="flex flex-col gap-3">
            {sections.map((s, i) => {
              const info = SECTION_TYPE_INFO[s.type];
              const usesGames = s.type === "hero" || s.type === "custom_games";
              const usesCta = s.type !== "banner" && s.type !== "ad" && s.type !== "popular_categories";
              const sid = `${uid}-${s.id}`;
              return (
                <li key={s.id} className={`rounded-md border bg-surface ${s.visible ? "border-line" : "border-dashed border-line opacity-80"}`}>
                  <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
                    <span className="text-xs tabular-nums text-faint">{i + 1}</span>
                    <span className="font-medium text-fg">{info.label}</span>
                    {!s.visible ? <Badge>Hidden</Badge> : null}
                    <span className="hidden text-xs text-muted md:inline">{info.hint}</span>
                    <div className="ml-auto flex items-center gap-0.5">
                      <IconButton icon="chevron-up" size="sm" label={`Move section ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} />
                      <IconButton icon="chevron-down" size="sm" label={`Move section ${i + 1} down`} disabled={i === sections.length - 1} onClick={() => move(i, 1)} />
                      <IconButton icon="close" size="sm" label={`Remove section ${i + 1}`} onClick={() => setSections((all) => all.filter((x) => x.id !== s.id))} />
                    </div>
                  </div>
                  <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
                    {s.type !== "ad" ? (
                      <FormField id={`${sid}-title`} label="Title" error={err(i, "title")} optional={s.type === "banner"}>
                        <Input value={s.title} maxLength={80} onChange={(e) => update(i, { title: e.target.value })} />
                      </FormField>
                    ) : null}
                    {s.type !== "ad" && s.type !== "banner" ? (
                      <FormField id={`${sid}-sub`} label="Subtitle" optional error={err(i, "subtitle")}>
                        <Input value={s.subtitle ?? ""} maxLength={160} onChange={(e) => update(i, { subtitle: e.target.value || null })} />
                      </FormField>
                    ) : null}
                    {s.type !== "banner" && s.type !== "ad" ? (
                      <FormField id={`${sid}-limit`} label="Items to show" error={err(i, "limit")}>
                        <Input type="number" min={1} max={24} value={s.limit} onChange={(e) => update(i, { limit: Math.max(1, Math.min(24, Math.trunc(Number(e.target.value) || 1))) })} />
                      </FormField>
                    ) : null}
                    {GAME_ROW_TYPES.includes(s.type) ? (
                      <FormField id={`${sid}-display`} label="Display">
                        <Select value={s.display} onChange={(e) => update(i, { display: e.target.value === "grid" ? "grid" : e.target.value === "large" ? "large" : "row" })}>
                          <option value="row">Scrolling row</option>
                          <option value="grid">Grid</option>
                          <option value="large">Large cards</option>
                        </Select>
                      </FormField>
                    ) : null}
                    {s.type === "collection" ? (
                      <FormField id={`${sid}-col`} label="Collection" error={err(i, "collectionId")}>
                        <Select value={s.collectionId ?? ""} onChange={(e) => update(i, { collectionId: e.target.value || null })}>
                          <option value="">Choose a collection…</option>
                          {collections.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                        </Select>
                      </FormField>
                    ) : null}
                    {s.type === "banner" ? (
                      <FormField id={`${sid}-ban`} label="Banner" error={err(i, "bannerId")} hint={banners.length ? undefined : "Create a banner first under Content → Banners."}>
                        <Select value={s.bannerId ?? ""} onChange={(e) => update(i, { bannerId: e.target.value || null })}>
                          <option value="">Choose a banner…</option>
                          {banners.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                        </Select>
                      </FormField>
                    ) : null}
                    {s.type === "ad" ? (
                      <FormField id={`${sid}-ad`} label="Ad placement" error={err(i, "adPlacementKey")} hint="Shown only when ads are enabled and the placement is on.">
                        <Select value={s.adPlacementKey ?? ""} onChange={(e) => update(i, { adPlacementKey: AD_SLOT_KEYS.find((k) => k === e.target.value) ?? null })}>
                          <option value="">Choose a placement…</option>
                          {AD_SLOT_KEYS.map((k) => <option key={k} value={k}>{AD_SLOT_INFO[k].label}</option>)}
                        </Select>
                      </FormField>
                    ) : null}
                    {usesGames ? (
                      <div className="sm:col-span-2">
                        <GamePicker
                          label={s.type === "hero" ? "Spotlight games" : "Games"}
                          max={24}
                          value={s.gameIds.map((id) => refs[id] ?? { id, title: "(unknown game)", slug: "", status: "draft", thumbnail: null })}
                          onChange={(v) => {
                            setRefs((r) => ({ ...r, ...Object.fromEntries(v.map((g) => [g.id, g])) }));
                            update(i, { gameIds: v.map((g) => g.id) });
                          }}
                          error={err(i, "gameIds")}
                          hint="Only published games appear publicly."
                        />
                      </div>
                    ) : null}
                    {usesCta ? (
                      <>
                        <FormField id={`${sid}-ctal`} label="Button label" optional error={err(i, "ctaLabel")}>
                          <Input value={s.ctaLabel ?? ""} maxLength={40} placeholder="See all" onChange={(e) => update(i, { ctaLabel: e.target.value || null })} />
                        </FormField>
                        <FormField id={`${sid}-ctah`} label="Button link" optional hint="Internal path (/games?sort=popular) or https:// URL." error={err(i, "ctaHref")}>
                          <Input value={s.ctaHref ?? ""} maxLength={500} placeholder="/games" onChange={(e) => update(i, { ctaHref: e.target.value || null })} />
                        </FormField>
                      </>
                    ) : null}
                    <div className="sm:col-span-2">
                      <Switch id={`${sid}-vis`} label="Visible" description="Hidden sections stay in the layout but aren't shown." checked={s.visible} onChange={(e) => update(i, { visible: e.target.checked })} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <div className="flex flex-wrap items-end gap-2 rounded-md border border-line bg-surface p-3">
          <FormField id={`${uid}-add`} label="Add a section" className="min-w-56 flex-1">
            <Select value={addType} onChange={(e) => setAddType(ADMIN_SECTION_TYPES.find((t) => t === e.target.value) ?? "custom_games")}>
              {ADMIN_SECTION_TYPES.map((t) => <option key={t} value={t}>{SECTION_TYPE_INFO[t].label} — {SECTION_TYPE_INFO[t].hint}</option>)}
            </Select>
          </FormField>
          <Button variant="secondary" disabled={sections.length >= 30} onClick={() => setSections((all) => [...all, newSection(addType)])}>
            <AdminIcon name="plus" size={15} /> Add section
          </Button>
        </div>
      </div>

      <aside className="flex flex-col gap-5" aria-label="Publishing">
        <section aria-labelledby={`${uid}-pub`} className="rounded-md border border-line bg-surface p-4 xl:sticky xl:top-20">
          <h2 id={`${uid}-pub`} className="text-[0.9375rem] font-semibold text-fg">Publish</h2>
          <FormField id={`${uid}-note`} label="Version note" optional className="mt-3">
            <Input value={note} maxLength={200} placeholder="e.g. Winter sale layout" onChange={(e) => setNote(e.target.value)} />
          </FormField>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" loading={busy === "save"} disabled={busy !== null || (!dirty && Boolean(draft))} onClick={onSave}>Save draft</Button>
            <Button variant="quiet" loading={busy === "preview"} disabled={busy !== null || sections.length === 0} onClick={onPreview}>
              <AdminIcon name="eye" size={15} /> Preview
            </Button>
            <Button variant="primary" loading={busy === "publish"} disabled={busy !== null || sections.length === 0} onClick={onPublish}>Publish now</Button>
          </div>
          <p className="mt-2 text-xs text-muted">Preview and publish save the draft first. Preview opens the public homepage with this draft (admins only).</p>
          <div className="mt-4 flex flex-col gap-1.5 border-t border-line pt-4">
            <label htmlFor={`${uid}-when`} className="text-sm font-medium text-fg">Schedule</label>
            <div className="flex gap-2">
              <Input id={`${uid}-when`} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
              <Button variant="secondary" className="h-10" loading={busy === "schedule"} disabled={busy !== null || sections.length === 0} onClick={onSchedule}>Schedule</Button>
            </div>
            <p className="text-xs text-muted">Your local time. Replaces any other pending schedule.</p>
            {scheduled ? (
              <Button
                size="sm"
                variant="ghost"
                className="self-start"
                loading={busy === "cancel"}
                onClick={() =>
                  run("cancel", async () => {
                    try {
                      await api.post(`/api/admin/homepage/${scheduled.id}`, { action: "cancel_schedule" });
                      toast({ tone: "success", title: "Schedule cancelled" });
                      router.refresh();
                    } catch (e) {
                      toast({ tone: "error", title: "Couldn't cancel", description: errorMessage(e) });
                    }
                  })
                }
              >
                Cancel scheduled v{scheduled.version}
              </Button>
            ) : null}
          </div>
        </section>

        <section aria-labelledby={`${uid}-hist`} className="rounded-md border border-line bg-surface">
          <h2 id={`${uid}-hist`} className="border-b border-line px-4 py-3 text-[0.9375rem] font-semibold text-fg">Version history</h2>
          {versions.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted">No versions saved yet.</p>
          ) : (
            <div className="max-h-[28rem] overflow-y-auto">
              <table className={table.table}>
                <caption className={table.caption}>Homepage versions, newest first</caption>
                <thead>
                  <tr>
                    <th scope="col" className={table.th}>Version</th>
                    <th scope="col" className={table.th}>Status</th>
                    <th scope="col" className={`${table.th} text-right`}><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {versions.map((v) => (
                    <tr key={v.id} className={table.tr}>
                      <th scope="row" className={`${table.td} font-normal`}>
                        <span className="font-medium text-fg">v{v.version}</span>
                        <span className="block text-xs text-faint"><DateTime iso={v.publishedAt ?? v.createdAt} />{v.createdByEmail ? ` · ${v.createdByEmail}` : ""}</span>
                        {v.note ? <span className="block text-xs text-muted">{v.note}</span> : null}
                      </th>
                      <td className={table.td}><Badge tone={STATUS_TONE[v.status]}>{v.status}</Badge></td>
                      <td className={`${table.td} text-right`}>
                        <div className="flex flex-col items-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => { setSections(v.sections); setNote(v.note ?? ""); }} title="Copy this version's sections into the editor">Load</Button>
                          {v.status !== "published" && v.status !== "draft" ? (
                            <Button size="sm" variant="ghost" onClick={() => setRollback(v)}>Roll back</Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </aside>

      <ConfirmDialog
        open={rollback !== null}
        onClose={() => setRollback(null)}
        tone="primary"
        title={`Roll back to v${rollback?.version ?? ""}?`}
        description="Creates a new version with those sections and publishes it immediately. Your current draft is kept."
        confirmLabel="Roll back and publish"
        onConfirm={async () => {
          if (!rollback) return;
          try {
            const r = await api.post<{ config: HomepageConfigDTO }>(`/api/admin/homepage/${rollback.id}`, { action: "rollback" });
            toast({ tone: "success", title: `Rolled back — v${r.config.version} is live` });
            router.refresh();
          } catch (e) {
            toast({ tone: "error", title: "Couldn't roll back", description: errorMessage(e) });
            return false;
          }
        }}
      />
    </div>
  );
}
