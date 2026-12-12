package syncjob_test

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"tinysync/internal/job"
	jobsqlite "tinysync/internal/job/sqlite"
	"tinysync/internal/source"
	sqliterepo "tinysync/internal/source/sqlite"
	"tinysync/internal/source/webdav"
	"tinysync/internal/storage"
	"tinysync/internal/syncjob"
	sqlite "tinysync/internal/syncjob/sqlite"
)

// testEnv 聚合统一任务服务依赖：真实 SQLite、真实 Source 服务、File
// 执行器与固定时钟。
type testEnv struct {
	db        *sql.DB
	managed   *sqlite.ManagedRepository
	jobRepo   *jobsqlite.Repository
	service   *job.Service
	fileExec  *syncjob.FileExecutor
	sourceSvc *source.Service
	dataDir   string
	now       time.Time
}

// newTestEnv 构造测试环境：dataDir 与被测服务分离，时钟固定可断言。
func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	dataDir := t.TempDir()
	db, err := storage.Open(dataDir)
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if err := storage.Ensure(context.Background(), db); err != nil {
		t.Fatalf("storage.Ensure: %v", err)
	}

	sourceSvc := source.NewService(sqliterepo.New(db), webdav.NewFactory())
	jobRepo := jobsqlite.NewRepository(db)
	managedRepo := sqlite.NewManagedRepository(db)
	fileExec := syncjob.NewFileExecutor(sourceSvc, jobRepo, managedRepo, dataDir)
	service := job.NewService(jobRepo, map[job.JobKind]job.Executor{
		job.KindFile: fileExec,
	})
	env := &testEnv{
		db:        db,
		managed:   managedRepo,
		jobRepo:   jobRepo,
		service:   service,
		fileExec:  fileExec,
		sourceSvc: sourceSvc,
		dataDir:   dataDir,
		now:       time.Unix(1757879400, 0).UTC(),
	}
	service.Now = func() time.Time { return env.now }
	return env
}

// mustSource 创建一个启用的测试 Source 并返回 ID。
func (e *testEnv) mustSource(t *testing.T) string {
	t.Helper()
	src, err := e.sourceSvc.Create(context.Background(), source.CreateInput{
		Name: "nas-" + newTestName(),
		Type: source.TypeWebDAV,
		Config: source.Config{WebDAV: &source.WebDAVConfig{
			Endpoint: "https://dav.example.com/dav/user/",
		}},
		Enabled: true,
	})
	if err != nil {
		t.Fatalf("create source: %v", err)
	}
	return src.ID
}

// newTestName 生成唯一的测试名（Source name 大小写不敏感唯一）。
func newTestName() string {
	id, err := job.NewID()
	if err != nil {
		panic(err)
	}
	return id
}

// fileJobInput 是 file 任务的表单形态，经 config 编码交给统一服务。
type fileJobInput struct {
	Name       string
	SourceID   string
	RemoteRoot string
	LocalRoot  string
	Mode       syncjob.Mode
	Include    []string
	Exclude    []string
	Enabled    bool
	Schedule   *job.Schedule
}

// createFileJob 把表单输入编码为统一 CreateInput 并创建。
func (e *testEnv) createFileJob(ctx context.Context, in fileJobInput) (job.Job, error) {
	cfg, err := syncjob.MarshalFileConfig(in.SourceID, in.RemoteRoot, in.LocalRoot, in.Mode, in.Include, in.Exclude)
	if err != nil {
		return job.Job{}, err
	}
	return e.service.Create(ctx, job.CreateInput{
		Name:     in.Name,
		Kind:     job.KindFile,
		Enabled:  in.Enabled,
		Schedule: in.Schedule,
		Config:   cfg,
	})
}

// filePatch 是 file 字段的补丁形态：nil 保留现有值；任一领域字段变化
// 时整体替换 config（等价旧 Service 的字段级 PATCH 语义）。
type filePatch struct {
	Name       *string
	Enabled    *bool
	Schedule   *job.Schedule
	SourceID   *string
	RemoteRoot *string
	LocalRoot  *string
	Mode       *syncjob.Mode
	Include    *[]string
	Exclude    *[]string
}

