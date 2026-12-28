import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CONTENT = join(ROOT, "content");
export const CONTENT_JS = join(CONTENT, "js");
