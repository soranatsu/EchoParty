# 构建与分发

## 从 Release 启动

下载 Windows x64 EXE 后双击。需要 Microsoft Edge WebView2 Runtime。EXE 内含 Node.js 运行环境，启动时解压到当前 Windows 用户的数据目录。程序未做 Authenticode 签名。校验值在 Release 的 SHA-256 文件中。

桌面应用可以使用游客模式、局域网联机和本地导入。使用自己的公网中继时，参考 [中继文档](relay/README.md)。发布包不带任何站点私钥或中继密钥。网页固定入口是单独部署的服务。桌面 RVC 需要独立安装模型，可通过 ECHO_RVC 指定目录，也可在当前用户的 %LOCALAPPDATA%/EchoParty/rvc-path 文件中填入 RVC 根目录的绝对路径。对于已取得可解码音轨且时长不超过 10 分钟的 B 站歌曲，RVC 不可用时会在后台从混音估计旋律。

## Windows x64 源码构建

1. 安装 Node.js 24、Python 3 和 Pillow，运行 npm ci，再运行 npm run build 生成浏览器脚本。
2. 准备 Windows x64 Node.js 24.19.0 的 node.exe，放到 desktop/runtime。
3. 从 Microsoft.Web.WebView2 1.0.4402.50 NuGet 包取 Microsoft.Web.WebView2.Core.dll 和 Microsoft.Web.WebView2.WinForms.dll，以及 Windows x64 WebView2Loader.dll，放到 desktop/runtime。
4. 将 cloudflared Windows x64 可执行文件放为 bin/cloudflared.exe。此版本打包使用 cloudflared 2026.12.2。
5. 在 Windows PowerShell 运行下列命令。构建脚本会调用 Windows .NET Framework 64 位 C# 编译器。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File desktop/build.ps1 -Target EchoParty.exe
powershell -NoProfile -ExecutionPolicy Bypass -File desktop/check.ps1 -Target EchoParty.exe
```

编译所需的运行库文件没有提交到源码仓库。运行库随 Release EXE 打包，相关许可证文本位于 desktop/runtime。

## 网页服务

website 包含独立的 Pages、房间、账号和 B 站公开目录服务。仓库中的配置记录了 EchoParty 生产站的公开地址。独立部署时要替换站点域名、Worker 和服务绑定名，为目录连接器配置自己的凭证，并核对源码中针对正式站的域名校验。生产连接器配置和凭证保存在运营机器上。

## macOS

在相应架构的 macOS 上使用 Node 24.19.0 和 Python 3，运行 npm ci --ignore-scripts，再运行 python3 desktop/mac/build.py。脚本校验依赖、签名并启动应用自测，输出 release 下的 ZIP。手动运行 macOS 工作流可构建两种架构，附件上传要求主分支对应提交存在同版本草稿。

## 1.2.0 乐队练习室

Windows 打包前须先准备两个本地运行目录。请在干净环境中操作。模型权重和运行依赖的下载地址、校验值在 desktop/band-runtime/packages.json。

1. 将 CPython 3.12.10 Windows x64 embeddable package 解压到 desktop/band-runtime。将 python312._pth 写为三行 python312.zip、.、lib。
2. 在 Python 3.12 x64 下运行以下命令准备模型加载器。

```powershell
python -m pip install --no-deps --no-compile --target desktop/band-runtime/lib demucs==4.0.1 dora-search==0.1.13 julius==0.2.8 lameenc==1.9.0 openunmix==1.3.0 omegaconf==2.4.0 antlr4-python3-runtime==4.9.3 cloudpickle==3.1.3 retrying==1.4.2 submitit==1.5.4 treetable==0.2.6
New-Item -ItemType Directory -Force dev/bp-wasm,desktop/bp
npm pack @tensorflow/tfjs-backend-wasm@4.22.0 --pack-destination dev/bp-wasm
tar -xzf dev/bp-wasm/tensorflow-tfjs-backend-wasm-4.22.0.tgz -C dev/bp-wasm
Copy-Item dev/bp-wasm/package/dist/*.wasm desktop/bp
Copy-Item node_modules/@spotify/basic-pitch/LICENSE desktop/bp/BasicPitch-LICENSE
node dev/bundle-bp.cjs
```

3. 按上文准备 Node 和 WebView2 后用 desktop/build.ps1 构建。首次安装六轨模型由用户在练习室触发。macOS 只支持打开已有练习工程。

人工评测可用 python desktop/score_compare.py take.echoband reference.csv left。CSV 列为 time（秒）和 midi（整数），须为同声部同时间范围。角色模式 left 为主音估计、right 为节奏估计。--offset 以秒为单位加到参考起音。匹配要求音高相同、起音相差不超过 50 ms，每个事件仅用一次。结果不评估音长、品位或演奏技巧。
