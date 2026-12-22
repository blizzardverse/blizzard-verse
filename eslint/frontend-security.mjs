/**
 * Frontend security ESLint fragment (stream E). Import into eslint.config.mjs:
 *
 *   import frontendSecurity from "./eslint/frontend-security.mjs";
 *   const config = [...next, ...nextTs, { rules: {...} }, ...frontendSecurity, { ignores: [...] }];
 *
 * Implemented as a local plugin (`bv-frontend/*`) so it never overrides the
 * options of shared core rules other streams configure (no-restricted-syntax,
 * no-restricted-imports, no-restricted-globals).
 *
 * Exceptions are only ever made with
 *   // eslint-disable-next-line <rule> -- <justification>
 * and tests/frontend-security/guardrails.test.ts fails if a security rule is
 * disabled without a justification or outside the reviewed allowlist.
 */

const SRC = ["src/**/*.{ts,tsx}"];
const CLIENT_DIRS = ["src/components/**/*.{ts,tsx}", "src/lib/client/**/*.{ts,tsx}", "src/lib/security/**/*.{ts,tsx}", "src/app/(public)/**/*.{ts,tsx}", "src/app/admin/**/*.{ts,tsx}"];

/* ---------------- helpers ---------------- */

const isIdent = (n, name) => n && n.type === "Identifier" && n.name === name;
const propName = (m) => (m && m.type === "MemberExpression" ? (m.computed ? (m.property.type === "Literal" ? String(m.property.value) : null) : m.property.name) : null);
const isGlobalObj = (n) => isIdent(n, "window") || isIdent(n, "globalThis") || isIdent(n, "self") || isIdent(n, "document");
const isStringLiteral = (n) => n && ((n.type === "Literal" && typeof n.value === "string") || (n.type === "TemplateLiteral" && n.expressions.length === 0));

/** `location`, `window.location`, `document.location`, `globalThis.location` */
const isLocation = (n) => isIdent(n, "location") || (n?.type === "MemberExpression" && isGlobalObj(n.object) && propName(n) === "location");

function hasUseClient(ast) {
  for (const s of ast.body) {
    if (s.type === "ExpressionStatement" && s.directive) {
      if (s.directive === "use client") return true;
      continue;
    }
    break;
  }
  return false;
}

/* ---------------- rules ---------------- */

const noUnsafeHtmlSinks = {
  meta: { type: "problem", docs: { description: "Ban raw HTML sinks (innerHTML, outerHTML, insertAdjacentHTML, document.write, DOMParser, createContextualFragment, srcdoc)" }, schema: [], messages: { sink: "Raw HTML sink `{{name}}`: render text with React, or sanitized rich text with <SafeHtml> (src/components/ui/safe-html.tsx)." } },
  create(context) {
    const report = (node, name) => context.report({ node, messageId: "sink", data: { name } });
    return {
      AssignmentExpression(node) {
        const p = propName(node.left);
        if (p === "innerHTML" || p === "outerHTML" || p === "srcdoc") report(node, p);
      },
      CallExpression(node) {
        const p = propName(node.callee);
        if (p === "insertAdjacentHTML" || p === "createContextualFragment" || p === "parseFromString" || p === "setHTMLUnsafe") report(node, p);
        if ((p === "write" || p === "writeln") && node.callee.object && (isIdent(node.callee.object, "document") || propName(node.callee.object) === "document")) report(node, `document.${p}`);
      },
      NewExpression(node) {
        if (isIdent(node.callee, "DOMParser") || isIdent(node.callee, "Range")) report(node, `new ${node.callee.name}`);
      },
      JSXAttribute(node) {
        const n = node.name?.name;
        if (n === "srcDoc" || n === "srcdoc") report(node, "srcDoc");
        // Unlike react/no-danger this also catches dynamic tags (<Tag dangerouslySetInnerHTML>) and components.
        if (n === "dangerouslySetInnerHTML") report(node, "dangerouslySetInnerHTML");
      },
    };
  },
};

