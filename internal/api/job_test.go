package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"tinysync/internal/job"
	jobsqlite "tinysync/internal/job/sqlite"
	"tinysync/internal/source"
	sourcesqlite "tinysync/internal/source/sqlite"
	"tinysync/internal/storage"
	"tinysync/internal/syncjob"
	managedsqlite "tinysync/internal/syncjob/sqlite"
)

// fakeJobRemote 是可控的 Remote：List 按预设返回文件或错误。
type fakeJobRemote struct {
	files []source.FileInfo
	err   error
}

func (r fakeJobRemote) Stat(ctx context.Context, path string) (source.FileInfo, error) {
	return source.FileInfo{Path: path, IsDir: true}, nil
}

func (r fakeJobRemote) List(ctx context.Context, path string, opts source.ListOptions) (source.FilePage, error) {
	return source.FilePage{Entries: r.files}, r.err
}

func (r fakeJobRemote) Open(ctx context.Context, path string) (io.ReadCloser, error) {
	return nil, errors.New("not implemented")
}

func (r fakeJobRemote) Close() error {
	return nil
}

// gateRemote 的 List 阻塞在 gate 上，用于构造确定性的「运行中」窗口；
// 释放后按预设返回结果。
type gateRemote struct {
	gate chan struct{}
	err  error
}

func (r *gateRemote) Stat(ctx context.Context, path string) (source.FileInfo, error) {
	return source.FileInfo{Path: path, IsDir: true}, nil
}

func (r *gateRemote) List(ctx context.Context, path string, opts source.ListOptions) (source.FilePage, error) {
	select {
	case <-r.gate:
		return source.FilePage{}, r.err
	case <-ctx.Done():
		return source.FilePage{}, ctx.Err()
	}
}

func (r *gateRemote) Open(ctx context.Context, path string) (io.ReadCloser, error) {
	return nil, errors.New("not implemented")
}

func (r *gateRemote) Close() error {
	return nil
}

// newJobRouter 构造挂载真实 Source + Job 服务与 Runner 的路由，
// 全部共享同一临时 SQLite。
func newJobRouter(t *testing.T, remote source.Remote) testRouter {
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
	sourceSvc := source.NewService(sourcesqlite.New(db), fakeFactory{remote: remote})
	jobRepo := jobsqlite.NewRepository(db)
	managedRepo := managedsqlite.NewManagedRepository(db)
	fileExec := syncjob.NewFileExecutor(sourceSvc, jobRepo, managedRepo, dataDir)
	executors := map[job.JobKind]job.Executor{job.KindFile: fileExec}
	jobSvc := job.NewService(jobRepo, executors)
	runner := job.NewRunner(jobRepo, jobsqlite.NewRunRepository(db), executors)
	return newTestAuth(t, db, Dependencies{Sources: sourceSvc, Jobs: jobSvc, Runner: runner})
}

// createSourceViaAPI 用 API 创建 Source 并返回 ID。
func createSourceViaAPI(t *testing.T, router testRouter, name string, enabled bool) string {
	t.Helper()
	body := fmt.Sprintf(`{"name": %q, "type": "webdav", "config": {"endpoint": "https://dav.example.com"}, "enabled": %t}`,
		name, enabled)
	rec := doJSON(t, router, "POST", "/api/v1/sources", body)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create source status = %d, body = %s", rec.Code, rec.Body.String())
	}
	id, _ := decodeJSON(t, rec)["id"].(string)
	if id == "" {
		t.Fatalf("created source has no id: %s", rec.Body.String())
	}
	return id
}

// jobPayload 构造创建 file 任务的请求体（统一 kind + config 形态），
// localRoot 指向新临时目录。
func jobPayload(t *testing.T, name, sourceID, mode string, enabled bool) (string, string) {
	t.Helper()
	localRoot := filepath.ToSlash(filepath.Join(t.TempDir(), "root"))
	if err := os.MkdirAll(localRoot, 0o755); err != nil {
		t.Fatalf("mkdir local root: %v", err)
	}
	body := fmt.Sprintf(`{
		"name": %q, "kind": "file",
		"config": {"source_id": %q, "remote_root": "/photos",
			"local_root": %q, "mode": %q, "include": ["**/*.jpg"], "exclude": []},
		"enabled": %t
	}`, name, sourceID, localRoot, mode, enabled)
	return body, localRoot
}

// 管理员可浏览服务端本地目录，默认隐藏点目录；显式请求后可显示隐藏目录。
func TestListLocalDirectoriesAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "alpha"), 0o755); err != nil {
		t.Fatalf("mkdir alpha: %v", err)
	}
	if err := os.MkdirAll(filepath.Join(root, ".hidden"), 0o755); err != nil {
		t.Fatalf("mkdir hidden: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "not-a-directory.txt"), []byte("x"), 0o644); err != nil {
		t.Fatalf("write file: %v", err)
	}
	canonicalRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		t.Fatalf("resolve root: %v", err)
	}

	rec := doJSON(t, router, "GET", "/api/v1/jobs/local-directories?path="+root, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("list local directories status = %d, body = %s", rec.Code, rec.Body.String())
	}
	body := decodeJSON(t, rec)
	if body["path"] != canonicalRoot {
		t.Errorf("path = %q, want %q", body["path"], canonicalRoot)
	}
	if body["parent"] != filepath.Dir(canonicalRoot) {
		t.Errorf("parent = %q, want %q", body["parent"], filepath.Dir(canonicalRoot))
	}
	directories, ok := body["directories"].([]any)
	if !ok || len(directories) != 1 {
		t.Fatalf("directories = %#v, want one directory", body["directories"])
	}
	entry, ok := directories[0].(map[string]any)
	if !ok || entry["path"] != filepath.Join(canonicalRoot, "alpha") || entry["name"] != "alpha" {
		t.Errorf("directory entry = %#v, want alpha", directories[0])
	}

	rec = doJSON(t, router, "GET", "/api/v1/jobs/local-directories?path="+root+"&hidden=true", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("list hidden local directories status = %d, body = %s", rec.Code, rec.Body.String())
	}
	directories, ok = decodeJSON(t, rec)["directories"].([]any)
	if !ok || len(directories) != 2 {
		t.Errorf("directories with hidden = %#v, want two directories", directories)
	}
}

// 空 path 从服务进程用户的 Home 目录开始，供首次打开目录选择器使用。
func TestListLocalDirectoriesAPIDefaultsToHome(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	rec := doJSON(t, router, "GET", "/api/v1/jobs/local-directories", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("list default local directory status = %d, body = %s", rec.Code, rec.Body.String())
	}
	canonicalHome, err := filepath.EvalSymlinks(home)
	if err != nil {
		t.Fatalf("resolve home: %v", err)
	}
	if path := decodeJSON(t, rec)["path"]; path != canonicalHome {
		t.Errorf("default path = %q, want %q", path, canonicalHome)
	}
}

