package registry

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"tinysync/internal/oci/image"
)

func TestTagMirrorPaginationSourceBoundary(t *testing.T) {
	c, mirror, info, calls := registryFixture(t, []string{"a", "b"}, "relative", 0)
	cfg := newStaticResolver(map[string][]string{"docker.io": {mirror}})
	page, err := c.SearchTagsWithMirrors(context.Background(), "docker.io/library/nginx", info, cfg, SearchInput{PageSize: 1})
	if err != nil || !page.HasMore || !reflect.DeepEqual(page.Items, []string{"a"}) {
		t.Fatalf("first: %+v %v", page, err)
	}
	cursor := page.NextCursor
	for _, test := range []struct {
		name, repository string
		cfg              Resolver
		input            SearchInput
	}{
		{"different source", "docker.io/library/other", cfg, SearchInput{Cursor: cursor}},
		{"different query", "docker.io/library/nginx", cfg, SearchInput{Query: "b", Cursor: cursor}},
		{"removed mirror", "docker.io/library/nginx", newStaticResolver(nil), SearchInput{Cursor: cursor}},
		{"malformed cursor", "docker.io/library/nginx", cfg, SearchInput{Cursor: "broken"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			before := calls.Load()
			_, err := c.SearchTagsWithMirrors(context.Background(), test.repository, info, test.cfg, test.input)
			if err == nil || calls.Load() != before {
				t.Fatalf("invalid continuation made a request: %v", err)
			}
		})
	}
	page, err = c.SearchTagsWithMirrors(context.Background(), "docker.io/library/nginx", info, cfg, SearchInput{PageSize: 1, Cursor: cursor})
	if err != nil || page.HasMore || !reflect.DeepEqual(page.Items, []string{"b"}) {
		t.Fatalf("next: %+v %v", page, err)
	}
}

func TestTagMirrorFirstPageFallback(t *testing.T) {
	c, primary, info, primaryCalls := registryFixture(t, nil, "relative", 503)
	_, failedMirror, _, failedCalls := registryFixture(t, nil, "relative", 503)
	_, mirror, _, mirrorCalls := registryFixture(t, []string{"a"}, "relative", 0)
	cfg := newStaticResolver(map[string][]string{primary: {failedMirror, mirror}})
	page, err := c.SearchTagsWithMirrors(context.Background(), primary+"/team/app", info, cfg, SearchInput{})
	if err != nil || !reflect.DeepEqual(page.Items, []string{"a"}) || primaryCalls.Load() != 1 || failedCalls.Load() != 1 || mirrorCalls.Load() != 1 {
		t.Fatalf("fallback: %+v %v", page, err)
	}
}

func TestTagMirrorConnectionOptions(t *testing.T) {
	const mirrorHost = "mirror.example.test:5000"
	for _, tt := range []struct {
		name  string
		start func(http.Handler) *httptest.Server
		info  image.RegistryInfo
	}{
		{"plain HTTP", httptest.NewServer, image.RegistryInfo{PlainHTTP: true}},
		{"self-signed TLS", httptest.NewTLSServer, image.RegistryInfo{InsecureSkipVerify: true}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			server := tt.start(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/v2/":
					w.WriteHeader(http.StatusOK)
				case "/v2/library/nginx/tags/list":
					w.Header().Set("Content-Type", "application/json")
					_, _ = fmt.Fprint(w, `{"name":"library/nginx","tags":["stable"]}`)
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()

			client := NewClient(nopLogger{})
			// Keep the actual client TLS settings while routing requests to the fixture.
			// A non-loopback mirror hostname prevents the SDK's loopback HTTP fallback.
			dial := func(ctx context.Context, network, addr string) (net.Conn, error) {
				if addr != mirrorHost {
					return nil, fmt.Errorf("unexpected registry dial: %s", addr)
				}
				return (&net.Dialer{}).DialContext(ctx, network, server.Listener.Addr().String())
			}
			for _, info := range []*image.RegistryInfo{{}, &tt.info} {
				transport := client.createTransport(info)
				transport.Proxy = nil
				transport.DialContext = dial
			}
			cfg := newStaticResolver(map[string][]string{"docker.io": {mirrorHost}})
			cfg.mirrorInfo = tt.info
			page, err := client.SearchTagsWithMirrors(context.Background(), "docker.io/library/nginx", &image.RegistryInfo{}, cfg, SearchInput{})
			if err != nil || !reflect.DeepEqual(page.Items, []string{"stable"}) {
				t.Fatalf("mirror tags: %+v, %v", page, err)
			}
		})
	}
}
