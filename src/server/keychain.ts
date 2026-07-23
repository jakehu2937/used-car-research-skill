import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const SERVICE = "used-car-research-skill.marketcheck";
const ACCOUNT = "default";

/**
 * Keeps the MarketCheck key outside the repository. An environment variable
 * remains available for CI and non-interactive local testing.
 */
export async function getMarketCheckKey(): Promise<string | undefined> {
  if (process.env.MARKETCHECK_API_KEY) return process.env.MARKETCHECK_API_KEY;
  if (process.platform !== "darwin") return undefined;
  try {
    const { stdout } = await execFileAsync("security", [
      "find-generic-password",
      "-s",
      SERVICE,
      "-a",
      ACCOUNT,
      "-w",
    ]);
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function saveMarketCheckKey(key: string): Promise<void> {
  if (process.platform !== "darwin") {
    throw new Error("当前系统不支持 macOS Keychain，请使用 MARKETCHECK_API_KEY");
  }
  if (key.trim().length < 8) throw new Error("API Key 长度不合法");
  await execFileAsync("security", [
    "add-generic-password",
    "-U",
    "-s",
    SERVICE,
    "-a",
    ACCOUNT,
    "-w",
    key.trim(),
  ]);
}

export async function deleteMarketCheckKey(): Promise<void> {
  if (process.platform !== "darwin") return;
  try {
    await execFileAsync("security", [
      "delete-generic-password",
      "-s",
      SERVICE,
      "-a",
      ACCOUNT,
    ]);
  } catch {
    // Deleting a key that is already absent is intentionally idempotent.
  }
}
