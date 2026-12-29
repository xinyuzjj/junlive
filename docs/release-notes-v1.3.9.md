# JunLive v1.3.9

新增 PandaLive 平台支持，Windows 发布开始附带便携版 zip。

---

> **本版本由 AI Agent 完成**：问题定位、代码修改、验证方案与本文档均由 AI Agent 执行，提交者人工 review 后发布。
> 哪些经过实测、哪些没有，见文末，请不要默认全部验证过。

## 🐼 新增 PandaLive 平台

- **直播列表 + 分区**：PandaLive（pandalive.co.kr）加入平台条。分区有：全部 / 个人 / 聊天 / 音乐 / 其他。站内列表接口不支持按分区筛选，分区是拉回本地筛的。
- **播放**：走 HLS，自建流走本地代理（和其他海外平台一样需要配好网络设置）。
- **搜索**：站内搜索接口没找到，PandaLive 下搜索框先返回空。
- **弹幕**：暂未接入（平台条上不带弹幕标记）。
- **部分房间看不了**：需要成人认证 / 登录 / 密码 / 付费的直播间会返回对应提示，这类房间不做登录抓取。
- **搜索框粘链接**：支持 `pandalive.co.kr/play/<id>`、`/live/play/<id>`、`/channel/<id>` 三种链接格式。

## 📦 Windows 便携版

- Release 里新增 `JunLive-<版本号>-portable-x64.zip`：解压后双击 `JunLive-portable.bat` 启动，不需要安装。
- 登录态 / 关注 / 设置存在解压目录的 `data\` 下，整个文件夹可以拷着走；换目录等于重开。
- 便携版不处理自动更新，要升级重新下 zip。
- 安装版（`.msi` / `-setup.exe`）照旧。

## ✅ 本版本实测 / 未实测

- 实测：本机 debug 构建（Vite dev + exe）跑通 PandaLive 的列表翻页、分区筛选、在播房间详情与 HLS 地址获取、离线房间信息、不存在的频道报错；界面上平台条与分区标签正常显示；Windows 便携包（debug exe）解压后启动正常，`data\EBWebView` 生成在解压目录里。
- 未实测：界面里 PandaLive 实际播放画面未逐档端到端确认；CI 的便携版打包/上传步骤要等这次 tag 构建跑；正式 release exe 的便携包未在本地验证（本地验证用的是同代码的 debug 构建）。