const noUnsafeNavigation = {
  meta: { type: "problem", docs: { description: "Navigation sinks only via src/lib/security/safe-navigation.ts" }, schema: [], messages: { nav: "`{{name}}` with a dynamic URL: use safeNavigate()/safeOpen()/safeReload() from @/lib/security/safe-navigation." } },
  create(context) {
    const report = (node, name) => context.report({ node, messageId: "nav", data: { name } });
    return {
      AssignmentExpression(node) {
        const l = node.left;
        if (isLocation(l)) report(node, "location =");
        else if (l.type === "MemberExpression" && isLocation(l.object) && ["href", "pathname", "search", "hash", "host", "hostname", "protocol"].includes(propName(l) ?? "")) {
          if (!(propName(l) === "hash" && isStringLiteral(node.right))) report(node, `location.${propName(l)} =`);
        }
      },
      CallExpression(node) {
        const c = node.callee;
        if (c.type === "MemberExpression" && isLocation(c.object) && ["assign", "replace"].includes(propName(c) ?? "")) {
          if (!isStringLiteral(node.arguments[0])) report(node, `location.${propName(c)}()`);
        }
        if (c.type === "MemberExpression" && isGlobalObj(c.object) && propName(c) === "open") report(node, "window.open()");
        // router.push/replace with a value straight from props/data must be validated too.
        if (c.type === "MemberExpression" && isIdent(c.object, "router") && ["push", "replace"].includes(propName(c) ?? "")) {
          const a = node.arguments[0];
          const ok = isStringLiteral(a) || (a?.type === "TemplateLiteral" && a.quasis[0]?.value.cooked?.startsWith("/") && !a.quasis[0].value.cooked.startsWith("//"));
          if (!ok) report(node, `router.${propName(c)}()`);
        }
      },
    };
  },
};

const noDirectWebStorage = {
  meta: { type: "problem", docs: { description: "Web storage / cookies only through src/lib/client/storage.ts" }, schema: [], messages: { storage: "Direct `{{name}}` access: use the stores in @/lib/client/storage (credential guard + safe parsing). Never store tokens client-side." } },
  create(context) {
    const NAMES = new Set(["localStorage", "sessionStorage", "indexedDB"]);
    return {
      Identifier(node) {
        if (!NAMES.has(node.name)) return;
        const p = node.parent;
        // skip property keys / non-computed member properties other than window.X
        if (p?.type === "MemberExpression" && p.property === node && !p.computed && !isGlobalObj(p.object)) return;
        if ((p?.type === "Property" || p?.type === "TSPropertySignature") && p.key === node) return;
        if (p?.type === "ImportSpecifier" || p?.type === "TSQualifiedName") return;
        context.report({ node, messageId: "storage", data: { name: node.name } });
      },
      MemberExpression(node) {
        if (propName(node) === "cookie" && (isIdent(node.object, "document") || propName(node.object) === "document")) context.report({ node, messageId: "storage", data: { name: "document.cookie" } });
        if (propName(node) === "cookieStore" && isGlobalObj(node.object)) context.report({ node, messageId: "storage", data: { name: "cookieStore" } });
      },
    };
  },
};

const noWildcardPostMessage = {
  meta: { type: "problem", docs: { description: "postMessage must target an exact origin" }, schema: [], messages: { wildcard: "postMessage(..., \"*\") broadcasts to whatever origin the frame holds. Pass the exact origin (bridge.targetOriginFor)." } },
  create(context) {
    const isStar = (n) => (n?.type === "Literal" && n.value === "*") || (n?.type === "TemplateLiteral" && n.expressions.length === 0 && n.quasis[0]?.value.cooked === "*");
    return {
      CallExpression(node) {
        if (propName(node.callee) !== "postMessage" && !isIdent(node.callee, "postMessage")) return;
        const t = node.arguments[1];
        if (isStar(t)) return context.report({ node, messageId: "wildcard" });
        if (t?.type === "ObjectExpression") {
          const prop = t.properties.find((p) => p.type === "Property" && (p.key.name === "targetOrigin" || p.key.value === "targetOrigin"));
          if (prop && isStar(prop.value)) return context.report({ node, messageId: "wildcard" });
        }
        // Non-literal origins are only OK when they can't be "*": require a reviewed disable in the bridge.
        if (t && t.type !== "Literal" && t.type !== "ObjectExpression" && t.type !== "TemplateLiteral" && propName(node.callee) === "postMessage" && node.callee.object && propName(node.callee.object) === "contentWindow") {
          context.report({ node, messageId: "wildcard" });
        }
      },
    };
  },
};

