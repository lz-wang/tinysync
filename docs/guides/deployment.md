# 部署与维护

## Linux 常驻服务

从 [Releases](https://github.com/lz-wang/tinysync/releases) 下载对应架构的发行包和同名 `.sha256` 文件。在空目录中校验并解压。以下命令适用于首次安装，校验失败时停止。

```sh
sha256sum -c tinysync_*_linux_*.tar.gz.sha256 && tar -xzf tinysync_*_linux_*.tar.gz
```

创建服务用户、数据目录和同步目标。启动前设置管理员密码，避免初始密码写入系统日志。

```sh
sudo install -m 0755 tinysync /usr/local/bin/tinysync
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin tinysync
sudo install -d -o tinysync -g tinysync -m 0750 /var/lib/tinysync /srv/tinysync
sudo -u tinysync /usr/local/bin/tinysync auth set-password --datadir /var/lib/tinysync
```

将以下内容保存到 `/etc/systemd/system/tinysync.service`。用 `Environment=` 设置其他[启动参数](configuration.md)。

```ini
[Unit]
Description=TinySync
Documentation=https://github.com/lz-wang/tinysync
After=network-online.target
Wants=network-online.target
StartLimitBurst=5
StartLimitIntervalSec=60s

[Service]
Type=simple
User=tinysync
Group=tinysync
Environment=TINYSYNC_DATADIR=/var/lib/tinysync
ExecStart=/usr/local/bin/tinysync serve
Restart=on-failure
RestartSec=5s
TimeoutStopSec=300s
UMask=0027
StateDirectory=tinysync
StateDirectoryMode=0750
ReadWritePaths=/srv/tinysync
NoNewPrivileges=yes
CapabilityBoundingSet=
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
LockPersonality=yes
RemoveIPC=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX

[Install]
WantedBy=multi-user.target
```

目标目录须同时允许服务用户写入并列入 `ReadWritePaths`。Mirror 还需要删除权限。`ProtectHome=yes` 会隐藏用户主目录。

## 启动与访问

服务监听所有网卡。启动前用防火墙限制 9466 端口。对外访问请使用 HTTPS 反向代理，转发 `X-Forwarded-Proto: https`。同机 Caddy 配置示例如下。

```caddyfile
tinysync.example.com {
    reverse_proxy 127.0.0.1:9466
}
```

```sh
sudo systemd-analyze verify /etc/systemd/system/tinysync.service
sudo systemctl daemon-reload
sudo systemctl enable --now tinysync
curl -fsS http://127.0.0.1:9466/api/v1/health
curl -fsS http://127.0.0.1:9466/api/v1/version
```

健康检查应返回 `{"status":"ok"}`。启动失败时查 `journalctl -u tinysync -n 50` 或数据目录下的 `logs/tinysync.log`。检查端口占用、目录权限和其他实例。

## 离线维护

每个数据目录只能运行一个实例。先停服，再用服务账号执行所需操作。直接运行二进制时，省略 systemd 和 sudo 命令，改用实际程序路径和数据目录（默认 `./data`）。

```sh
sudo systemctl stop tinysync
sudo -u tinysync /usr/local/bin/tinysync db check --datadir /var/lib/tinysync
sudo -u tinysync /usr/local/bin/tinysync db backup --datadir /var/lib/tinysync
```

备份在数据目录的 `backups/` 下。数据库和备份含认证数据、同步源凭据和明文 Registry 密码。限制访问，异地保存前加密。同步文件需单独备份。

**仅在需要恢复时执行。** 将路径替换为实际备份。恢复会先备份当前库，再覆盖它。

```sh
sudo -u tinysync /usr/local/bin/tinysync db restore --datadir /var/lib/tinysync \
  --from "/var/lib/tinysync/backups/<备份文件>.db" --force
```

忘记密码时，停服后重新执行安装步骤中的 `auth set-password`。重置会使已有登录会话失效。

维护完成后执行 `sudo systemctl start tinysync`，再检查健康状态。

## 升级与回滚

1. 阅读[更新日志](../../CHANGELOG.md)。校验并解压新版本。
2. 停服，保留旧二进制并归档整个数据目录。
3. 用安装步骤中的 `install -m 0755` 命令替换程序。启动服务并核对版本和健康状态。
4. 若提示 `database schema incompatible`，停服并保留旧目录。使用全新数据目录，重新设置密码并重建配置。程序不自动迁移旧库。
5. 如需回滚，停服后同时换回旧二进制和对应的数据目录，再启动服务。
