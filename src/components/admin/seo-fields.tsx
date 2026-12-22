"use client";
import { useId } from "react";
import { Switch } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import type { SeoInputDTO } from "@/server/services/admin/dto";
import { ImageField } from "./image-field";

/** Per-entity SEO overrides. `err(path)` returns the field error for "seo.<field>". */
export function SeoFields({ value, onChange, err, fallbackTitle }: { value: SeoInputDTO; onChange: (v: SeoInputDTO) => void; err: (path: string) => string | null; fallbackTitle?: string }) {
  const id = useId();
  const set = <K extends keyof SeoInputDTO>(k: K, v: SeoInputDTO[K]) => onChange({ ...value, [k]: v });
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="sr-only">Search engine settings</legend>
      <FormField
        id={`${id}-title`}
        label="SEO title"
        optional
        hint={`${(value.title ?? "").length}/70 · Leave empty to use ${fallbackTitle ? `“${fallbackTitle}”` : "the name"} with the site title template.`}
        error={err("seo.title")}
      >
        <Input value={value.title ?? ""} maxLength={70} onChange={(e) => set("title", e.target.value || null)} />
      </FormField>
      <FormField id={`${id}-desc`} label="Meta description" optional hint={`${(value.description ?? "").length}/170 · Shown in search results.`} error={err("seo.description")}>
        <Textarea rows={2} value={value.description ?? ""} maxLength={170} onChange={(e) => set("description", e.target.value || null)} />
      </FormField>
      <FormField id={`${id}-canon`} label="Canonical URL" optional hint="Only set this when the content lives at another https URL." error={err("seo.canonicalUrl")}>
        <Input type="url" inputMode="url" placeholder="https://…" value={value.canonicalUrl ?? ""} onChange={(e) => set("canonicalUrl", e.target.value || null)} />
      </FormField>
      <ImageField label="Social share image" value={value.ogImage} onChange={(v) => set("ogImage", v)} hint="1200×630 recommended." error={err("seo.ogImage")} />
      <Switch
        id={`${id}-noindex`}
        label="Hide from search engines (noindex)"
        description="Adds a noindex robots tag and removes the page from the sitemap."
        checked={value.noindex}
        onChange={(e) => set("noindex", e.target.checked)}
      />
    </fieldset>
  );
}
