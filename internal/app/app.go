// Package app 是应用生命周期与装配根（composition root）：
// 从 config/logging/storage/api 等低层包构造服务并驱动其生命周期。
package app

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"time"

	"tinysync/internal/api"
	"tinysync/internal/auth"
	authsqlite "tinysync/internal/auth/sqlite"
	"tinysync/internal/browser"
	"tinysync/internal/config"
	"tinysync/internal/credential"
	credentialsqlite "tinysync/internal/credential/sqlite"
	"tinysync/internal/instance"
	"tinysync/internal/job"
	jobsqlite "tinysync/internal/job/sqlite"
	"tinysync/internal/logging"
	"tinysync/internal/mcp"
	"tinysync/internal/notification"
	notificationsqlite "tinysync/internal/notification/sqlite"
	"tinysync/internal/oci"
	ocisqlite "tinysync/internal/oci/sqlite"
	"tinysync/internal/serversettings"
	"tinysync/internal/share"
	sharesqlite "tinysync/internal/share/sqlite"
	"tinysync/internal/source"
	githubrelease "tinysync/internal/source/githubrelease"
	httpadapter "tinysync/internal/source/http"
	localadapter "tinysync/internal/source/local"
	s3adapter "tinysync/internal/source/s3"
	sftpadapter "tinysync/internal/source/sftp"
	smbadapter "tinysync/internal/source/smb"
	"tinysync/internal/source/sqlite"
	"tinysync/internal/source/webdav"
	"tinysync/internal/storage"
	"tinysync/internal/syncjob"
	managedsqlite "tinysync/internal/syncjob/sqlite"
)