// 新建目录只能落在当前浏览目录的直接子项，不能通过名称跨目录写入。
func TestCreateLocalDirectoryAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	root := t.TempDir()
	body := fmt.Sprintf(`{"path": %q, "name": "new-folder"}`, root)
	rec := doJSON(t, router, "POST", "/api/v1/jobs/local-directories", body)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create local directory status = %d, body = %s", rec.Code, rec.Body.String())
	}
	created := filepath.Join(root, "new-folder")
	if info, err := os.Stat(created); err != nil || !info.IsDir() {
		t.Fatalf("created directory = %v, %v; want directory", info, err)
	}

	rec = doJSON(t, router, "POST", "/api/v1/jobs/local-directories", fmt.Sprintf(`{"path": %q, "name": "../escape"}`, root))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("create escaped directory status = %d, want %d", rec.Code, http.StatusBadRequest)
	}
}

// waitForRunState 轮询 status 直到进入期望状态，返回最终响应。
func waitForRunState(t *testing.T, router testRouter, jobID string, want ...job.RunState) map[string]any {
	t.Helper()
	wantStr := make([]string, 0, len(want))
	for _, w := range want {
		wantStr = append(wantStr, string(w))
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		rec := doJSON(t, router, "GET", "/api/v1/jobs/"+jobID+"/status", "")
		if rec.Code == http.StatusOK {
			body := decodeJSON(t, rec)
			state, _ := body["state"].(string)
			if slices.Contains(wantStr, state) {
				return body
			}
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("job %s did not reach state %v in time", jobID, wantStr)
	return nil
}

// 完整生命周期：创建 → 读取 → 列表 → 部分更新 → 删除；
// Job 从未运行时 status 为 idle。
func TestJobLifecycleAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "NAS WebDAV", true)
	payload, _ := jobPayload(t, "Photos", sourceID, "copy", true)

	rec := doJSON(t, router, "POST", "/api/v1/jobs", payload)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST status = %d, body = %s", rec.Code, rec.Body.String())
	}
	created := decodeJSON(t, rec)
	id, _ := created["id"].(string)
	if id == "" {
		t.Fatalf("created job has no id: %s", rec.Body.String())
	}
	if created["kind"] != "file" || created["enabled"] != true {
		t.Errorf("create defaults wrong: %s", rec.Body.String())
	}
	config, _ := created["config"].(map[string]any)
	if config == nil {
		t.Fatalf("created job has no config: %s", rec.Body.String())
	}
	if config["remote_root"] != "/photos" || config["mode"] != "copy" {
		t.Errorf("config = %v, want remote_root /photos mode copy", config)
	}
	include, _ := config["include"].([]any)
	if len(include) != 1 || include[0] != "**/*.jpg" {
		t.Errorf("include = %v, want [**/*.jpg]", config["include"])
	}
	if created["created_at"] == "" || created["updated_at"] == "" {
		t.Errorf("missing timestamps: %s", rec.Body.String())
	}

	// GET 单个与列表。
	rec = doJSON(t, router, "GET", "/api/v1/jobs/"+id, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET status = %d", rec.Code)
	}
	rec = doJSON(t, router, "GET", "/api/v1/jobs", "")
	list := decodeJSON(t, rec)
	jobs, _ := list["jobs"].([]any)
	if len(jobs) != 1 {
		t.Fatalf("list length = %d, want 1", len(jobs))
	}

	// 从未运行：status 为 idle。
	rec = doJSON(t, router, "GET", "/api/v1/jobs/"+id+"/status", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status code = %d", rec.Code)
	}
	status := decodeJSON(t, rec)
	if status["state"] != string(job.RunIdle) {
		t.Errorf("initial status = %v, want idle", status["state"])
	}

	// PATCH：改 config（mode + include 整体替换）/ 禁用，其余保留。
	patchConfig := fmt.Sprintf(`{"config": {"source_id": %q, "remote_root": "/photos", "local_root": %q, "mode": "mirror", "include": ["docs/**"], "exclude": []}, "enabled": false}`,
		sourceID, config["local_root"])
	rec = doJSON(t, router, "PATCH", "/api/v1/jobs/"+id, patchConfig)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH status = %d, body = %s", rec.Code, rec.Body.String())
	}
	updated := decodeJSON(t, rec)
	updatedConfig, _ := updated["config"].(map[string]any)
	if updatedConfig == nil || updatedConfig["mode"] != "mirror" || updated["enabled"] != false {
		t.Errorf("patched fields wrong: %s", rec.Body.String())
	}
	if updated["name"] != "Photos" {
		t.Errorf("patched name changed unexpectedly: %s", rec.Body.String())
	}
	patchedInclude, _ := updatedConfig["include"].([]any)
	if len(patchedInclude) != 1 || patchedInclude[0] != "docs/**" {
		t.Errorf("patched include = %v, want [docs/**]", updatedConfig["include"])
	}

	// DELETE 后 GET 与 status 均 404。
	rec = doJSON(t, router, "DELETE", "/api/v1/jobs/"+id, "")
	if rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE status = %d, want 204", rec.Code)
	}
	if rec := doJSON(t, router, "GET", "/api/v1/jobs/"+id, ""); rec.Code != http.StatusNotFound {
		t.Errorf("GET after delete status = %d, want 404", rec.Code)
	}
	if rec := doJSON(t, router, "GET", "/api/v1/jobs/"+id+"/status", ""); rec.Code != http.StatusNotFound {
		t.Errorf("status after delete = %d, want 404", rec.Code)
	}
}

// 非法输入返回 400：空白名、未知 mode、不存在的 Source、
// 不存在的 LocalRoot、坏 JSON。
func TestJobCreateValidationAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	root := filepath.ToSlash(t.TempDir())
	fileBody := func(name, sourceID, localRoot, mode string) string {
		return fmt.Sprintf(`{"name": %q, "kind": "file", "config": {"source_id": %q, "remote_root": "/", "local_root": %q, "mode": %q}}`,
			name, sourceID, localRoot, mode)
	}

	for name, body := range map[string]string{
		"blank name":       fileBody(" ", "src_x", root, "copy"),
		"bad mode":         fileBody("x", "src_x", root, "sync"),
		"missing source":   fileBody("x", "src_missing", root, "copy"),
		"missing location": fileBody("x", "src_x", "/nonexistent/dir", "copy"),
		"unsupported kind": `{"name": "git", "kind": "git", "config": {}}`,
		"bad json":         `{`,
	} {
		rec := doJSON(t, router, "POST", "/api/v1/jobs", body)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status = %d, want 400, body = %s", name, rec.Code, rec.Body.String())
		}
		if !strings.Contains(rec.Body.String(), "error") {
			t.Errorf("%s: body has no error field: %s", name, rec.Body.String())
		}
	}
}

