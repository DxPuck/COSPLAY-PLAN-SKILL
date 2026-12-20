# COSPLAY 拍摄策划 Skill（COSPLAY-PLAN-SKILL）

**当前版本：v2.2.2** ｜ [更新日志](CHANGELOG.md)

给 AI Agent 用的 **COS 拍摄策划生成器**：把「IP + 角色 + 服装 + 档期 + 拍摄条件」转成一份**现场能照着拍**的策划案（PPTX / PDF）。
`SKILL.md` 是给 Agent 读的指令，本 README 是给人看的说明。通用规则，**不绑定任何具体 IP / 角色 / 机型 / 场地 / 平台**。

[![skills.sh](https://skills.sh/b/DxPuck/COSPLAY-PLAN-SKILL)](https://github.com/DxPuck/COSPLAY-PLAN-SKILL)

## 它能产出什么

16:9 策划案，页数随组数浮动：**`8 + 2 × 组数`**（2 组 = 12 页）。

封面（**含当日天气行：降雨概率与日落时刻**）→ 服装边界 → 官方设定 → 例图宫格 → 场地设备 → 分区与当日时间轴（**室外组含逐小时「太阳 / 雨」列**）→ **每组两页**（例图拼版 + 打光要点 / 灯位俯视图 + 参数表）→ 素材池 → 风险与安全（**室外组含雨与备选**）

## 核心方法论

**先按灯光分组，再排动作**：一组 = 一套灯位 + 一套情绪，同组连续拍完再统一改灯 —— 少搬灯、组内风格一致、时间轴可执行。

## 天气：只管太阳和雨（v2.2）

别的都是加减项，真正决定室外成片的只有两个变量：**太阳在哪**、**会不会下雨**。

**你不需要提供天气。** 策划一开始，Agent 就按「档期日期 + 场地城市」自己把逐小时预报查好，直接写进封面与时间轴，不会回来问你「要不要我查一下天气」。只有场地名里看不出城市时，才会问一句「这场地在哪个城市」。查不到的项写「待定，T-48h 确认」，不编数字。

**太阳是室外第一变量**，时间轴按小时写四件事——方位度数、高度、光质、色温走向：

```
9:00｜东南 110°、高度 25°｜侧逆光｜4200K 偏暖
16:00｜西南 235°、高度 22°｜侧逆光｜3800K
17:10–17:42 黄金时刻（32 分钟，优先排主图）
```

- 日落方位要写**度数**，它决定站位和背景朝向，只写"西边"没用
- 蓝调窗（日落后 20–40 分钟）单列：室外夜景唯一不用打灯的窗口
- 11:00–13:00 顶光段不排主图，眼窝全黑、鼻影过硬，改排换装与暗背景组

**雨是第二变量，看拍摄时段的概率，不看"今天有雨"**：

| 降雨概率 | 怎么排 |
|---|---|
| < 30% | 正常排，雨具与器材罩照样带 |
| 30–60% | 只排 10 分钟内能收完的组，每组留 30 分钟余量，器材箱不封盖 |
| > 60% | 默认转室内或改期，不硬拍（雨中反差、色温、地面反光全不可控） |

阵雨要当窗口用：**雨停后 10–20 分钟湿地面就是免费反射板**，低机位拍倒影最出彩——这是加分项，不是风险。雨前云压下来环境 EV 会骤降约 2 档，闪光功率得提前留量。

**封面照旧必带一行**：`天气　晴间多云 · 18–26℃ · 降雨 10% · 日落 17:42`，右下注查询时点；室内也要写，加括注「棚内拍摄，不影响打光」。

**极端天气不做分级体系**。只有台风、雷暴、暴雨、能见度 <500m 才值得推翻整份策划——这时 Agent 会给你「改期 / 转室内」两个选项由你定，并在封面与时间轴同步标 ⚠。高温、低温、大风、高湿写进风险页备注即可。

数据只写查到的：查不到就写「待定，T-48h 确认」，不编温度与降雨概率。

## 三类场景，功率分两种口径（v2.1 重点）

| 场景 | 典型场地 | 灯位与功率怎么写 |
|---|---|---|
| **A 室内棚拍** | 影棚、车库、包间 | 有市电、灯距固定、环境光稳定 → **给绝对功率**（1/4、1/16 这类档位），可直接照着拧 |
| **B 外景白天** | 公园、漫展外场、老街 | **不写功率**，只写方位 / 灯距 / 附件 / 补光目的 / 相对档差 |
| **C 夜景暗环境** | 天台、江边、夜街 | 同上，另加"环境光基准"与"主光是否够亮"的判断 |

室外为什么不给功率：环境光时刻在变、灯距受场地限制、无市电时功率还受电池与回电速度约束，写死的 `1/n` 只是纸面数字，反而误导现场。

**室外改用三步定档法**（详见 `references/lighting-data.md` §11）：

1. 先定相机参数（快门 / 光圈 / ISO），把要压暗几档定死；
2. 闪光 TTL 试拍一张，看直方图判断够不够；
3. 转手动，±1/3 档微调，把结果记进拍摄卡。

室内可用 `scripts/exposure-calc.js` 直接算；室外用同一脚本但传 `scene: "outdoor"`，它只出相机参数、不编功率。

## 数据从哪来（重要）

- 所有外部素材与设定数据（官方设定、角色识别点、例图）**一律由 Agent 用浏览器自行抓取**，使用者不需要手动传图、截图或存图。
- **抓哪个网站由使用者自己定**（小红书 / 抖音 / 微博 / 半次元 / Lofter / Pinterest / ArtStation / 官方 wiki / 官网……）。`SKILL.md` 里出现的平台名只是举例，本 skill 不写死平台；使用者没指定就先问，Agent 不自作主张换站。
- 登录态使用使用者已有的浏览器会话：禁止另开浏览器实例、复制 profile、动账号。
- 检索词固定四段：`IP名 + 角色名 + 服装名 + cos`，服装限定不可省。
- 抓到的图回写**例图仓库**（`IP-角色-例图仓库/` + `来源清单.json` 记 URL/标题/赞数/sha256），保证可溯源；PPT 内**不标注来源**。

## 开工前问什么（谁提供）

**第一步必问「例图两问」，Hero 不许默认、不许自己挑平台**：① 这次例图去哪个（些）网站找？② 你手上有没有要给我的例图链接？

| 使用者输入 ✏️ | Agent 自抓 / 默认 🤖 |
|---|---|
| IP+角色+服装版本、额外参考服装授权范围 | 官方设定与角色识别点核实（自抓，使用者口头确认） |
| 档期日期与几点到几点、场地与棚型、棚内灯具/电源/吊挂点、可否联机 | 缩略图质量存疑图列出交使用者裁决 |
| **器材全部开放式填空**：机身、镜头、补光灯、闪光灯型号逐项让使用者直接打字输入（**禁止做成选项或候选列表**） | 每组动作/情绪方向从例图归纳后给使用者过目 |
| 例图链接（或指定抓取站点）、补抓范围与数量 | 鞋跟防滑/假发耐热/易耗件×2 等风险项按清单默认列入 |
| 武器道具状态与悬浮道具路线、COSER 体型要点、化妆师随行与换装复杂度 | 版本号自动递增、PDF 等「确认」再导、版式硬规则不问 |

## 安装（agent skills 市场格式）

```bash
# A. skills CLI —— Claude Code / Codex / Cursor / OpenCode 等 70+ 客户端通用（需 Node ≥ 22.20）
npx skills add DxPuck/COSPLAY-PLAN-SKILL
#    只装这一个 skill 并指定客户端：
npx skills add DxPuck/COSPLAY-PLAN-SKILL --skill cosplay-shoot-plan -a claude-code

# B. Claude Code 插件市场（在 Claude Code 里输入）
/plugin marketplace add DxPuck/COSPLAY-PLAN-SKILL
/plugin install cosplay-shoot-plan@cosplay-plan
```

**手动装**：把 `skills/cosplay-shoot-plan/` 整个文件夹拷进你客户端的 skills 目录（目录名保持 `cosplay-shoot-plan`）。

## 使用方式

对 Agent 说「帮我做一份 XX 角色 XX 服装的拍摄策划」即触发；也可只请求「先出前期刚需清单」或「只出打光方案 / 灯位图」。缺信息时 Agent 按 `SKILL.md` §0 清单开口问你，不自己发明设定。

## 自带脚本（v2.0 起附带）

两个脚本都不含任何角色数据，只吃参数，可以直接跑（无需安装依赖；`fetch-images.js` 若本机有 `sharp` 则顺带做 webp 转码与尺寸校验，没有就退化为流式校验）。

```bash
# 打光模拟：吃一个 JSON 配置，室内给功率档，室外只给相机参数与相对档差
node scripts/exposure-calc.js config.json
# 不带参数则用内置示例跑一遍
node scripts/exposure-calc.js
```

`config.json` 字段：

```json
{
  "scene": "indoor",
  "ambientEV": 15,
  "targetPlunge": 2,
  "camera": { "aperture": 8, "shutter": "1/200", "iso": 100, "nd": 3, "syncSpeed": "1/200" },
  "flashes": [
    { "name": "主光", "gn": 60, "distance": 2.5, "modifier": "softbox-single", "role": "key" },
    { "name": "轮廓", "gn": 60, "distance": 2.2, "modifier": "grid-20", "role": "rim", "ratioStops": 2 }
  ]
}
```

- `scene`：`indoor`（算绝对功率）/ `outdoor`（不算功率，只提醒到场定档）。
- `modifier` 可用值：`bare` `standard-reflector` `umbrella-silver` `umbrella-white` `softbox-single` `softbox-double` `lantern` `grid-20` `grid-40` `gel-cto` `softbox-grid`。
- `ratioStops`：该灯比主光低几档（只能用在非 key 灯上）。

```bash
# 批量抓图：给一个 urls.json，自动校验、去重、写来源清单
node scripts/fetch-images.js urls.json ./素材/raw
```

`urls.json`：`[{ "url": "...", "group": "G1", "file": "g1_a", "site": "小红书", "note": "原皮 白天" }]`
输出：`<dir>/<file>.jpg` + `<dir>/来源清单.json`（含 URL / 尺寸 / 体积 / sha256 / 是否重复）。

## 生成管线

```
1) 素材拼版  → 例图拼版 / 素材池（单页 ≤3 行）
2) 设定拼版  → 官方设定 / 宫格合集
3) 灯位图    → 每组 SVG 俯视 → PNG（resvg：loadSystemFonts:true + 真实字体路径 + 正斜杠）
4) 组稿      → 唯一写 .pptx 的一步
5) 复核      → 实测页数；导出每页 PNG
6) 预览      → preview.html（base64 内嵌）
```

组装稿脚本由使用者在自己的项目里生成（内含当次项目的数据与路径），本仓库不放示例，避免把某个角色的设定当成通用规则。PDF 导出在 Windows 上可用 PowerPoint COM（`SaveAs(pdf, 32)`），其它平台自选。

## 目录

```
.claude-plugin/marketplace.json          Claude Code 插件市场清单（/plugin marketplace add 读它）
skills/cosplay-shoot-plan/
  SKILL.md                               Agent 主指令（问询分工 / 例图自抓 / 打光分组 /
                                         时间轴与太阳雨 / 页数公式 / 版式红线 / 隐性约束 / 管线 / 交付）
  references/capture-images.md           抓图规范（检索词、三关校验、去重、登记）
  references/scene-types.md              三类场景的灯位模板与硬约束
  references/lighting-data.md            GN / 附件损耗 / 光比 / 环境 EV / 灯位判读 / 三步定档法
  references/rejected.md                 否决清单与实操教训（A 使用者否决 / B 踩坑记录）
  scripts/exposure-calc.js               打光模拟器（室内算功率，室外只出相机参数）
  scripts/fetch-images.js                批量抓图 + 校验 + 去重 + 登记
README.md                                本文件
CHANGELOG.md                             版本变更记录
LICENSE                                  CC BY-NC 4.0 全文
.gitignore
```

**不含例图素材**：例图是第三方创作者作品且随角色而变，全部留在使用者本地仓库。

## 许可

CC BY-NC 4.0（署名 - 非商业性使用）。详见 `LICENSE`。