// updateFileJob 应用补丁：领域字段变化时经执行器校验后整体替换 config。
func (e *testEnv) updateFileJob(ctx context.Context, id string, p filePatch) (job.Job, error) {
	current, err := e.service.Get(ctx, id)
	if err != nil {
		return job.Job{}, err
	}
	input := job.UpdateInput{Name: p.Name, Enabled: p.Enabled, Schedule: p.Schedule}
	cfg, err := syncjob.ParseFileConfig(current.Config)
	if err != nil {
		return job.Job{}, err
	}
	changed := false
	if p.SourceID != nil {
		cfg.SourceID = *p.SourceID
		changed = true
	}
	if p.RemoteRoot != nil {
		cfg.RemoteRoot = *p.RemoteRoot
		changed = true
	}
	if p.LocalRoot != nil {
		cfg.LocalRoot = *p.LocalRoot
		changed = true
	}
	if p.Mode != nil {
		cfg.Mode = string(*p.Mode)
		changed = true
	}
	if p.Include != nil {
		cfg.Include = *p.Include
		changed = true
	}
	if p.Exclude != nil {
		cfg.Exclude = *p.Exclude
		changed = true
	}
	if changed {
		raw, merr := syncjob.MarshalFileConfig(cfg.SourceID, cfg.RemoteRoot, cfg.LocalRoot, cfg.ModeOf(), cfg.Include, cfg.Exclude)
		if merr != nil {
			return job.Job{}, merr
		}
		input.Config = &raw
	}
	return e.service.Update(ctx, id, input)
}

// fileConfigOf 解码任务的 File 配置供断言。
func fileConfigOf(t *testing.T, j job.Job) syncjob.FileConfig {
	t.Helper()
	cfg, err := syncjob.ParseFileConfig(j.Config)
	if err != nil {
		t.Fatalf("parse config of %s: %v", j.ID, err)
	}
	return cfg
}

// validInput 返回指向独立临时目录的合法创建输入。
func (e *testEnv) validInput(t *testing.T, name string) fileJobInput {
	t.Helper()
	return fileJobInput{
		Name:       name + "-" + newTestName(),
		SourceID:   e.mustSource(t),
		RemoteRoot: "/photos",
		LocalRoot:  t.TempDir(),
		Mode:       syncjob.ModeMirror,
		Include:    []string{"**/*.jpg"},
		Enabled:    true,
	}
}

// 创建成功：ID 生成、时间来自时钟、LocalRoot 以 canonical 形式存储。
func TestCreateCanonicalizesLocalRoot(t *testing.T) {
	env := newTestEnv(t)
	input := env.validInput(t, "photos")

	j, err := env.createFileJob(context.Background(), input)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if len(j.ID) <= len("job_") {
		t.Errorf("Create returned ID %q, want job_ prefixed id", j.ID)
	}
	if !j.CreatedAt.Equal(env.now) || !j.UpdatedAt.Equal(env.now) {
		t.Errorf("CreatedAt/UpdatedAt = %v/%v, want fixed clock %v", j.CreatedAt, j.UpdatedAt, env.now)
	}
	canonical, err := filepath.EvalSymlinks(input.LocalRoot)
	if err != nil {
		t.Fatalf("EvalSymlinks: %v", err)
	}
	if got := fileConfigOf(t, j); got.LocalRoot != canonical {
		t.Errorf("LocalRoot = %q, want canonical %q", got.LocalRoot, canonical)
	}
}

// RemoteRoot 归一为 canonical logical path：去尾斜杠、消除 ..，root 为 /。
func TestCreateNormalizesRemoteRoot(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()

	input := env.validInput(t, "photos")
	input.RemoteRoot = "/photos/2024/../"
	j, err := env.createFileJob(ctx, input)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if got := fileConfigOf(t, j); got.RemoteRoot != "/photos" {
		t.Errorf("RemoteRoot = %q, want /photos", got.RemoteRoot)
	}

	input2 := env.validInput(t, "root")
	input2.RemoteRoot = "/"
	j2, err := env.createFileJob(ctx, input2)
	if err != nil {
		t.Fatalf("Create root job: %v", err)
	}
	if got := fileConfigOf(t, j2); got.RemoteRoot != "/" {
		t.Errorf("RemoteRoot = %q, want /", got.RemoteRoot)
	}
}

