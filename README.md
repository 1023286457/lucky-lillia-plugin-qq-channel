# LLBot 腾讯频道

面向 **LLBot** 的独立腾讯频道管理插件。它与 AstrBot 旧版 `astrbot_plugin_qq_channel` 完全分离：旧目录、旧配置和旧数据不会被修改或覆盖。

当前版本：**0.1.3**。

## 功能范围

- Token 与扫码两种授权方式。
- 频道、版块列表，多位置保存与主位置切换（发帖只作用于当前主位置，不批量群发）。
- 支持按频道号手动添加频道，或按名称搜索公开频道后点击添加。
- 提供 LLM 工具（`ctx.tools`/`ctx.tool`）：频道查询、搜索、版块读取、发帖、评论、点赞、删帖和成员管理；写操作默认需要主人批准。
- 短贴、Markdown 长贴发布。
- 帖子列表、翻页、详情、评论、点赞/取消赞、删帖。
- 成员搜索、禁言、解禁、踢人。
- 操作记录、会话白名单、管理员权限控制和危险操作确认。
- 独立 WebUI 管理页：Token 配置、扫码授权、频道/版块绑定、发帖位置切换与操作记录。
- 每个 LLBot Bot 实例独立保存发帖位置、翻页游标和操作记录。

当前版本**尚未迁移**旧 AstrBot 插件中的 AI 写作、定时任务、图片上传和批量互动。这些功能需要在核心链路真机验证后单独迭代。

## 鉴权说明

本插件的 Token 模式使用官方 `tencent-channel-cli` 的本地令牌环境变量：

```text
QQ_AI_CONNECT_TOKEN
```

在 LLBot 插件配置中填写“频道 Token”后，插件会在调用 CLI 时注入该变量。Token 属于敏感凭据，请只填写在 LLBot 配置页，不要发到群聊、日志、截图或 Git 仓库。

“鉴权方式”支持三种：

- `自动`：已填写 Token 时优先 Token；Token 为空时使用本机扫码凭据。
- `仅 Token`：始终使用 Token。
- `扫码/本机凭据`：即使保存了 Token，也不注入 `QQ_AI_CONNECT_TOKEN`，改用 CLI 扫码后保存在本机的凭据。

如果使用扫码模式：

1. 把“鉴权方式”改为 `扫码/本机凭据` 并保存；也可以保留 Token，仅在需要扫码时临时切换。
2. 在 WebUI 页面生成二维码，或发送 `频道登录`。
3. 用手机 QQ 扫码或打开授权链接。
4. 在页面点击“我已扫码，轮询登录”，或发送 `频道登录完成`。

强制生成二维码（例如 `频道登录 重新`）只用于完成扫码授权；扫码后若仍处于 Token 优先模式，后续命令仍会使用 Token，需要切换到扫码模式。

> 注意：这里的 `QQ_AI_CONNECT_TOKEN` 是腾讯频道社区/CLI 授权令牌，不是 QQ 开放平台的 `AppID`、`AppSecret` 或 QQ 机器人网关 Token。若你手上的是 QQ 官方机器人凭据，当前包不能直接把它当作频道社区发帖令牌使用；两类凭据的接口、权限和可操作范围不同。

## 安装 CLI 运行环境

插件已把 `tencent-channel-cli` 声明为 `optionalDependencies`：

- 通过 LLBot 插件市场或本地 ZIP 安装插件时，LLBot 安装器会自动解析并下载 `tencent-channel-cli` 及当前平台二进制到插件自己的 `node_modules`，**通常不需要手动安装**。
- 如果安装时依赖下载失败（网络、镜像源或平台包不可用），插件仍会继续安装；此时先在 LLBot 所在机器手动安装官方 CLI，插件会自动回退到本机 CLI：

```bash
npm install -g tencent-channel-cli
```

也可以手动下载后，在插件配置“CLI 路径”中填写完整路径，例如 Windows：

```text
C:\Users\你的用户名\AppData\Roaming\npm\node_modules\tencent-channel-cli-win32-x64\bin\tencent-channel-cli.exe
```

也可以填写 npm 生成的 `tencent-channel-cli.cmd`：插件会解析出同目录下的原生 `.exe` 或 `tencent-channel-cli` Node 入口并直接启动，**不会通过 cmd/PowerShell 解析用户参数**，避免命令注入。查找顺序为：插件配置的手动路径 → 插件自带的 `node_modules` 依赖 → 全局 npm 目录/PATH。插件不会在安装时执行任何生命周期脚本。

## 独立管理页

安装并启用后，LLBot 侧边栏会出现“腾讯频道”页面（版本 `0.1.3`）。页面分为：

