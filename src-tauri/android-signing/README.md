# Android 固定签名证书

`junlive.p12` 是 JunLive 安卓包的**专用签名证书**（PKCS#12，自签，RSA 2048，有效期 30 年，
subject `CN=JunLive, O=JunLive, C=CN`）。所有 CI 构建都用它签名，所以新 APK 能直接覆盖安装旧 APK。

这是**公开的免费开源应用签名**——密码写在 `.github/workflows/mobile.yml` 里就是为了公开透明，
任何人可以复现/自行签名，它不保护任何商业机密。请不要用它签别的应用。

| 项 | 值 |
|---|---|
| 文件 | `src-tauri/android-signing/junlive.p12` |
| storeType | PKCS12 |
| storePassword | `junlive2026` |
| keyAlias | `junlive` |
| keyPassword | `junlive2026` |

## 注意

- **证书丢了就没法再发可覆盖升级的更新版** —— 别删这个文件，也别重新生成替换它。
- 以前发过的包用的是 CI 每次随机生成的 debug 签名，没法用新证书覆盖。
  从第一个固定签名的版本开始，老用户需要**卸载一次旧版**再装新版，之后就能正常覆盖升级了。
- 想换证书只能换 applicationId（新包）或者让所有用户卸载重装。
