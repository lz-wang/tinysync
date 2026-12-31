// Package mcp exposes TinySync services over authenticated Streamable HTTP.
package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"tinysync/internal/auth"
	"tinysync/internal/browser"
	"tinysync/internal/buildinfo"
	"tinysync/internal/job"
	"tinysync/internal/logging"
	"tinysync/internal/oci"
	"tinysync/internal/share"
	"tinysync/internal/source"
)

// Services holds the same application services used by the REST handlers.
type Services struct {
	Auth    *auth.Service
	Sources *source.Service
	Jobs    *job.Service
	Runner  *job.Runner
	OCI     *oci.Service
	Local   *browser.LocalService
	Remote  *browser.RemoteService
	Shares  *share.Service
}

type registry struct {
	server *mcp.Server
	scopes map[string]auth.Scope
}

type principalKey struct{}

// New builds a single stateless endpoint. No client session owns a principal.
func New(s Services) http.Handler {
	server := mcp.NewServer(&mcp.Implementation{Name: "tinysync", Version: buildinfo.Version}, &mcp.ServerOptions{
		SetCacheable: func(_ context.Context, _ mcp.Request, c *mcp.Cacheable) {
			c.CacheScope = "private"
			c.TTLMs = 0
		},
	})
	tools := &registry{server: server, scopes: make(map[string]auth.Scope)}
	s.registerJobs(tools)
	s.registerRuns(tools)
	s.registerFiles(tools)
	s.registerShares(tools)
	server.AddReceivingMiddleware(tools.authorize)
	transport := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, &mcp.StreamableHTTPOptions{
		Stateless: true, JSONResponse: true, PropagateRequestCancellation: true, MaxRequestBodyBytes: 1 << 20,
	})
	return http.NewCrossOriginProtection().Handler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		if r.URL.RawQuery != "" {
			http.Error(w, "MCP does not accept query parameters", http.StatusBadRequest)
			return
		}
		scheme, raw, ok := strings.Cut(r.Header.Get("Authorization"), " ")
		if ok && strings.EqualFold(scheme, "Bearer") && strings.TrimSpace(raw) != "" && len(r.Header.Values("Authorization")) == 1 {
			principal, _, err := s.Auth.AuthenticateAPIToken(r.Context(), strings.TrimSpace(raw))
			if err == nil && auth.Authorize(principal, auth.ScopeRead) {
				ctx := context.WithValue(r.Context(), principalKey{}, principal)
				transport.ServeHTTP(w, r.WithContext(ctx))
				return
			}
			if err != nil && !errors.Is(err, auth.ErrUnauthorized) && !errors.Is(err, auth.ErrInvalidInput) {
				http.Error(w, "authentication unavailable", http.StatusInternalServerError)
				return
			}
		}
		w.Header().Set("WWW-Authenticate", `Bearer realm="tinysync"`)
		http.Error(w, "unauthorized", http.StatusUnauthorized)
	}))
}

// Declare access once for discovery, dispatch and client annotations.
func add[In any](r *registry, scope auth.Scope, name, description string, call func(context.Context, In) (any, error)) {
	if !scope.Valid() || r.scopes[name] != "" {
		panic("invalid or duplicate MCP tool: " + name)
	}
	r.scopes[name] = scope
	read := scope == auth.ScopeRead
	open := name == "list_files" || name == "start_job"
	destructive := !read && name != "create_job" && name != "create_share"
	tool := &mcp.Tool{Name: name, Description: "[" + string(scope) + "] " + description, Annotations: &mcp.ToolAnnotations{
		ReadOnlyHint: read, OpenWorldHint: &open, DestructiveHint: &destructive, IdempotentHint: read || name == "cancel_run",
	}}
	mcp.AddTool(r.server, tool, func(ctx context.Context, _ *mcp.CallToolRequest, in In) (*mcp.CallToolResult, any, error) {
		out, err := call(ctx, in)
		if err != nil {
			return failure(err), nil, nil
		}
		return nil, out, nil
	})
}

func (r *registry) authorize(next mcp.MethodHandler) mcp.MethodHandler {
	return func(ctx context.Context, method string, req mcp.Request) (mcp.Result, error) {
		p, _ := ctx.Value(principalKey{}).(auth.Principal)
		switch method {
		case "tools/list":
			result, err := next(ctx, method, req)
			if err != nil {
				return nil, err
			}
			list := result.(*mcp.ListToolsResult)
			list.Tools = slices.DeleteFunc(list.Tools, func(t *mcp.Tool) bool { return !auth.Authorize(p, r.scopes[t.Name]) })
			return list, nil
		case "tools/call":
			call, ok := req.GetParams().(*mcp.CallToolParamsRaw)
			if !ok || call == nil {
				return failure(invalid("Missing tool parameters.")), nil
			}
			scope, known := r.scopes[call.Name]
			if !known {
				return failure(problem("NOT_FOUND", "Unknown tool.")), nil
			}
			allowed := auth.Authorize(p, scope)
			var result mcp.Result
			var err error
			if allowed {
				result, err = next(ctx, method, req)
			} else {
				result = failure(problem("PERMISSION_DENIED", "This tool requires "+string(scope)+" permission."))
			}
			reply, _ := result.(*mcp.CallToolResult)
			// SDK validation errors can quote arbitrary argument values.
			if reply != nil && reply.IsError && reply.StructuredContent == nil {
				result = failure(invalid("Check the tool input schema for required fields, names and types."))
			}
			success := err == nil && reply != nil && !reply.IsError
			logging.Infof("event=mcp tool=%s token_id=%s target=%s allowed=%t success=%t", call.Name, p.SubjectID, auditTarget(call.Arguments), allowed, success)
			return result, err
		default:
			return next(ctx, method, req)
		}
	}
}

// Never log arbitrary client-supplied arguments, file paths or shared URLs.
var targetID = regexp.MustCompile(`^(job|run|shr|src)_[0-9a-f]{32}$`)

func auditTarget(raw json.RawMessage) string {
	var ids struct {
		Job    string `json:"job_id"`
		Run    string `json:"run_id"`
		Source string `json:"source_id"`
		Share  string `json:"share_id"`
	}
	if json.Unmarshal(raw, &ids) == nil {
		for _, id := range []string{ids.Job, ids.Run, ids.Source, ids.Share} {
			if targetID.MatchString(id) {
				return id
			}
		}
	}
	return "-"
}