// 校验失败用例：Source 不存在、非法 Mode、LocalRoot 不是目录、空 name。
func TestCreateValidation(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()

	missing := env.validInput(t, "missing-source")
	missing.SourceID = "src_missing"
	if _, err := env.createFileJob(ctx, missing); !errors.Is(err, source.ErrNotFound) {
		t.Errorf("missing source = %v, want source.ErrNotFound", err)
	}

	badMode := env.validInput(t, "bad-mode")
	badMode.Mode = syncjob.Mode("rsync")
	if _, err := env.createFileJob(ctx, badMode); !errors.Is(err, syncjob.ErrInvalid) {
		t.Errorf("bad mode = %v, want syncjob.ErrInvalid", err)
	}

	fileRoot := filepath.Join(t.TempDir(), "file.txt")
	if err := os.WriteFile(fileRoot, []byte("x"), 0o644); err != nil {
		t.Fatalf("write file: %v", err)
	}
	notDir := env.validInput(t, "file-local")
	notDir.LocalRoot = fileRoot
	if _, err := env.createFileJob(ctx, notDir); !errors.Is(err, syncjob.ErrInvalid) {
		t.Errorf("file local root = %v, want syncjob.ErrInvalid", err)
	}

	blank := env.validInput(t, "blank")
	blank.Name = "   "
	if _, err := env.createFileJob(ctx, blank); !errors.Is(err, syncjob.ErrInvalid) {
		t.Errorf("blank name = %v, want syncjob.ErrInvalid", err)
	}
}

// 不存在的 LocalRoot 在创建任务前自动建立；建立成功才会持久化任务。
func TestCreateCreatesMissingLocalRoot(t *testing.T) {
	env := newTestEnv(t)
	input := env.validInput(t, "create-local-root")
	input.LocalRoot = filepath.Join(t.TempDir(), "new", "nested", "root")

	j, err := env.createFileJob(context.Background(), input)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	info, err := os.Stat(input.LocalRoot)
	if err != nil || !info.IsDir() {
		t.Fatalf("created local root = %v, %v; want directory", info, err)
	}
	if fileConfigOf(t, j).LocalRoot == "" {
		t.Error("LocalRoot empty after successful directory creation")
	}
}

// LocalRoot 与已有任务重叠（相等/父子）拒绝。
func TestCreateRejectsJobRootOverlap(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()

	base := t.TempDir()
	first := env.validInput(t, "first")
	first.LocalRoot = base
	if _, err := env.createFileJob(ctx, first); err != nil {
		t.Fatalf("Create first: %v", err)
	}

	for name, root := range map[string]string{
		"equal":      base,
		"child":      filepath.Join(base, "sub"),
		"grandchild": filepath.Join(base, "sub", "deep"),
		"parent":     filepath.Dir(base),
	} {
		// canonical 校验要求 root 存在；先创建再验证归属保护。
		if err := os.MkdirAll(root, 0o755); err != nil {
			t.Fatalf("prepare %s root: %v", name, err)
		}
		input := env.validInput(t, "overlap")
		input.LocalRoot = root
		if _, err := env.createFileJob(ctx, input); !errors.Is(err, syncjob.ErrRootOverlap) {
			t.Errorf("%s root %s = %v, want syncjob.ErrRootOverlap", name, root, err)
		}
	}
}

// LocalRoot 与 TinySync dataDir 互相包含时拒绝，避免同步树吞掉数据库文件。
func TestCreateRejectsDataDirOverlap(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()

	for name, root := range map[string]string{
		"equal to datadir":  env.dataDir,
		"inside datadir":    filepath.Join(env.dataDir, "sync"),
		"parent of datadir": filepath.Dir(env.dataDir),
	} {
		input := env.validInput(t, "datadir")
		input.LocalRoot = root
		if err := os.MkdirAll(root, 0o755); err != nil {
			t.Fatalf("prepare root %s: %v", root, err)
		}
		if _, err := env.createFileJob(ctx, input); !errors.Is(err, syncjob.ErrRootOverlap) {
			t.Errorf("%s (%s) = %v, want syncjob.ErrRootOverlap", name, root, err)
		}
	}
}

