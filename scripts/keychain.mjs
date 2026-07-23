import { execFileSync } from "node:child_process";

const service = "used-car-research-skill.marketcheck";
const account = "default";
const action = process.argv[2] || "status";

function exists() {
  try {
    execFileSync("security", [
      "find-generic-password",
      "-s",
      service,
      "-a",
      account,
    ], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function readHidden(prompt) {
  if (!process.stdin.isTTY) {
    throw new Error("请在交互式终端运行，或在控制台设置页保存 Key。");
  }
  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  let value = "";
  return await new Promise((resolve, reject) => {
    const onData = (character) => {
      if (character === "\u0003") {
        process.stdin.setRawMode(false);
        reject(new Error("已取消"));
      } else if (character === "\r" || character === "\n") {
        process.stdin.off("data", onData);
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdout.write("\n");
        resolve(value);
      } else if (character === "\u007f") {
        value = value.slice(0, -1);
      } else {
        value += character;
      }
    };
    process.stdin.on("data", onData);
  });
}

if (process.platform !== "darwin") {
  throw new Error("该脚本仅支持 macOS Keychain。其他系统请使用环境变量。");
}

if (action === "status") {
  console.log(exists() ? "MarketCheck Key 已配置。" : "MarketCheck Key 未配置。");
} else if (action === "delete") {
  if (exists()) {
    execFileSync("security", [
      "delete-generic-password",
      "-s",
      service,
      "-a",
      account,
    ], { stdio: "ignore" });
  }
  console.log("MarketCheck Key 已删除。");
} else if (action === "set") {
  const key = await readHidden("MarketCheck API Key（输入不会显示）：");
  if (key.length < 8) throw new Error("API Key 长度不合法。");
  execFileSync("security", [
    "add-generic-password",
    "-U",
    "-s",
    service,
    "-a",
    account,
    "-w",
    key,
  ], { stdio: "ignore" });
  console.log("MarketCheck Key 已保存到 macOS Keychain。");
} else {
  throw new Error("Usage: node scripts/keychain.mjs [set|status|delete]");
}
