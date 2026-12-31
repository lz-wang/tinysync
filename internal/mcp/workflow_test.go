package mcp

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/go-containerregistry/pkg/name"
	registrytest "github.com/google/go-containerregistry/pkg/registry"
	"github.com/google/go-containerregistry/pkg/v1/empty"
	"github.com/google/go-containerregistry/pkg/v1/remote"

	"tinysync/internal/auth"
	"tinysync/internal/job"
	"tinysync/internal/oci"
	"tinysync/internal/source"
)

func onlyItem(t *testing.T, result object) object {
	t.Helper()
	items := result["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("want a single item, got %v", result)
	}
	return items[0].(object)
}

func (f fixture) wait(t *testing.T, id string, want job.RunState) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	status, err := f.Runner.Wait(ctx, id)
	check(t, err)
	if status.State != want {
		t.Fatalf("run %s: %+v, want %s", id, status, want)
	}
}

func TestFileAndShareWorkflow(t *testing.T) {
	f := setup(t)
	read, write := f.connect(t, auth.ScopeRead), f.connect(t, auth.ScopeWrite)
	source := onlyItem(t, read.call(t, "list_sources", object{}, ""))
	if source["id"] != f.sourceID || source["config"] != nil {
		t.Fatal(source)
	}
	remote := onlyItem(t, read.call(t, "list_files", object{"source_id": f.sourceID}, ""))
	if remote["download_path"] != "/api/v1/sources/"+f.sourceID+"/files/download?path=%2Freport.txt" {
		t.Fatal(remote)
	}
	dest := t.TempDir()
	cfg := object{"source_id": f.sourceID, "local_root": dest}
	id := write.call(t, "create_job", object{"name": "test", "kind": "file", "config": cfg}, "")["job_id"]
	update := object{"job_id": id, "name": "daily", "schedule": object{"type": "interval", "value": "1h"}}
	write.call(t, "update_job", update, "")
	j := read.call(t, "get_job", object{"job_id": id}, "")
	if j["name"] != "daily" || j["schedule"].(object)["value"] != "1h" || j["config"].(object)["mode"] != "copy" {
		t.Fatal(j)
	}
	if list := read.call(t, "list_jobs", object{"name": "DAI", "kind": "file", "limit": 1}, ""); onlyItem(t, list)["id"] != id {
		t.Fatal(list)
	}
	read.call(t, "list_files", object{"source_id": f.sourceID, "job_id": id}, "INVALID_ARGUMENT")
	read.call(t, "list_files", object{"job_id": id, "path": "/../"}, "INVALID_ARGUMENT")
	write.call(t, "start_job", object{"job_id": id, "src_images": []string{"busybox"}}, "INVALID_ARGUMENT")
	runID := write.call(t, "start_job", object{"job_id": id}, "")["run_id"].(string)
	f.wait(t, runID, job.RunSucceeded)
	if run := read.call(t, "get_run", object{"run_id": runID}, ""); run["state"] != "succeeded" {
		t.Fatal(run)
	}
	if run := onlyItem(t, read.call(t, "list_runs", object{"job_id": id, "status": "succeeded", "from": "2000-01-01T00:00:00Z"}, "")); run["run_id"] != runID {
		t.Fatal(run)
	}
	onlyItem(t, read.call(t, "list_run_items", object{"run_id": runID}, ""))
	write.call(t, "cancel_run", object{"run_id": runID}, "RUN_FINISHED")
	entry := onlyItem(t, read.call(t, "list_files", object{"job_id": id}, ""))
	if entry["managed"] != true {
		t.Fatal(entry)
	}
	found := onlyItem(t, read.call(t, "search_files", object{"job_id": id, "query": "REPORT"}, ""))
	if found["download_path"] != entry["download_path"] || found["path"] != "/report.txt" {
		t.Fatal(found)
	}

	shareArgs := object{"job_id": id, "path": "/report.txt"}
	write.call(t, "create_share", shareArgs, "CONFIRMATION_REQUIRED")
	shareArgs["confirm"] = true
	link := write.call(t, "create_share", shareArgs, "")
	sid := link["id"]
	expiry := time.Now().UTC().Add(time.Hour).Format(time.RFC3339)
	edit := object{"share_id": sid, "name": "reports", "expires_at": expiry}
	write.call(t, "update_share", edit, "CONFIRMATION_REQUIRED")
	edit["confirm"] = true
	changed := write.call(t, "update_share", edit, "")
	if changed["public_path"] != "/shared/reports/report.txt" || changed["expires_at"] != expiry || changed["local_path"] != nil {
		t.Fatal(changed)
	}
	write.call(t, "update_share", object{"share_id": sid, "path": "/", "confirm": true}, "INVALID_ARGUMENT")
	write.call(t, "update_share", object{"share_id": sid, "clear_expires": true, "expires_at": expiry, "confirm": true}, "INVALID_ARGUMENT")
	write.call(t, "update_share", object{"share_id": sid, "enabled": false}, "")
	listed := onlyItem(t, read.call(t, "list_shares", object{}, ""))
	if listed["enabled"] != false || listed["expires_at"] != expiry {
		t.Fatal(listed)
	}
	write.call(t, "update_share", object{"share_id": sid, "enabled": true}, "CONFIRMATION_REQUIRED")
	renewed := write.call(t, "update_share", object{"share_id": sid, "enabled": true, "clear_expires": true, "confirm": true}, "")
	if renewed["enabled"] != true || renewed["expires_at"] != nil || renewed["slug"] != "reports" {
		t.Fatal(renewed)
	}
	write.call(t, "delete_share", object{"share_id": sid}, "")
	write.call(t, "update_share", object{"share_id": sid, "enabled": false}, "NOT_FOUND")
	write.call(t, "delete_job", object{"job_id": id}, "CONFIRMATION_REQUIRED")
	write.call(t, "delete_job", object{"job_id": id, "confirm": true}, "")
	read.call(t, "get_job", object{"job_id": id}, "NOT_FOUND")
	data, err := os.ReadFile(filepath.Join(dest, "report.txt"))
	check(t, err)
	if string(data) != "sample" {
		t.Fatal("synced file changed after deletion")
	}
}