// Update 修改 mapping 字段（source/remoteRoot/localRoot 任一）时安全释放
// managed metadata；仅改名不释放。
func TestUpdateReleasesMetadataOnMappingChange(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	sourceID := env.mustSource(t)

	j, err := env.createFileJob(ctx, fileJobInput{
		Name:       "photos-" + newTestName(),
		SourceID:   sourceID,
		RemoteRoot: "/photos",
		LocalRoot:  t.TempDir(),
		Mode:       syncjob.ModeMirror,
		Enabled:    true,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	seedManaged(t, env, j.ID)

	// 仅改名：metadata 保留。
	name := "renamed-" + newTestName()
	if _, err := env.updateFileJob(ctx, j.ID, filePatch{Name: &name}); err != nil {
		t.Fatalf("Update name: %v", err)
	}
	if got := managedCount(t, env, j.ID); got != 1 {
		t.Fatalf("after rename managed = %d, want 1", got)
	}

	// 修改 remoteRoot：metadata 释放；本地文件保留是 Copy/relinquish 语义。
	root := "/vacation"
	if _, err := env.updateFileJob(ctx, j.ID, filePatch{RemoteRoot: &root}); err != nil {
		t.Fatalf("Update remoteRoot: %v", err)
	}
	if got := managedCount(t, env, j.ID); got != 0 {
		t.Errorf("after remoteRoot change managed = %d, want 0", got)
	}
}

// Create / Update 即时校验 include/exclude pattern：非法 pattern
// 直接拒绝（ErrInvalid），不留到首次 Run 才静默失败。
func TestCreateAndUpdateValidatePatterns(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	sourceID := env.mustSource(t)

	_, err := env.createFileJob(ctx, fileJobInput{
		Name:       "photos-" + newTestName(),
		SourceID:   sourceID,
		RemoteRoot: "/photos",
		LocalRoot:  t.TempDir(),
		Mode:       syncjob.ModeCopy,
		Include:    []string{"**/*.jpg"},
		Exclude:    []string{"[invalid"},
		Enabled:    true,
	})
	if !errors.Is(err, syncjob.ErrInvalid) {
		t.Fatalf("Create with invalid exclude = %v, want ErrInvalid", err)
	}

	j, err := env.createFileJob(ctx, fileJobInput{
		Name:       "photos-" + newTestName(),
		SourceID:   sourceID,
		RemoteRoot: "/photos",
		LocalRoot:  t.TempDir(),
		Mode:       syncjob.ModeCopy,
		Enabled:    true,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}

	bad := []string{"[invalid"}
	if _, err := env.updateFileJob(ctx, j.ID, filePatch{Include: &bad}); !errors.Is(err, syncjob.ErrInvalid) {
		t.Errorf("Update with invalid include = %v, want ErrInvalid", err)
	}
	// 合法 pattern 正常更新。
	good := []string{"docs/**", "**/*.pdf"}
	if _, err := env.updateFileJob(ctx, j.ID, filePatch{Include: &good}); err != nil {
		t.Errorf("Update with valid include = %v, want nil", err)
	}
}

// mapping 变更与配置替换必须原子：更新撞 name 唯一冲突时 metadata
// 不丢失——先删后更的旧实现会在半成功状态下让任务永久失去对本地
// 文件的管理关系（下轮 planner 把远端文件当 unknown local 全部跳过）。
func TestUpdateMappingConflictKeepsManaged(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	sourceID := env.mustSource(t)

	j, err := env.createFileJob(ctx, fileJobInput{
		Name:       "photos-" + newTestName(),
		SourceID:   sourceID,
		RemoteRoot: "/photos",
		LocalRoot:  t.TempDir(),
		Mode:       syncjob.ModeMirror,
		Enabled:    true,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	other, err := env.createFileJob(ctx, fileJobInput{
		Name:       "taken-" + newTestName(),
		SourceID:   sourceID,
		RemoteRoot: "/docs",
		LocalRoot:  t.TempDir(),
		Mode:       syncjob.ModeCopy,
		Enabled:    true,
	})
	if err != nil {
		t.Fatalf("Create other: %v", err)
	}
	seedManaged(t, env, j.ID)

	// 一次 PATCH 同时改 remoteRoot（mapping 变更）与 name（撞唯一约束）。
	root := "/elsewhere"
	name := other.Name
	_, err = env.updateFileJob(ctx, j.ID, filePatch{RemoteRoot: &root, Name: &name})
	if !errors.Is(err, job.ErrConflict) {
		t.Fatalf("Update with mapping + name conflict = %v, want ErrConflict", err)
	}
	if got := managedCount(t, env, j.ID); got != 1 {
		t.Errorf("managed after failed mapping update = %d, want 1 (metadata must survive)", got)
	}
}

// Update 校验新 mapping：重叠 LocalRoot、不存在的 Source 拒绝且不释放。
func TestUpdateValidatesMapping(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	sourceID := env.mustSource(t)

	j, err := env.createFileJob(ctx, fileJobInput{
		Name:       "photos-" + newTestName(),
		SourceID:   sourceID,
		RemoteRoot: "/photos",
		LocalRoot:  t.TempDir(),
		Mode:       syncjob.ModeCopy,
		Enabled:    true,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	seedManaged(t, env, j.ID)

	otherRoot := t.TempDir()
	if _, err := env.createFileJob(ctx, fileJobInput{
		Name:       "other-" + newTestName(),
		SourceID:   sourceID,
		RemoteRoot: "/other",
		LocalRoot:  otherRoot,
		Mode:       syncjob.ModeCopy,
		Enabled:    true,
	}); err != nil {
		t.Fatalf("Create other: %v", err)
	}

	overlap := filepath.Join(otherRoot, "sub")
	if err := os.MkdirAll(overlap, 0o755); err != nil {
		t.Fatalf("prepare overlap root: %v", err)
	}
	if _, err := env.updateFileJob(ctx, j.ID, filePatch{LocalRoot: &overlap}); !errors.Is(err, syncjob.ErrRootOverlap) {
		t.Errorf("update to overlapping root = %v, want syncjob.ErrRootOverlap", err)
	}
	if got := managedCount(t, env, j.ID); got != 1 {
		t.Errorf("managed after failed update = %d, want 1 (unchanged)", got)
	}

	missing := "src_missing"
	if _, err := env.updateFileJob(ctx, j.ID, filePatch{SourceID: &missing}); !errors.Is(err, source.ErrNotFound) {
		t.Errorf("update to missing source = %v, want source.ErrNotFound", err)
	}
	if got := managedCount(t, env, j.ID); got != 1 {
		t.Errorf("managed after failed source update = %d, want 1 (unchanged)", got)
	}

	if _, err := env.updateFileJob(ctx, "job_missing", filePatch{}); !errors.Is(err, job.ErrNotFound) {
		t.Errorf("update missing job = %v, want job.ErrNotFound", err)
	}
}

// Delete 移除任务并清空 managed metadata（CASCADE），本地文件不被触碰。
func TestDeleteJob(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	j, err := env.createFileJob(ctx, fileJobInput{
		Name:       "photos-" + newTestName(),
		SourceID:   env.mustSource(t),
		RemoteRoot: "/photos",
		LocalRoot:  t.TempDir(),
		Mode:       syncjob.ModeMirror,
		Enabled:    true,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	seedManaged(t, env, j.ID)

	if err := env.service.Delete(ctx, j.ID); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if _, err := env.service.Get(ctx, j.ID); !errors.Is(err, job.ErrNotFound) {
		t.Errorf("Get after delete = %v, want job.ErrNotFound", err)
	}
	if got := managedCount(t, env, j.ID); got != 0 {
		t.Errorf("managed after delete = %d, want 0", got)
	}
	if err := env.service.Delete(ctx, j.ID); !errors.Is(err, job.ErrNotFound) {
		t.Errorf("second Delete = %v, want job.ErrNotFound", err)
	}
}

// Create / Update 即时校验 schedule；interval 创建时设置相位 anchor，
// schedule 变更重设 anchor 且不触碰 managed metadata（非 mapping 字段）。
func TestCreateAndUpdateSchedule(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()

	bad := env.validInput(t, "bad-schedule")
	bad.Schedule = &job.Schedule{Type: job.ScheduleInterval, Value: "30s"}
	if _, err := env.createFileJob(ctx, bad); !errors.Is(err, syncjob.ErrInvalid) {
		t.Errorf("Create with interval 30s = %v, want ErrInvalid", err)
	}

	// 创建 interval 任务：value 归一、anchor 来自固定时钟。
	iv := env.validInput(t, "interval")
	iv.Schedule = &job.Schedule{Type: job.ScheduleInterval, Value: "30m"}
	j, err := env.createFileJob(ctx, iv)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if j.Schedule.Type != job.ScheduleInterval || j.Schedule.Value != "30m" {
		t.Errorf("created schedule = %+v, want interval 30m", j.Schedule)
	}
	if j.Schedule.AnchorAt == nil || !j.Schedule.AnchorAt.Equal(env.now) {
		t.Errorf("interval anchor = %v, want fixed clock %v", j.Schedule.AnchorAt, env.now)
	}

	// 缺省 schedule 为 manual。
	plain := env.validInput(t, "plain")
	plainJob, err := env.createFileJob(ctx, plain)
	if err != nil {
		t.Fatalf("Create plain: %v", err)
	}
	if plainJob.Schedule.Type != job.ScheduleManual {
		t.Errorf("default schedule type = %q, want manual", plainJob.Schedule.Type)
	}

	// 更新为 cron：原子替换整个 schedule，anchor 清空，managed 不释放。
	seedManaged(t, env, j.ID)
	cronSchedule := job.Schedule{
		Type:     job.ScheduleCron,
		Value:    "0 3 * * *",
		Timezone: "Asia/Singapore",
	}
	updated, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &cronSchedule})
	if err != nil {
		t.Fatalf("Update schedule: %v", err)
	}
	if updated.Schedule.Type != job.ScheduleCron ||
		updated.Schedule.Value != "0 3 * * *" ||
		updated.Schedule.Timezone != "Asia/Singapore" {
		t.Errorf("updated schedule = %+v, want cron 0 3 * * * Asia/Singapore", updated.Schedule)
	}
	if updated.Schedule.AnchorAt != nil {
		t.Errorf("cron schedule anchor = %v, want nil", updated.Schedule.AnchorAt)
	}
	if got := managedCount(t, env, j.ID); got != 1 {
		t.Errorf("managed after schedule change = %d, want 1 (not a mapping change)", got)
	}

	// 非法 schedule 拒绝更新，现有配置不受影响（含持久化回读）。
	worse := job.Schedule{Type: job.ScheduleOnce, Value: "not-a-time"}
	if _, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &worse}); !errors.Is(err, syncjob.ErrInvalid) {
		t.Errorf("Update with bad once = %v, want ErrInvalid", err)
	}
	after, err := env.service.Get(ctx, j.ID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if after.Schedule.Type != job.ScheduleCron ||
		after.Schedule.Value != "0 3 * * *" ||
		after.Schedule.Timezone != "Asia/Singapore" ||
		after.Schedule.AnchorAt != nil {
		t.Errorf("schedule after failed update = %+v, want cron kept", after.Schedule)
	}
}

// 同值 interval PATCH 保留相位基准：语义未变的调度更新不重置 anchor
// （否则在 00:00/06:00/12:00 触发的任务被 10:23 的一次无关 PATCH 挪到
// 16:23）；语义变化（改周期）与切换类型仍按「变更即重设」处理。
func TestUpdateSameIntervalKeepsAnchor(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()

	input := env.validInput(t, "anchor")
	input.Schedule = &job.Schedule{Type: job.ScheduleInterval, Value: "6h"}
	j, err := env.createFileJob(ctx, input)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if j.Schedule.AnchorAt == nil || !j.Schedule.AnchorAt.Equal(env.now) {
		t.Fatalf("created anchor = %v, want fixed clock %v", j.Schedule.AnchorAt, env.now)
	}

	// 推进时钟后发同值 PATCH（等价时长写法）：anchor 保留。
	env.now = env.now.Add(2 * time.Hour)
	sameValue := job.Schedule{Type: job.ScheduleInterval, Value: "360m"}
	same, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &sameValue})
	if err != nil {
		t.Fatalf("Update same interval: %v", err)
	}
	if same.Schedule.AnchorAt == nil || !same.Schedule.AnchorAt.Equal(env.now.Add(-2*time.Hour)) {
		t.Errorf("anchor after same-value PATCH = %v, want kept %v", same.Schedule.AnchorAt, env.now.Add(-2*time.Hour))
	}

	// 无关字段 PATCH 也不触碰 anchor。
	sameName := j.Name
	renamed, err := env.updateFileJob(ctx, j.ID, filePatch{Name: &sameName})
	if err != nil {
		t.Fatalf("Update name: %v", err)
	}
	if renamed.Schedule.AnchorAt == nil || !renamed.Schedule.AnchorAt.Equal(env.now.Add(-2*time.Hour)) {
		t.Errorf("anchor after unrelated PATCH = %v, want kept", renamed.Schedule.AnchorAt)
	}

	// 改变周期：语义变化，anchor 重置为当前固定时钟。
	longer := job.Schedule{Type: job.ScheduleInterval, Value: "12h"}
	reset, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &longer})
	if err != nil {
		t.Fatalf("Update changed interval: %v", err)
	}
	if reset.Schedule.AnchorAt == nil || !reset.Schedule.AnchorAt.Equal(env.now) {
		t.Errorf("anchor after changed interval = %v, want reset to %v", reset.Schedule.AnchorAt, env.now)
	}

	// 切换 once 再切回 interval：anchor 按新变更重设。
	env.now = env.now.Add(1 * time.Hour)
	once := job.Schedule{Type: job.ScheduleOnce, Value: env.now.Add(time.Hour).Format(time.RFC3339)}
	if _, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &once}); err != nil {
		t.Fatalf("Update to once: %v", err)
	}
	back := job.Schedule{Type: job.ScheduleInterval, Value: "6h"}
	recreated, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &back})
	if err != nil {
		t.Fatalf("Update back to interval: %v", err)
	}
	if recreated.Schedule.AnchorAt == nil || !recreated.Schedule.AnchorAt.Equal(env.now) {
		t.Errorf("anchor after type switch back = %v, want reset to %v", recreated.Schedule.AnchorAt, env.now)
	}
}

