// Package serversettings 管理单个 TinySync 实例的名称和对外发布地址。
package serversettings

import (
	"context"
	"database/sql"
	"errors"
	"net/url"
	"strings"
	"unicode"
)

type Settings struct {
	Name         string `json:"server_name"`
	PublishedURL string `json:"published_url"`
}

type Patch struct {
	Name         *string `json:"server_name"`
	PublishedURL *string `json:"published_url"`
}

var (
	ErrName  = errors.New("服务器名称不能为空或包含控制字符")
	ErrURL   = errors.New("请输入不含凭据、查询参数或片段的 HTTP 或 HTTPS 地址")
	ErrEmpty = errors.New("请提供服务器名称或对外发布地址")
)

type Store struct{ db *sql.DB }

func New(db *sql.DB) *Store { return &Store{db: db} }

func (s *Store) Get(ctx context.Context) (Settings, error) {
	var result Settings
	err := s.db.QueryRowContext(ctx, "SELECT server_name, published_url FROM server_settings WHERE id = 1").Scan(&result.Name, &result.PublishedURL)
	if errors.Is(err, sql.ErrNoRows) {
		return Settings{Name: "TinySync"}, nil
	}
	return result, err
}

func (s *Store) Update(ctx context.Context, patch Patch) (Settings, error) {
	if patch.Name == nil && patch.PublishedURL == nil {
		return Settings{}, ErrEmpty
	}
	if patch.Name != nil {
		name := strings.TrimSpace(*patch.Name)
		if name == "" || strings.IndexFunc(name, unicode.IsControl) >= 0 {
			return Settings{}, ErrName
		}
		patch.Name = &name
	}
	if patch.PublishedURL != nil {
		address := strings.TrimSpace(*patch.PublishedURL)
		if address != "" {
			u, err := url.Parse(address)
			if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || strings.ContainsAny(address, "?#\\") || strings.IndexFunc(address, unicode.IsSpace) >= 0 {
				return Settings{}, ErrURL
			}
		}
		patch.PublishedURL = &address
	}
	// 单条语句合并局部更新，避免不同客户端同时修改不同字段时覆盖彼此。
	var result Settings
	err := s.db.QueryRowContext(ctx, `INSERT INTO server_settings (id, server_name, published_url)
        VALUES (1, COALESCE(?1, 'TinySync'), COALESCE(?2, ''))
        ON CONFLICT(id) DO UPDATE SET
            server_name = COALESCE(?1, server_name),
            published_url = COALESCE(?2, published_url)
        RETURNING server_name, published_url`, patch.Name, patch.PublishedURL).Scan(&result.Name, &result.PublishedURL)
	return result, err
}
