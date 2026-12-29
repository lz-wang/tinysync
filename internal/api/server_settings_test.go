package api

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"testing"

	"tinysync/internal/auth"
	authsqlite "tinysync/internal/auth/sqlite"
	"tinysync/internal/serversettings"
	"tinysync/internal/storage"
)

func TestServerSettings(t *testing.T) {
	const path = "/api/v1/settings"
	dir := t.TempDir()
	open := func() (*sql.DB, testRouter) {
		t.Helper()
		db, err := storage.Open(dir)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = db.Close() })
		if err := storage.Ensure(t.Context(), db); err != nil {
			t.Fatal(err)
		}
		return db, newTestAuth(t, db, Dependencies{ServerSettings: serversettings.New(db)})
	}
	db, router := open()
	check := func(body, name, address string) {
		t.Helper()
		method := http.MethodGet
		if body != "" {
			method = http.MethodPatch
		}
		rec := doJSON(t, router, method, path, body)
		var result serversettings.Settings
		if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &result) != nil || result.Name != name || result.PublishedURL != address {
			t.Fatalf("%s %s: %d %s", method, body, rec.Code, rec.Body)
		}
	}
	check("", "TinySync", "")
	svc := auth.NewService(authsqlite.NewRepository(db))
	_, raw, err := svc.CreateAPIToken(t.Context(), auth.CreateAPITokenInput{Name: "reader", Scopes: []auth.Scope{auth.ScopeRead}})
	if err != nil {
		t.Fatal(err)
	}
	for _, method := range []string{http.MethodGet, http.MethodPatch} {
		if rec := doJSON(t, testRouter{Engine: router.Engine}, method, path, ""); rec.Code != http.StatusUnauthorized {
			t.Fatalf("anonymous %s: %d", method, rec.Code)
		}
		if rec := doBearerJSON(t, router, method, path, raw, ""); rec.Code != http.StatusForbidden {
			t.Fatalf("read %s: %d", method, rec.Code)
		}
	}
	const address = "https://sync.example.test:9443/app"
	check(`{"published_url":" https://sync.example.test:9443/app "}`, "TinySync", address)
	check(`{"server_name":" 测试实例 "}`, "测试实例", address)
	for _, body := range []string{`{}`, `{"other":true}`, `{"server_name":" "}`, `{"published_url":"file:///tmp"}`, `{"published_url":"https://user@example.test"}`, `{"server_name":"wrong","published_url":"https://example.test?key=value"}`} {
		if rec := doJSON(t, router, http.MethodPatch, path, body); rec.Code != http.StatusBadRequest {
			t.Fatalf("invalid %s: %d", body, rec.Code)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	_, router = open()
	check("", "测试实例", address)
	check(`{"published_url":""}`, "测试实例", "")
}
