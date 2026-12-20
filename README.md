# COSPLAY 拍摄策划 Skill（COSPLAY-PLAN-SKILL）

给 AI Agent 用的 **COS 拍摄策划生成器**：把「IP + 角色 + 服装 + 档期 + 拍摄条件」转成一份**现场能照着拍**的策划案（PPTX / PDF）。
`SKILL.md` 是给 Agent 读的指令，本 README 是给人看的说明。通用规则，**不绑定任何具体 IP / 角色 / 机型 / 场地 / 平台**。

[![skills.sh](https://skills.sh/b/DxPuck/COSPLAY-PLAN-SKILL)](https://github.com/DxPuck/COSPLAY-PLAN-SKILL)

## 它能产出什么
19 页 16:9 默认基线（组数变化页数跟着变）：封面 → 服装边界 → 官方设定 → 例图宫格 → 场地设备 → 分区与当日时间轴 → **每组两页**（例图拼版+打光要点 / 灯位俯视图+功率表+相机参数）→ 素材池 → 风险与安全。

## 核心方法论
**先按灯光分组，再排动作**：一组 = 一套灯位 + 一套情绪，同组连续拍完再统一改灯 —— 少搬灯、组内风格一致、时间轴可执行。

## 数据从哪来（重要）
- 所有外部素材与设定数据（官方设定、角色识别点、例图）**一律由 Agent 用浏览器自行抓取**，使用者不需要手动传图、截图或存图。
- **抓哪个网站由使用者自己定**（小红书 / 抖音 / 微博 / 半次元 / Lofter / Pinterest / ArtStation / 官方 wiki / 官网……）。`SKILL.md` 里出现的平台名只是举例，本 skill 不写死平台；使用者没指定就先问，Agent 不自作主张换站。
- 登录态使用使用者已有的浏览器会话：禁止另开浏览器实例、复制 profile、动账号。
- 检索词固定四段：`IP名 + 角色名 + 服装名 + cos`，服装限定不可省。
- 抓到的图回写**例图仓库**（`IP-角色-例图仓库/` + `来源清单.json` 记 URL/标题/赞数），保证可溯源；PPT 内**不标注来源**。

## 开工前问什么（谁提供）
| 使用者输入 ✏️ | Agent 自抓 / 默认 🤖 |
|---|---|
| IP+角色+服装版本、额外参考服装授权范围 | 官方设定与角色识别点核实（自抓，使用者口头确认） |
| 档期日期与几点到几点、场地与棚型、棚内灯具/吊挂点、可否联机与电源位 | 缩略图质量存疑图列出交使用者裁决 |
| 机身镜头、是否联机、备份卡电池数量 | 每组动作/情绪方向从例图归纳后给使用者过目 |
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

## 生成管线（可选实现，不捆绑脚本）
```
1) 素材拼版  → 例图拼版 / 素材池（单页 ≤3 行）
2) 设定拼版  → 官方设定 / 宫格合集
3) 灯位图    → 每组 SVG 俯视 → PNG
4) 组稿      → 唯一写 .pptx 的一步
5) 复核      → 实测页数；导出每页 PNG
6) 预览      → preview.html（base64 内嵌）
```
脚本由使用者在自己的项目里生成（内含当次项目的数据与路径），本仓库刻意不放示例脚本，避免把某个角色的设定当成通用规则。PDF 导出在 Windows 上可用 PowerPoint COM（`SaveAs(pdf, 32)`），其它平台自选。

## 目录
```
.claude-plugin/marketplace.json      Claude Code 插件市场清单（/plugin marketplace add 读它）
skills/cosplay-shoot-plan/SKILL.md   Agent 指令（问询分工 / 例图仓库+浏览器自抓 / 打光分组 /
                                     时间轴 / 19 页骨架 / 版式红线 / 隐性约束 / 管线 / 交付）
README.md                            本文件
LICENSE                              CC BY-NC 4.0 全文
.gitignore
```
**不含例图素材**：例图是第三方创作者作品且随角色而变，全部留在使用者本地仓库。

## 许可
CC BY-NC 4.0（署名 - 非商业性使用）。详见 `LICENSE`。
