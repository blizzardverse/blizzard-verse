"use client";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Ico, type SiteIconName } from "./icons";

export interface Notice { title: string; text?: string; tone?: "plain" | "good" | "bad"; icon?: SiteIconName }
const NoticeContext = createContext<(n: Notice) => void>(() => {});
export const useNotice = () => useContext(NoticeContext);

/** Short messages at the bottom of the screen. Errors are announced at once, the rest politely. */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<(Notice & { id: number })[]>([]);
  const n = useRef(1);
  const say = useCallback((x: Notice) => {
    const id = n.current++;
    setList((l) => [...l.slice(-1), { ...x, id }]);
    window.setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), x.tone === "bad" ? 7000 : 4200);
  }, []);
  const value = useMemo(() => say, [say]);
  const row = (bad: boolean) => list.filter((t) => (t.tone === "bad") === bad).map((t) => (
    <div key={t.id} className="notice" data-tone={t.tone ?? "plain"}>
      {t.icon ? <Ico name={t.icon} filled={t.icon === "heart"} /> : null}
      <div><b>{t.title}</b>{t.text ? <span>{t.text}</span> : null}</div>
    </div>
  ));
  return (
    <NoticeContext.Provider value={value}>
      {children}
      <div className="notices">
        <div role="status" aria-live="polite">{row(false)}</div>
        <div role="alert" aria-live="assertive">{row(true)}</div>
      </div>
    </NoticeContext.Provider>
  );
}
