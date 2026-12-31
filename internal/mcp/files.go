package mcp

import (
	"context"
	"net/url"

	"tinysync/internal/auth"
	"tinysync/internal/browser"
	"tinysync/internal/source"
)

type object = map[string]any

type Pagination struct {
	Limit  int `json:"limit,omitempty" jsonschema:"Page size from 1 to 200. Default 50."`
	Offset int `json:"offset,omitempty" jsonschema:"Number of matching results to skip."`
}

func (p *Pagination) validate() error {
	if p.Limit == 0 {
		p.Limit = 50
	}
	if p.Limit < 1 || p.Limit > 200 || p.Offset < 0 {
		return invalid("Use limit 1..200 and a nonnegative offset.")
	}
	return nil
}

func (p Pagination) result(items any, total int) object {
	return object{"items": items, "total": total, "limit": p.Limit, "offset": p.Offset}
}

func page[T any](p Pagination, rows []T) (object, error) {
	if err := p.validate(); err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []T{}
	}
	start := min(len(rows), p.Offset)
	end := start + min(len(rows)-start, p.Limit)
	return p.result(rows[start:end], len(rows)), nil
}

func (s Services) registerFiles(r *registry) {
	add(r, auth.ScopeRead, "list_sources", "List configured file sources without connection details or credentials.", s.listSources)
	add(r, auth.ScopeRead, "list_registries", "List registry names and kinds. Use primary names in dst_servers.", s.listRegistries)
	add(r, auth.ScopeRead, "list_images", "List configured OCI images and their last recorded sync status.", s.listImages)
	add(r, auth.ScopeRead, "list_files", "List one directory. Supply either job_id for a local destination or source_id for a source. Download paths require the same Bearer token.", s.listFiles)
	add(r, auth.ScopeRead, "search_files", "Find synced files by case-insensitive path substring within one file job.", s.searchFiles)
}

func (s Services) listSources(ctx context.Context, p Pagination) (any, error) {
	sources, err := s.Sources.List(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]object, 0, len(sources))
	for _, v := range sources {
		rows = append(rows, object{"id": v.ID, "name": v.Name, "type": v.Type, "enabled": v.Enabled})
	}
	return page(p, rows)
}

func (s Services) listRegistries(ctx context.Context, p Pagination) (any, error) {
	registries, err := s.OCI.List(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]object, 0, len(registries))
	for _, v := range registries {
		rows = append(rows, object{"id": v.ID, "name": v.Name, "kind": v.Kind})
	}
	return page(p, rows)
}

func (s Services) listImages(ctx context.Context, p Pagination) (any, error) {
	images, err := s.OCI.ListImages(ctx)
	if err != nil {
		return nil, err
	}
	return page(p, images)
}

type directory struct {
	JobID    string `json:"job_id,omitempty"`
	SourceID string `json:"source_id,omitempty"`
	Path     string `json:"path,omitempty" jsonschema:"Logical path within the selected root. Defaults to /."`
	Limit    int    `json:"limit,omitempty" jsonschema:"Page size from 1 to 200. Default 50."`
	Cursor   string `json:"cursor,omitempty" jsonschema:"Use next_cursor from the preceding page."`
}

type fileEntry struct {
	browser.Entry
	DownloadPath string `json:"download_path,omitempty"`
}

func files(entries []browser.Entry, base string) []fileEntry {
	result := make([]fileEntry, 0, len(entries))
	for _, entry := range entries {
		f := fileEntry{Entry: entry}
		if entry.Kind == browser.KindFile {
			f.DownloadPath = "/api/v1/" + base + "/files/download?path=" + url.QueryEscape(entry.Path)
		}
		result = append(result, f)
	}
	return result
}

func (s Services) listFiles(ctx context.Context, in directory) (any, error) {
	if (in.JobID == "") == (in.SourceID == "") {
		return nil, invalid("Specify exactly one of job_id and source_id.")
	}
	if in.Path == "" {
		in.Path = "/"
	}
	p := Pagination{Limit: in.Limit}
	if err := p.validate(); err != nil {
		return nil, err
	}
	opts := source.ListOptions{Limit: p.Limit, Cursor: in.Cursor}
	var entries []browser.Entry
	var next, base string
	var err error
	if in.JobID != "" {
		entries, next, err = s.Local.List(ctx, in.JobID, in.Path, opts)
		base = "jobs/" + url.PathEscape(in.JobID)
	} else {
		entries, next, err = s.Remote.List(ctx, in.SourceID, in.Path, opts)
		base = "sources/" + url.PathEscape(in.SourceID)
	}
	if err != nil {
		return nil, err
	}
	return object{"items": files(entries, base), "path": in.Path, "next_cursor": next}, nil
}

type searchInput struct {
	JobID string `json:"job_id"`
	Query string `json:"query" jsonschema:"Nonempty substring of a synced path."`
	Limit int    `json:"limit,omitempty" jsonschema:"Result limit from 1 to 200. Default 50."`
}

func (s Services) searchFiles(ctx context.Context, in searchInput) (any, error) {
	found, err := s.Local.SearchManaged(ctx, in.JobID, browser.SearchOptions{Query: in.Query, Limit: in.Limit})
	if err != nil {
		return nil, err
	}
	return object{"items": files(found.Entries, "jobs/"+url.PathEscape(in.JobID)), "truncated": found.Truncated}, nil
}