- **登录与 Token**：切换自动/Token/扫码模式、编辑 CLI 路径和密钥、生成二维码、轮询扫码结果、查看 CLI/登录状态。
- **频道与位置**：读取频道和版块、按频道号添加频道、按名称搜索频道并添加、绑定或切换主位置、追加/移除发帖位置。
- **操作记录**：查看最近 100 条发帖、评论、删帖、成员操作和绑定记录。

**WebUI 鉴权说明**：页面接口挂载在 `/api/qq-channel`，由 LLBot 的 WebUI 登录态统一保护（不是公开路由）。所有修改类 POST 请求还会额外校验 `Content-Type: application/json` 和独立的 `X-QQ-Channel-CSRF` 令牌；令牌由登录后的 `/status` 接口下发，仅保存在当前页面内存中。Token 只写入 LLBot 配置，不会在页面中明文回显。若 LLBot 版本没有 `webuiServer` 服务，聊天指令仍可使用，但独立管理页的后端接口不可用。

## 安装 LLBot 插件

### 方式一：从本地 ZIP 安装（当前开发版）

1. 在项目根目录执行：

   ```bash
   npm run check
   npm test
   ```

2. 打包时排除 `node_modules`：

   ```powershell
   Compress-Archive -Path src,webui,docs,README.md,LICENSE,package.json `
     -DestinationPath ..\llbot-plugin-qq-channel-0.1.3.zip -Force
   ```

3. 打开 LLBot WebUI。
4. 进入 **插件 → 本地安装**，选择生成的 ZIP。
5. 按提示重启或重新加载插件。

### 方式二：手动放置

把整个插件目录放到 LLBot 的插件目录中，确保目录内有 `package.json`，然后在 WebUI 中启用。

### 方式三：npm 安装（发布后）

```bash
npm install llbot-plugin-qq-channel
```

发布到 npm 后，也可以在 LLBot 插件市场搜索安装（当前 npm 版本为 0.1.3，市场收录状态以 LLBot 插件市场为准）。

## 配置项

| 配置 | 说明 |
| --- | --- |
| `cliPath` | CLI 完整路径；留空自动查找。 |
| `channelToken` | 频道 Token，使用密钥输入框掩码显示。 |
| `defaultGuildId` | 默认频道 ID。 |
| `defaultChannelId` | 默认版块 ID。 |
| `targets` | 多个发帖位置，可在 WebUI 表格中维护。 |
| `extraAdmins` | 可选：LLBot 已判定管理员后再追加校验的用户标识；不会绕过 LLBot 的 admin 权限。 |
| `commandWhitelist` | 允许使用指令的群、频道、会话或 QQ 官方会话标识；留空不限制。 |
| `cacheTtlSeconds` | 频道/版块缓存时间，默认 600 秒。 |
| `timeoutSeconds` | 单次 CLI 调用超时，默认 90 秒。 |

**权限策略（0.1.1 起）**：查询类指令对所有人开放；扫码登录、发帖、评论、点赞、取消赞、删帖、成员管理和发帖位置修改均向 LLBot 声明为 `admin` 权限，仅 LLBot 主人或群/频道管理员可执行，不再提供“危险指令对所有人开放”开关。LLBot 主人身份来自 LLBot 指令配置；QQ 官方机器人在群聊中的 `openid` 不一定等于 QQ 号，需要以实际事件中的用户标识为准。

## 指令

所有指令默认支持中文命令名，也可以使用 `频道菜单` 查看帮助。

### 登录与状态

```text
频道登录 [重新]
频道登录完成
频道状态
```

### 频道和发帖位置

```text
频道列表 [频道ID]
频道绑定 频道ID [版块ID]
频道位置
频道添加位置 频道ID 版块ID
频道移除位置 序号或频道ID
```

未填写版块时，插件会尝试选择名称包含“全部、帖子、广场”的版块，或第一个候选版块。自动选择可能不符合实际版块结构，必要时请显式填写版块 ID。

### 帖子

```text
频道发帖 标题|正文
频道发帖 正文
频道帖子 [页码]
频道下一页
频道详情 帖子ID
频道评论 帖子ID 评论内容
频道点赞 帖子ID
频道取消赞 帖子ID
频道删帖 帖子ID 确认
```

长贴使用 `标题|正文`；没有标题时按短贴处理。正文包含 Markdown 标题、列表、链接等语法时，插件会按 Markdown 长贴提交。

发帖只发送到当前主位置（可在 WebUI 切换主位置），不会遍历全部已保存位置；发帖、评论、点赞和取消赞均仅管理员可用。

### 成员

```text
频道成员 [频道ID] [关键词]
频道禁言 @成员或用户ID [时长]
频道解禁 @成员或用户ID
频道踢人 @成员或用户ID 确认
```

时长支持 `10分`、`2小时`、`1天` 等格式；纯数字按分钟处理，最短为 60 秒。

`@成员` 优先使用消息中的成员元素；如果只能拿到 QQ 官方 `openid`，而 CLI 需要频道用户 `tiny_id`，插件会按完整昵称搜索。**只接受精确昵称或频道用户 ID**；找不到精确匹配、存在同名或结果不明确时会直接报错并列出候选，不会回退到模糊匹配或第一个结果。

### 记录

```text
频道记录 [条数]
```

## 数据存储

每个 LLBot Bot 账号的状态保存在 LLBot 的 Bot 数据目录：

```text
qq-channel-data.json
```

其中包含发帖位置、翻页令牌、操作记录和已发布帖子 ID。操作记录最多保留最近 100 条。

Token 只通过当前 CLI 子进程环境变量传递，不写入操作记录、日志或返回消息。LLBot 自身的密钥配置仍由 LLBot 的存储和权限体系保护。

## 安全边界

- 写操作和危险操作（登录/扫码、发帖、评论、点赞、删帖、成员管理、改绑定）仅管理员可用，命令注册层与执行层双重校验；没有对所有人开放的危险开关。
- 发帖只作用于当前主位置，不批量向全部绑定位置发送。
- 删帖和踢人需要在指令末尾明确写“确认”；成员操作只接受精确昵称或用户 ID，歧义时拒绝执行。
- CLI 调用只使用 `spawn`/`execFile` 参数数组且 `shell:false`；Windows 下自动绕开 `.cmd` 的 `cmd.exe` 参数解析，改用原生 `.exe` 或 Node 入口。
- `tencent-channel-cli` 作为可选依赖由 LLBot 安装器自动下载和展开，不执行任何安装期生命周期脚本；下载失败时插件仍可安装并回退到手动 CLI。
- WebUI 接口位于 LLBot 登录态之后；修改类请求额外要求 JSON Content-Type 和独立 CSRF 令牌。
- 写操作遇到限流时不会自动重试，避免网络超时时重复发帖、评论或踢人；请先查询结果再决定是否重试。
- 插件不会读取或转发 QQ 消息中的验证码、Token、密码等内容。
- 将不可信账号设置为 LLBot 群/频道管理员或修改 LLBot 指令权限覆盖，等同于授予其频道管理能力，请谨慎配置。

## 本地测试

```bash
npm install
npm run check
npm test
```

测试覆盖中文指令注册、权限拦截、额外管理员、会话白名单、分页/时长/帖子字段归一化和本地状态持久化。

真机联调建议依次验证：

1. `频道状态` 能识别 CLI 和登录态。
2. `频道列表` 能读取频道和版块。
3. `频道绑定` 后 `频道位置` 正确。
4. 用测试版块发一条短贴和一条 `标题|正文` 长贴。
5. 验证评论、点赞、详情、删帖确认。
6. 验证禁言、解禁和踢人确认。
7. 验证 QQ 群、QQ 私聊、QQ 频道会话中的用户 ID、管理员身份和白名单。

## 与旧 AstrBot 插件的关系

- 旧目录 `astrbot_plugin_qq_channel` 不修改、不删除、不覆盖。
- 新插件包名是 `llbot-plugin-qq-channel`，数据文件和配置键独立。
- 旧版的 AI 工具、定时任务、WebUI 面板和图片上传尚未迁入；不建议在同一账号同时启用两个会执行发帖、删帖或成员管理的插件，以免重复响应指令。

## 许可证

沿用旧插件的 **CC BY-NC-ND 4.0** 许可证，详见 `LICENSE`。

### 版权声明

> 版权所有 © 2026 简单么么熊，保留一切权利。
> 本插件（`llbot-plugin-qq-channel`）及其全部源码、文档、图标与配套素材的一切权利归作者 简单么么熊 所有。
> 禁止商业使用、售卖、打包收费；
> 禁止分发修改版、改编版或编译后的衍生版本（含反编译、二次打包与换名发布）；
> 未经作者许可，不得将改动后的版本对外发布，个人自用修改不受限制；
> 转载请保留本声明与作者署名；商用、二次开发或集成分发请先取得授权（QQ：1023286457）。

---

<div align="center">

如果觉得好用，欢迎给简单么么熊点一颗 ⭐。

[提交记录](https://github.com/1023286457/lucky-lillia-plugin-qq-channel/commits/main) · [反馈问题](https://github.com/1023286457/lucky-lillia-plugin-qq-channel/issues) · [QQ AI互联](https://connect.qq.com/ai) · [CC BY-NC-ND 4.0](LICENSE) · [免责声明](https://docs.qq.com/doc/DZGViZmVZREVBY3pY)

</div>