func TestMirrorConfirmation(t *testing.T) {
	f := setup(t)
	c := f.connect(t, auth.ScopeWrite)
	dest := t.TempDir()
	cfg := object{"source_id": f.sourceID, "local_root": dest, "mode": "mirror"}
	args := object{"kind": "file", "name": "mirror", "config": cfg}
	c.call(t, "create_job", args, "CONFIRMATION_REQUIRED")
	args["confirm"] = true
	id := c.call(t, "create_job", args, "")["job_id"]
	c.call(t, "update_job", object{"job_id": id, "config": cfg}, "CONFIRMATION_REQUIRED")
	c.call(t, "update_job", object{"job_id": id, "enabled": false}, "")
	c.call(t, "start_job", object{"job_id": id, "confirm": true}, "JOB_DISABLED")
	c.call(t, "update_job", object{"job_id": id, "enabled": true}, "CONFIRMATION_REQUIRED")
	c.call(t, "update_job", object{"job_id": id, "enabled": true, "confirm": true}, "")
	c.call(t, "update_job", object{"job_id": id, "schedule": object{"type": "interval", "value": "5m"}}, "CONFIRMATION_REQUIRED")
	c.call(t, "start_job", object{"job_id": id}, "CONFIRMATION_REQUIRED")
	if runs := c.call(t, "list_runs", object{}, ""); runs["total"] != float64(0) {
		t.Fatal(runs)
	}
	run := c.call(t, "start_job", object{"job_id": id, "confirm": true}, "")
	f.wait(t, run["run_id"].(string), job.RunSucceeded)
}

func TestCancelHTTPScan(t *testing.T) {
	f := setup(t)
	c := f.connect(t, auth.ScopeWrite)
	requested := make(chan struct{}, 1)
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		requested <- struct{}{}
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	defer server.Close()
	defer close(release)
	src, err := f.Sources.Create(t.Context(), source.CreateInput{
		Name: "slow", Type: source.TypeHTTP, Enabled: true,
		Config: source.Config{HTTP: &source.HTTPConfig{BaseURL: server.URL + "/", ListingMode: "nginx"}},
	})
	check(t, err)
	cfg := object{"source_id": src.ID, "local_root": t.TempDir()}
	id := c.call(t, "create_job", object{"name": "scan", "kind": "file", "config": cfg}, "")["job_id"]
	run := c.call(t, "start_job", object{"job_id": id}, "")
	select {
	case <-requested:
	case <-time.After(5 * time.Second):
		t.Fatal("HTTP scan did not start")
	}
	c.call(t, "cancel_run", object{"run_id": run["run_id"]}, "")
	f.wait(t, run["run_id"].(string), job.RunCanceled)
	onlyItem(t, c.call(t, "list_runs", object{"status": "canceled"}, ""))
}

func TestOCIAndCancellation(t *testing.T) {
	f := setup(t)
	c := f.connect(t, auth.ScopeWrite)
	reg := registrytest.New(registrytest.Logger(log.New(io.Discard, "", 0)))
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "/slow/") {
			select {
			case <-r.Context().Done():
			case <-release:
			}
			return
		}
		reg.ServeHTTP(w, r)
	}))
	defer server.Close()
	defer close(release)
	host := strings.TrimPrefix(server.URL, "http://")
	src := host + "/upstream/app:1.0"
	slow := host + "/upstream/slow:1.0"
	tag, err := name.NewTag(src, name.Insecure)
	check(t, err)
	check(t, remote.Write(tag, empty.Image))
	_, err = f.OCI.Create(t.Context(), oci.CreateInput{Name: "dest", Host: host, PlainHTTP: true, StripRegistries: []string{host + "/upstream"}, Username: "secret-user", Password: "secret-password"})
	check(t, err)
	registries, err := json.Marshal(c.call(t, "list_registries", object{}, ""))
	check(t, err)
	if strings.Contains(string(registries), "secret") || strings.Contains(string(registries), host) {
		t.Fatal("registry details exposed")
	}
	cfg := object{"src_images": []string{src, slow}, "dst_servers": []string{"dest"}}
	id := c.call(t, "create_job", object{"name": "images", "kind": "oci", "config": cfg}, "")["job_id"]
	c.call(t, "start_job", object{"job_id": id, "src_images": []string{"alpine:latest"}}, "INVALID_ARGUMENT")
	run := c.call(t, "start_job", object{"job_id": id, "src_images": []string{src}}, "")
	f.wait(t, run["run_id"].(string), job.RunSucceeded)
	if images := c.call(t, "list_images", object{}, ""); images["total"] != float64(2) {
		t.Fatal(images)
	}
	run = c.call(t, "start_job", object{"job_id": id, "src_images": []string{slow}}, "")
	c.call(t, "start_job", object{"job_id": id}, "JOB_ALREADY_RUNNING")
	c.call(t, "update_job", object{"job_id": id, "enabled": false}, "JOB_ALREADY_RUNNING")
	c.call(t, "delete_job", object{"job_id": id, "confirm": true}, "JOB_ALREADY_RUNNING")
	c.call(t, "cancel_run", object{"run_id": run["run_id"]}, "")
	f.wait(t, run["run_id"].(string), job.RunCanceled)
}