// kind=git 是预留占位：创建显式返回 400 与「不支持」文案，且不落库
// （P1「Git 只显示规划中，不能创建任务」的 API 侧验收）。
func TestJobCreateGitUnsupportedAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	rec := doJSON(t, router, "POST", "/api/v1/jobs", `{"name": "Repo", "kind": "git", "config": {}}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("create kind=git status = %d, want 400, body = %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "not supported") || !strings.Contains(rec.Body.String(), "git") {
		t.Errorf("create kind=git body lacks unsupported copy: %s", rec.Body.String())
	}
	// 被拒的创建不得留下任何任务。
	if rec := doJSON(t, router, "GET", "/api/v1/jobs", ""); rec.Code != http.StatusOK {
		t.Fatalf("list status = %d, want 200", rec.Code)
	} else if strings.Contains(rec.Body.String(), "Repo") {
		t.Errorf("rejected git job persisted: %s", rec.Body.String())
	}
}

// name 大小写不敏感冲突返回 409。
func TestJobDuplicateNameAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	payload, _ := jobPayload(t, "Backup", sourceID, "copy", true)
	if rec := doJSON(t, router, "POST", "/api/v1/jobs", payload); rec.Code != http.StatusCreated {
		t.Fatalf("first POST status = %d, body = %s", rec.Code, rec.Body.String())
	}
	dup, _ := jobPayload(t, "backup", sourceID, "copy", true)
	rec := doJSON(t, router, "POST", "/api/v1/jobs", dup)
	if rec.Code != http.StatusConflict {
		t.Fatalf("duplicate POST status = %d, want 409, body = %s", rec.Code, rec.Body.String())
	}
}

// 未知 ID 的 CRUD 与 run / status 均 404。
func TestJobNotFoundAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	for _, tc := range []struct {
		method, path string
	}{
		{"GET", "/api/v1/jobs/job_missing"},
		{"PATCH", "/api/v1/jobs/job_missing"},
		{"DELETE", "/api/v1/jobs/job_missing"},
		{"POST", "/api/v1/jobs/job_missing/run"},
		{"GET", "/api/v1/jobs/job_missing/status"},
	} {
		rec := doJSON(t, router, tc.method, tc.path, "{}")
		if rec.Code != http.StatusNotFound {
			t.Errorf("%s %s status = %d, want 404", tc.method, tc.path, rec.Code)
		}
	}
}

// LocalRoot 与现有 Job 重叠（相等或父子嵌套）返回 409。
func TestJobRootOverlapAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	first, root := jobPayload(t, "A", sourceID, "copy", true)
	if rec := doJSON(t, router, "POST", "/api/v1/jobs", first); rec.Code != http.StatusCreated {
		t.Fatalf("first POST status = %d, body = %s", rec.Code, rec.Body.String())
	}

	// 相同 root。
	same := fmt.Sprintf(`{"name": "B", "kind": "file", "config": {"source_id": %q, "remote_root": "/", "local_root": %q, "mode": "copy"}}`, sourceID, root)
	if rec := doJSON(t, router, "POST", "/api/v1/jobs", same); rec.Code != http.StatusConflict {
		t.Errorf("same root status = %d, want 409, body = %s", rec.Code, rec.Body.String())
	}

	// 子目录。
	nested := filepath.ToSlash(filepath.Join(root, "sub"))
	if err := os.MkdirAll(nested, 0o755); err != nil {
		t.Fatalf("mkdir nested: %v", err)
	}
	nestedBody := fmt.Sprintf(`{"name": "C", "kind": "file", "config": {"source_id": %q, "remote_root": "/", "local_root": %q, "mode": "copy"}}`, sourceID, nested)
	if rec := doJSON(t, router, "POST", "/api/v1/jobs", nestedBody); rec.Code != http.StatusConflict {
		t.Errorf("nested root status = %d, want 409", rec.Code)
	}
}

// 手动运行：202 + run_id，状态收敛为 succeeded，统计字段齐备。
func TestJobRunSuccessAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	payload, _ := jobPayload(t, "Empty", sourceID, "copy", true)
	rec := doJSON(t, router, "POST", "/api/v1/jobs", payload)
	jobID, _ := decodeJSON(t, rec)["id"].(string)

	rec = doJSON(t, router, "POST", "/api/v1/jobs/"+jobID+"/run", "")
	if rec.Code != http.StatusAccepted {
		t.Fatalf("run status = %d, want 202, body = %s", rec.Code, rec.Body.String())
	}
	runBody := decodeJSON(t, rec)
	runID, _ := runBody["run_id"].(string)
	if runID == "" {
		t.Fatalf("run response missing run_id: %s", rec.Body.String())
	}
	if runBody["state"] != string(job.RunRunning) {
		t.Errorf("run state = %v, want running", runBody["state"])
	}

	final := waitForRunState(t, router, jobID, job.RunSucceeded, job.RunFailed)
	if final["state"] != string(job.RunSucceeded) {
		t.Fatalf("final state = %v (%v), want succeeded", final["state"], final["error"])
	}
	if final["run_id"] != runID {
		t.Errorf("status run_id = %v, want %v", final["run_id"], runID)
	}
	result, ok := final["result"].(map[string]any)
	if !ok {
		t.Fatalf("status missing result object: %v", final)
	}
	for _, field := range []string{
		"files_total", "files_created", "files_updated", "files_deleted", "files_skipped", "bytes_transferred",
	} {
		if _, has := result[field]; !has {
			t.Errorf("result missing %s: %v", field, result)
		}
	}
	if finishedAt, _ := final["finished_at"].(string); finishedAt == "" {
		t.Error("finished run missing finished_at")
	}
}

// Job 禁用与 Source 禁用时 Run 均 409。
func TestJobRunRejectedWhenDisabledAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})

	enabledSource := createSourceViaAPI(t, router, "Live", true)
	disabledSource := createSourceViaAPI(t, router, "Sleeping", false)

	payload, _ := jobPayload(t, "DisabledJob", enabledSource, "copy", false)
	rec := doJSON(t, router, "POST", "/api/v1/jobs", payload)
	disabledJobID, _ := decodeJSON(t, rec)["id"].(string)

	payload, _ = jobPayload(t, "OnDisabledSource", disabledSource, "copy", true)
	rec = doJSON(t, router, "POST", "/api/v1/jobs", payload)
	jobOnDisabledSourceID, _ := decodeJSON(t, rec)["id"].(string)

	rec = doJSON(t, router, "POST", "/api/v1/jobs/"+disabledJobID+"/run", "")
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "disabled") {
		t.Errorf("disabled job run = %d %s, want 409 disabled", rec.Code, rec.Body.String())
	}

	// 禁用 Source 的运行期检查由 File 执行器承担：Start 照常受理，
	// run 收敛为 failed 并携带 source disabled。
	rec = doJSON(t, router, "POST", "/api/v1/jobs/"+jobOnDisabledSourceID+"/run", "")
	if rec.Code != http.StatusAccepted {
		t.Fatalf("run on disabled source = %d %s, want 202", rec.Code, rec.Body.String())
	}
	final := waitForRunState(t, router, jobOnDisabledSourceID, job.RunSucceeded, job.RunFailed)
	if final["state"] != string(job.RunFailed) {
		t.Fatalf("final state = %v, want failed", final["state"])
	}
	if errMsg, _ := final["error"].(string); !strings.Contains(errMsg, "disabled") {
		t.Errorf("error = %q, want containing disabled", errMsg)
	}
}

// 全局单运行：占用中再次触发返回 409；本轮失败时状态为 failed 并带错误。
func TestJobRunConflictAndFailureAPI(t *testing.T) {
	gate := make(chan struct{})
	remote := &gateRemote{gate: gate, err: errors.New("remote exploded")}
	router := newJobRouter(t, remote)
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	payload, _ := jobPayload(t, "Blocked", sourceID, "copy", true)
	rec := doJSON(t, router, "POST", "/api/v1/jobs", payload)
	jobID, _ := decodeJSON(t, rec)["id"].(string)

	// 第一轮启动并停在扫描阶段。
	rec = doJSON(t, router, "POST", "/api/v1/jobs/"+jobID+"/run", "")
	if rec.Code != http.StatusAccepted {
		t.Fatalf("first run status = %d, want 202", rec.Code)
	}
	// 确认进入 running 后再触发第二轮。
	waitForRunState(t, router, jobID, job.RunRunning)

	rec = doJSON(t, router, "POST", "/api/v1/jobs/"+jobID+"/run", "")
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "active") {
		t.Errorf("second run = %d %s, want 409 active", rec.Code, rec.Body.String())
	}

	// 释放 gate：扫描失败 → 本轮 failed，错误可见。
	close(gate)
	final := waitForRunState(t, router, jobID, job.RunSucceeded, job.RunFailed)
	if final["state"] != string(job.RunFailed) {
		t.Fatalf("final state = %v, want failed", final["state"])
	}
	if errMsg, _ := final["error"].(string); !strings.Contains(errMsg, "remote exploded") {
		t.Errorf("error = %q, want containing remote exploded", errMsg)
	}
}

// 运行中的 Job 拒绝修改与删除（409）：旧 mapping 的传输可能仍在
// 推进 metadata，与配置变更/删除交叉会产生状态竞争；运行结束后恢复。
func TestJobRunningRejectsUpdateAndDeleteAPI(t *testing.T) {
	gate := make(chan struct{})
	router := newJobRouter(t, &gateRemote{gate: gate})
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	payload, _ := jobPayload(t, "InFlight", sourceID, "copy", true)
	rec := doJSON(t, router, "POST", "/api/v1/jobs", payload)
	jobID, _ := decodeJSON(t, rec)["id"].(string)

	if rec := doJSON(t, router, "POST", "/api/v1/jobs/"+jobID+"/run", ""); rec.Code != http.StatusAccepted {
		t.Fatalf("run status = %d, want 202", rec.Code)
	}
	waitForRunState(t, router, jobID, job.RunRunning)

	if rec := doJSON(t, router, "PATCH", "/api/v1/jobs/"+jobID, `{"name": "Renamed"}`); rec.Code != http.StatusConflict {
		t.Errorf("PATCH running job = %d %s, want 409", rec.Code, rec.Body.String())
	}
	if rec := doJSON(t, router, "DELETE", "/api/v1/jobs/"+jobID, ""); rec.Code != http.StatusConflict {
		t.Errorf("DELETE running job = %d %s, want 409", rec.Code, rec.Body.String())
	}

	// 运行结束（gate 释放 → 扫描失败）后恢复可改可删。
	close(gate)
	waitForRunState(t, router, jobID, job.RunSucceeded, job.RunFailed)
	if rec := doJSON(t, router, "PATCH", "/api/v1/jobs/"+jobID, `{"name": "Renamed"}`); rec.Code != http.StatusOK {
		t.Errorf("PATCH after run = %d %s, want 200", rec.Code, rec.Body.String())
	}
	if rec := doJSON(t, router, "DELETE", "/api/v1/jobs/"+jobID, ""); rec.Code != http.StatusNoContent {
		t.Errorf("DELETE after run = %d, want 204", rec.Code)
	}
}

// 被 Job 引用的 Source 拒绝修改 endpoint（409）：新 endpoint 可能指向
// 另一个合法远端，Mirror 下轮会把既有 managed 文件全部误判为远端消失。
// 同值 PATCH 与改名不受影响；解除引用后可改。
func TestSourceEndpointChangeGuardAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "InUse", true)
	payload, _ := jobPayload(t, "Holder", sourceID, "mirror", true)
	rec := doJSON(t, router, "POST", "/api/v1/jobs", payload)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create job status = %d, body = %s", rec.Code, rec.Body.String())
	}

	rec = doJSON(t, router, "PATCH", "/api/v1/sources/"+sourceID, `{"config": {"endpoint": "https://other.example.com/dav"}}`)
	if rec.Code != http.StatusConflict {
		t.Errorf("endpoint change on referenced source = %d %s, want 409", rec.Code, rec.Body.String())
	}

	// 同值 PATCH（幂等更新）允许。
	rec = doJSON(t, router, "PATCH", "/api/v1/sources/"+sourceID, `{"config": {"endpoint": "https://dav.example.com"}}`)
	if rec.Code != http.StatusOK {
		t.Errorf("same-endpoint PATCH = %d %s, want 200", rec.Code, rec.Body.String())
	}
	// username 同属 WebDAV remote identity：变更同样 409。
	rec = doJSON(t, router, "PATCH", "/api/v1/sources/"+sourceID, `{"config": {"endpoint": "https://dav.example.com", "username": "other"}}`)
	if rec.Code != http.StatusConflict {
		t.Errorf("username change on referenced source = %d %s, want 409", rec.Code, rec.Body.String())
	}
	// secret rotation 始终允许。
	rec = doJSON(t, router, "PATCH", "/api/v1/sources/"+sourceID, `{"credentials": {"password": "ROTATED_SECRET"}}`)
	if rec.Code != http.StatusOK {
		t.Errorf("secret rotation on referenced source = %d %s, want 200", rec.Code, rec.Body.String())
	}
	// 改名允许。
	rec = doJSON(t, router, "PATCH", "/api/v1/sources/"+sourceID, `{"name": "Renamed"}`)
	if rec.Code != http.StatusOK {
		t.Errorf("name PATCH = %d, want 200", rec.Code)
	}

	// 删除 Job 解除引用后，endpoint 可改。
	jobID, _ := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/jobs", ""))["jobs"].([]any)[0].(map[string]any)["id"].(string)
	if rec := doJSON(t, router, "DELETE", "/api/v1/jobs/"+jobID, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("delete job = %d, want 204", rec.Code)
	}
	rec = doJSON(t, router, "PATCH", "/api/v1/sources/"+sourceID, `{"config": {"endpoint": "https://other.example.com/dav"}}`)
	if rec.Code != http.StatusOK {
		t.Errorf("endpoint change after unreference = %d %s, want 200", rec.Code, rec.Body.String())
	}
}

// contentRemote 提供可成功下载的远端文件（内容按路径预置）。
type contentRemote struct {
	content map[string]string
}

func (r *contentRemote) Stat(ctx context.Context, path string) (source.FileInfo, error) {
	return source.FileInfo{Path: path, IsDir: true}, nil
}

func (r *contentRemote) List(ctx context.Context, path string, opts source.ListOptions) (source.FilePage, error) {
	if path != "/photos" {
		return source.FilePage{}, nil
	}
	files := make([]source.FileInfo, 0, len(r.content))
	for p, c := range r.content {
		files = append(files, source.FileInfo{
			Path: p,
			Fingerprint: source.Fingerprint{
				Size:       int64(len(c)),
				ModifiedAt: time.Unix(1757879400, 0).UTC(),
				ETag:       `"` + p + `"`,
			},
		})
	}
	return source.FilePage{Entries: files}, nil
}

func (r *contentRemote) Open(ctx context.Context, path string) (io.ReadCloser, error) {
	c, ok := r.content[path]
	if !ok {
		return nil, errors.New("no such remote file " + path)
	}
	return io.NopCloser(strings.NewReader(c)), nil
}

func (r *contentRemote) Close() error {
	return nil
}

// createJobWithSchedule 经 API 创建带 schedule 的 Job 并返回 ID 与响应体。
func createJobWithSchedule(t *testing.T, router testRouter, name, sourceID, scheduleJSON string) (string, map[string]any) {
	t.Helper()
	payload, _ := jobPayload(t, name, sourceID, "copy", true)
	body := strings.TrimSuffix(payload, "}") + `,"schedule": ` + scheduleJSON + `}`
	rec := doJSON(t, router, "POST", "/api/v1/jobs", body)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create scheduled job status = %d, body = %s", rec.Code, rec.Body.String())
	}
	created := decodeJSON(t, rec)
	id, _ := created["id"].(string)
	if id == "" {
		t.Fatalf("created job has no id: %s", rec.Body.String())
	}
	return id, created
}

// schedule 是 discriminated object：创建时输出 interval / cron / manual，
// PATCH 原子替换，非法输入 400。
func TestJobScheduleAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "NAS", true)

	// 创建 interval Job。
	id, created := createJobWithSchedule(t, router, "Scheduled", sourceID, `{"type": "interval", "every": "30m"}`)
	schedule, _ := created["schedule"].(map[string]any)
	if schedule["type"] != "interval" || schedule["every"] != "30m" {
		t.Fatalf("created schedule = %v, want interval 30m", schedule)
	}

	// GET 往返 schedule（持久化）。
	got := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/jobs/"+id, ""))
	schedule, _ = got["schedule"].(map[string]any)
	if schedule["type"] != "interval" || schedule["every"] != "30m" {
		t.Fatalf("persisted schedule = %v, want interval 30m", schedule)
	}

	// PATCH 替换为 cron。
	rec := doJSON(t, router, "PATCH", "/api/v1/jobs/"+id,
		`{"schedule": {"type": "cron", "expression": "0 3 * * *"}}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH schedule status = %d, body = %s", rec.Code, rec.Body.String())
	}
	updated := decodeJSON(t, rec)
	schedule, _ = updated["schedule"].(map[string]any)
	if schedule["type"] != "cron" || schedule["expression"] != "0 3 * * *" {
		t.Fatalf("patched schedule = %v, want cron expression", schedule)
	}
	if _, exists := schedule["timezone"]; exists {
		t.Fatalf("patched schedule = %v, timezone must not be exposed", schedule)
	}

	// 非法 schedule → 400。
	rec = doJSON(t, router, "PATCH", "/api/v1/jobs/"+id, `{"schedule": {"type": "interval", "every": "10s"}}`)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("invalid schedule PATCH = %d %s, want 400", rec.Code, rec.Body.String())
	}
	// schedule 缺省（创建）→ manual。
	plain, _ := jobPayload(t, "Plain", sourceID, "copy", true)
	created2 := decodeJSON(t, doJSON(t, router, "POST", "/api/v1/jobs", plain))
	schedule, _ = created2["schedule"].(map[string]any)
	if schedule["type"] != "manual" {
		t.Errorf("default schedule = %v, want manual", schedule)
	}
}

