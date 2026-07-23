# 本地接口合同

本地服务仅监听 `127.0.0.1:8787`。

## 搜索

- `POST /api/search/preview`：检查24小时缓存；未命中时返回单次费用预览。
- `POST /api/costs/:id/confirm`：显式确认一次费用。
- `POST /api/search`：使用确认 ID 执行；每页固定最多50条。
- `GET /api/demo/listings`：返回36条请求级内置样例，外部调用为0，且不写入正式库存。
- `POST /api/enrichment/preview`：预览 VIN History、NeoVIN 或 Price 的单次费用。
- `POST /api/enrichment`：消费一次费用确认并返回本地缓存的原始结果与摘要。

## 分析

- `POST /api/analysis/valuation`：目标车与已加载可比车，返回加权中位价、P25–P75、偏差和建议。
- `POST /api/analysis/depreciation`：返回横截面估算曲线。
- `POST /api/analysis/new-price`：分列计算当年配置价、当前配置价和落地价。
- `GET /api/listings/:key/history`：返回本地保存后的挂牌轨迹。

## 研究与设置

- `GET /api/exchange-rate`：ECB USD/CNY 工作日参考汇率。
- `GET /api/nhtsa`：NHTSA 召回与投诉。
- `GET/POST /api/evidence`：本地证据记录。
- `GET/POST/DELETE /api/favorites`：本地收藏。
- `GET/PUT/DELETE /api/settings/marketcheck`：只返回配置状态或操作 Keychain，永不返回 Key。
- `GET /api/costs`：本地费用审计记录。

## 稳定计算口径

- 原厂配置价：基础 MSRP + 已确认原厂选装 + 目的地费。
- 相似度：配置40%、年款里程25%、车况20%、地区时效10%、卖家/CPO 5%。
- 公允价：相似度平方加权中位数；区间为加权 P25–P75。
- 异常值：价格偏离样本中位数超过3倍 MAD 时排除。
- 最低样本：估值8辆；曲线每年款5辆。
- 第三方预测价与本地中位价差异超过10%时并列提示冲突，不取平均。
- 排序只作用于当前已加载数据；支持两级排序、降价金额/比例、MSRP 节省与保值率。