const noServerEnvInClient = {
  meta: { type: "problem", docs: { description: "Only NEXT_PUBLIC_* and NODE_ENV in client components" }, schema: [], messages: { env: "`process.env.{{name}}` in a \"use client\" file: only NEXT_PUBLIC_* (and NODE_ENV) are inlined into the bundle; server values would be undefined or leak. Pass data from a server component." } },
  create(context) {
    let client = false;
    return {
      Program(node) {
        client = hasUseClient(node);
      },
      MemberExpression(node) {
        if (!client) return;
        const o = node.object;
        if (!(o?.type === "MemberExpression" && isIdent(o.object, "process") && propName(o) === "env")) return;
        const name = propName(node);
        if (name === null) return context.report({ node, messageId: "env", data: { name: "[computed]" } });
        if (name === "NODE_ENV" || name.startsWith("NEXT_PUBLIC_")) return;
        context.report({ node, messageId: "env", data: { name } });
      },
      // `const { SECRET } = process.env`
      VariableDeclarator(node) {
        if (!client) return;
        const i = node.init;
        if (i?.type === "MemberExpression" && isIdent(i.object, "process") && propName(i) === "env") context.report({ node, messageId: "env", data: { name: "{…}" } });
      },
    };
  },
};

const noServerImportsInClient = {
  meta: {
    type: "problem",
    docs: { description: "Client code must not import server modules" },
    schema: [{ type: "object", properties: { allow: { type: "array", items: { type: "string" } } }, additionalProperties: false }],
    messages: { imp: "Client code imports server module `{{src}}`. Move shared constants/types to a client-safe module, or use `import type`." },
  },
  create(context) {
    const allow = new Set(context.options[0]?.allow ?? []);
    const filename = context.filename ?? context.getFilename();
    const alwaysClient = /(^|[\\/])src[\\/]lib[\\/](client|security)[\\/]/.test(filename);
    let client = alwaysClient;
    const banned = (src) => !allow.has(src) && (/^@\/server(\/|$)/.test(src) || src === "@/config/env" || src.startsWith("@/config/env/") || src === "server-only" || /^node:/.test(src) || src === "mongodb" || src === "ioredis" || src === "@node-rs/argon2");
    const check = (node, src, typeOnly) => {
      if (client && !typeOnly && typeof src === "string" && banned(src)) context.report({ node, messageId: "imp", data: { src } });
    };
    return {
      Program(node) {
        client = alwaysClient || hasUseClient(node);
      },
      ImportDeclaration(node) {
        const typeOnly = node.importKind === "type" || (node.specifiers.length > 0 && node.specifiers.every((s) => s.importKind === "type"));
        // json.ts is server-safe by design; its own imports are still checked.
        check(node, node.source.value, typeOnly);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source.value, node.exportKind === "type");
      },
      ExportAllDeclaration(node) {
        check(node, node.source.value, node.exportKind === "type");
      },
      ImportExpression(node) {
        if (node.source.type === "Literal") check(node, node.source.value, false);
      },
    };
  },
};