// schedule discriminated union 严格校验：不属于该类型的互斥字段、
// 缺失的必填字段与未知类型一律 400，而不是被静默丢弃或归一。
func TestJobScheduleUnionStrictnessAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	id, _ := createJobWithSchedule(t, router, "Union", sourceID, `{"type": "interval", "every": "30m"}`)

	cases := []struct {
		name     string
		schedule string
	}{
		{"manual with expression", `{"type": "manual", "expression": "0 3 * * *"}`},
		{"once with timezone", `{"type": "once", "at": "2026-09-20T03:00:00Z", "timezone": "Asia/Singapore"}`},
		{"once missing at", `{"type": "once"}`},
		{"interval with expression", `{"type": "interval", "every": "30m", "expression": "0 3 * * *"}`},
		{"cron missing expression", `{"type": "cron", "timezone": "UTC"}`},
		{"unknown type", `{"type": "fortnightly", "every": "30m"}`},
	}
	for _, tc := range cases {
		body := `{"name": "Renamed", "schedule": ` + tc.schedule + `}`
		if rec := doJSON(t, router, "PATCH", "/api/v1/jobs/"+id, body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: PATCH status = %d %s, want 400", tc.name, rec.Code, rec.Body.String())
		}
	}
	// 被 400 拒绝的 PATCH 不改变现有配置。
	got := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/jobs/"+id, ""))
	schedule, _ := got["schedule"].(map[string]any)
	if schedule["type"] != "interval" || schedule["every"] != "30m" {
		t.Errorf("schedule after rejected PATCHes = %v, want interval 30m kept", schedule)
	}
	if got["name"] == "Renamed" {
		t.Errorf("name after rejected PATCHes = %v, want unchanged", got["name"])
	}
}

