package mcp

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"

	"tinysync/internal/auth"
	authsqlite "tinysync/internal/auth/sqlite"
	"tinysync/internal/browser"
	"tinysync/internal/job"
	jobsqlite "tinysync/internal/job/sqlite"
	"tinysync/internal/oci"
	ocisqlite "tinysync/internal/oci/sqlite"
	"tinysync/internal/share"
	sharesqlite "tinysync/internal/share/sqlite"
	"tinysync/internal/source"
	httpadapter "tinysync/internal/source/http"
	"tinysync/internal/source/local"
	sourcesqlite "tinysync/internal/source/sqlite"
	"tinysync/internal/storage"
	"tinysync/internal/syncjob"
	managedsqlite "tinysync/internal/syncjob/sqlite"
)

func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

type fixture struct {
	Services
	endpoint string
	sourceID string
}

func setup(t *testing.T) fixture {
	t.Helper()
	data := t.TempDir()
	db, err := storage.Open(data)
	check(t, err)
	t.Cleanup(func() { check(t, db.Close()) })
	check(t, storage.Ensure(t.Context(), db))
	remotes, err := source.NewRemoteRegistry(local.NewFactory(), httpadapter.NewFactory())
	check(t, err)
	sources := source.NewService(sourcesqlite.New(db), remotes)
	root := t.TempDir()
	check(t, os.WriteFile(filepath.Join(root, "report.txt"), []byte("sample"), 0600))
	src, err := sources.Create(t.Context(), source.CreateInput{Name: "local", Type: source.TypeLocal, Enabled: true, Config: source.Config{Local: &source.LocalConfig{Root: root}}})
	check(t, err)
	repo := jobsqlite.NewRepository(db)
	managed := managedsqlite.NewManagedRepository(db)
	file := syncjob.NewFileExecutor(sources, repo, managed, data)
	images := oci.NewService(ocisqlite.New(db), nil)
	executors := map[job.JobKind]job.Executor{job.KindFile: file, job.KindOCI: oci.NewOCIExecutor(images, nil)}
	jobs := job.NewService(repo, executors)
	images.Jobs = jobs
	s := Services{
		Auth: auth.NewService(authsqlite.NewRepository(db)), Sources: sources, Jobs: jobs,
		Runner: job.NewRunner(repo, jobsqlite.NewRunRepository(db), executors), OCI: images,
		Local: browser.NewLocalService(file, managed), Remote: browser.NewRemoteService(sources),
		Shares: share.NewService(sharesqlite.NewRepository(db), file),
	}
	server := httptest.NewServer(New(s))
	t.Cleanup(server.Close)
	return fixture{s, server.URL + "/mcp", src.ID}
}

type bearer string

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	req := r.Clone(r.Context())
	req.Header.Set("Authorization", "Bearer "+string(b))
	return http.DefaultTransport.RoundTrip(req)
}

type client struct {
	*sdk.ClientSession
	tokenID string
}

func (f fixture) connect(t *testing.T, scope auth.Scope) client {
	t.Helper()
	token, raw, err := f.Auth.CreateAPIToken(t.Context(), auth.CreateAPITokenInput{Name: string(scope), Scopes: []auth.Scope{scope}})
	check(t, err)
	c := sdk.NewClient(&sdk.Implementation{Name: "tinysync-test", Version: "1"}, nil)
	session, err := c.Connect(t.Context(), &sdk.StreamableClientTransport{Endpoint: f.endpoint, HTTPClient: &http.Client{Transport: bearer(raw), Timeout: 5 * time.Second}}, nil)
	check(t, err)
	t.Cleanup(func() { _ = session.Close() })
	return client{session, token.ID}
}

func (c client) call(t *testing.T, name string, args object, wantError string) object {
	t.Helper()
	result, err := c.CallTool(t.Context(), &sdk.CallToolParams{Name: name, Arguments: args})
	check(t, err)
	raw, err := json.Marshal(result.StructuredContent)
	check(t, err)
	var got object
	check(t, json.Unmarshal(raw, &got))
	if got == nil || len(result.Content) == 0 || result.IsError != (wantError != "") || wantError != "" && got["code"] != wantError {
		t.Fatalf("%s: result %s, isError=%v, want error %q", name, raw, result.IsError, wantError)
	}
	return got
}

