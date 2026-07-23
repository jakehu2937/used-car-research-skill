import { existsSync, lstatSync, readlinkSync, renameSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skillsRoot = join(homedir(), ".codex", "skills");
const target = join(skillsRoot, "used-car-research");
const action = process.argv[2] || "status";

function currentTarget() {
  if (!existsSync(target) && !lstatSafe(target)) return undefined;
  const stat = lstatSync(target);
  return stat.isSymbolicLink() ? resolve(dirname(target), readlinkSync(target)) : target;
}

function lstatSafe(path) {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
}

if (action === "status") {
  const installed = currentTarget();
  console.log(
    installed
      ? `used-car-research 已安装：${installed}`
      : "used-car-research 尚未安装。",
  );
} else if (action === "install") {
  if (!existsSync(join(projectRoot, "SKILL.md"))) {
    throw new Error(`项目根目录缺少 SKILL.md：${projectRoot}`);
  }
  mkdirSync(skillsRoot, { recursive: true });
  const installed = currentTarget();
  if (installed === projectRoot) {
    console.log(`used-car-research 已指向当前项目：${projectRoot}`);
  } else {
    if (installed) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const backup = `${target}.backup-${stamp}`;
      renameSync(target, backup);
      console.log(`已有同名 Skill 已备份：${backup}`);
    }
    symlinkSync(projectRoot, target, "dir");
    console.log(`used-car-research 已安装：${target} -> ${projectRoot}`);
  }
} else {
  throw new Error("Usage: node scripts/install-skill.mjs [install|status]");
}
