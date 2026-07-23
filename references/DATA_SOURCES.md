# 数据源与使用边界

## MarketCheck

| 市场 | 端点 | 用途 |
|---|---|---|
| 经销商 | `/v2/search/car/active` | 美国/加拿大活跃库存 |
| 私人卖家 | `/v2/search/car/fsbo/active` | FSBO 活跃库存 |
| 拍卖 | `/v2/search/car/auction/active` | 美国拍卖活跃库存 |
| VIN 历史 | `/v2/history/car/{vin}` | 历史挂牌和价格变化 |
| NeoVIN | `/v2/decode/car/neovin/{vin}/specs` | 配置、MSRP、选装 |
| Price Premium | `/v2/predict/car/us/marketcheck_price/comparables` | 预测价与可比车 |

搜索固定传入 `append_api_key=false`，防止返回链接附带 API Key。标准分页使用 `rows=50` 与 `start=(page-1)*50`，页面上限为4。

## 官方公共来源

- ECB：`https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml`
- NHTSA Recalls：`https://api.nhtsa.gov/recalls/recallsByVehicle`
- NHTSA Complaints：`https://api.nhtsa.gov/complaints/complaintsByVehicle`
- EPA 排放改装规则：`https://www.epa.gov/enforcement/aftermarket-defeat-devices-and-tampering-are-illegal-and-undermine-vehicle-emissions`
- CARB EO：`https://ww2.arb.ca.gov/applications/aftermarket-parts-database`

## 原站入口

CARFAX、CarMax、Cars.com、Autotrader、CarGurus、TrueCar 只生成跳转链接。平台不对其页面进行批量抓取、绕过访问控制或镜像内容。

## 中国市场

数据合同已经包含 `market=CN` 和 `currency=CNY`。V1 不连接具体中国车源。新增适配器前必须确认：

1. 是否有官方 API、联盟接口或书面授权。
2. 数据费用、调用限额和展示权利。
3. VIN/车架号、里程、事故和个人卖家信息的隐私边界。
4. 平台条款是否允许聚合展示和本地缓存。
