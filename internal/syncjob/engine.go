package syncjob

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"sync"
	"time"

	"tinysync/internal/job"
	"tinysync/internal/logging"
	"tinysync/internal/source"
)

// RunOptions 是一轮同步的输入。
type RunOptions struct {
	// Remote 是本轮使用的远端客户端（由 Source 配置构造）。
	Remote source.Remote
	// Job 是目标 Sync Job（LocalRoot / RemoteRoot / Mode / patterns）。
	Job Job
	// Managed 是 managed_files 持久化。
	Managed ManagedRepository
	// Items 接收文件级变更明细；nil 表示不记录（只累计 summary）。
	Items ItemRecorder
	// RunID 是本轮运行的持久化 ID，写入每条明细。
	RunID string
	// Transfers 是本轮下载前必须 Acquire 的并发上限。生产路径由 Runner
	// 注入全进程共享的 limiter，使上限约束所有 Job 的下载总和；nil
	//（独立调用）退化为本地单传输串行。远端下载 I/O 并行，SQLite
	// 状态推进始终串行。
	Transfers *TransferLimiter
	// TransferTimeout 是单文件单次 attempt 的传输超时；0 表示不启用
	//（由运行配置注入，默认保持既有行为）。
	TransferTimeout time.Duration
	// Progress 接收运行期进度事件（阶段边界、工作量收敛、在途文件）。
	// Runner 注入 activeRun 的内存进度；nil（独立调用）为 no-op，不
	// 影响引擎行为。进度是 transient 状态，与 RunStats 历史审计无关。
	Progress ProgressReporter
}

// ItemRecorder 接收文件级变更明细。返回错误视为本轮失败：历史明细缺失
// 与 metadata 缺失同等对待，不做静默降级。
type ItemRecorder = job.ItemRecorder

// RunStats 是一轮同步的统计摘要。
type RunStats struct {
	FilesTotal       int   `json:"files_total"`
	FilesCreated     int   `json:"files_created"`
	FilesUpdated     int   `json:"files_updated"`
	FilesDeleted     int   `json:"files_deleted"`
	FilesSkipped     int   `json:"files_skipped"`
	BytesTransferred int64 `json:"bytes_transferred"`
}

// transferJob 是待传输的单文件任务。
type transferJob struct {
	entry  planEntry
	action RunItemAction // ItemCreate | ItemUpdate
}

// transferOutcome 是一次并发下载的结果。
type transferOutcome struct {
	job transferJob
	err error
}

