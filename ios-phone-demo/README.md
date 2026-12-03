# DOOGY / Pawch iPhone 离线演示

这份源码用于从 Windows 或 macOS 启动 Expo Go 的 iPhone 预览。准备 Node.js 24 LTS 和支持 Expo SDK 58 的 Expo Go。安装依赖时需要能访问 npm 软件包源。

## 启动

在此目录运行以下命令，保持终端窗口开启。

```sh
npm ci
npm run demo:ios
```

默认端口为 `43874`。电脑和 iPhone 连入同一个可互访的局域网，使用手机相机扫描该窗口显示的二维码。如果选错网卡或端口冲突，可按实际地址重新启动。

```sh
npm run demo:ios -- --port 43875 --lan-ip 192.168.1.50
```

允许 Expo Go 访问本地网络。首次进入时选择 **I already have an account → Pawch demo account**。如果手机端 Expo Go 要求登录或更新，先按手机提示完成，再在同一局域网重新扫码。演示账号使用本地缓存，无需业务后端。

## 离线演示

等 **Today** 和底部导航加载后，在 iPhone 上开启飞行模式并确认 Wi‑Fi 已关闭。点 Today 右上角圆形头像，用 **Add a pet** 建宠，或切回预置样例宠物 Baku。沿 **Today → Record care → Log a care note** 保存笔记，在 **All care records and revisions** 读回。用 **Today → Today’s inputs → Weight** 录入体重并查看趋势。

同一份检出的源码会在 `.expo/` 生成本机 Expo 身份与缓存。首次从其他预览切换到这份源码时，Expo Go 可能使用不同的存储命名空间。换手机时即会重新初始化 Baku，原设备的建宠、照护和体重记录不会自动迁移。演示期间保持 Expo Go 运行。若强退后断网重开受阻，恢复局域网、重扫当前二维码，再核对历史数据。

应用资产、SQLite 初始化和示例数据都在源码中。正式发布包的独立安装、断网冷启动和真实设备联调需分别验收。

## 自动检查

`npm run check` 检查 TypeScript。 `npm test` 运行独立的 SQLite、导航和 iOS 界面测试。

| 路径 | 作用 |
| --- | --- |
| `src/local/` | 演示账号、SQLite 迁移、预置样例和本地业务接口 |
| `src/pawch/` | 展示用的 Pawch 页面、路由和界面组件 |
| `plugins/english/` | iOS 界面英文词表 |
| `scripts/start-ios-demo.cjs` | Expo Go 局域网启动入口 |
