# HEIPTV · 飞牛 fnOS 应用（heiptv-fn）

将河北联通 IPTV 的频道列表、8 天节目单（EPG）、台标转换为局域网可用的 Web 服务与多种订阅地址，并打包为 **飞牛 fnOS 原生应用（FPK）**。

- `heiptv-fn` 是独立的飞牛 fnOS 应用项目（由 `qiangge1988/heiptv` 的改造分支整理而来，原仓库 `main` 不受影响）
- FPK 内由 fnOS 直接运行一个 Python 进程（`server.py`，默认端口 **18123**），不需要 Docker、lighttpd、supervisord
- 播放仍由局域网内的 [rtp2httpd](https://github.com/stackia/rtp2httpd) 承担（IGMP 组播转单播、RTSP 回看、FCC）；本应用只负责抓取、生成、页面与管理接口

> 本项目基于恩山论坛帖子 [不要浪费家里免费的IPTV线路，回看真的很简单](https://www.right.com.cn/forum/thread-8438394-1-1.html) 中的 IPTV 获取器项目修改而来；分组、订阅与 FPK 结构参考了 [justinguo7777/jsydiptv](https://github.com/justinguo7777/jsydiptv)（MIT）。仅在河北联通 IPTV 环境下验证。

## 功能特性

- **频道与节目单**：河北联通 EPG 鉴权抓取频道列表与 8 天节目单，生成 `PL.xml` / `PL.xml.gz`
- **三套分组方案并存**
  - 默认：沿用现有台号 + 名称分组规则，旧文件与旧地址不变
  - 智能：按内容分类，4K 置顶（央视 / 卫视 / 河北 / 地方 / 影视 / 少儿 / 体育 / 生活纪录 / 音乐戏曲 / 购物 / 其他）
  - 自定义：`layout.json`，支持规则、手动归组（可多组）、隐藏、组内与组排序、重新编号
- **统一订阅产物**：智能 / 自定义清单、FongMi 配置、TVBox 配置、FongMi 按天 EPG、XMLTV，旧清单全部保留
- **新版 Web 界面**：观看、订阅、Logo、设置（状态与日志、参数设置、自定义分组编辑器）、关于
- **页面直接改参数**：在「设置 → 参数设置」修改 `LAN_SERVER`、`BOFANG_SERVER`、鉴权参数、`ADMIN_TOKEN`、自动更新时间等，保存写入配置目录的 `.env` 并立即生效
- **抓包 txt 提取参数**：在「设置 → 参数设置」上传抓包 txt，点「解析」预览提取到的鉴权参数，确认后写入 `.env` 或放弃
- **界面访问密码**：在「设置 → 参数设置」设置 `WEB_PASSWORD` 后，打开网页界面需要先输入密码（登录 Cookie 30 天有效，顶栏可「退出」）；M3U / EPG / 台标等给播放器用的静态文件不拦截
- **定时更新**：按 `UPDATE_TIMES` 自动抓取频道 / 节目单（默认每天 01:00、13:00），Logo 在每次更新后 1 分钟下载
- **可靠发布**：快照与渲染分离；暂存 → 校验 → 备份 → 原子替换；节目单异常减少时中止并保留旧文件
- **GitHub Actions**：推送 / PR 自动测试并构建 FPK；推送 `v*` 标签自动创建 Release

## 安装到飞牛 fnOS

### 1. 获取 FPK

下载最新 Release 里的 `.fpk`（例如 `heiptv-2.1.0.fpk`），或者本地构建：

```bash
bash tools/build_fpk.sh
# 产物：dist/heiptv-<version>.fpk
```

> 构建需要 `python3` + `pip`（依赖 `requests`、`python-dotenv` 会打进 `app/server/vendor/`）；离线构建可用 `FPK_VENDOR_DIR` 指向已有依赖目录。

### 2. 在 fnOS 中安装

打开飞牛 **应用中心 → 手动安装**，选择 `.fpk` 文件。安装向导只需填写：

- **服务端口**：默认 `18123`（1024–65535）

安装完成后桌面会出现 **HEIPTV** 图标，点击打开（或浏览器访问 `http://NAS-IP:18123/`）。首次启动且没有频道数据时，会在后台尝试自动抓取一次。

> FPK 需要 fnOS 1.1.3100 或更新版本；安装向导、桌面入口、升级 / 卸载需在真机验收。

### 3. 首次配置（直接在页面填写）

新安装的 `.env` 里只有占位值，请打开 **设置 → 参数设置** 填写并点「保存设置」：

| 参数 | 说明 |
|------|------|
| `LAN_SERVER` | NAS 的局域网 IP（页面链接与 M3U 地址使用） |
| `BOFANG_SERVER` | 局域网内 rtp2httpd 所在设备的 IP |
| `NET_SERVER` | 外网域名，可选 |
| `LIVE_PORT` / `REPLAY_PORT` | rtp2httpd 直播端口（默认 5140）/ 回看端口（默认 554） |
| `FCC_ENABLED` | 是否附加 FCC 快速换台参数（开启 / 停用） |
| `RTSP_SERVER_IP` | 抓包得到的 RTSP 服务器 IP（替换 RTSP 地址里的服务器） |
| `IPTV_SERVER` 及 `USER_ID`、`AUTHENTICATOR`、`USER_TOKEN`、`STB_ID`、`MAC`、`STB_VERSION`、`AREA_ID`、`USER_TOKEN_SERVICE`、`TEMP_KEY`、`STB_ID_SHORT` | Wireshark 抓包得到的河北联通鉴权参数（见[抓包获取鉴权参数](#抓包获取鉴权参数wireshark)） |
| `ADMIN_TOKEN` | 管理令牌；**首次保存必须填写**，保存后自动作为当前页面会话令牌 |
| `WEB_PASSWORD` | 界面访问密码，可选；设置后打开网页界面需先输入密码，留空则不启用 |
| `UPDATE_TIMES` | 自动更新时间，多个用英文逗号分隔，默认 `01:00,13:00`；Logo 在每个时间后 1 分钟执行 |

保存后再点状态卡片里的 **「立即刷新」**，等待后台抓取完成（页面会自动轮询状态），然后去「观看」「订阅」页面使用。

说明：

- 鉴权参数和 `ADMIN_TOKEN` 属于敏感项，页面只显示“已设置 / 未设置”，输入框留空表示保持原值；增加 / 修改过的值不会回显
- 如果不方便在页面填写，也可以 SSH 编辑应用配置目录（fnOS 注入的 `TRIM_PKGETC`）下的 `.env`，修改后重启应用；安装时会自动在该目录生成 `.env` 模板
- `WEB_PORT` 不在页面参数表单中：端口修改请在 fnOS 的应用设置里改服务端口（或改 `.env` 后重启；桌面入口端口以安装时向导为准）

### 抓包获取鉴权参数（Wireshark）

河北联通的鉴权参数需要先用 Wireshark 从 IPTV 机顶盒抓包，再提取到 `.env`：

1. **安装 Wireshark**：从 [官网](https://www.wireshark.org/) 下载安装，具体使用方法请自行搜索学习
2. **开始抓包**：打开 Wireshark，选择正确的网卡（接通 IPTV 机顶盒的网口）开始捕获
3. **过滤 HTTP 流**：在显示过滤器中输入 `http`
4. **定位鉴权数据**：在分组详情中搜索 `igmp`，找到包含 IGMP 关键字的 HTTP 记录，右键选择 **追踪 HTTP 流**
5. **导出数据**：将追踪到的 HTTP 流另存为 `.txt` 文件（如 `capture.txt`）
6. **提取参数**（任选其一）：
   - **网页（推荐）**：打开「设置 → 参数设置 → 从抓包 txt 提取参数」，选择刚才的 `.txt`，点「解析」，确认页面列出的参数后点「写入 .env」；不想写入就点「放弃」
   - **命令行**：`python3 extract_auth.py capture.txt`，会在同目录生成 `capture.env`（包含提取到的鉴权参数与默认占位，可自行整理到 `.env`）
7. **修改其余配置**：回到「设置 → 参数设置」填写 `LAN_SERVER`、`BOFANG_SERVER` 等实际地址，或 SSH 编辑配置目录下的 `.env`

> 抓包截图仅供参考，请以实际抓包环境为准。

**过滤 HTTP 流：**

![Wireshark 过滤 HTTP](docs/wireshark-filter.png)

**追踪 HTTP 流：**

![追踪 HTTP 流](docs/wireshark-follow.png)

### 4. 播放器 / rtp2httpd 配置

rtp2httpd 仍需要部署在同一局域网内的设备上（NAS 或其他小主机），并配置：

```ini
[global]
# 浏览器播放器频道来源：rtp2httpd 回看清单（RTSP 主地址 + catchup-source + XMLTV）
external-m3u = http://NAS-IP:18123/LanReplay.m3u
external-m3u-update-interval = 3600
# 允许本应用页面（http://NAS-IP:18123）跨域读取回看流（网页内直接回看需要）
cors-allow-origin = *
```

`external-m3u` 指向下面三份专为 rtp2httpd 适配的回看清单之一（按分组方案选择）：

| 清单 | 分组方案 |
|------|----------|
| `LanReplay.m3u` | 默认分组（推荐） |
| `SmartReplay.m3u` | 智能分组 |
| `MineReplay.m3u` | 自定义分组 |

- 这三份清单主地址是 RTSP（rtp2httpd 会转成 `/rtsp/...` HTTP 流），并带有 `catchup-source="rtsp://...?playseek=..."` 与 `x-tvg-url=PL.xml.gz`；rtp2httpd 会把它们转换成自己的时移服务与节目单，内置播放器 `/player` 的「节目单」里点已播节目即可回看
- 也可以用带 `catchup-source` 的 `Smart.m3u` / `Mine.m3u` / `Ku9.m3u`（HTTP 直播 `/udp/` + FCC 快速换台，主要用于酷9 / FongMi / APTV 等播放器）；它们同样带 `x-tvg-url`，rtp2httpd 也能识别
- 不要用 `iptv.m3u` 作为浏览器播放器的频道来源：它是原始组播源（`rtp://`），没有 `catchup-source`，播放器里没有回看入口
- 修改 `external-m3u` / `cors-allow-origin` 后，等 `external-m3u-update-interval` 到期或重启 rtp2httpd 生效（内置播放器会刷新 `/playlist.m3u`）

- 直播与回看由 rtp2httpd 负责，本应用只提供地址；`BOFANG_SERVER` 和 `LIVE_PORT` 必须从 NAS 可达
- 网页观看页的“播放”打开的是 rtp2httpd 的 `/player#频道名` 弹窗（iframe）；被 `X-Frame-Options` 或外网 HTTPS 拦截时使用弹窗右上角“新窗口打开”
- 网页节目单里的已播节目点击后**直接在网页内回看**：前端用本地打包的 `web/mpegts.js`（MSE）播放 `/api/catchup` 拼出的 rtp2httpd HTTP-TS 回看流；需要 rtp2httpd 配置 `cors-allow-origin = *`（或允许 `http://NAS-IP:18123`），浏览器不支持 H.265 / AC-3 时请用「用播放器打开」兜底
- 已播节目旁的「复制」可复制回看直链（`/api/catchup` 返回的 rtp2httpd RTSP→HTTP 地址），供 VLC / FFmpeg 等支持 HTTP-TS 的工具使用
- 直播仍不在网页内直接播（`rtp://` 组播 / `rtsp://` 回看依赖 rtp2httpd），也不使用 jsydiptv 的 `/stream` 代理方案

### 5. 应用数据目录与日志

- 应用代码与前端：`TRIM_APPDEST/server/`、`TRIM_APPDEST/www/`（含 `vendor/` 依赖）
- 配置目录：`TRIM_PKGETC/`（`.env`、`layout.json`、`config.json`）
- 输出目录（即 Web 根目录）：`TRIM_PKGVAR/output/`（不再有 `lighttpd/root` 层级）
- 日志目录：`TRIM_PKGVAR/logs/`（`server.log`、`iptv.log`、`getlogo.log`、`refresh.log`，可在网页设置页查看）
- 应用生命周期：`fpk/cmd/main` 负责 `start / stop / status`，`config.json` 记录端口与调度开关

## 订阅产物

| 文件 | 说明 |
|------|------|
| `Ku9.m3u` | 默认分组：HTTP 直播（rtp2httpd）+ RTSP `catchup-source`，通用 / 酷9 / FongMi / DIYP |
| `Smart.m3u` | 智能分组：同上 |
| `Mine.m3u` | 自定义分组：同上 |
| `SmartLive.m3u` / `MineLive.m3u` | 纯直播（HTTP `/udp/` + FCC） |
| `SmartReplay.m3u` / `MineReplay.m3u` | rtp2httpd 回看清单（RTSP 主地址 + catchup-source） |
| `fongmi.json` | FongMi 配置：默认 / 智能 / 自定义三套直播 + 按天 EPG 模板 |
| `tvbox.json` | TVBox / 影视仓配置：三套直播 + `PL.xml.gz` |
| `epg/{频道ID}/{YYYY-MM-DD}.json` | FongMi 按天节目单（无数据返回空 `epg_data`） |
| `PL.xml` / `PL.xml.gz` | XMLTV 节目单 |
| `channels.json` / `programs.json` | 频道清单 / 节目数据 |
| 旧产物 | `LanLive.m3u`、`LanReplay.m3u`、`Replay.m3u`、`NetLive.m3u`、`NetReplay.m3u`、`iptv.m3u` 全部保留 |

- 通用 / 酷9 / FongMi / APTV / DIYP 占位符：`${(b)yyyyMMddHHmmss}` 与 `${(e)yyyyMMddHHmmss}`
- 网页内回看播放器使用随包分发的 `web/mpegts.js`（mpegts.js 1.8.0，Apache-2.0，许可文件 `web/mpegts.LICENSE.txt`）
- Kodi 专用 `${start:YmdHMS}` 清单为阶段 2b，待实机验证 rtp2httpd/RTSP 回看兼容后再补
- 外网版本 `NetLive.m3u` / `NetReplay.m3u` 仍只输出默认分组
- 订阅地址示例：`http://NAS-IP:18123/Smart.m3u`、`http://NAS-IP:18123/fongmi.json`、`http://NAS-IP:18123/PL.xml.gz`

## 页面说明

### 观看（`/`）

- 三套分组方案切换（默认 / 智能 / 自定义）、搜索、筛选（全部 / 收藏 / 最近 / 可回看 / 4K）
- 频道卡片：Logo、台号、当前与下一节目、4K / 回看 / FCC 标记
- 右侧节目单：按日期查看，标注直播中与可回看；点击已播节目直接在网页内回看（mpegts.js 播放 `/api/catchup` 直链，需 rtp2httpd 配置 `cors-allow-origin = *`），也可点「复制」获取回看直链或点「播放」打开 rtp2httpd 播放器
- 收藏与最近观看保存在浏览器 `localStorage`

### 订阅（`/#subscriptions`）

- 按分组方案 / 按播放器两种视角
- 三个分组方案都附带「XMLTV 节目单（三套方案共用）」卡片；按播放器视角里酷9 / APTV / DIYP / 通用与「节目单与数据」也单独列出 `PL.xml.gz` / `PL.xml`
- 支持复制地址、预览文本、下载原文件；FongMi / TVBox / 酷9 / rtp2httpd 都给出对应地址

### 频道 Logo（`/#logos`）

- 顶部导航的一级页面，位于「设置」和「关于」之间
- 按默认分组展示频道台标，支持按频道名 / 台号 / 分组搜索及分组筛选；点击图标查看原图，缺图显示“暂无 Logo”

### 设置（`/#settings`）

- 设置页按标签分为 **状态与日志** / **参数设置** / **自定义分组**；**Logo**、**关于** 为顶部一级页面（`/#logos`、`/#about`）
- **状态与日志**
  - **任务状态**：频道数、节目数、最近更新、最近校验、磁盘剩余、调度状态；“立即刷新”
  - **管理令牌**：只保存在当前浏览器会话（`sessionStorage`）；刷新、日志、分组保存需要
  - **最近日志**：读取四个日志尾部并脱敏
- **界面访问密码**：设置了 `WEB_PASSWORD` 后，未登录访问界面会跳转到 `/login`；登录成功后顶栏出现「退出」按钮
- **参数设置**：默认显示只读摘要（敏感项只显示已设置 / 未设置），点「修改」才展开表单，可直接修改 `.env` 并热生效（见下方）；「取消」放弃未保存的修改；下方「从抓包 txt 提取参数」可上传 txt → 解析 → 写入 `.env` 或放弃
- **自定义分组**：自定义分组编辑器（见下一节）

### 关于（`/#about`）

- 顶部导航的一级页面：应用版本、服务地址、播放器地址、项目致谢与旧页面入口
- 旧页面 `/channels/`、`/logo/` 继续生成并保留；旧的 `/sources.html`、`/playlists.html` 已废弃，不再生成（访问会跳转到 `/#subscriptions`）

## 参数设置（页面直接改 `.env`）

无需 SSH，在「设置 → 参数设置」保存即可写入配置目录的 `.env`（保留注释与其他键，原子写回），并立即更新当前进程环境、抓取子进程与订阅地址，**无需重启**。

- 可修改：`LAN_SERVER`、`BOFANG_SERVER`、`NET_SERVER`、`LIVE_PORT`、`REPLAY_PORT`、`RTSP_SERVER_IP`、`FCC_ENABLED`、`UPDATE_TIMES`、河北联通鉴权参数、`ADMIN_TOKEN`、`WEB_PASSWORD`
- 界面访问密码：设置后访问 `/`、`/api/*` 与旧 HTML 页面需要先登录（`/login` 页输入密码，Cookie 30 天有效）；同时返回登录令牌存于浏览器 `localStorage`，接口用 `X-UI-Token` 请求头校验，兼容 fnOS 桌面 iframe（跨站 iframe 下 Cookie 可能不发送）；`/ui/*` 静态资源、`*.m3u`、`PL.xml(.gz)`、`/epg/*`、台标图片等不拦截；清除密码请编辑 `.env` 中的 `WEB_PASSWORD=` 后重启应用
- 敏感项只显示“已设置 / 未设置”，提交后不回显；留空表示保持原值
- 未设置 `ADMIN_TOKEN` 时，首次保存必须在“管理令牌”一项填写（否则拒绝写入）；保存后页面自动把它作为当前会话令牌
- 如果已有 `ADMIN_TOKEN`，先在“任务状态”里填写当前令牌再保存
- 校验：端口 1–65535；`FCC_ENABLED` 归一为 `1` / `0`；`UPDATE_TIMES` 为逗号分隔的 `HH:MM`（如 `01:00,13:00`）；值不能含空白、引号、反斜杠或 `#`；`LAN_SERVER`、`BOFANG_SERVER` 不能为空
- 不在页面表单中的系统项：`WEB_PORT`、`WEB_PATH`、`LOGO_PATH`、`HEIPTV_*`（需改 `.env` 或应用设置并重启）
- 抓包 txt 提取：在「设置 → 参数设置 → 从抓包 txt 提取参数」选择 Wireshark「跟随 HTTP 流」保存的 txt（与命令行 `python3 extract_auth.py <抓包文件>` 使用同一套解析规则），点「解析」后预览 `IPTV_SERVER`、`USER_ID`、`AUTHENTICATOR` 等参数，再选择「写入 .env」或「放弃」；文件最大 4 MB，解析读取上限 8 MB

### 定时时间

- 设置页「参数设置 → 自动更新时间 `UPDATE_TIMES`」，默认 `01:00,13:00`
- 多个时间用英文逗号分隔，支持 `H:MM` / `HH:MM`，保存时自动整理为 `HH:MM` 去重排序
- 调度线程每轮重新读取 `UPDATE_TIMES`，保存后立即生效；Logo 自动在每个更新时间后 1 分钟执行
- 首次启动且没有快照时会自动抓取一次；应用设置里的“启用定时自动更新”开关由 `config.json` 持久化（`HEIPTV_SCHEDULE_ENABLED`）

## 自定义分组（layout.json）

`layout.json` 位于配置目录（FPK 为 `TRIM_PKGETC/layout.json`）。首次运行按默认分组自动生成种子，之后不会覆盖；已有文件无效时退回种子并提示。

- 界面编辑只做：分组改名 / 新建 / 删除 / 上下移、频道勾选归组（可多选）/ 恢复自动 / 隐藏、组内排序（↑↓ 或拖动）、预览校验、保存并应用
- 保存后立即重渲染 `Mine*.m3u`（不抓取上游）；如果频道任务正在运行会提示稍后再保存
- 高级规则可直接编辑 `layout.json`：

```json
{
  "version": 1,
  "seeded_from": "default",
  "groups": [
    {
      "id": "g1",
      "title": "央视",
      "multi": false,
      "rules": [{ "type": "default_group", "value": "央视台" }],
      "order": ["1", "5"]
    }
  ],
  "placements": { "30": [], "1": ["g1"] },
  "hide": [],
  "order": [],
  "renumber": false
}
```

| 规则 type | 字段 | 说明 |
|-----------|------|------|
| `channel` | `id` | 指定频道（`UserChannelID`） |
| `default_group` | `value` | 属于默认分组的频道（如 `央视台`、`全国卫视`） |
| `match` | `field`（`name` / `num`）、`op`（`contains` / `equals` / `regex`）、`value` | 按频道名或台号匹配 |
| `flag` | `flag`（`has_catchup` / `has_fcc` / `name_4k`） | 按能力或名称标记匹配 |

- 自动规则只把频道放进第一个命中的分组；`groups[].multi=true` 的组额外收录后续命中
- `placements` 覆盖自动规则；值为空数组 `[]` 表示隐藏；`hide` 规则命中即隐藏（显式 `placements` 优先）
- 未命中任何分组的频道落末尾“其他”（id `:other`）
- 限制：≤ 50 组、标题 ≤ 24 字、规则 ≤ 500 条、频道引用 ≤ 4096 项、文件 ≤ 256 KB；分组 id 仅限字母数字下划线短横线

## API（`server.py`，同源 `/api/`）

写操作需要请求头 `X-Admin-Token: <ADMIN_TOKEN>` 或 `Authorization: Bearer <ADMIN_TOKEN>`。设置 `WEB_PASSWORD` 后，除 `/api/login`、`/api/logout` 外所有 `/api/*` 还需要界面登录：Cookie `heiptv_ui_session`、请求头 `X-UI-Token: <token>` 或页面入口参数 `?ui_token=<token>` 任一有效即可（`/api/login` 响应里的 `token`）。

| 方法 | 路径 | 鉴权 | 说明 |
|------|------|------|------|
| POST | `/api/login` | 无（提交界面访问密码） | 校验 `WEB_PASSWORD` 并设置 HttpOnly 会话 Cookie（30 天） |
| POST | `/api/logout` | 无 | 清除界面登录 Cookie |
| GET | `/api/status` | 无 | 任务状态、更新时间、文件列表、渲染校验结果、调度时间（含 `ui_password_set`） |
| GET | `/api/config` | 无 | 当前配置（敏感项打码）、可编辑字段、非敏感值与敏感项是否已设置 |
| POST | `/api/config` | 需要；首次无令牌时可同时提交 `ADMIN_TOKEN` | 校验并写入 `.env`，立即热生效 |
| GET | `/api/logs?lines=200` | 需要 | 四个日志尾部（脱敏） |
| POST | `/api/refresh` | 需要 | 立即执行 `iptv.py` + `getlogo.py`（异步、文件锁防并发） |
| GET | `/api/channels?scheme=default\|smart\|mine` | 无 | 频道列表、当前/下一节目、直播地址与能力标记 |
| GET | `/api/programs?id=<频道ID>&date=YYYY-MM-DD` | 无 | 某频道某日节目单 |
| GET | `/api/catchup?id=<频道ID>&start=<秒>&end=<秒>` | 无 | 拼接 rtp2httpd 回看直链（RTSP→HTTP + `playseek`，Asia/Shanghai 时间），用于「复制回看」 |
| POST | `/api/auth-extract` | 需要（未设置 ADMIN_TOKEN 时允许） | 解析上传的抓包 txt 文本（JSON `{content}`），返回提取到的鉴权参数，不写入 `.env`；写入仍走 `POST /api/config` |
| GET | `/api/layout` | 无 | 读取 `layout.json`、默认种子与预览 |
| POST | `/api/layout` | 需要 | 校验并保存 `layout.json`，重渲染 `Mine*.m3u`；`?preview=1` 只预览不落盘 |
| GET | `/api/subscriptions` | 无 | 按分组方案 / 按播放器整理的订阅地址清单 |
| GET | `/epg/<频道ID>/<YYYY-MM-DD>.json` | 无 | FongMi 按天节目单，无数据返回空数组 |

## FPK 打包与发布

### 本地打包

```bash
bash tools/build_fpk.sh
```

`fpk/` 目录结构：

```text
fpk/
├── manifest             # appname=heiptv, version=2.1.0, service_port=18123
├── ICON.PNG / ICON_256.PNG
├── cmd/                 # main（start/stop/status）、install_*/upgrade_*/uninstall_*、config_init/config_callback
├── config/              # privilege（heiptv 应用用户）、resource
├── wizard/              # install（只填端口）、config（端口 + 调度开关）
└── ui/                  # 桌面入口 config + 图标
```

`cmd/main` 从 `TRIM_PKGETC/config.json` 读取端口与调度开关，启动单个 `server.py`，并把 `HEIPTV_*`、`WEB_PATH`、`HEIPTV_UI_DIR`、`PYTHONPATH(=TRIM_APPDEST/server/vendor)` 注入进程；安装 / 升级回调负责准备目录、`.env` 模板与权限。

### GitHub Actions

`.github/workflows/build-fpk.yml`：

- 推送到 `heiptv-fn` / `main`、提交 PR、手动触发：运行 27 项单元测试 → 打包 FPK → 在 Actions **Artifacts** 上传 `heiptv-fpk`（`.fpk` + `SHA256SUMS.txt`）
- 推送 `v*` 标签（如 `v2.1.0`）：校验标签与 `fpk/manifest` 的 `version` 一致后，自动创建 GitHub Release 并附上 FPK 与校验文件

发布新版本：

```bash
# 1. 修改 fpk/manifest 的 version（例如 2.1.0）
git add fpk/manifest && git commit -m "chore: release 2.1.0" && git push
# 2. 打同名标签并推送
git tag v2.1.0
git push origin v2.1.0
```

如果标签打错提交：`git tag -f v2.1.0 && git push -f origin v2.1.0`。

## 目录结构

```text
heiptv/
├── server.py            # 单一 HTTP 服务：静态 + /api + 进程内调度（默认 18123）
├── iptv.py              # 抓取频道/节目单，生成旧产物与新订阅
├── grouping.py          # 分组引擎：default / smart / mine，layout 校验与种子
├── subscriptions.py     # 统一订阅、按天 EPG、暂存校验发布与备份
├── heiptv_env.py        # 路径解析（output 直接作为 Web 根目录；FPK TRIM_*）
├── getlogo.py           # 频道 Logo 下载
├── extract_auth.py      # 抓包参数提取（命令行 + 网页上传 txt 共用解析规则）
├── web/                 # 新前端：index.html / app.css / app.js
├── fpk/                 # 飞牛 fnOS 应用包源文件
├── tools/build_fpk.sh   # FPK 打包脚本
├── tests/               # 单元测试（分组 / 订阅发布 / 服务端 API）
├── .github/workflows/   # GitHub Actions（测试、FPK、Release）
└── docs/                # 方案文档与旧截图
```

运行时输出目录（`output/` 直接就是 Web 根目录）：

```text
output/
├── index.html（旧首页，服务拦截 / 时返回新前端）
├── channels/ / logo/（旧预览页；sources.html / playlists.html 已废弃不再生成）
├── LanLive.m3u / LanReplay.m3u / Replay.m3u / Ku9.m3u / NetLive.m3u / NetReplay.m3u / iptv.m3u
├── Smart.m3u / SmartLive.m3u / SmartReplay.m3u
├── Mine.m3u / MineLive.m3u / MineReplay.m3u
├── fongmi.json / tvbox.json / channels.json / programs.json
├── PL.xml / PL.xml.gz
├── epg/{频道ID}/{YYYY-MM-DD}.json
├── status.json
├── .cache/snapshot.json        # 快照与渲染状态（隐藏目录，静态路由拒绝访问）
├── .staging/                    # 发布暂存
└── .backup/                     # 最近 3 次备份
```

运行位置（FPK）：`TRIM_PKGVAR/output/`。

## 测试

```bash
python3 -m unittest discover -s tests -v
```

覆盖：分组与 layout 校验、快照构建、订阅产物与发布备份、校验失败保留旧文件、HTTP API / 静态服务、回看直链 `/api/catchup`、抓包 txt 提取 `/api/auth-extract`、界面访问密码登录 / 退出、参数设置热生效与首次令牌初始化、定时时间配置。构建 FPK 时还会额外做 Python / JavaScript 语法检查和必需文件预检。

## 常见问题

- **页面打不开 / 应用启动失败**：确认 fnOS 应用设置里的端口没有被占用，查看 `TRIM_PKGVAR/logs/service.log` 与 `server.log`；首次安装 `.env` 只是模板，未填 `LAN_SERVER`、`BOFANG_SERVER` 和鉴权参数时页面能打开但抓取会失败
- **保存参数 403**：已设置过 `ADMIN_TOKEN` 时，需先在「任务状态」填写当前令牌；首次未设置令牌时，在下方“管理令牌”配置项填写后保存即可
- **改了 `UPDATE_TIMES` 没立刻跑**：调度按分钟匹配，保存后下一轮循环（≤10 秒）读取新时间；可点「立即刷新」马上抓取
- **新订阅或自定义分组未生效**：播放器有订阅缓存，手动刷新订阅；rtp2httpd 的 `external-m3u-update-interval` 控制刷新周期
- **rtp2httpd 回看**：`external-m3u` 指向 `LanReplay.m3u` / `SmartReplay.m3u` / `MineReplay.m3u`（RTSP 主地址 + `catchup-source` + XMLTV）后，在内置播放器的「节目单」里点已播节目回看（`Smart.m3u` / `Mine.m3u` / `Ku9.m3u` 也可用）；仍指向 `iptv.m3u` 时没有回看入口。网页节目单点击已播节目会直接调用 mpegts.js 播放 `/api/catchup` 直链（需 rtp2httpd 配置 `cors-allow-origin = *`），跨域失败或浏览器不支持编码时用「用播放器打开」兜底
- **网页播放弹窗空白 / 被拦截**：使用弹窗右上角“新窗口打开”；确认 `BOFANG_SERVER` 可达
- **FPK 中的 `.env` 在哪**：应用配置目录（fnOS 注入的 `TRIM_PKGETC`）下的 `.env`，安装时自动生成模板；页面参数设置也会写这里
- **日志里出现 `ADMIN_TOKEN` 未设置**：正常提示；首次在页面保存参数并填写管理令牌后自动消失

## 致谢与许可

- 原 IPTV 获取器项目源自恩山论坛，本仓库基于 `qiangge1988/heiptv` 及其上游 `xinjiawei1/heiptv` 改造
- 分组方案、订阅结构与 FPK 应用结构参考 [justinguo7777/jsydiptv](https://github.com/justinguo7777/jsydiptv)（MIT License）