// Run 按契约顺序执行一轮同步：完整扫描 → Selector → 读取 managed →
// 计划 → 本地 preflight → create/update → relinquish → Copy/Mirror
// remote-delete。传输阶段为「有界并发下载 + 单协调者串行推进」：
// pending 登记与 synced 推进全部由协调者串行写（SQLite 单连接），
// 仅远端下载 I/O 并行。强制安全规则：
//
//   - 远端扫描未完整成功：整体失败，零本地变更（含删除）；
//   - 任一传输失败：取消剩余工作并等待在途 worker 收敛，整体失败，
//     跳过后续 relinquish 与删除；失败前已完成传输的文件保持 synced，
//     已派发未完成的文件保持 pending（下一轮强制重传）继续收敛。
func Run(ctx context.Context, opts RunOptions) (RunStats, error) {
	var stats RunStats
	job := opts.Job
	progress := engineProgress(opts.Progress)

	// 1. 完整远端扫描：失败即中止，不做任何本地变更。
	progress.SetPhase(RunPhaseScanning)
	remoteFiles, err := ScanRemote(ctx, opts.Remote, job.RemoteRoot)
	if err != nil {
		return stats, fmt.Errorf("remote scan failed; no local changes were made: %w", err)
	}
	stats.FilesTotal = len(remoteFiles)

	// 2-4. Selector 与计划构造（managed 读取、BuildPlan、preflight）：
	// 阶段推进到 planning，工作量分母尚未确定。
	progress.SetPhase(RunPhasePlanning)

	// 2. Selector：产出相对路径命中集合。
	sel, err := NewSelector(job.Include, job.Exclude)
	if err != nil {
		return stats, err
	}
	selected := make(map[string]bool, len(remoteFiles))
	for _, f := range remoteFiles {
		rel, err := remoteRelPath(job.RemoteRoot, f.Path)
		if err != nil {
			continue
		}
		if sel.Match(rel) {
			selected[rel] = true
		}
	}

	// 3-4. 读取 managed 并构造完整计划。
	managed, err := opts.Managed.ListByJob(ctx, job.ID)
	if err != nil {
		return stats, err
	}
	previous := make(map[string]ManagedFile, len(managed))
	for _, m := range managed {
		previous[m.RemotePath] = m
	}
	plan := BuildPlan(job.Mode, job.RemoteRoot, remoteFiles, selected, managed)

	// 文件变为目录时，旧文件会阻挡子路径的预检和断点清理。
	stages := newDirectoryStages()
	defer stages.cleanup()
	// 5. 本地 preflight：download 目标冲突记为跳过（永不覆盖未知本地文件）。
	conflicts, err := PreflightLocal(job.LocalRoot, plan)
	if err != nil {
		return stats, err
	}

	// 5.5 filesystem compatibility preflight：跨平台本地映射校验
	//（Windows 非法文件名、case-insensitive 冲突）。位于任何本地
	// mutation 之前，不全通过则整轮失败、零本地变更。
	if err := PreflightFilesystemCompat(job.LocalRoot, plan, DefaultFilenamePolicy()); err != nil {
		return stats, fmt.Errorf("filesystem compatibility preflight failed; no local changes were made: %w", err)
	}

	if err := stages.prepare(job, plan, previous, conflicts); err != nil {
		return stats, err
	}
	downloader := NewDownloader(opts.Remote)
	downloader.timeout = opts.TransferTimeout
	// superseded partial 清理已提升为 run-level 批量操作（下方，
	// 每目录一次 ReadDir）：关闭 Downloader 的逐文件扫描，大目录
	// 不再有 O(files × entries) 的重复枚举。
	downloader.pruneSuperseded = false
	now := time.Now().UTC()

	// 5.7 run-level partial 清理：计划内各 target 的旧指纹断点文件
	// 批量回收（每目录一次 ReadDir）。任一失败整轮失败——与旧的
	// 逐文件清理失败语义一致，绝不在无法证明清理完成时静默继续。
	planEntries := make([]planEntry, 0, len(plan.Downloads)+len(plan.Updates)+len(plan.Skips))
	for _, entry := range plan.Downloads {
		if _, conflict := conflicts[entry.relPath]; !conflict && stages.children[entry.relPath] == nil {
			planEntries = append(planEntries, entry)
		}
	}
	planEntries = append(planEntries, plan.Updates...)
	planEntries = append(planEntries, plan.Skips...)
	if err := prunePartialsForRun(job.ID, job.SourceID, job.LocalRoot, planEntries); err != nil {
		return stats, err
	}

	// recordItem 记录文件级明细；记录失败使本轮失败（不静默丢历史）。
	recordItem := func(item RunItem) error {
		if opts.Items == nil {
			return nil
		}
		item.RunID = opts.RunID
		if err := opts.Items.RecordItem(ctx, item); err != nil {
			return fmt.Errorf("record run item %s: %w", item.Target, err)
		}
		return nil
	}

	// recordDetachedItem 尽力记录失败 / 取消明细：使用脱离取消链的
	// context——用户手动停止后 ctx 已取消，SQLite 写入会随之失败，
	// canceled 明细将永远无法落库；此类明细本就是尽力而为（调用方
	// 忽略错误），不因取消而静默丢失。
	recordDetachedItem := func(item RunItem) {
		if opts.Items == nil {
			return
		}
		item.RunID = opts.RunID
		_ = opts.Items.RecordItem(context.WithoutCancel(ctx), item)
	}

	// markPending 在派发前登记 pending（协调者串行写）：pending 先行
	// 仅更新已有文件时保留上次成功落地的指纹。首次下载不授予删除权限。
	markPending := func(j transferJob) error {
		var old ManagedFile
		if j.action == ItemUpdate {
			old = previous[j.entry.remote.Path]
		}
		return opts.Managed.Upsert(ctx, []ManagedFile{{
			LocalSize: old.LocalSize, LocalMtimeNs: old.LocalMtimeNs,
			JobID:        job.ID,
			RemotePath:   j.entry.remote.Path,
			LocalRelPath: j.entry.relPath,
			State:        StatePending,
			Remote:       j.entry.remote.Fingerprint,
			UpdatedAt:    now,
		}})
	}

	// applySuccess 在下载成功后以本地实际 size/mtime 推进 synced
	//（协调者串行写）并记录明细。
	applySuccess := func(j transferJob) error {
		target, err := resolveLocalTarget(job.LocalRoot, j.entry.relPath)
		if err != nil {
			return err
		}
		info, err := os.Lstat(target)
		if err != nil {
			return err
		}
		mtimeNs := info.ModTime().UnixNano()
		size := info.Size()
		if err := opts.Managed.Upsert(ctx, []ManagedFile{{
			JobID:        job.ID,
			RemotePath:   j.entry.remote.Path,
			LocalRelPath: j.entry.relPath,
			State:        StateSynced,
			Remote:       j.entry.remote.Fingerprint,
			LocalSize:    &size,
			LocalMtimeNs: &mtimeNs,
			UpdatedAt:    now,
		}}); err != nil {
			return err
		}
		if err := recordItem(RunItem{
			Target: j.entry.relPath,
			Action: j.action,
			Status: ItemSucceeded,
			Bytes:  size,
		}); err != nil {
			return err
		}
		switch j.action {
		case ItemCreate:
			stats.FilesCreated++
		case ItemUpdate:
			stats.FilesUpdated++
		}
		stats.BytesTransferred += size
		progress.AddWorkDone(1)
		return nil
	}

	// 组装传输任务（确定性顺序：修复 → 下载 → 更新）。
	var jobs []transferJob

	// skipReservedNamespace 处理落在内部断点文件命名空间的远端条目
	//（.tinysync-part-v1-<hex>-<hex>，ADR 0010 保留）：这类条目一旦
	// 同步落地，会被启动期 orphan GC 当作内部 partial 回收（超过
	// retention 后删除）。命名空间被实现保留，计划即拒绝；记 skipped
	// 明细，永不静默。
	skipReservedNamespace := func(e planEntry, action RunItemAction) (bool, error) {
		if !IsPartialName(path.Base(e.relPath)) {
			return false, nil
		}
		stats.FilesSkipped++
		progress.AddWorkDone(1)
		if err := recordItem(RunItem{
			Target: e.relPath,
			Action: action,
			Status: ItemSkipped,
			Error:  "path is reserved for internal partial files",
		}); err != nil {
			return false, err
		}
		return true, nil
	}

	// 6a. 仅跳过指纹一致的本地普通文件，缺失或损坏时修复，类型冲突时失败。
	for _, e := range plan.Skips {
		target, err := resolveLocalTarget(job.LocalRoot, e.relPath)
		if err != nil {
			return stats, err
		}
		if err := rejectSymlinkComponents(job.LocalRoot, target); err != nil {
			return stats, err
		}
		info, err := os.Lstat(target)
		missing := os.IsNotExist(err)
		if err != nil && !missing {
			return stats, err
		}
		if !missing && !info.Mode().IsRegular() {
			return stats, fmt.Errorf("expected regular file at %s", target)
		}
		if missing || !previous[e.remote.Path].matchesLocal(info) {
			action := ItemUpdate
			if missing {
				action = ItemCreate
			}
			reserved, recordErr := skipReservedNamespace(e, action)
			if recordErr != nil {
				return stats, recordErr
			}
			if !reserved {
				jobs = append(jobs, transferJob{entry: e, action: action})
			}
			continue
		}
		stats.FilesSkipped++
		progress.AddWorkDone(1)
	}

	// 6b. downloads：冲突条目记 skipped 明细（永不覆盖），其余入队。
	for _, e := range plan.Downloads {
		if reason, conflicted := conflicts[e.relPath]; conflicted {
			stats.FilesSkipped++
			progress.AddWorkDone(1)
			if err := recordItem(RunItem{
				Target: e.relPath,
				Action: ItemCreate,
				Status: ItemSkipped,
				Error:  reason,
			}); err != nil {
				return stats, err
			}
			continue
		}
		reserved, recordErr := skipReservedNamespace(e, ItemCreate)
		if recordErr != nil {
			return stats, recordErr
		}
		if reserved {
			continue
		}
		jobs = append(jobs, transferJob{entry: e, action: ItemCreate})
	}

	// 6c. updates：namespace 保留同样适用（pending 重传 / 指纹更新的
	// 条目都会写入 partial → rename，落地名命中保留形态）。
	for _, e := range plan.Updates {
		reserved, recordErr := skipReservedNamespace(e, ItemUpdate)
		if recordErr != nil {
			return stats, recordErr
		}
		if reserved {
			continue
		}
		jobs = append(jobs, transferJob{entry: e, action: ItemUpdate})
	}

	// 传输阶段：pending 登记串行、下载并发、结果单点收敛。并发名额由
	// TransferLimiter 统一控制（Runner 注入进程级共享 limiter，独立
	// 调用退化为本地串行）。首次失败后停止派发、取消在途工作并排空
	// 结果——失败后完成的下载不推进 synced（保留 pending 供下一轮
	// 重传），relinquish 与 Mirror delete 一律不执行。
	//
	// 进度分母在此确定：计划（含 preflight 冲突收敛）已完整，跳过已
	// 即时收敛，剩余工作 = 待传文件 + 释放 + 删除。0 <= work_done <=
	// work_total 且单调递增。
	progress.SetWorkTotal(int64(stats.FilesSkipped) + int64(len(jobs)) + int64(len(plan.Relinquish)) + int64(len(plan.Deletes)))
	progress.SetPhase(RunPhaseTransferring)

	limiter := opts.Transfers
	if limiter == nil {
		limiter = NewTransferLimiter(1)
	}
	// transferCtx 是传输阶段的可取消子 context：首次失败即取消在途
	// 下载（远端 reader 绑定 request context，取消立即中断读取），
	// 不让失败后的大文件继续消耗远端流量或推迟失败收敛。
	transferCtx, cancelTransfers := context.WithCancel(ctx)
	defer cancelTransfers()

	var (
		wg sync.WaitGroup
		// results 带全量缓冲：worker 发送结果后立即执行 defer 释放
		// 传输名额，不依赖协调者当时是否在收取——否则多个 Job 的协调者
		// 同时阻塞在全局 limiter 的 Acquire 上会互相等死。
		results  = make(chan transferOutcome, len(jobs))
		firstErr error
		inflight int
	)
	fail := func(err error) {
		if firstErr == nil {
			firstErr = err
			cancelTransfers()
		}
	}
	next := 0
	for next < len(jobs) || inflight > 0 {
		for next < len(jobs) && inflight < limiter.Capacity() && firstErr == nil && transferCtx.Err() == nil {
			j := jobs[next]
			// 先占全局传输名额再登记 pending：拿不到名额的文件保持
			// 计划态，不提前把 pending 写入 managed。
			if err := limiter.Acquire(transferCtx); err != nil {
				break
			}
			if err := markPending(j); err != nil {
				limiter.Release()
				fail(transferFailure(fmt.Errorf("register pending for %s: %w", j.entry.relPath, err)))
				break
			}
			next++
			inflight++
			wg.Add(1)
			go func(j transferJob) {
				defer wg.Done()
				defer limiter.Release()
				// 在途文件登记：bytes_total 取下载前快照的指纹 size，
				// 字节计数由 Downloader 拷贝路径经 listener 累加。
				fp := progress.BeginUnit(j.entry.relPath, j.action, j.entry.remote.Fingerprint.Size)
				root, rel := job.LocalRoot, j.entry.relPath
				if stage := stages.children[rel]; stage != nil {
					root, rel = stage.tree(), rel[len(stage.rel)+1:]
				}
				err := downloader.download(transferCtx, TransferSpec{
					RunID:       opts.RunID,
					JobID:       job.ID,
					SourceID:    job.SourceID,
					LogicalPath: j.entry.remote.Path,
					LocalRoot:   root,
					RelPath:     rel,
					Expected:    j.entry.remote.Fingerprint,
				}, fileProgressListener{fp: fp})
				progress.EndUnit(j.entry.relPath)
				results <- transferOutcome{job: j, err: err}
			}(j)
		}
		if inflight == 0 {
			break
		}
		out := <-results
		inflight--
		if out.err != nil {
			fail(transferFailure(fmt.Errorf("transfer %s: %w", out.job.entry.relPath, out.err)))
			// 文件级失败事件（v0.9 可观测性契约：带 path；成功的单
			// 文件不逐条输出，避免大目录产生海量日志）。
			logging.Infof("event=sync_file_failed job_id=%s run_id=%s path=%s error=%q",
				job.ID, opts.RunID, out.job.entry.relPath, out.err.Error())
			// 失败明细尽力记录：主错误（传输失败）优先，不被覆盖。
			// 被用户手动停止中断的在途下载记 canceled（错误链是取消、
			// 且取消原因是用户行为）；Shutdown 中断与真实传输失败
			// 同样如实记 failed。
			status := ItemFailed
			if errors.Is(out.err, context.Canceled) && canceledByUser(ctx) {
				status = ItemCanceled
			}
			recordDetachedItem(RunItem{
				Target: out.job.entry.relPath,
				Action: out.job.action,
				Status: status,
				Error:  out.err.Error(),
			})
			continue
		}
		if firstErr != nil || transferCtx.Err() != nil {
			continue
		}
		if stage := stages.children[out.job.entry.relPath]; stage != nil {
			stage.completed = append(stage.completed, out.job)
			continue
		}
		if err := applySuccess(out.job); err != nil {
			fail(transferFailure(fmt.Errorf("finalize transfer %s: %w", out.job.entry.relPath, err)))
		}
	}
	wg.Wait()
	if firstErr != nil {
		return stats, firstErr
	}
	if err := ctx.Err(); err != nil {
		return stats, transferFailure(err)
	}

	// 7. relinquish：仅清理 metadata，本地文件保留。取消后不再推进，
	//    与传输阶段同语义（未发生的动作不留明细，下一轮重新计划）。
	progress.SetPhase(RunPhaseFinalizing)
	if len(plan.Relinquish) > 0 {
		if err := ctx.Err(); err != nil {
			return stats, transferFailure(err)
		}
		if err := opts.Managed.Delete(ctx, job.ID, plan.Relinquish); err != nil {
			return stats, err
		}
		for _, remotePath := range plan.Relinquish {
			rel, err := remoteRelPath(job.RemoteRoot, remotePath)
			if err != nil {
				return stats, err
			}
			if err := recordItem(RunItem{Target: rel, Action: ItemRelinquish, Status: ItemSucceeded}); err != nil {
				return stats, err
			}
			progress.AddWorkDone(1)
		}
	}

	// 8. Mirror remote-delete：先删本地 managed 文件（缺失视为已完成），
	//    每项完成即释放授权，重试时仍须核对上次落地指纹。
	//    删除与下载同等对待：执行前校验既有路径组件，父目录出现
	//    symlink 一律拒绝——lexical 路径落在 LocalRoot 之内不代表
	//    解析后的真实目标也在之内。
	if len(plan.Deletes) > 0 {
		for _, remotePath := range plan.Deletes {
			// 逐项检查取消：已删除的保持 succeeded 明细，未删除的不留
			// 明细（下一轮 Mirror 重新计划），与传输中断语义一致。
			if err := ctx.Err(); err != nil {
				return stats, transferFailure(err)
			}
			rel, err := remoteRelPath(job.RemoteRoot, remotePath)
			if err != nil {
				return stats, err
			}
			target, err := resolveLocalTarget(job.LocalRoot, rel)
			if err != nil {
				return stats, err
			}
			if err := rejectSymlinkComponents(job.LocalRoot, target); err != nil {
				return stats, fmt.Errorf("mirror delete %s: %w", target, err)
			}
			stage := stages.parents[remotePath]
			var removed bool
			if stage != nil {
				err = stage.install(target, previous[remotePath])
				removed = err == nil
			} else {
				removed, err = removeManagedFile(target, previous[remotePath])
			}
			if err != nil {
				// 文件级失败事件：Mirror 删除失败同样带 path。
				logging.Infof("event=sync_file_failed job_id=%s run_id=%s path=%s error=%q",
					job.ID, opts.RunID, rel, err.Error())
				// 主错误优先；失败明细尽力记录。
				_ = recordItem(RunItem{
					Target: rel,
					Action: ItemDelete,
					Status: ItemFailed,
					Error:  err.Error(),
				})
				return stats, fmt.Errorf("mirror delete %s: %w", target, err)
			}
			if stage != nil {
				for _, child := range stage.completed {
					if err := applySuccess(child); err != nil {
						return stats, err
					}
				}
			}
			if err := opts.Managed.Delete(context.WithoutCancel(ctx), job.ID, []string{remotePath}); err != nil {
				return stats, err
			}
			if !removed {
				if err := recordItem(RunItem{Target: rel, Action: ItemRelinquish, Status: ItemSucceeded}); err != nil {
					return stats, err
				}
				progress.AddWorkDone(1)
				continue
			}
			stats.FilesDeleted++
			if err := recordItem(RunItem{Target: rel, Action: ItemDelete, Status: ItemSucceeded}); err != nil {
				return stats, err
			}
			progress.AddWorkDone(1)
		}
	}

	return stats, nil
}