// GET /api/v1/runs/:id/items 对不存在的 run 返回 404：明细为空的
// 真实 run 与不存在的 run 语义可区分。
func TestRunItemsUnknownRunAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	rec := doJSON(t, router, "GET", "/api/v1/runs/run_missing/items", "")
	if rec.Code != http.StatusNotFound {
		t.Errorf("items of unknown run = %d %s, want 404", rec.Code, rec.Body.String())
	}
}

// runItemDTO.detail 是领域扩展字段的原始 JSON 透传：oci 明细的
// registry / platform_results 原样可见；无扩展字段的明细（file 领域）
// 省略该键——公共层不做领域解释。
func TestRunItemDTODetailPassthrough(t *testing.T) {
	ociDetail := `{"src":"nginx:1.27","registry":"docker.cnb.cool","status":"success","platform_results":[{"platform":"linux/amd64","status":"success"}]}`
	data, err := json.Marshal(toRunItemDTO(job.RunItem{
		ID:     7,
		RunID:  "run-1",
		Target: "docker.cnb.cool/lzwang/nginx:1.27",
		Action: "copy",
		Status: job.ItemSucceeded,
		Bytes:  1024,
		Detail: json.RawMessage(ociDetail),
	}))
	if err != nil {
		t.Fatalf("marshal dto: %v", err)
	}
	var got map[string]any
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatalf("unmarshal dto: %v", err)
	}
	detail, _ := got["detail"].(map[string]any)
	if detail == nil {
		t.Fatalf("oci item dto missing detail: %s", data)
	}
	if detail["registry"] != "docker.cnb.cool" || detail["src"] != "nginx:1.27" {
		t.Errorf("detail registry/src = %v, want raw passthrough", detail)
	}
	platforms, _ := detail["platform_results"].([]any)
	if len(platforms) != 1 {
		t.Fatalf("detail platform_results = %v, want 1 entry", detail["platform_results"])
	}
	platform, _ := platforms[0].(map[string]any)
	if platform["platform"] != "linux/amd64" {
		t.Errorf("platform = %v, want linux/amd64", platform)
	}

	// 无扩展字段（file 领域明细）：detail 键省略。
	data, err = json.Marshal(toRunItemDTO(job.RunItem{
		ID:     8,
		RunID:  "run-1",
		Target: "a.jpg",
		Action: job.ItemCreate,
		Status: job.ItemSucceeded,
	}))
	if err != nil {
		t.Fatalf("marshal dto: %v", err)
	}
	if strings.Contains(string(data), "detail") {
		t.Errorf("file item dto should omit detail: %s", data)
	}
}