// once 消费状态随 schedule 语义变化清空、同值保留：改时刻（或切换
// 类型）后新 occurrence 可执行；同值 PATCH（含等价时区表示）不清空，
// 已执行的 once 不重放。
func TestUpdateOnceConsumptionSemantics(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()

	at := env.now.Add(-time.Hour)
	input := env.validInput(t, "once-consumed")
	input.Schedule = &job.Schedule{Type: job.ScheduleOnce, Value: at.Format(time.RFC3339)}
	j, err := env.createFileJob(ctx, input)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	// 模拟 once 已执行：消费状态经整体更新写入。
	consumedAt := at
	j.OnceConsumedAt = &consumedAt
	if err := env.jobRepo.Update(ctx, j); err != nil {
		t.Fatalf("set consumed: %v", err)
	}

	// 同值 PATCH（+08:00 偏移表示同一时刻）：消费状态保留。
	cst := time.FixedZone("CST", 8*3600)
	sameInstant := job.Schedule{
		Type:  job.ScheduleOnce,
		Value: at.In(cst).Format(time.RFC3339),
	}
	kept, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &sameInstant})
	if err != nil {
		t.Fatalf("Update same instant: %v", err)
	}
	if kept.Schedule.Value != at.UTC().Format(time.RFC3339) {
		t.Errorf("normalized value = %q, want UTC RFC3339", kept.Schedule.Value)
	}
	if kept.OnceConsumedAt == nil || !kept.OnceConsumedAt.Equal(at) {
		t.Errorf("consumed_at after same-value PATCH = %v, want kept %v", kept.OnceConsumedAt, at)
	}

	// 改时刻：语义变化，消费状态清空。
	moved := job.Schedule{
		Type:  job.ScheduleOnce,
		Value: env.now.Add(time.Hour).Format(time.RFC3339),
	}
	movedJob, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &moved})
	if err != nil {
		t.Fatalf("Update moved once: %v", err)
	}
	if movedJob.OnceConsumedAt != nil {
		t.Errorf("consumed_at after reschedule = %v, want nil (new occurrence)", movedJob.OnceConsumedAt)
	}

	// 切换 interval：消费状态保持为空。
	interval := job.Schedule{Type: job.ScheduleInterval, Value: "1h"}
	intervalJob, err := env.updateFileJob(ctx, j.ID, filePatch{Schedule: &interval})
	if err != nil {
		t.Fatalf("Update to interval: %v", err)
	}
	if intervalJob.OnceConsumedAt != nil {
		t.Errorf("consumed_at on interval job = %v, want nil", intervalJob.OnceConsumedAt)
	}
}