const noUnsafeMerge = {
  meta: { type: "problem", docs: { description: "Prototype pollution: no Object.assign/deep merge from untrusted values" }, schema: [], messages: { merge: "`{{name}}` copies keys from a non-literal source (prototype pollution risk). Use safeMerge()/createDict() from @/lib/security/json, or spread a validated object." } },
  create(context) {
    const MERGERS = new Set(["merge", "deepMerge", "mergeDeep", "extend", "defaultsDeep", "mergeWith", "assignIn", "set", "setWith"]);
    return {
      CallExpression(node) {
        const c = node.callee;
        if (c.type === "MemberExpression" && isIdent(c.object, "Object") && propName(c) === "assign") {
          const sources = node.arguments.slice(1);
          if (sources.some((s) => s.type !== "ObjectExpression")) context.report({ node, messageId: "merge", data: { name: "Object.assign" } });
        }
        if (c.type === "MemberExpression" && (isIdent(c.object, "_") || isIdent(c.object, "lodash")) && MERGERS.has(propName(c) ?? "")) context.report({ node, messageId: "merge", data: { name: `_.${propName(c)}` } });
        if (c.type === "Identifier" && (c.name === "deepMerge" || c.name === "mergeDeep" || c.name === "defaultsDeep")) context.report({ node, messageId: "merge", data: { name: c.name } });
      },
      AssignmentExpression(node) {
        // obj[untrustedKey] = … on a plain {} is the classic pollution gadget when key is "__proto__".
        const l = node.left;
        if (l.type === "MemberExpression" && l.computed && l.property.type === "Identifier" && /^(key|k|name|prop|field)$/i.test(l.property.name) && l.object.type === "MemberExpression" && l.object.computed) {
          context.report({ node, messageId: "merge", data: { name: "nested computed assignment" } });
        }
      },
    };
  },
};

const noRawJsonParse = {
  meta: { type: "problem", docs: { description: "Client JSON.parse must go through safeJsonParse" }, schema: [], messages: { parse: "Use safeJsonParse()/tryJsonParse() from @/lib/security/json (drops __proto__/constructor/prototype, size + depth caps)." } },
  create(context) {
    return {
      CallExpression(node) {
        if (node.callee.type === "MemberExpression" && isIdent(node.callee.object, "JSON") && propName(node.callee) === "parse") context.report({ node, messageId: "parse" });
      },
    };
  },
};

const noUnsafeHref = {
  meta: { type: "problem", docs: { description: "Raw <a>/<area>/<iframe> with data-driven URLs must be validated" }, schema: [], messages: { href: "Dynamic `{{attr}}` on <{{tag}}>: use <SafeLink> (or safeHref()) so javascript:/data:/protocol-relative URLs can't render." } },
  create(context) {
    const SAFE_CALLS = new Set(["safeHref", "safeUrl", "safeOtpauthUri"]);
    const safePrefix = (s) => /^(\/(?![/\\])|#|mailto:|https:\/\/[a-z0-9.-]+\/)/i.test(s ?? "");
    const isSafe = (e) => {
      if (!e) return false;
      if (isStringLiteral(e) || (e.type === "Literal" && e.value === null) || isIdent(e, "undefined")) return true;
      if (e.type === "TemplateLiteral") return safePrefix(e.quasis[0]?.value.cooked);
      if (e.type === "CallExpression") return e.callee.type === "Identifier" && SAFE_CALLS.has(e.callee.name);
      if (e.type === "LogicalExpression") return isSafe(e.left) && isSafe(e.right);
      if (e.type === "ConditionalExpression") return isSafe(e.consequent) && isSafe(e.alternate);
      return false;
    };
    return {
      JSXOpeningElement(node) {
        const tag = node.name.type === "JSXIdentifier" ? node.name.name : null;
        if (tag !== "a" && tag !== "area" && tag !== "iframe" && tag !== "form") return;
        for (const a of node.attributes) {
          if (a.type !== "JSXAttribute") continue;
          const attr = a.name.name;
          if (!["href", "src", "action", "formAction"].includes(attr)) continue;
          const v = a.value;
          if (!v || v.type === "Literal") continue;
          const e = v.type === "JSXExpressionContainer" ? v.expression : null;
          if (!e) continue;
          if (isSafe(e)) continue;
          context.report({ node: a, messageId: "href", data: { attr, tag } });
        }
      },
    };
  },
};

const noGetMutation = {
  meta: { type: "problem", docs: { description: "Forms that mutate must POST" }, schema: [], messages: { get: "<form method=\"get\"> with an action other than a search/listing page: state changes must use POST (CSRF + no URL leakage)." } },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "form") return;
        const attr = (n) => node.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === n);
        const m = attr("method");
        const method = m?.value?.type === "Literal" ? String(m.value.value).toLowerCase() : m ? "dynamic" : "get";
        const action = attr("action");
        const actionValue = action?.value?.type === "Literal" ? String(action.value.value) : null;
        if (method === "get" && actionValue !== null && !/^\/(search|games|categories|collections)(\/|\?|$)/.test(actionValue)) context.report({ node, messageId: "get" });
      },
    };
  },
};