// Runner 正在关闭时的运行触发映射为 503：优雅关闭期间拒绝新运行。
func TestHandleRunErrorShuttingDown(t *testing.T) {
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	handleRunError(c, job.ErrShuttingDown)
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("shutting down run error = %d %s, want 503", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "shutting down") {
		t.Errorf("body = %s, want mentioning shutting down", rec.Body.String())
	}
}

// interval Job 的 status 附带 next_run_at；manual Job 不输出。
func TestJobStatusNextRunAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "NAS", true)

	intervalID, _ := createJobWithSchedule(t, router, "Interval", sourceID, `{"type": "interval", "every": "30m"}`)
	body := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/jobs/"+intervalID+"/status", ""))
	if next, _ := body["next_run_at"].(string); next == "" {
		t.Errorf("interval job status missing next_run_at: %v", body)
	}

	manual, _ := jobPayload(t, "Manual", sourceID, "copy", true)
	manualID, _ := decodeJSON(t, doJSON(t, router, "POST", "/api/v1/jobs", manual))["id"].(string)
	body = decodeJSON(t, doJSON(t, router, "GET", "/api/v1/jobs/"+manualID+"/status", ""))
	if _, has := body["next_run_at"]; has {
		t.Errorf("manual job status should omit next_run_at: %v", body)
	}
}

// /runs 全局历史：手动运行产生 trigger=manual 的持久化 run，
// 列表 / 详情 / 明细与 job_id 过滤可用，未知 run 404。
func TestRunsAPI(t *testing.T) {
	remote := &contentRemote{content: map[string]string{"/photos/a.jpg": "v1"}}
	router := newJobRouter(t, remote)
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	payload, _ := jobPayload(t, "History", sourceID, "copy", true)
	jobID, _ := decodeJSON(t, doJSON(t, router, "POST", "/api/v1/jobs", payload))["id"].(string)

	if rec := doJSON(t, router, "POST", "/api/v1/jobs/"+jobID+"/run", ""); rec.Code != http.StatusAccepted {
		t.Fatalf("run status = %d, want 202", rec.Code)
	}
	waitForRunState(t, router, jobID, job.RunSucceeded)

	// 列表（job_id 过滤）：trigger / status / job_name / 统计齐备。
	rec := doJSON(t, router, "GET", "/api/v1/runs?job_id="+jobID, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("list runs status = %d", rec.Code)
	}
	list := decodeJSON(t, rec)
	total, _ := list["total"].(float64)
	if total != 1 {
		t.Fatalf("runs total = %v, want 1", total)
	}
	runs, _ := list["runs"].([]any)
	run, _ := runs[0].(map[string]any)
	runID, _ := run["id"].(string)
	if run["job_id"] != jobID || run["job_name"] != "History" || run["job_kind"] != "file" ||
		run["trigger"] != "manual" || run["status"] != "succeeded" {
		t.Fatalf("run summary = %v, want manual/succeeded with job name", run)
	}
	if _, has := run["result"]; !has {
		t.Errorf("run summary missing result: %v", run)
	}

	// 详情与 id 一致。
	detail := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/runs/"+runID, ""))
	if detail["id"] != runID || detail["status"] != "succeeded" {
		t.Errorf("run detail = %v, want succeeded %s", detail, runID)
	}

	// 明细：1 个 create 条目。
	items := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/runs/"+runID+"/items", ""))
	itemTotal, _ := items["total"].(float64)
	if itemTotal != 1 {
		t.Fatalf("items total = %v, want 1", itemTotal)
	}
	entry, _ := items["items"].([]any)[0].(map[string]any)
	if entry["target"] != "a.jpg" || entry["action"] != "create" || entry["status"] != "succeeded" {
		t.Errorf("run item = %v, want succeeded create a.jpg", entry)
	}
	// file 领域明细无扩展字段：detail 键不出现在 HTTP 响应。
	if _, has := entry["detail"]; has {
		t.Errorf("file run item should omit detail: %v", entry)
	}

	// 未知 run 与非法参数。
	if rec := doJSON(t, router, "GET", "/api/v1/runs/run_missing", ""); rec.Code != http.StatusNotFound {
		t.Errorf("missing run = %d, want 404", rec.Code)
	}
	for _, q := range []string{"from=invalid", "until=invalid", "from=2026-12-01T00:00:00Z&until=2026-11-01T00:00:00Z"} {
		if rec := doJSON(t, router, "GET", "/api/v1/runs?"+q, ""); rec.Code != http.StatusBadRequest {
			t.Errorf("filter %s: status %d", q, rec.Code)
		}
	}
	if rec := doJSON(t, router, "GET", "/api/v1/runs?status=queued", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("invalid status filter = %d, want 400", rec.Code)
	}
	if rec := doJSON(t, router, "GET", "/api/v1/runs?limit=0", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("limit 0 = %d, want 400", rec.Code)
	}
	if rec := doJSON(t, router, "GET", "/api/v1/runs?limit=999", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("limit 999 = %d, want 400", rec.Code)
	}
}

