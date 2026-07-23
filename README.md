# 车研所 · Used Car Research Skill

一个私人、本地优先的 Codex Skill 和可视化控制台，用于美国二手车搜索、筛选、新旧车价格对比、市场估值、贬值曲线、车型研究与改装规划。数据模型已预留中国市场，但 V1 不会抓取未经授权的中国车源。

GitHub 交付位于私有仓库 [`jakehu2937/used-car-research-skill`](https://github.com/jakehu2937/used-car-research-skill)，功能变更通过 [Draft PR #1](https://github.com/jakehu2937/used-car-research-skill/pull/1) 审阅，未自动合并 `main`。

## 现在能做什么

- 使用 MarketCheck 搜索经销商、私人卖家和拍卖车源；每次最多50条，最多加载4页。
- 所有搜索先显示公开单价和最高费用，用户确认后才会调用。
- 同一查询缓存24小时；筛选、排序、估值和图表均在本地完成。
- 通过内置36条演示车源，在没有 API Key 时完整体验；演示数据不会写入正式库存。
- 支持必须/偏好配置筛选、两级自定义排序，以及最多4辆车的横向配置对比。
- 收藏与挂牌轨迹保存在本机；再次发现同一 VIN 时自动刷新收藏中的价格和资料。
- 计算相似配置、相似车况车辆的加权市场中位价、P25–P75区间和偏高/偏低金额。
- 对比二手车售价、当年原厂配置价、当前同等配置新车价和估算落地价。
- 生成横截面车型贬值曲线，并单独保存目标 VIN 的本地挂牌轨迹。
- 免费查询 ECB USD/CNY 参考汇率及 NHTSA 召回、投诉。
- 为 Codex 生成带适配、证据、EPA/CARB 和专业安装门禁的改装研究任务。

## 快速开始

要求：macOS、Node.js 22 或更高版本。

```bash
npm install
npm run dev
```

打开 [http://127.0.0.1:5173](http://127.0.0.1:5173)。首次使用建议点击“加载演示数据”。

生产构建与本地运行：

```bash
npm run build
npm start
```

打开 [http://127.0.0.1:8787](http://127.0.0.1:8787)。

## 配置 MarketCheck

1. 在 MarketCheck 创建 API Key 并核对账户实际合同。
2. 打开控制台的“费用与设置”。
3. 将 Key 保存到 macOS Keychain。

Key 不会写入 `.env`、SQLite、日志或 Git。也可在一次性的终端会话中使用 `MARKETCHECK_API_KEY` 环境变量。

MarketCheck Free 方案当前为月费 `$0` 加数据费；500次/月是调用额度。当前公开数据费快照见 [references/COSTS.md](references/COSTS.md)，最终以账户合同为准。

## 使用 Codex Skill

在 Codex 中打开本仓库，直接说：

- “搜索 Seattle 100英里内 2022–2024 Mazda CX-5，先预览费用。”
- “用已加载车源评估这辆 VIN，告诉我偏高还是偏低。”
- “对比当年原厂配置价和当前同配置新车落地价。”
- “研究这款车的召回、通病、维修建议和论坛长期口碑。”
- “按3000美元预算做 OEM、优质副厂和性价比副厂改装方案。”

Codex 会先读取 [SKILL.md](SKILL.md)，遵守费用、证据、合规和隐私门禁。

将当前仓库注册为个人 Codex Skill：

```bash
npm run skill:install
npm run skill:status
```

安装使用安全链接，因此 Skill 始终读取当前仓库的最新版本；发现已有同名 Skill 时会先创建时间戳备份。

## 验证

```bash
npm run check
```

默认测试只使用固定样例和内存数据库，不会调用 MarketCheck。实时付费测试不在默认脚本中。

免费公共数据实时验证：

```bash
npm run smoke:public
```

该命令只访问 ECB 和 NHTSA，输出中会明确显示 `paidCalls: 0`。

## 数据与隐私

- 个人收藏、查询缓存、费用记录和挂牌快照保存在 `data/used-car.sqlite`。
- `data/`、报告、缓存、API Key 和构建产物均已排除在 Git 之外。
- CARFAX、CarMax、Cars.com、Autotrader、CarGurus、TrueCar 仅作为原站搜索入口，不自动抓取。
- 估值结论基于挂牌样本和公开证据，不能替代产权报告、独立车检、保险报价或法律意见。

## 目录

- `SKILL.md`：Codex 项目 Skill 与长期项目状态。
- `dashboard/`：React 本地控制台。
- `src/server/`：本地 API、SQLite、Keychain 和第三方适配器。
- `src/shared/`：数据合同、估值、贬值和价格算法。
- `references/`：数据源、费用和证据规则。
- `tests/`：无付费调用的自动化验证。
- `scripts/`：Keychain 与安全自检工具。