// Run 建立持久化并启动 HTTP 服务，阻塞直至 ctx 取消（SIGINT/SIGTERM）。
// webFS 为嵌入的前端静态资源。数据库不可用时不启动 HTTP 服务；
// ctx 取消后执行优雅关闭：停止接收新请求，等待存量请求完成，最后关闭 DB。
// 返回 nil 表示正常退出（含优雅关闭），非 nil 表示启动或运行失败。
//
// datadir 单实例约束：整个进程生命周期持有 <datadir>/tinysync.lock
// 独占锁（one datadir = one process），第二个实例启动即失败；锁在
// DB 关闭后释放。
func Run(ctx context.Context, cfg *config.Config, webFS fs.FS) error {
	lock, err := instance.Acquire(cfg.DataDir)
	if err != nil {
		return err
	}
	defer func() {
		if lerr := lock.Release(); lerr != nil {
			logging.Errorf("release datadir lock: %v", lerr)
		}
	}()

	db, err := storage.Open(cfg.DataDir)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer func() {
		if cerr := db.Close(); cerr != nil {
			logging.Errorf("close database: %v", cerr)
		}
	}()
	// schema 初始化是启动关键路径：使用独立 context，不因启动即收到的
	// 取消信号中断，保证退出行为与数据库状态确定。
	if err := storage.Ensure(context.Background(), db); err != nil {
		return fmt.Errorf("initialize database: %w", err)
	}

	// 首次启动自动 bootstrap：仅在本机当前终端打印一次高熵初始密码，
	// 随后与既有管理员完全一致地经 HttpOnly Web Session 登录。
	authService := auth.NewService(authsqlite.NewRepository(db))
	configured, err := authService.AdminConfigured(context.Background())
	if err != nil {
		return fmt.Errorf("check admin credential: %w", err)
	}
	if !configured {
		password, err := auth.GenerateInitialPassword()
		if err != nil {
			return fmt.Errorf("generate initial admin password: %w", err)
		}
		if err := authService.SetAdminPassword(context.Background(), password); err != nil {
			return fmt.Errorf("initialize admin password: %w", err)
		}
		// 初始密码是唯一敏感明文：仅输出当前进程的 stderr，不写入可轮转、
		// 可备份的应用日志文件，也不在后续启动重复打印。
		fmt.Fprintf(os.Stderr, "TinySync 初始管理员密码：%s（请立即保存并在首次登录后修改）\n", password)
	}

	// 启动恢复：进程异常退出遗留的 running 记录收敛为 failed，
	// 保证持久化历史与「没有进程在运行」的现实一致。
	runs := jobsqlite.NewRunRepository(db)
	recovered, err := runs.FailStaleRunning(context.Background(), time.Now().UTC(), "previous process interrupted")
	if err != nil {
		return fmt.Errorf("recover stale sync runs: %w", err)
	}
	if recovered > 0 {
		logging.Infof("recovered %d stale running sync run(s) as failed", recovered)
	}

	// 装配 Source 领域：SQLite 仓库 + 协议注册表 + 应用服务。协议
	// dispatch 只发生在 registry 一处，业务层不出现协议分支；
	// REST / Web UI 共用该服务层。
	remotes, err := source.NewRemoteRegistry(webdav.NewFactory(), s3adapter.NewFactory(), sftpadapter.NewFactory(), smbadapter.NewFactory(), githubrelease.NewFactory(), localadapter.NewFactory(), httpadapter.NewFactory())
	if err != nil {
		return fmt.Errorf("assemble remote registry: %w", err)
	}
	sourceRepo := sqlite.New(db)
	sources := source.NewService(sourceRepo, remotes)

	// 装配凭据域：SQLite 仓库 + 应用服务。引用回显复用 Source 仓库
	// （引用关系存放在 source config 的 credential_id 字段）；
	// 删除守卫由凭据仓储在同一事务内判定。Source 服务经 resolver
	// 校验引用存在性并在构造远端客户端时解析引用 secret。
	credentials := credential.NewService(credentialsqlite.New(db))
	sources.Credentials = credentials

	// 装配统一任务领域：仓库共享同一 DB（FK CASCADE 生效），应用服务
	// 与 Runner 共用同一执行器注册表（按 kind 静态分发）；File 执行器
	// 承载 LocalRoot 归属保护、变更善后与一轮同步；Runner 只做启用 /
	// 冲突 / 并发协调与终态落库，以持久化历史为运行状态事实来源，
	// 并发上限来自运行配置。
	jobRepo := jobsqlite.NewRepository(db)
	managedRepo := managedsqlite.NewManagedRepository(db)
	fileExec := syncjob.NewFileExecutor(sources, jobRepo, managedRepo, cfg.DataDir)

	// 装配 OCI 领域：registries 表（primary 目标仓库 + mirror 加速器）+
	// 镜像管理查询服务 + kind=oci 执行器（引擎日志接入统一 logging）。
	// JobLister 在 job.Service 构造后回填（Registry 删除守卫与镜像列表）。
	ociService := oci.NewService(ocisqlite.New(db), ociLogger{})
	ociExec := oci.NewOCIExecutor(ociService, ociLogger{})
	executors := map[job.JobKind]job.Executor{
		job.KindFile: fileExec,
		job.KindOCI:  ociExec,
	}
	jobs := job.NewService(jobRepo, executors)
	ociService.Jobs = jobs
	runner := job.NewRunner(jobRepo, runs, executors)
	runner.MaxConcurrentJobs = cfg.MaxConcurrentJobs
	runner.MaxConcurrentTransfers = cfg.MaxConcurrentTransfers
	runner.TransferTimeout = cfg.TransferTimeout
	scheduler := job.NewScheduler(jobRepo, runner, runs)

	// crash 遗留的传输中间文件清理：此刻 Runner / Scheduler 尚未
	// 启动、没有任何 active transfer，清理是安全的。legacy 随机
	// 临时文件立即删除；v1 断点文件保留供断点续传，仅回收超过
	// retention 的孤儿。清理是尽力而为：枚举或删除失败
	// 只记录告警，不阻断启动（失败的传输本身由 pending metadata
	// 机制在下一轮继续收敛）。
	if roots, lerr := fileExec.LocalRoots(context.Background()); lerr != nil {
		logging.Warnf("enumerate jobs for transfer temp cleanup: %v", lerr)
	} else if removed, cerr := syncjob.CleanupTransferTemps(context.Background(), roots); cerr != nil {
		logging.Warnf("cleanup transfer temp files: %v", cerr)
	} else if removed > 0 {
		logging.Infof("transfer_temp_files_removed=%d", removed)
	}

	// 装配通知域：配置每次通知时从 SQLite 热读取（WebUI
	// 保存即生效）；Runner 终态落库后经 CompletionHook 把完成事件投递
	// 到内存队列，单 worker 异步经 Pushover / SMTP 发送——通知是旁路
	// 副作用，任何失败只记日志，不改变 run 结果。
	notifications := notification.NewService(notificationsqlite.New(db))
	notificationDispatch := notification.NewDispatcher(notifications)
	runner.CompletionHook = notificationDispatch
	notificationDispatch.Start()

	// 装配文件浏览：Remote 浏览复用 Source 服务的统一远端入口，
	// 本地浏览以 file 任务的 LocalRoot 为唯一 namespace，managed 标记
	// 来自 managed_files 记录。
	files := browser.NewRemoteService(sources)
	localFiles := browser.NewLocalService(fileExec, managedRepo)

	// 装配共享策略：canonical local path 校验依赖 file 任务的本地根
	//（目标可为文件/目录/本地根，不做 managed 过滤），
	// 公开 serving 与 CRUD 共用同一服务层。
	shares := share.NewService(sharesqlite.NewRepository(db), fileExec)

	server := api.NewServer(cfg, webFS, api.Dependencies{
		MCP: mcp.New(mcp.Services{
			Auth: authService, Sources: sources, Jobs: jobs, Runner: runner,
			OCI: ociService, Local: localFiles, Remote: files, Shares: shares,
		}),
		Auth:                 authService,
		ServerSettings:       serversettings.New(db),
		Sources:              sources,
		Credentials:          credentials,
		CredentialRefs:       sourceRepo,
		Jobs:                 jobs,
		Runner:               runner,
		OCI:                  ociService,
		Notifications:        notifications,
		NotificationDispatch: notificationDispatch,
		Browser:              files,
		LocalFiles:           localFiles,
		Share:                shares,
	})

	serveErr := make(chan error, 1)
	go func() {
		if err := server.Start(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			serveErr <- err
		}
	}()
	logging.Infof("tinysync ready, listening on %s", cfg.ListenAddr())
	// 调度器在 HTTP 服务就绪后启动：生产触发，Runner 执行，历史持久化。
	scheduler.Start(ctx)

	select {
	case <-ctx.Done():
	case err := <-serveErr:
		return err
	}

	logging.Infof("shutting down")
	// 优雅关闭顺序（v0.9 冻结契约 + v0.13 通知排空）：停触发来源 →
	// 取消在途运行并等待终态落库（最后一批完成事件随之入队）→ 排空
	// 通知队列（worker 持独立生命周期，不随主 ctx 取消提前退出）→
	// 排空存量 HTTP 请求 → WAL checkpoint 收口 → 关闭 DB → 释放
	// datadir lock（后两步由 defer 完成）。异常退出不依赖 checkpoint
	// 保正确性，仍由 SQLite WAL recovery 保证。
	scheduler.Stop()
	if err := runner.Shutdown(context.Background()); err != nil {
		return fmt.Errorf("shutdown sync runner: %w", err)
	}
	// 通知 drain 上限：队列有限（容量 64）且每个发送器自带 10s 超时，
	// 正常情形秒级完成；超时只是放弃尚未发出的提醒，不影响退出正确性。
	drainCtx, drainCancel := context.WithTimeout(context.Background(), 30*time.Second)
	if err := notificationDispatch.Shutdown(drainCtx); err != nil {
		logging.Errorf("drain notifications: %v", err)
	}
	drainCancel()
	if err := server.Shutdown(context.Background()); err != nil {
		return err
	}
	// 运行终态已全部落库后截断 WAL：干净退出不留膨胀的 WAL 文件。
	// 失败记录并使关闭以非零结果结束，但不尝试删除 WAL 文件。
	if err := storage.CheckpointWal(context.Background(), db); err != nil {
		logging.Errorf("wal checkpoint on shutdown: %v", err)
		return fmt.Errorf("wal checkpoint: %w", err)
	}
	logging.Infof("bye")
	return nil
}

// ociLogger 把 OCI 引擎的最小日志接口适配到统一 logging 包
// （zap 结构化字段在引擎侧已改为 format 参数）。
type ociLogger struct{}

func (ociLogger) Debugf(format string, args ...any) { logging.Debugf(format, args...) }

func (ociLogger) Infof(format string, args ...any) { logging.Infof(format, args...) }

func (ociLogger) Warnf(format string, args ...any) { logging.Warnf(format, args...) }

func (ociLogger) Errorf(format string, args ...any) { logging.Errorf(format, args...) }