// 全局并发已满：手动触发其他 Job 返回 409（同 Job 仍为 409 active）。
func TestJobRunConcurrencyLimitAPI(t *testing.T) {
	gate := make(chan struct{})
	router := newJobRouter(t, &gateRemote{gate: gate})
	sourceID := createSourceViaAPI(t, router, "NAS", true)

	// 默认全局并发为 2（已决 R12）：前两个任务同时受理，第三个撞上限。
	first, _ := jobPayload(t, "First", sourceID, "copy", true)
	firstID, _ := decodeJSON(t, doJSON(t, router, "POST", "/api/v1/jobs", first))["id"].(string)
	second, _ := jobPayload(t, "Second", sourceID, "copy", true)
	secondID, _ := decodeJSON(t, doJSON(t, router, "POST", "/api/v1/jobs", second))["id"].(string)
	third, _ := jobPayload(t, "Third", sourceID, "copy", true)
	thirdID, _ := decodeJSON(t, doJSON(t, router, "POST", "/api/v1/jobs", third))["id"].(string)

	if rec := doJSON(t, router, "POST", "/api/v1/jobs/"+firstID+"/run", ""); rec.Code != http.StatusAccepted {
		t.Fatalf("first run = %d, want 202", rec.Code)
	}
	waitForRunState(t, router, firstID, job.RunRunning)
	if rec := doJSON(t, router, "POST", "/api/v1/jobs/"+secondID+"/run", ""); rec.Code != http.StatusAccepted {
		t.Fatalf("second run = %d, want 202 at default capacity 2", rec.Code)
	}
	waitForRunState(t, router, secondID, job.RunRunning)

	rec := doJSON(t, router, "POST", "/api/v1/jobs/"+thirdID+"/run", "")
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "concurrency") {
		t.Errorf("run at capacity = %d %s, want 409 concurrency", rec.Code, rec.Body.String())
	}

	close(gate)
	waitForRunState(t, router, firstID, job.RunSucceeded, job.RunFailed)
	waitForRunState(t, router, secondID, job.RunSucceeded, job.RunFailed)
}