// seedManaged 直接向 managed repo 写一条记录，供释放语义断言使用。
func seedManaged(t *testing.T, env *testEnv, jobID string) {
	t.Helper()
	size := int64(10)
	err := env.managed.Upsert(context.Background(), []syncjob.ManagedFile{{
		JobID:        jobID,
		RemotePath:   "/photos/a.jpg",
		LocalRelPath: "photos/a.jpg",
		State:        syncjob.StateSynced,
		Remote:       source.Fingerprint{Size: 10},
		LocalSize:    &size,
		UpdatedAt:    env.now,
	}})
	if err != nil {
		t.Fatalf("seed managed: %v", err)
	}
}

// managedCount 统计任务的 managed 记录数。
func managedCount(t *testing.T, env *testEnv, jobID string) int {
	t.Helper()
	list, err := env.managed.ListByJob(context.Background(), jobID)
	if err != nil {
		t.Fatalf("list managed: %v", err)
	}
	return len(list)
}

func TestRejectedJobCreateDoesNotCreateOverlappingRoot(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	first := env.validInput(t, "first")
	if _, err := env.createFileJob(ctx, first); err != nil {
		t.Fatal(err)
	}
	firstRoot := fileConfigOf(t, mustGet(t, env, first)).LocalRoot
	for _, root := range []string{firstRoot, env.dataDir} {
		destination := filepath.Join(root, "new", "nested")
		input := env.validInput(t, "rejected")
		input.LocalRoot = destination
		if _, err := env.createFileJob(ctx, input); !errors.Is(err, syncjob.ErrRootOverlap) {
			t.Fatalf("Create = %v; want ErrRootOverlap", err)
		}
		if _, err := os.Stat(filepath.Join(root, "new")); !os.IsNotExist(err) {
			t.Fatalf("rejected create left directories: %v", err)
		}
	}
}

