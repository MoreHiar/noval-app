<p align="center">
  <img src="assets/images/icon.png" width="88" alt="Noval 阅读图标">
</p>

<h1 align="center">Noval 阅读</h1>

<p align="center">一个书架，收藏小说和漫画。自动记录阅读进度，也能提前下载，留到路上看。</p>

<p align="center">
  <a href="https://github.com/MoreHiar/noval-app/releases">下载应用</a> ·
  <a href="#开始阅读">开始阅读</a> ·
  <a href="#管理书源">管理书源</a> ·
  <a href="#本地开发">本地开发</a>
</p>

## 界面预览

| 书架 | 小说搜索 | 漫画推荐 |
| :---: | :---: | :---: |
| <img src="assets/build-img/Screenshot_1797920520.png" width="240" alt="书架可按全部、小说和漫画筛选，并切换立体或列表视图"> | <img src="assets/build-img/Screenshot_1797920522.png" width="240" alt="小说页可按书名或作者搜索，暂无推荐时仍可使用搜索"> | <img src="assets/build-img/Screenshot_1797920527.png" width="240" alt="漫画页展示当前书源推荐的作品、封面和分类"> |
| **我的阅读** | **提前缓存** | **书源管理** |
| <img src="assets/build-img/Screenshot_1797920530.png" width="240" alt="我的阅读页提供离线缓存、书源管理和外观设置"> | <img src="assets/build-img/Screenshot_1797920533.png" width="240" alt="提前缓存设置中默认选中 3 章"> | <img src="assets/build-img/Screenshot_1797920536.png" width="240" alt="书源管理页可解析网站、导入 JSON 和调整书源顺序"> |

## 开始阅读

在 [GitHub Releases](https://github.com/MoreHiar/noval-app/releases) 选择版本。Android 下载并安装 `Noval-android.apk`。iOS 提供的 `Noval-ios-unsigned.ipa` 需要重新签名才能安装，详见 [iOS 打包与安装说明](docs/ios-packaging.md)。已发布版本的界面和功能可能与当前分支略有不同。

1. **找到作品**。打开「小说」或「漫画」，输入书名或作者。可以同时搜索多个已启用的书源，也可以指定一个书源。没有推荐时仍可搜索。
2. **加入书架**。在作品详情页点「开始阅读」或直接选择章节。收藏后，可在「书架」按小说或漫画筛选，切换立体视图或列表视图，再打开作品继续阅读。
3. **调整阅读方式**。在「我的 → 外观」选择浅色、深色或跟随系统。阅读中的常用操作见下表。

| 阅读场景 | 操作 |
| --- | --- |
| 小说翻页 | 左右滑动翻页，也可以轻点屏幕左侧回到上一页，轻点右侧进入下一页。 |
| 小说排版 | 轻点屏幕中央打开菜单，调整字体、字号、行间距、段间距和翻页动画。 |
| 漫画连读 | 上下滑动浏览，接近末尾时自动加载下一话。轻点画面显示或收起上下栏，继续滚动时自动隐藏。 |

### 提前缓存与离线下载

- **想让翻章更顺畅**，在「我的 → 提前缓存」设置章数。小说和漫画共用这项设置，默认提前加载 **3 章**，最多 20 章，设为 0 即可关闭。应用切到后台时会清理临时缓存。
- **准备在无网络时阅读**，在作品详情页点「离线下载」。进入「我的 → 离线缓存」查看进度、暂停或继续下载、检查更新，也能直接打开已下载的章节。主动下载的内容会保留在本机。

## 管理书源

应用内置了小说和漫画书源。打开「我的 → 书源管理」可以搜索、排序、启停、编辑、导出或删除书源，也可以按手头的资料添加书源。

| 已有资料 | 添加方式 |
| --- | --- |
| 网站首页地址 | 选择「解析书源」，输入首页地址，自动识别或指定小说、漫画类型。通过搜索、详情、目录和试读等检查后确认导入。 |
| 书源 JSON | 选择「导入 JSON」，填写直接返回 JSON 的网址、选择本地文件或粘贴内容。预览后确认导入，重复地址默认跳过。 |

支持「阅读 / Legado」格式的单个书源对象或数组。部分脚本和自定义规则可能无法运行。若某个书源搜不到作品，可在搜索页查看各书源的结果和错误，再切换书源重试。

- [书源格式、导入示例与兼容范围](docs/book-sources.md)
- [网站解析流程与测试条件](docs/source-analysis.md)

书源规则决定应用如何访问第三方网站。请只导入可信规则，阅读和下载你有权使用的内容。网站改版、网络状况和访问权限都可能影响可用性。

## 本地开发

项目使用 Expo SDK 58、React Native 0.88、TypeScript 和 Expo Router。建议使用 Node.js 22.13 或更高的 22.x 版本，以及 npm。

```bash
git clone https://github.com/MoreHiar/noval-app.git
cd noval-app
npm ci
npm start
```

在开发服务器终端按 `a` 打开 Android，按 `i` 打开 iOS 模拟器（需要 macOS），按 `w` 打开 Web。也可分别运行 `npm run android`、`npm run ios` 或 `npm run web`。

### 数据存储与 Web 部署

移动端使用 SQLite 保存书架、书源和阅读进度，Web 端使用 IndexedDB。这些数据保存在当前设备或浏览器中。导出的书源 JSON 只包含规则，不包含书架和阅读进度。

Web 采用 `server` 输出，部署时需同时提供页面和 [API 路由](src/app/api)。部分书源依赖服务端浏览器，可使用已安装的 Chrome，或运行 `npx playwright install chromium`。如需扩展 `/api/source-fetch` 的域名白名单，在服务端环境变量 `NOVAL_SOURCE_HOSTS` 中填写准确域名，多个域名用英文逗号分隔，修改后重启服务。

### 检查与测试

```bash
npx expo lint
npx tsc --noEmit
npm run test:search
npm run test:sources
npm run test:shelf
npm run test:reading
npm run test:media
npm run test:offline
```

### 构建与发布

登录 EAS 并配置项目后，可按 [eas.json](eas.json) 中的构建配置生成安装包。

```bash
npx eas-cli@latest build --platform android --profile preview
npx eas-cli@latest build --platform ios --profile unsigned-ios
```

[GitHub Actions 发布流程](.github/workflows/eas-build-and-tag.yml) 在推送以 `v` 开头的标签时触发。仓库需配置 `EXPO_TOKEN` Secret。两个平台构建成功后，工作流会将 APK 和未签名 IPA 附加到对应的 GitHub Release。

## 许可证

项目采用 [MIT 许可证](LICENSE)。
