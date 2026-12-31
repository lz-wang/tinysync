// Package auth 承载认证领域：单一 Local Admin 的密码凭据、Web Session
// 与 scoped API Token 的模型、存储抽象与应用服务。REST / Web UI / CLI
// 认证逻辑不进入 HTTP middleware。
package auth

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

// Scope 是 API 令牌的权限。读写权限包含只读权限。
type Scope string

const (
	// ScopeRead 允许查询同步数据和下载文件。
	ScopeRead Scope = "read"
	// ScopeWrite 还允许控制任务、修改配置和管理令牌。
	ScopeWrite Scope = "write"
)

// Valid 报告 scope 是否为已定义的合法值。
func (s Scope) Valid() bool {
	return s == ScopeRead || s == ScopeWrite
}

// PrincipalKind 是 principal 的凭据来源。
type PrincipalKind string

const (
	// PrincipalKindWebSession 表示浏览器 Web Session（admin 身份）。
	PrincipalKindWebSession PrincipalKind = "web_session"
	// PrincipalKindAPIToken 表示 Bearer API Token。
	PrincipalKindAPIToken PrincipalKind = "api_token"
)

// AdminSubject 是唯一管理身份，逻辑上固定，不提供 username 配置。
const AdminSubject = "admin"

// Principal 是认证后的主体。管理员会话具有读写权限，API 令牌使用自身权限。
type Principal struct {
	Kind      PrincipalKind
	SubjectID string
	Scopes    []Scope
}

// 领域错误：存储与服务层共用；HTTP 层统一映射为 401 / 403 / 400，
// 不向客户端区分具体原因。
var (
	// ErrNotFound 表示凭据或记录不存在（admin 未初始化、session /
	// token 无效等）。
	ErrNotFound = errors.New("auth: not found")
	// ErrInvalidCredentials 表示登录密码错误。
	ErrInvalidCredentials = errors.New("auth: invalid credentials")
	// ErrInvalidInput 表示输入不满足策略（密码长度、scope、过期时刻）。
	ErrInvalidInput = errors.New("auth: invalid input")
	// ErrUnauthorized 表示凭据存在但已失效（过期或撤销）。
	ErrUnauthorized = errors.New("auth: unauthorized")
)

// AdminCredential 是管理员密码凭据的单例表示；PasswordHash 为
// Argon2id PHC 完整编码值。
type AdminCredential struct {
	PasswordHash string
	Avatar       string
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

// WebSession 是一次浏览器登录的会话元数据；raw session token 及其
// hash 不进入领域对象，hash 由调用方单独传递给仓库。
type WebSession struct {
	ID        string
	CreatedAt time.Time
	ExpiresAt time.Time
}

// APIToken 是 API Token 的元数据表示：token_hash 与 raw token 永远
// 不出现在该结构中——list / get 只能返回这里列出的字段。
type APIToken struct {
	ID         string
	Name       string
	Prefix     string
	Scopes     []Scope
	CreatedAt  time.Time
	ExpiresAt  *time.Time
	LastUsedAt *time.Time
	RevokedAt  *time.Time
}

// Revoked 报告 token 是否已撤销。
func (t APIToken) Revoked() bool {
	return t.RevokedAt != nil
}

// Expired 报告 token 是否已过期（无过期时刻视为永不过期）。
func (t APIToken) Expired(now time.Time) bool {
	return t.ExpiresAt != nil && !now.Before(*t.ExpiresAt)
}

// Active 报告 token 当前是否可用（未撤销且未过期）。
func (t APIToken) Active(now time.Time) bool {
	return !t.Revoked() && !t.Expired(now)
}

// MarshalScopes 将规范化后的权限保存为 JSON 数组。
func MarshalScopes(scopesIn []Scope) (string, error) {
	normalized, err := NormalizeScopes(scopesIn)
	if err != nil {
		return "", err
	}
	data, err := json.Marshal(normalized)
	if err != nil {
		return "", fmt.Errorf("marshal scopes: %w", err)
	}
	return string(data), nil
}

// UnmarshalScopes 对存储的权限执行与创建令牌相同的校验。
func UnmarshalScopes(raw string) ([]Scope, error) {
	var list []Scope
	if err := json.Unmarshal([]byte(raw), &list); err != nil {
		return nil, fmt.Errorf("%w: parse scopes %q: %v", ErrInvalidInput, raw, err)
	}
	return NormalizeScopes(list)
}

// NormalizeScopes 拒绝空集合和未知权限。write 已包含 read，只保留最高权限。
func NormalizeScopes(scopesIn []Scope) ([]Scope, error) {
	if len(scopesIn) == 0 {
		return nil, fmt.Errorf("%w: scopes must not be empty", ErrInvalidInput)
	}
	scope := ScopeRead
	for _, s := range scopesIn {
		if !s.Valid() {
			return nil, fmt.Errorf("%w: unknown scope %q", ErrInvalidInput, s)
		}
		if s == ScopeWrite {
			scope = ScopeWrite
		}
	}
	return []Scope{scope}, nil
}
