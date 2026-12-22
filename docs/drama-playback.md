# 短剧播放与本地构建

项目：`C:\Users\Administrator\Desktop\noval-app`，分支 `noval-mj`。

## 修复内容

旧实现只读取官网 `publicVideoSeo` 的预览 MP4，第一集约 10 秒，第二集没有公开预览。
现在详情读取实际分集 ID，播放请求使用 openhongguo 的设备端 WASM。
上游 0.4.1 的旧播放签名删除了 `x-medusa`，当前接口会返回 HTTP 200 空响应；
按上游 PR #25 保留该头后，已取得完整播放模型。

- Expo Go 现有的 WebView 只运行本地 WASM 计算，无远程页面界面。HTTP 通过 React Native 发出，设备档案由 SecureStore 保存。
- 播放文件分段下载，检查 Content-Range，在手机缓存中处理 CENC 样本，随后交给 `expo-video`。
- 默认选择兼容的 720p/HEVC 流，排除 bytevc2 和分离的 DASH 流；主 CDN 失败后尝试备用 CDN。
- 播完自动下一集，最后一集停留；支持选集、暂停、进度定位。打开选集暂停，关闭后按原状态恢复；切到后台暂停。
- 原有的本地播放准备流程在同一会话保留最多三集准备结果。首次准备时清理超过六小时的缓存，并至多保留两份近期旧文件。
- did、uid 优先尝试，失效时回退本机设备。`.env.local` 的默认值用于这台开发机，不提交 Git；可在应用“短剧设置”中修改或清空。
- `EXPO_PUBLIC_*` 是构建时的公开默认值，正式分享构建前删除这些默认值，在设备设置里填写。SecureStore 的设备档案不进入构建资源。

没有新增自定义 Android/iOS 原生模块，没有电脑播放桥接，也没有独立签名服务器。
WASM、Go 运行时与许可证需要提交；`android/`、`ios/`、`.expo/`、`.env*.local` 已被 Git 忽略。

## 提前缓存与播放受限

“播放设置 → 提前缓存”默认选中 3 集，可改为 1 集、2 集或关闭。当前集就绪后，应用按播放顺序逐集下载后面的可播视频，跳过目录中标为不可播的集数。移动网络也会消耗流量。

提前缓存仅适用于明确标记为非受保护的 HTTPS 直连视频。缓存目录 `drama-prefetch` 独立于原有的播放准备目录，最多保留当前集与后续三集。每个文件限 160 MiB，可用空间不足 320 MiB 时停止。切集、进入后台或当前集重新缓冲时取消正在进行的预下载。若播放缓存文件失败，应用会丢弃该文件并重新请求正片。

红果限制匿名访问、拒绝设备、拒绝签名或要求验证时，播放页会显示对应原因和官方观看入口。如官网提供同一集的公开预览，可单独点开。预览不会写入观看进度或触发连播和预缓存。官网登录状态与应用内播放状态相互独立。

## 验证记录（2026-11-28）

MuMu / Android / Expo Go SDK 58，《婚后娇养，偏执大佬的掌心宠》：

- 详情返回 97 集实际分集目录。
- 第 1 集显示 2:36，实际播放超过 10 秒。
- 第 2 集显示 2:30，画面正常；拖到尾部后实际自动进入第 3 集。
- 第 3 集显示 2:03，实际播放超过 20 秒。
- 同一真实第二集媒体经独立 FFmpeg 解码校验通过。

入口与模块加载回归：从“我的 → 打开短剧 → 剧集详情 → 开始观看”复测。
短剧首页使用 `/drama`，`index` 仅是文件名；播放服务使用静态导入，
避免 Metro 延迟模块在开发热更新后返回缺失的 `preparePlayback` 导出。
《咱家剑宗团宠小师妹第六季》首集（2:15）已从该入口实际播放。

这些是抽样验证，不代表所有剧集均可用。iOS 已复用相同的 Expo API，尚未实机测试。
首次进入剧集需等待分段下载和媒体准备，速度受片源网络影响。源码不含固定视频 URL。

```powershell
npm run start
npx expo lint
npx tsc --noEmit
npm run test:dramas
```

本机 MuMu 可通过 ADB reverse 连接 Metro；此连接仅用于 Expo Go 加载开发代码。
正式本地构建会内置代码和 WASM，播放本身直接访问片源，不经过 Metro。

## 参考录屏的界面优化（2026-11-28）

- 统一深色背景、暖橙强调色与紧凑导航；发现页提供海报网格、搜索、继续观看和“我的追剧”。
- 详情页整合封面、简介、分集与底部观看按钮；分集按 30 集分组，支持正序、倒序。
- 播放页保留视频原始比例，提供精简信息、收藏、进度条、倍速与底部选集；上下滑动切换上一集、下一集。
- 选集/简介和倍速面板打开时暂停，关闭后恢复原来的播放状态；收藏、观看进度和倍速保存在本机。
- 普通播放页自动下一集；最后一集结束后可重播。Android 原生全屏期间 Expo 暂停 JavaScript，播完需退出全屏才能接下一集；不支持全屏内无缝连播。

本轮在 MuMu 的 Expo Go 中验证了发现与详情、分组切换并播放第 31 集、上下滑动切集、自动连播到后续集数、1.5 倍速、进度定位、收藏后在“我的追剧”显示、历史续播，以及进入/退出全屏。iOS 尚未实机验证。
`npx expo lint`、`npx tsc --noEmit`、`npm run test:dramas` 均通过（短剧测试 10 项）。未添加依赖、自定义原生代码或生成 APK。

## 可选的本地 Android APK

当前测试不需要生成或安装新 APK。如果以后需要脱离 Expo Go，使用本地 JDK 17+、Android SDK 和 Gradle 构建，不消耗 Expo 云额度：

```powershell
# 先设置 JAVA_HOME、ANDROID_HOME；可复用本机已有工具链。
./scripts/build-android-local.ps1 -UseTencentMirror
```

脚本先用 Expo Prebuild 生成 Android 工程，再运行 `assembleRelease`。
产物：`android/app/build/outputs/apk/release/app-release.apk`。
默认包含 arm64-v8a、x86_64；可用 `-Architectures arm64-v8a` 只构建真机架构。
当前未执行 APK 打包，脚本默认使用生成工程的测试签名；对外发布前需配置自己的发布签名。

`-UseTencentMirror` 由 config plugin 改写生成的 Gradle wrapper 下载地址，
不手工维护原生工程；Gradle 9.4.1 还校验官方 SHA-256。
镜像仅加速 Gradle 分发包下载，不加速 Kotlin/C++ 编译或全部 Maven 依赖。
已有 Gradle 缓存时复用 `GRADLE_USER_HOME` 通常更有效。
iOS 本地编译仍需 macOS/Xcode；Windows 上可以继续用 Expo Go 测试通用 JS 功能。

## 更新播放运行时

详见 `src/dramas/vendor/NOTICE.md`。WASM 来源版本和修改均固定在脚本中：

```powershell
./scripts/build-hongguo-runtime.ps1 -Go '路径/go.exe'
```

使用 Go 1.27.4 构建并同步其 `wasm_exec.js`；编译产物与运行时必须成对更新。
原始源码下载和工具链放在 `.expo/`，不会进入 Git。
