# EchoParty 自建同步服务 1.2.10

适用于 Windows 和 Apple Silicon 桌面端。每房最多 8 人，服务端仅交换控制和匹配信息，包括进度、播放状态、公开媒体编号及标题或本地文件指纹。媒体由各端自行获取，本地文件需两端分别选择同一份。语音请另开通话。

## 本机验证

使用 Node.js 24。正式发布的服务端 ZIP 包内已有 ws 依赖，解压后在此目录执行以下命令。源码开发者可在项目根目录先运行 npm ci，再进入 private-server 目录。

```sh
node check.cjs
node server.cjs issue host
node server.cjs issue member
node server.cjs start
```

自检成功会输出 PASS。每次签发只显示一次 Key，另有 ID 用于撤销。房主用 host，朋友每人单独签发 member，私下发送对应的 Key 和服务地址。不要分享房主 Key、上传 keys 目录或记录 Authorization 请求头。默认在当前工作目录的 keys 中保存凭据摘要与角色，也可通过 ECHO_KEYS 指向受保护的持久目录。启动、签发和撤销请使用同一个目录。

在桌面端登录账号，暂停并留在单人房间，点右上角账号里的「配置私服」，本机测试填入 `ws://127.0.0.1:3789/party` 和本人的 Key。验证保存后，房主开房，成员在同一服务器输入六位号加入。房号只在本服务器有效。房主退出或服务重启后需重新开房。

## 异地连接

服务默认仅监听 127.0.0.1，可用 PORT 修改内部端口。跨设备使用自己的域名和受信任的 TLS 反向代理，仅转发 /party。例如在 Caddy 配置中使用以下站点块，将域名换为自己的域名。

```
party.example.com {
    reverse_proxy /party 127.0.0.1:3789
}
```

客户端填写 `wss://party.example.com/party`。不要把客户端地址填成本机回环地址，也不要对外开放内部端口或文件目录。自建服务的准入由自己的 Key 管理，与托管线路的账号授权各自独立。

在服务目录运行 `node server.cjs revoke ID` 时将 ID 替换为签发时记录的 64 位标识。撤销立即阻止新连接，已有连接会在下一次发指令或心跳检查时断开。更换服务器或密钥后重新配置。
