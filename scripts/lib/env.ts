import { existsSync } from "node:fs";

/** Scripts load .env.local themselves (existing process env wins). */
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
