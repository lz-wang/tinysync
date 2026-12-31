package mcp

import (
	"context"
	"net/url"
	"path/filepath"
	"time"

	"tinysync/internal/auth"
	"tinysync/internal/share"
)

func (s Services) registerShares(r *registry) {
	add(r, auth.ScopeRead, "list_shares", "List public shares, including disabled and expired shares.", s.listShares)
	add(r, auth.ScopeWrite, "create_share", "Create a public link for a file job path. Explain the path and expiry and ask for confirmation first.", s.createShare)
	add(r, auth.ScopeWrite, "update_share", "Change a share name, visibility or expiration. The target cannot change. Confirm changes that publish or extend access.", s.updateShare)
	add(r, auth.ScopeWrite, "delete_share", "Remove a public link. This keeps the files on disk.", s.deleteShare)
}

func shareInfo(v share.Share) object {
	publicPath := "/shared/" + url.PathEscape(v.Slug)
	if !v.IsDir {
		publicPath += "/" + url.PathEscape(filepath.Base(v.LocalPath))
	}
	return object{"id": v.ID, "name": v.Name, "slug": v.Slug, "is_dir": v.IsDir, "enabled": v.Enabled,
		"expires_at": v.ExpiresAt, "public_path": publicPath, "updated_at": v.UpdatedAt}
}

func (s Services) listShares(ctx context.Context, p Pagination) (any, error) {
	list, err := s.Shares.List(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]object, 0, len(list))
	for _, v := range list {
		rows = append(rows, shareInfo(v))
	}
	return page(p, rows)
}

type newShare struct {
	JobID     string     `json:"job_id"`
	Path      string     `json:"path" jsonschema:"Absolute logical path in the job. / shares the entire destination."`
	Name      string     `json:"name,omitempty" jsonschema:"URL slug. Omit for a random slug."`
	Enabled   *bool      `json:"enabled,omitempty" jsonschema:"Default true."`
	ExpiresAt *time.Time `json:"expires_at,omitempty" jsonschema:"Future RFC3339 time. Omit for no expiration."`
	Confirm   bool       `json:"confirm,omitempty" jsonschema:"Set only after the user approves the public link."`
}

func (s Services) createShare(ctx context.Context, in newShare) (any, error) {
	input := share.CreateInput{JobID: in.JobID, Path: in.Path, Name: in.Name, Enabled: in.Enabled == nil || *in.Enabled, ExpiresAt: in.ExpiresAt}
	if err := share.ValidateCreateInput(input); err != nil {
		return nil, err
	}
	if !in.Confirm {
		return nil, confirm("The share can expose the selected file or directory to anyone with its URL.")
	}
	v, err := s.Shares.Create(ctx, input)
	if err != nil {
		return nil, err
	}
	return shareInfo(v), nil
}

type editShare struct {
	ShareID      string     `json:"share_id"`
	Name         *string    `json:"name,omitempty" jsonschema:"A new slug breaks the old URL. An empty string removes the label but keeps the URL."`
	Enabled      *bool      `json:"enabled,omitempty"`
	ExpiresAt    *time.Time `json:"expires_at,omitempty" jsonschema:"New future RFC3339 expiry. Omit to keep it."`
	ClearExpires bool       `json:"clear_expires,omitempty" jsonschema:"Remove expiration. Cannot be combined with expires_at."`
	Confirm      bool       `json:"confirm,omitempty" jsonschema:"Required to enable a link, change its slug or change its expiration."`
}

func (s Services) updateShare(ctx context.Context, in editShare) (any, error) {
	if in.Name == nil && in.Enabled == nil && in.ExpiresAt == nil && !in.ClearExpires {
		return nil, invalid("Supply at least one share change.")
	}
	patch := share.UpdateInput{Name: in.Name, Enabled: in.Enabled, ExpiresAt: in.ExpiresAt, ClearExpires: in.ClearExpires}
	if err := share.ValidateUpdateInput(patch); err != nil {
		return nil, err
	}
	if !in.Confirm && (in.Enabled != nil && *in.Enabled || in.Name != nil && *in.Name != "" || in.ExpiresAt != nil || in.ClearExpires) {
		return nil, confirm("This change can replace a public URL or change who can access the share and for how long.")
	}
	v, err := s.Shares.Update(ctx, in.ShareID, patch)
	if err != nil {
		return nil, err
	}
	return shareInfo(v), nil
}

type shareID struct {
	ShareID string `json:"share_id"`
}

func (s Services) deleteShare(ctx context.Context, in shareID) (any, error) {
	if err := s.Shares.Delete(ctx, in.ShareID); err != nil {
		return nil, err
	}
	return object{"share_id": in.ShareID, "deleted": true}, nil
}
