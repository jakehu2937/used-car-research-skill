[English](README.md) | **简体中文**

# UCR/01 — 二手车研究工具

**一款本地优先的 Codex Skill 与研究工作台，帮你用证据做二手车购买决策，告别凭感觉猜车。**

[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-111111?style=flat-square&logo=nodedotjs)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-111111?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-111111?style=flat-square&logo=react)](https://react.dev/)
[![Local-first](https://img.shields.io/badge/data-local--first-ef3e2f?style=flat-square)](#默认保护隐私)

![UCR/01 库存研究工作台](docs/screenshots/inventory.png)

UCR/01 将美国二手车实时库存、本地对比工具、可解释估值、贬值估算、用车证据与改装研究整合进一套专注的工作流。它在你的 Mac 上运行，将个人数据保存在本地，并在你确认最高预估费用之前，拦截每一次付费汽车数据调用。

> 当前状态：以美国市场为先的可用原型。中国市场的数据合同已预留，但尚未接入任何未经授权的中国汽车交易平台。

## 为什么做这个项目

交易网站的目标是卖出车源，UCR/01 的目标是帮助买家做出判断：

- 只搜索一次，随后在本地筛选并排序已加载的库存；
- 将挂牌价与原始选配 MSRP、当前同级新车价格进行对比；
- 按透明的可比车辆规则估算合理价值；
- 区分官方缺陷、反复出现的车主报告与孤立个案；
- 结合适配性、质保、安全、EPA 和 CARB 证据规划原厂及副厂升级；
- 在发起任何 MarketCheck 调用之前看到最高数据费用。

## 目前可用的功能

- **库存搜索：** 支持 MarketCheck 经销商、个人卖家和拍卖库存；每页 50 条，最多加载 4 页。
- **零调用体验：** 内置 36 条演示车源，无需 API Key 即可体验完整产品。
- **本地决策工具：** 必选配置筛选、偏好配置评分、两级自定义排序、收藏，以及最多 4 车横向对比。
- **车辆估值：** VIN 去重、MAD 异常值剔除、分级可比车、相似度平方加权、加权中位数、P25–P75 区间、市场分位和议价建议。
- **贬值分析：** 横截面车型贬值曲线，以及每个 VIN 独立、如实记录的本地挂牌价历史。
- **二手车与新车对比：** 原始选配 MSRP、当前同级新车 MSRP、优惠、税费和预估落地价始终分开呈现。
- **用车证据：** 免费查询 ECB 美元/人民币参考汇率，以及 NHTSA 召回与投诉数据。
- **研究简报：** 可直接复制给 Codex 的研究任务，覆盖论坛、长期用车、维修、原厂定价和合法上路的改装规划。
- **隐私与费用控制：** API Key 存入 macOS Keychain，个人状态存入本地 SQLite；查询缓存 24 小时，每次费用授权仅可使用一次。

## 产品展示

| 证据驱动的车辆估值 | 用车研究 |
|---|---|
| ![可比车辆估值与贬值分析](docs/screenshots/valuation.png) | ![召回与用车证据](docs/screenshots/ownership.png) |

<p align="center">
  <img src="docs/screenshots/mobile.png" width="320" alt="UCR/01 响应式移动端库存界面" />
</p>

## 产品原则

1. **未知信息保持未知。** 缺失事故数据绝不会被写成“无事故”。
2. **证据分级。** 一篇论坛帖子只能提供线索；反复出现的报告和官方记录权重更高。
3. **价格口径始终清晰。** 挂牌价、MSRP、成交价、预测价和落地价绝不混为一谈。
4. **付费调用必须明确授权。** 缓存命中、排序、估值、对比和图表分析不会增加 MarketCheck 调用。
5. **本地数据留在本地。** Key、收藏、搜索、缓存、报告和 SQLite 文件均不会进入 Git。

## 费用模型

MarketCheck Free 目前对外标注为 **每月 $0，另收数据费**。每月 500 次调用是额度，并不代表 500 次免费数据调用。下表为公开价格快照，最终账单以你的 MarketCheck 账户和合同为准。

| 调用类型 | 公开价格 | 默认行为 |
|---|---:|---|
| 经销商库存 | $0.002 | 一次已授权调用最多加载 50 条车源 |
| 个人卖家库存 | $0.010 | 使用独立端点，并单独授权 |
| 拍卖库存 | $0.008 | 使用独立端点，并单独授权 |
| VIN History | $0.006/VIN | 优先使用本地挂牌历史 |
| NeoVIN | $0.080/VIN | 优先使用免费窗贴和 OEM 证据 |
| Price Premium | $0.090/VIN | 可选的第三方估值与可比车辆数据 |
| Premium Plus | $0.130/VIN | 一次调用返回配置、估值和可比车辆 |

查看[持续维护的费用快照](references/COSTS.md)和 [MarketCheck 官方定价](https://www.marketcheck.com/apis/pricing/)。

## 快速开始

环境要求：macOS，以及 Node.js 22 或更高版本。

```bash
git clone https://github.com/jakehu2937/used-car-research-skill.git
cd used-car-research-skill
npm install
npm run dev
```

打开 [http://127.0.0.1:5173](http://127.0.0.1:5173)，然后选择 **Explore demo**。

如需运行生产构建：

```bash
npm run build
npm start
```

打开 [http://127.0.0.1:8787](http://127.0.0.1:8787)。

## 添加 MarketCheck

1. 创建 MarketCheck API Key，并查看与你的账户绑定的合同。
2. 在 UCR/01 中打开 **Cost & Settings**。
3. 将 Key 保存到 macOS Keychain。

Key 绝不会写入 `.env`、SQLite、URL、日志或 Git。项目也支持仅在当前会话中生效的 `MARKETCHECK_API_KEY` 环境变量。

## 安装 Codex Skill

```bash
npm run skill:install
npm run skill:status
```

然后对 Codex 说：

```text
搜索西雅图 100 英里范围内、2022–2024 年款的 Mazda CX-5。
发起任何调用前，先预览 MarketCheck 费用。
```

```text
使用已加载的库存为这个 VIN 估值。展示可比车辆集合、
价差、置信度，以及估值理由。
```

```text
针对这个具体配置，研究召回、TSB、反复出现的车主报告、维修建议，
以及可以合法上路的原厂和副厂升级方案。
```

Codex 会在工作前读取 [SKILL.md](SKILL.md)，并遵守项目的证据、费用、隐私和合规门禁。

## 架构

```mermaid
flowchart LR
  UI["React 研究工作台"] --> API["本地 Express API"]
  API --> DB["本地 SQLite"]
  API --> KC["macOS Keychain"]
  API --> FREE["ECB + NHTSA"]
  API --> GATE{"费用预览<br/>与授权"}
  GATE --> MC["MarketCheck"]
  API --> ENGINE["本地估值、<br/>排序与定价"]
  SKILL["Codex Skill"] --> UI
  SKILL --> WEB["OEM、监管机构、<br/>论坛研究"]
```

## 验证

默认测试套件使用固定测试数据和临时数据库，绝不会调用 MarketCheck。

```bash
npm run check
```

该检查包含：

- 单元测试与 API 测试；
- TypeScript 校验与生产构建；
- 隔离的生产环境冒烟测试；
- 对 Git 跟踪文件执行密钥和个人数据扫描。

免费公共数据冒烟测试：

```bash
npm run smoke:public
```

它只会调用 ECB 和 NHTSA，并输出 `paidCalls: 0`。

## 默认保护隐私

个人收藏、缓存搜索、费用事件和 VIN 观测记录保存在 `data/used-car.sqlite`。整个 `data/` 目录、缓存、报告、凭据和构建产物都会被 Git 忽略。

CARFAX、CarMax、Cars.com、Autotrader、CarGurus 和 TrueCar 仅作为来源链接。UCR/01 不会抓取、镜像或绕过这些网站的访问控制。

估值结果是基于挂牌价样本和已有证据的决策辅助，不能替代车辆产权报告、独立购前检测、保险报价或法律建议。

## 仓库结构

```text
SKILL.md           Codex 工作流、项目规则和当前状态
dashboard/         React 研究工作台
src/server/        本地 API、SQLite、Keychain 和数据适配器
src/shared/        数据合同、排序、定价、估值和贬值分析
references/        数据源、费用、API 和证据政策
tests/             保证零付费调用的自动化测试
scripts/           安装、Keychain、冒烟测试和安全工具
```

## 路线图

- 获得授权的中国市场适配器，以及以人民币为原生货币的对比。
- 针对具体 VIN 的窗贴发现能力，以及更多 OEM 价格来源适配器。
- 覆盖更多车型世代的历史 MSRP 数据。
- 可导出的车辆档案，包含证据链接和购车检查清单。
- 可选的自托管部署，同时确保个人数据与凭据保持私密。

## 参与贡献

欢迎提交 Issue 和范围明确的 Pull Request。请保留费用门禁、证据规则、本地优先的隐私模型，以及默认零付费调用的测试套件。