// 被 Job 引用的 Source 删除返回 409；Job 删除后可正常删除 Source。
func TestSourceDeleteBlockedByJobAPI(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	sourceID := createSourceViaAPI(t, router, "InUse", true)
	payload, _ := jobPayload(t, "Holder", sourceID, "copy", true)
	rec := doJSON(t, router, "POST", "/api/v1/jobs", payload)
	jobID, _ := decodeJSON(t, rec)["id"].(string)

	rec = doJSON(t, router, "DELETE", "/api/v1/sources/"+sourceID, "")
	if rec.Code != http.StatusConflict {
		t.Fatalf("delete referenced source = %d, want 409, body = %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "sync job") {
		t.Errorf("conflict body should mention sync jobs: %s", rec.Body.String())
	}

	if rec := doJSON(t, router, "DELETE", "/api/v1/jobs/"+jobID, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("delete job status = %d, want 204", rec.Code)
	}
	if rec := doJSON(t, router, "DELETE", "/api/v1/sources/"+sourceID, ""); rec.Code != http.StatusNoContent {
		t.Errorf("delete unreferenced source = %d, want 204", rec.Code)
	}
}

// 手动停止端点的稳定语义：未知 run 404、已终态 409（附当前状态）、
// 运行中 202（重复取消幂等 202）、read scope 403；取消后 run 历史
// 记 canceled，status=canceled 过滤可查询。
func TestCancelRunAPI(t *testing.T) {
	gate := make(chan struct{})
	router := newJobRouter(t, &gateRemote{gate: gate})
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	payload, _ := jobPayload(t, "Stoppable", sourceID, "copy", true)
	jobID, _ := decodeJSON(t, doJSON(t, router, "POST", "/api/v1/jobs", payload))["id"].(string)

	// 未知 run：404。
	if rec := doJSON(t, router, "POST", "/api/v1/runs/run_missing/cancel", ""); rec.Code != http.StatusNotFound {
		t.Errorf("cancel unknown run = %d, want 404", rec.Code)
	}

	// 启动并卡在扫描阶段（gate 未放行）。
	rec := doJSON(t, router, "POST", "/api/v1/jobs/"+jobID+"/run", "")
	if rec.Code != http.StatusAccepted {
		t.Fatalf("run status = %d, want 202", rec.Code)
	}
	runID, _ := decodeJSON(t, rec)["run_id"].(string)
	waitForRunState(t, router, jobID, job.RunRunning)

	// read scope token：403（取消与触发同级，要求 run scope）。
	readRaw, _ := createTokenViaAPI(t, router, `{"name": "reader", "scopes": ["read"]}`)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/runs/"+runID+"/cancel", nil)
	req.Header.Set("Authorization", "Bearer "+readRaw)
	rec2 := httptest.NewRecorder()
	router.Engine.ServeHTTP(rec2, req)
	if rec2.Code != http.StatusForbidden {
		t.Errorf("read token cancel = %d, want 403", rec2.Code)
	}

	// 取消：202；立即重复取消仍 active 时幂等 202。取消异步收敛，
	// 第二次请求可能晚于 finalize，此时 409 附 state=canceled 同为
	// 合法契约（下方已终态分支专门锁定该响应形态）。
	rec = doJSON(t, router, "POST", "/api/v1/runs/"+runID+"/cancel", "")
	if rec.Code != http.StatusAccepted {
		t.Fatalf("cancel active run = %d %s, want 202", rec.Code, rec.Body.String())
	}
	rec = doJSON(t, router, "POST", "/api/v1/runs/"+runID+"/cancel", "")
	switch rec.Code {
	case http.StatusAccepted:
	case http.StatusConflict:
		var conflict struct {
			State string `json:"state"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &conflict); err != nil {
			t.Fatalf("decode 409 body %q: %v", rec.Body.String(), err)
		}
		if conflict.State != string(job.RunCanceled) {
			t.Errorf("late cancel 409 state = %q, want %q", conflict.State, job.RunCanceled)
		}
	default:
		t.Fatalf("repeat cancel = %d %s, want 202 or 409", rec.Code, rec.Body.String())
	}

	close(gate)
	status := waitForRunState(t, router, jobID, job.RunCanceled)
	if status["run_id"] != runID {
		t.Errorf("canceled status run_id = %v, want %s", status["run_id"], runID)
	}

	// 已终态：409 附当前状态。
	rec = doJSON(t, router, "POST", "/api/v1/runs/"+runID+"/cancel", "")
	if rec.Code != http.StatusConflict {
		t.Errorf("cancel finished run = %d %s, want 409", rec.Code, rec.Body.String())
	}
	if body := decodeJSON(t, rec); body["state"] != string(job.RunCanceled) {
		t.Errorf("conflict body state = %v, want canceled", body["state"])
	}

	// 历史查询：run 记 canceled；status=canceled 过滤命中。
	detail := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/runs/"+runID, ""))
	if detail["status"] != string(job.RunCanceled) {
		t.Errorf("run detail status = %v, want canceled", detail["status"])
	}
	list := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/runs?job_id="+jobID+"&status=canceled", ""))
	if total, _ := list["total"].(float64); total != 1 {
		t.Errorf("canceled filter total = %v, want 1", list["total"])
	}

	// 取消不破坏 Job 协调位：下一轮正常运行。
	rec = doJSON(t, router, "POST", "/api/v1/jobs/"+jobID+"/run", "")
	if rec.Code != http.StatusAccepted {
		t.Fatalf("rerun after cancel = %d, want 202", rec.Code)
	}
	waitForRunState(t, router, jobID, job.RunSucceeded, job.RunFailed)
}

// gatedOpenRemote List 正常返回，Open 阻塞在 gate 上：构造传输阶段的
// 确定性「运行中」窗口，供进度端点断言在途文件。
type gatedOpenRemote struct {
	list   []source.FileInfo
	gate   chan struct{}
	opened chan struct{}
}

func (r *gatedOpenRemote) Stat(ctx context.Context, path string) (source.FileInfo, error) {
	return source.FileInfo{Path: path, IsDir: true}, nil
}

func (r *gatedOpenRemote) List(ctx context.Context, path string, opts source.ListOptions) (source.FilePage, error) {
	return source.FilePage{Entries: r.list}, nil
}

func (r *gatedOpenRemote) Open(ctx context.Context, path string) (io.ReadCloser, error) {
	select {
	case r.opened <- struct{}{}:
	default:
	}
	select {
	case <-r.gate:
		return io.NopCloser(strings.NewReader("v1")), nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (r *gatedOpenRemote) Close() error { return nil }

// 运行中 run 的实时进度：GET /runs/:id 附 progress（phase / 工作量
// 计数 / 在途文件字节），传输阶段可观察到 transferring 与 active_files；
// 终态后 progress 省略——SQLite 历史是唯一事实来源。
func TestRunProgressAPI(t *testing.T) {
	gate := make(chan struct{})
	opened := make(chan struct{}, 1)
	remote := &gatedOpenRemote{
		list: []source.FileInfo{{
			Path: "/photos/a.jpg",
			Fingerprint: source.Fingerprint{
				Size:       2,
				ModifiedAt: time.Unix(1757879400, 0).UTC(),
				ETag:       `"a.jpg"`,
			},
		}},
		gate:   gate,
		opened: opened,
	}
	router := newJobRouter(t, remote)
	sourceID := createSourceViaAPI(t, router, "NAS", true)
	payload, _ := jobPayload(t, "Live", sourceID, "copy", true)
	jobID, _ := decodeJSON(t, doJSON(t, router, "POST", "/api/v1/jobs", payload))["id"].(string)

	rec := doJSON(t, router, "POST", "/api/v1/jobs/"+jobID+"/run", "")
	runID, _ := decodeJSON(t, rec)["run_id"].(string)

	// 等 run 进入 running，再等到下载已 Open（传输阶段开始）。
	waitForRunState(t, router, jobID, job.RunRunning)
	select {
	case <-opened:
	case <-time.After(5 * time.Second):
		t.Fatal("engine never opened the remote file")
	}

	// 运行中：progress 存在且为 transferring，在途文件带原始字节计数。
	detail := decodeJSON(t, doJSON(t, router, "GET", "/api/v1/runs/"+runID, ""))
	prog, ok := detail["progress"].(map[string]any)
	if !ok {
		t.Fatalf("running run detail missing progress: %v", detail)
	}
	if prog["phase"] != string(syncjob.RunPhaseTransferring) {
		t.Errorf("progress phase = %v, want transferring", prog["phase"])
	}
	files, _ := prog["active_files"].([]any)
	if len(files) != 1 {
		t.Fatalf("active files = %v, want 1", prog["active_files"])
	}
	f0, _ := files[0].(map[string]any)
	if f0["target"] != "a.jpg" || f0["action"] != "create" {
		t.Errorf("active file = %v, want create a.jpg", f0)
	}
	if total, _ := f0["bytes_total"].(float64); total != 2 {
		t.Errorf("bytes_total = %v, want 2 (fingerprint size)", f0["bytes_total"])
	}
	if _, has := f0["bytes_done"]; !has {
		t.Errorf("active file missing bytes_done: %v", f0)
	}
	if _, has := prog["work_total"].(float64); !has {
		t.Errorf("progress missing work_total: %v", prog)
	}

	// 放行完成传输：终态后 progress 省略。
	close(gate)
	waitForRunState(t, router, jobID, job.RunSucceeded)
	detail = decodeJSON(t, doJSON(t, router, "GET", "/api/v1/runs/"+runID, ""))
	if _, has := detail["progress"]; has {
		t.Errorf("finished run still exposes progress: %v", detail["progress"])
	}
	if detail["status"] != string(job.RunSucceeded) {
		t.Errorf("final status = %v, want succeeded", detail["status"])
	}
}

// 使用当前平台原生根目录，macOS/Linux 覆盖 /Users 或 /tmp → /，
// Windows 原生运行时覆盖盘符顶层目录 → drive root。
func TestListLocalDirectoriesAPIRootNavigation(t *testing.T) {
	router := newJobRouter(t, fakeJobRemote{})
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	top := base
	for filepath.Dir(filepath.Dir(top)) != filepath.Dir(top) {
		top = filepath.Dir(top)
	}
	root := filepath.Dir(top)
	for _, requested := range []string{top, root} {
		rec := doJSON(t, router, "GET", "/api/v1/jobs/local-directories?path="+url.QueryEscape(requested), "")
		if rec.Code != http.StatusOK {
			t.Fatalf("list %q = %d: %s", requested, rec.Code, rec.Body.String())
		}
		body := decodeJSON(t, rec)
		if body["path"] != requested {
			t.Fatalf("path = %q; want %q", body["path"], requested)
		}
		if requested == root {
			if _, present := body["parent"]; present {
				t.Fatalf("root response has parent: %#v", body["parent"])
			}
		} else if body["parent"] != root {
			t.Fatalf("top-level parent = %q; want root %q", body["parent"], root)
		}
	}
}