func TestCreateRejectsCaseInsensitiveReservedRoot(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	base := t.TempDir()
	root := filepath.Join(base, "Data")
	if err := os.Mkdir(root, 0o755); err != nil {
		t.Fatal(err)
	}
	alias := filepath.Join(base, "data")
	if _, err := os.Stat(alias); os.IsNotExist(err) {
		t.Skip("test volume is case-sensitive")
	} else if err != nil {
		t.Fatal(err)
	}
	first := env.validInput(t, "first")
	first.LocalRoot = root
	if _, err := env.createFileJob(ctx, first); err != nil {
		t.Fatal(err)
	}
	for _, candidate := range []string{alias, filepath.Join(alias, "new", "nested")} {
		input := env.validInput(t, "rejected")
		input.LocalRoot = candidate
		if _, err := env.createFileJob(ctx, input); !errors.Is(err, syncjob.ErrRootOverlap) {
			t.Fatalf("Create = %v; want ErrRootOverlap", err)
		}
	}
	if _, err := os.Stat(filepath.Join(root, "new")); !os.IsNotExist(err) {
		t.Fatalf("rejected case alias created directories: %v", err)
	}
}

func TestMissingJobRootKeepsReservation(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	base := t.TempDir()
	first := env.validInput(t, "first")
	first.LocalRoot = filepath.Join(base, "reserved")
	if _, err := env.createFileJob(ctx, first); err != nil {
		t.Fatal(err)
	}
	reservedRoot := fileConfigOf(t, mustGet(t, env, first)).LocalRoot
	if err := os.Remove(reservedRoot); err != nil {
		t.Fatal(err)
	}
	input := env.validInput(t, "overlap")
	input.LocalRoot = filepath.Join(reservedRoot, "child")
	if _, err := env.createFileJob(ctx, input); !errors.Is(err, syncjob.ErrRootOverlap) {
		t.Fatalf("Create = %v; want ErrRootOverlap", err)
	}
	input.LocalRoot = filepath.Join(base, "unrelated")
	if _, err := env.createFileJob(ctx, input); err != nil {
		t.Fatalf("missing reserved root blocks unrelated job: %v", err)
	}
}

// mustGet 按创建输入的名字查找任务（单测试内唯一）。
func mustGet(t *testing.T, env *testEnv, in fileJobInput) job.Job {
	t.Helper()
	jobs, err := env.service.List(context.Background())
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	for _, j := range jobs {
		if j.Name == in.Name {
			return j
		}
	}
	t.Fatalf("job %q not found", in.Name)
	return job.Job{}
}

func TestConcurrentCreateSameRoot(t *testing.T) {
	env := newTestEnv(t)
	input := env.validInput(t, "first")
	start := make(chan struct{})
	results := make(chan error, 8)
	for range cap(results) {
		in := input
		in.Name = newTestName()
		go func() {
			<-start
			_, err := env.createFileJob(context.Background(), in)
			results <- err
		}()
	}
	close(start)
	successes := 0
	for range cap(results) {
		if err := <-results; err == nil {
			successes++
		} else if !errors.Is(err, syncjob.ErrRootOverlap) {
			t.Fatal(err)
		}
	}
	if successes != 1 {
		t.Fatalf("created %d jobs with same root", successes)
	}
}
