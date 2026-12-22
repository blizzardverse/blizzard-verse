/**
 * Replacement for `next/headers` in route-handler tests (there is no Next
 * request scope under Vitest). Cookies live in a module-level jar that tests
 * can inspect and reset; use with:
 *   vi.mock("next/headers", () => import("../helpers/next-headers-mock"));
 */
interface Cookie {
  name: string;
  value: string;
}

export const jar = new Map<string, string>();

export function resetCookies(): void {
  jar.clear();
}

const store = {
  get(name: string): Cookie | undefined {
    const value = jar.get(name);
    return value === undefined ? undefined : { name, value };
  },
  getAll(): Cookie[] {
    return [...jar.entries()].map(([name, value]) => ({ name, value }));
  },
  has(name: string): boolean {
    return jar.has(name);
  },
  set(name: string, value: string, opts?: { maxAge?: number }): void {
    if (opts?.maxAge === 0 || value === "") jar.delete(name);
    else jar.set(name, value);
  },
  delete(name: string): void {
    jar.delete(name);
  },
};

export async function cookies(): Promise<typeof store> {
  return store;
}

export async function headers(): Promise<Headers> {
  return new Headers();
}