func (m ManagedFile) hasLocalFingerprint() bool {
	return m.LocalSize != nil && m.LocalMtimeNs != nil
}

func (m ManagedFile) matchesLocal(info os.FileInfo) bool {
	return m.hasLocalFingerprint() && info.Mode().IsRegular() && info.Size() == *m.LocalSize && info.ModTime().UnixNano() == *m.LocalMtimeNs
}

// removeManagedFile 仅删除仍与上次落地指纹一致的普通文件。丢失或被替换时只释放管理记录。
func removeManagedFile(target string, m ManagedFile) (bool, error) {
	info, err := os.Lstat(target)
	if os.IsNotExist(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !m.matchesLocal(info) {
		return false, nil
	}
	if err := os.Remove(target); err != nil && !os.IsNotExist(err) {
		return false, err
	}
	return true, nil
}

// transferFailure 包装传输失败错误，说明后续 metadata 变更与删除被跳过。
func transferFailure(err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("transfer failed; metadata updates and mirror deletions were skipped: %w", err)
}

// canceledByUser 报告 ctx 的取消是否源于用户手动停止（Runner.Cancel 以
// ErrRunCanceled 为 cause，经 context 取消链传播到子 context）；服务
// Shutdown 的 cause 为 context.Canceled，返回 false。
func canceledByUser(ctx context.Context) bool {
	return errors.Is(context.Cause(ctx), ErrRunCanceled)
}
