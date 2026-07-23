# 外部费用快照

核对日期：2026-07-23。以下是公开标价，不代替用户自己的 MarketCheck 合同。

| 能力 | 公开单价 | 默认策略 |
|---|---:|---|
| 经销商库存搜索 | $0.002 / 次 | 一次最多50条，逐页确认 |
| 私人卖家搜索 | $0.010 / 次 | 独立端点、独立确认 |
| 拍卖库存搜索 | $0.008 / 次 | 独立端点、独立确认 |
| VIN History | $0.006 / VIN | 优先使用本地挂牌快照 |
| NeoVIN | $0.080 / VIN | 免费窗贴/OEM资料优先 |
| Price Base | $0.070 / VIN | 默认关闭 |
| Price Premium | $0.090 / VIN | 需要第三方估值与可比车时确认 |
| Price Premium Plus | $0.130 / VIN | 同时需要完整配置与可比车时优先 |
| OEM Incentives | $0.200 / 次 | 默认关闭，先查 OEM 官方页面 |

Free 方案公开描述为 `$0/月 + data fee`，500次/月为调用额度。库存搜索50/100/150/200条的公开数据费上限约为 `$0.002/$0.004/$0.006/$0.008`。

## 费用门禁

- 每次调用生成与请求指纹绑定的费用预览。
- 用户确认后15分钟有效，只能消费一次。
- 接口、调用次数或请求指纹变化时原确认失效。
- 24小时缓存命中时不创建费用事件。
- 费用日志只保存接口、用途、次数和估算上限，不保存 API Key。
- 实际账单始终以 MarketCheck 账户为准。

## 无额外订阅费的默认来源

- ECB USD/CNY 工作日参考汇率。
- NHTSA 召回与投诉 API。
- EPA/CARB 官方合规页面。
- OEM 官方公开价目、配置、维修和零件页面。
- 本地 SQLite、筛选、排序、估值和图表。

## 官方来源

- https://www.marketcheck.com/apis/pricing/
- https://docs.marketcheck.com/docs/api/cars/inventory/inventory-search
- https://docs.marketcheck.com/docs/api/cars/market-insights/marketcheck-price
- https://docs.marketcheck.com/docs/api/cars/vehicle-specs/neovin
- https://docs.marketcheck.com/docs/api/cars/vehicle-history/history-by-vin