export const plugin = {
  meta: { name: "bv-frontend", version: "1.0.0" },
  rules: {
    "no-unsafe-html-sinks": noUnsafeHtmlSinks,
    "no-unsafe-navigation": noUnsafeNavigation,
    "no-direct-web-storage": noDirectWebStorage,
    "no-wildcard-postmessage": noWildcardPostMessage,
    "no-server-env-in-client": noServerEnvInClient,
    "no-server-imports-in-client": noServerImportsInClient,
    "no-unsafe-merge": noUnsafeMerge,
    "no-raw-json-parse": noRawJsonParse,
    "no-unsafe-href": noUnsafeHref,
    "no-get-mutation": noGetMutation,
  },
};

/** Server modules reviewed as client-safe (type-only imports, pure constants). guardrails.test.ts keeps them that way. */
export const CLIENT_SAFE_SERVER_MODULES = ["@/server/services/admin/constants", "@/server/models/types"];

const frontendSecurity = [
  {
    files: SRC,
    plugins: { "bv-frontend": plugin },
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-script-url": "error",
      "react/jsx-no-script-url": ["error", [{ name: "Link", props: ["href"] }, { name: "SafeLink", props: ["href"] }]],
      "react/jsx-no-target-blank": ["error", { allowReferrer: false, enforceDynamicLinks: "always", warnOnSpreadAttributes: true, links: true, forms: true }],
      "react/iframe-missing-sandbox": "error",
      "bv-frontend/no-unsafe-html-sinks": "error",
      "bv-frontend/no-unsafe-navigation": "error",
      "bv-frontend/no-direct-web-storage": "error",
      "bv-frontend/no-wildcard-postmessage": "error",
      "bv-frontend/no-server-env-in-client": "error",
      "bv-frontend/no-server-imports-in-client": ["error", { allow: CLIENT_SAFE_SERVER_MODULES }],
      "bv-frontend/no-unsafe-merge": "error",
      "bv-frontend/no-unsafe-href": "error",
      "bv-frontend/no-get-mutation": "error",
    },
  },
  {
    files: CLIENT_DIRS,
    ignores: ["src/lib/security/json.ts"],
    plugins: { "bv-frontend": plugin },
    rules: { "bv-frontend/no-raw-json-parse": "error" },
  },
  // The single reviewed homes of each sink.
  { files: ["src/lib/client/storage.ts"], rules: { "bv-frontend/no-direct-web-storage": "off" } },
  { files: ["src/lib/security/safe-navigation.ts"], rules: { "bv-frontend/no-unsafe-navigation": "off" } },
  // Tests exercise the guards with hostile values on purpose.
  { files: ["src/**/*.test.ts", "tests/**/*.ts"], rules: { "bv-frontend/no-raw-json-parse": "off", "bv-frontend/no-unsafe-merge": "off", "bv-frontend/no-direct-web-storage": "off", "no-script-url": "off" } },
];

export default frontendSecurity;
