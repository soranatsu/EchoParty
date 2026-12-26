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

在 Apple 芯片的 Mac 上使用 Node 24.19.0 和 Python 3，运行 `npm ci --ignore-scripts`，再运行 `python3 desktop/mac/build.py --arm64`。脚本校验依赖、在本地签名并启动自测，输出 release 下的 ZIP。macOS 工作流仅发布 arm64 包。Intel 构建机交叉打包时只核验架构和签名。

## 乐队练习室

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

## 1.2.6 练习室和联机

- 在「乐队练习室」搜索歌曲或视频，点「获取并分析」。可以先连接自己的音频或 MP4 文件夹。程序优先复用同一版本的完整音轨，在同步盘中只读取匹配项。目录包含不同版本时可手动指定，选择在本次运行中有效。在线播放地址无法代替完整文件。
- Windows 上的音符识别按可用内存和处理器数分配至多四个工作线程。设置环境变量 `ECHO_PITCH_WORKERS=1` 可以强制串行识别。并行任务中断时，程序只重试尚未返回结果的声部。
- 按 F 进入全窗读谱，点小节号循环，按住 Shift 点另一小节号连练整段。L 切换当前小节循环，左右键换小节。短循环在一个音频时钟下播放，超过 20 秒则使用流式播放器。节拍器和变速只作用于本机练习。
- 在联机自检中查看房间往返和语音接收估计值。断续时听众可增加缓冲。开麦或轮到自己主唱时，额外缓冲自动停用。

## 1.2.6 回归测试

在源码根目录运行。需要 Node.js 24、Chrome 和带 libx264 的 FFmpeg。测试使用合成信号、测试图和内置练习曲，无需真实麦克风。网页离线测试通过 Miniflare 模拟 Cloudflare 的房间服务。

```powershell
npm ci
npm test
node check-jitter.cjs
node check-clock.cjs
node check-relay-flow.cjs
node check-voice-transport.cjs
node check-voice-start.cjs
node check-catalog-agent.cjs
node check-personal.js
node check-seek-preview.cjs
node check-relay-voice.js
node check-audience.js
node check-rejoin-desktop.cjs
node check-practice-source.cjs
node check-pick-library.cjs
node check-loop.cjs
node check-notation.cjs
node check-lyric-choice.cjs
node check-auto-words.js
node check-narrow.cjs
node check-release.cjs
node check-update-public.cjs
node website/build.cjs
node website/web-build.cjs
node check-guest-view.cjs
npm install --no-save --package-lock=false miniflare@5
node check-entry-flow.cjs
node check-edge-runtime.cjs
node check-bridge-resume.cjs
node check-rejoin-web.cjs --silent
node check-rejoin-web.cjs --direct
```

在含 NumPy、SciPy 和 SoundFile 的 Python 环境下运行 `python check-transcription.py` 和 `python check-stem-device.py`。后者用模拟设备故障验证中途改用 CPU 后的重试和时间连续性。已在本机安装六轨模型并准备好 Windows 运行时的开发者，还可以运行 `node check-practice-source.cjs --full` 验证从音轨复用到分轨、导出和工程重开的流程。合成测试只验证给定输入。

Windows 默认发布流程要求受信任的代码签名证书。为生成明确标注的未签名版本，可以指定 `-UnsignedRelease` 和空目录中的完整版本文件名。该选项不关闭 Windows 安全检查，未签名包的 SHA-256 仅用于校验文件内容。

## 1.2.7 复核

以下用例都可以在本机运行。浏览器测试使用 Chrome 的独立临时配置和生成的测试音。先完成上述依赖安装和两次网站构建，网页联机用例还需要 Miniflare。

```sh
node check-voice-transport.cjs
node check-voice-route.cjs
node check-voice-route.cjs --web
node check-rejoin-web.cjs --silent
node check-personal.js
node check-update-recovery.cjs
node check-band-midi.cjs
node check-practice-source.cjs
python check-harmonics.py
```

- 语音测试保持 WebRTC 连接正常，单独截断一个听众收到的语音，检查中继接管和直连恢复。另一名听众持续使用直连。上行中断测试会让下行聊天继续到达。这里测的是软件调度和恢复过程，耳机和声卡的实际延迟需另测。
- 更新测试使用临时文件，模拟下载地址过期、失败重试、取消、限流和校验失败。不会替换或重启客户端。
- 读谱测试下载并解析单轨和多轨 MIDI，核对速度变化、拍号、跨拍时长、鼓通道、双吉他合并与重叠音符的结束位置，并比对 MusicXML 的声部数。单轨使用 SMF 0，总谱使用 SMF 1，时间基准为每四分音符 960 tick。分组另存为 MIDI 标记，导入软件对标记的显示方式可能不同。
- 吉他测试在独立合成的单音、五度、八度和十二度事件上比较音高集合。每个事件取中间 15 帧，出现至少 6 帧的音高计入预测。可用 `python check-harmonics.py . 381552 50` 输出指定目录和种子下的结果。它不衡量真实歌曲分离质量。