func TestToolAccess(t *testing.T) {
	f := setup(t)
	read, write := f.connect(t, auth.ScopeRead), f.connect(t, auth.ScopeWrite)
	reads := strings.Fields("get_job get_run list_files list_images list_jobs list_registries list_run_items list_runs list_shares list_sources search_files")
	writes := strings.Fields("cancel_run create_job create_share delete_job delete_share start_job update_job update_share")
	all := slices.Concat(reads, writes)
	slices.Sort(all)
	for _, tc := range []struct {
		client client
		want   []string
	}{{read, reads}, {write, all}, {read, reads}} {
		tools, err := tc.client.ListTools(t.Context(), nil)
		check(t, err)
		var names []string
		for _, tool := range tools.Tools {
			names = append(names, tool.Name)
			if tool.Annotations == nil || tool.Annotations.ReadOnlyHint != slices.Contains(reads, tool.Name) {
				t.Fatalf("bad annotations for %s", tool.Name)
			}
		}
		slices.Sort(names)
		if !slices.Equal(names, tc.want) {
			t.Fatalf("tools = %v, want %v", names, tc.want)
		}
	}
	for _, name := range writes {
		read.call(t, name, object{"confirm": true}, "PERMISSION_DENIED")
	}
	read.call(t, "list_jobs", object{"limit": 201}, "INVALID_ARGUMENT")
	invalid := read.call(t, "list_jobs", object{"password": "not-for-echo"}, "INVALID_ARGUMENT")
	if strings.Contains(invalid["message"].(string), "not-for-echo") {
		t.Fatal("echoed invalid arguments")
	}
	write.call(t, "create_token", object{}, "NOT_FOUND")
	check(t, f.Auth.RevokeAPIToken(t.Context(), write.tokenID))
	if _, err := write.ListTools(t.Context(), nil); err == nil {
		t.Fatal("revoked token still works")
	}
	read.call(t, "list_jobs", object{}, "")
}

func TestBearerOnly(t *testing.T) {
	f := setup(t)
	now := time.Now().UTC()
	f.Auth.Now = func() time.Time { return now }
	expiry := now.Add(time.Minute)
	_, token, err := f.Auth.CreateAPIToken(t.Context(), auth.CreateAPITokenInput{Name: "expires", Scopes: []auth.Scope{auth.ScopeRead}, ExpiresAt: &expiry})
	check(t, err)
	now = now.Add(time.Hour)
	for _, tc := range []struct {
		query, authorization, origin string
		want                         int
	}{
		{"", "", "", 401},
		{"", "Basic abc", "", 401},
		{"", "Bearer " + token, "", 401},
		{"?token=ignored", "", "", 400},
		{"", "", "https://example.com", 403},
	} {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, f.endpoint+tc.query, strings.NewReader("{}"))
		check(t, err)
		req.Header.Set("Cookie", "tinysync_session=ignored")
		req.Header.Set("Authorization", tc.authorization)
		req.Header.Set("Origin", tc.origin)
		res, err := http.DefaultClient.Do(req)
		check(t, err)
		res.Body.Close()
		if res.StatusCode != tc.want {
			t.Errorf("got HTTP %d, want %d", res.StatusCode, tc.want)
		}
	}
}

func TestRequestSizeLimit(t *testing.T) {
	f := setup(t)
	_, token, err := f.Auth.CreateAPIToken(t.Context(), auth.CreateAPITokenInput{Name: "size", Scopes: []auth.Scope{auth.ScopeRead}})
	check(t, err)
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, f.endpoint, strings.NewReader(strings.Repeat(" ", 1<<20+1)))
	check(t, err)
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	check(t, err)
	res.Body.Close()
	if res.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized request: HTTP %d", res.StatusCode)
	}
}
